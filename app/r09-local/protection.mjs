import { deletionJournal, verifyJournal } from './privacy.mjs';

const max = 15_000;
const encoder = new TextEncoder();
const rows = async (db, query) => {
  const result = (
    await db
      .prepare(query + ' LIMIT ?')
      .bind(max + 1)
      .all()
  ).results;
  if (result.length > max) throw Error('Protection journal row ceiling');
  return result;
};

/** Uses a separately held signing key and binds the journal to the chosen archive. */
export async function sealProtection(fixture, archiveHash, at, privateKey) {
  const capture = async () => {
    const member = fixture.membership.db,
      studio = fixture.studio.db;
    const [privacy, pairs, posts, comments, heads] = await Promise.all([
      deletionJournal(member, at),
      rows(member, 'SELECT member,target FROM blocks ORDER BY member,target'),
      rows(member, "SELECT id FROM posts WHERE state='hidden' ORDER BY id"),
      rows(member, "SELECT id FROM comments WHERE state='hidden' ORDER BY id"),
      rows(
        studio,
        "SELECT id,state,epoch FROM r04_head WHERE state IN ('withdrawn','rights-held') ORDER BY id",
      ),
    ]);
    const body = JSON.stringify({
      version: 1,
      archiveHash,
      at,
      privacy,
      pairs,
      posts,
      comments,
      heads,
    });
    if (Buffer.byteLength(body) > 3_000_000)
      throw Error('Protection journal byte ceiling');
    const signed = await crypto.subtle.sign(
      'Ed25519',
      privateKey,
      encoder.encode(body),
    );
    return { body, signature: Buffer.from(signed).toString('base64') };
  };
  return fixture.checkpoint ? fixture.checkpoint(capture) : capture();
}

export async function openProtection(envelope, key, archiveHash, after) {
  if (
    !envelope ||
    !key ||
    typeof envelope.body !== 'string' ||
    Buffer.byteLength(envelope.body) > 3_000_000 ||
    typeof envelope.signature !== 'string' ||
    !/^[A-Za-z0-9+/]{86}==$/u.test(envelope.signature)
  )
    throw Error('Independent protection journal required');
  const ok = await crypto.subtle.verify(
    'Ed25519',
    key,
    Buffer.from(envelope.signature, 'base64'),
    encoder.encode(envelope.body),
  );
  if (!ok) throw Error('Protection journal signature mismatch');
  const claims = JSON.parse(envelope.body);
  if (
    claims.version !== 1 ||
    claims.archiveHash !== archiveHash ||
    !Number.isSafeInteger(claims.at) ||
    claims.at < after
  )
    throw Error('Protection journal watermark or archive mismatch');
  const groups = [claims.pairs, claims.posts, claims.comments, claims.heads];
  if (groups.some((group) => !Array.isArray(group) || group.length > max))
    throw Error('Invalid protection journal rows');
  return { ...claims, privacy: verifyJournal(claims.privacy, after) };
}

export async function applyProtection(staged, claims) {
  const member = staged.membership.db,
    studio = staged.studio.db;
  await member.batch([
    member
      .prepare(`INSERT OR IGNORE INTO blocks(member,target)
      SELECT a.id,b.id FROM json_each(?1) row
      JOIN members a ON a.id=json_extract(row.value,'$.member') AND a.status<>'deleted'
      JOIN members b ON b.id=json_extract(row.value,'$.target') AND b.status<>'deleted'`)
      .bind(JSON.stringify(claims.pairs)),
    ...[
      ['posts', claims.posts],
      ['comments', claims.comments],
    ].map(([table, list]) =>
      member
        .prepare(`UPDATE ${table} SET state='hidden' WHERE state='visible'
        AND id IN (SELECT json_extract(value,'$.id') FROM json_each(?))`)
        .bind(JSON.stringify(list)),
    ),
  ]);
  await studio
    .prepare(`UPDATE r04_head SET state='withdrawn'
    WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(?)
      WHERE json_extract(value,'$.state')='withdrawn')`)
    .bind(JSON.stringify(claims.heads))
    .run();
}
