import { createHash } from 'node:crypto';

const sha = (body) => createHash('sha256').update(body).digest('hex');
const max = 15000;

/** Captured independently from the snapshot, after the final committed deletion. */
export async function deletionJournal(db, at) {
  if (!Number.isSafeInteger(at)) throw Error('Invalid privacy journal clock');
  const sources = [
    ['members', 'status'],
    ['posts', 'state'],
    ['comments', 'state'],
  ];
  const records = await db.batch(
    sources.map(([table, state]) =>
      db
        .prepare(
          `SELECT id FROM ${table} WHERE ${state}='deleted' ORDER BY id LIMIT ?`,
        )
        .bind(max + 1),
    ),
  );
  const [members, posts, comments] = records.map(({ results }) =>
    results.map(({ id }) => id),
  );
  if (members.length + posts.length + comments.length > max)
    throw Error('Privacy journal ceiling');
  const body = JSON.stringify({ version: 1, at, members, posts, comments });
  return { body, sha256: sha(body) };
}

export function verifyJournal(journal, after) {
  if (
    typeof journal?.body !== 'string' ||
    Buffer.byteLength(journal.body) > 2_000_000 ||
    sha(journal.body) !== journal.sha256
  )
    throw Error('Privacy journal checksum mismatch');
  const value = JSON.parse(journal.body);
  if (
    value.version !== 1 ||
    !Number.isSafeInteger(value.at) ||
    value.at < after ||
    !Array.isArray(value.members) ||
    !Array.isArray(value.posts) ||
    !Array.isArray(value.comments) ||
    value.members.length + value.posts.length + value.comments.length > max ||
    !value.members.every(
      (id) => typeof id === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(id),
    ) ||
    ![...value.posts, ...value.comments].every(
      (id) => Number.isSafeInteger(id) && id > 0,
    )
  )
    throw Error('Invalid privacy journal');
  return value;
}

export async function applyPrivacyJournal(db, journal) {
  const members = JSON.stringify(journal.members);
  const posts = JSON.stringify(journal.posts);
  const comments = JSON.stringify(journal.comments);
  const member = 'member IN (SELECT value FROM json_each(?1))';
  const selected = 'id IN (SELECT value FROM json_each(?2))';
  const deletedPosts = "SELECT id FROM posts WHERE state='deleted'";
  await db.batch([
    db
      .prepare(`UPDATE members SET status='deleted',email='',name='',name_search='',bio='',
      avatar=NULL,terms=NULL,consent_at=NULL,auth_floor=max(auth_floor,?2)
      WHERE id IN (SELECT value FROM json_each(?1))`)
      .bind(members, journal.at),
    db
      .prepare(`UPDATE posts SET state='deleted',title='',body='',search='',shooting='{}'
      WHERE ${member} OR ${selected}`)
      .bind(members, posts),
    db
      .prepare(`UPDATE comments SET state='deleted',body=''
      WHERE ${member} OR ${selected} OR post IN (${deletedPosts})`)
      .bind(members, comments),
    db
      .prepare(`UPDATE photos SET state='discard'
      WHERE ${member} OR post IN (${deletedPosts})`)
      .bind(members),
    db.prepare(`DELETE FROM tags WHERE post IN (${deletedPosts})`),
    db
      .prepare(`DELETE FROM notifications WHERE ${member} OR
      comment IN (SELECT id FROM comments WHERE state='deleted')`)
      .bind(members),
    ...['saved', 'likes', 'notification_settings'].map((table) =>
      db.prepare(`DELETE FROM ${table} WHERE ${member}`).bind(members),
    ),
    ...['follows', 'blocks'].map((table) =>
      db
        .prepare(
          `DELETE FROM ${table} WHERE ${member} OR target IN (SELECT value FROM json_each(?1))`,
        )
        .bind(members),
    ),
    db
      .prepare(`UPDATE reports SET description='' WHERE ${member}`)
      .bind(members),
  ]);
}
