import { createHash } from 'node:crypto';
import { applyPrivacyJournal, verifyJournal } from './privacy.mjs';

const maxRows = 15_000;
const maxBytes = 32 * 1024 * 1024;
const hash = (value) => createHash('sha256').update(value).digest('hex');

const studioTables = [
  'r02_grants',
  'r02_attempts',
  'r02_outbox',
  'r02_inbox',
  'r03_state',
  'r03_page',
  'r03_attempt',
  'r03_item',
  'r04_source',
  'r04_head',
  'r04_revision',
  'r04_reference',
  'r04_action',
  'r04_identifier',
  'r04_search',
  'r04_relation',
  'r04_usage',
  'r07_budget',
  'r07_draft',
  'r07_publication',
  'r07_preference',
  'r07_group',
  'r07_intent',
  'r07_outbox',
  'r07_attempt',
  'r08_staff',
  'r08_audit',
  'r08_stop',
  'r08_approval',
  'r08_rights_review',
  'r08_advertiser',
  'r08_campaign',
  'r08_campaign_scope',
  'r08_announcement',
  'r08_ad_daily',
  'r08_ad_receipt',
  'r08_receipt_budget',
  'r09_budget_period',
  'r09_reservation',
];
const memberTables = [
  'members',
  'usage',
  'posts',
  'tags',
  'photos',
  'comments',
  'likes',
  'saved',
  'follows',
  'blocks',
  'notifications',
  'notification_settings',
  'reports',
  'moderation_log',
  'r08_moderation_log',
  'r08_appeal',
  'r08_delete_review',
];
const stores = (fixture) => [
  [fixture.studio.db, studioTables],
  [fixture.membership.db, memberTables],
];
const selectSchema =
  'SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name';

async function describe(db) {
  return hash(JSON.stringify((await db.prepare(selectSchema).all()).results));
}

async function emptyAuth(fixture) {
  const [studio, member] = stores(fixture);
  const queries = [
    [studio[0], ['r08_session', 'r08_invite', 'r08_challenge']],
    [member[0], ['sessions']],
  ];
  for (const [db, tables] of queries)
    await db.batch(tables.map((table) => db.prepare('DELETE FROM ' + table)));
}

/** Called with a stopped, isolated fixture. No filesystem or remote binding discovery. */
export async function snapshot(fixture, at) {
  if (!Number.isSafeInteger(at)) throw Error('Invalid snapshot clock');
  let rowBudget = maxRows,
    byteBudget = maxBytes;
  const consume = (size) => {
    byteBudget -= size;
    if (byteBudget < 0) throw Error('Fixture snapshot byte ceiling');
  };
  const databases = [];
  for (const [db, tables] of stores(fixture)) {
    const data = {};
    for (const table of tables) {
      const rows = (
        await db
          .prepare('SELECT * FROM ' + table + ' LIMIT ?')
          .bind(rowBudget + 1)
          .all()
      ).results;
      rowBudget -= rows.length;
      if (rowBudget < 0) throw Error('Fixture snapshot row ceiling');
      consume(Buffer.byteLength(JSON.stringify(rows)));
      data[table] = rows;
    }
    databases.push({ schema: await describe(db), data });
  }
  const objects = [];
  const bucket = fixture.membership.bucket;
  const page = await bucket.list({ limit: 256 });
  if (page.truncated) throw Error('Fixture snapshot object ceiling');
  for (const { key, size } of page.objects) {
    if (!/^media\/[a-z0-9-]{36}\/(?:full|thumb)$/u.test(key))
      throw Error('Not a fixture photo key');
    consume(Math.ceil(size / 3) * 4);
    const object = await bucket.get(key);
    if (!object || size !== object.size)
      throw Error('Fixture changed while stopped');
    const content = Buffer.from(await object.arrayBuffer());
    if (content.length !== size) throw Error('Fixture changed while stopped');
    objects.push({
      key,
      sha256: hash(content),
      bytes: content.toString('base64'),
    });
  }
  const body = JSON.stringify({ version: 1, at, databases, objects });
  if (Buffer.byteLength(body) > maxBytes)
    throw Error('Fixture snapshot byte ceiling');
  return { body, sha256: hash(body) };
}

async function apply(db, tables, data, membership) {
  const queries = [
    db.prepare('PRAGMA defer_foreign_keys=ON'),
    ...[...tables].reverse().map((table) => db.prepare('DELETE FROM ' + table)),
  ];
  const likes = membership ? byPost(data.likes) : new Map();
  for (const table of tables) {
    const columns = (
      await db.prepare('PRAGMA table_info(' + table + ')').all()
    ).results.map((c) => c.name);
    for (const row of data[table]) {
      if (
        Object.keys(row).length !== columns.length ||
        !columns.every(
          (column) =>
            Object.hasOwn(row, column) &&
            (row[column] === null ||
              ['string', 'number'].includes(typeof row[column])),
        )
      )
        throw Error('Invalid fixture row');
      queries.push(
        db
          .prepare(
            'INSERT INTO ' +
              table +
              '(' +
              columns.map((c) => '"' + c + '"').join(',') +
              ') VALUES(' +
              columns.map(() => '?').join(',') +
              ')',
          )
          .bind(
            ...columns.map((column) =>
              table === 'posts' && column === 'score'
                ? row.score - (likes.get(row.id) ?? 0)
                : row[column],
            ),
          ),
      );
    }
  }
  if (membership) {
    queries.push(
      db.prepare("UPDATE members SET status='suspended' WHERE status='active'"),
    );
  } else {
    queries.push(
      ...[
        'UPDATE r02_grants SET revoked=1',
        'UPDATE r04_source SET enabled=0',
        "UPDATE r04_head SET state='rights-held',epoch=epoch+1 WHERE state='visible'",
        'DELETE FROM r04_search',
        'DELETE FROM r04_relation',
        'UPDATE r08_staff SET active=0',
        "UPDATE r08_stop SET stopped=1,revision=revision+1,reason='restore-review'",
        "UPDATE r08_approval SET outcome='failed' WHERE outcome IN ('pending','applying')",
        "UPDATE r07_outbox SET state='uncertain',owner=NULL,lease=NULL,next_attempt=NULL,reason='restore-review' WHERE state IN ('pending','sending','failed')",
      ].map((sql) => db.prepare(sql)),
    );
  }
  await db.batch(queries);
}

function byPost(likes) {
  const totals = new Map();
  for (const { post } of likes) totals.set(post, (totals.get(post) ?? 0) + 1);
  return totals;
}

/** Restore into a freshly rebuilt detached fixture. Failure discards the detached state. */
export async function restore(
  newFixture,
  body,
  expectedHash,
  { signal, journal } = {},
) {
  if (
    typeof body !== 'string' ||
    Buffer.byteLength(body) > maxBytes ||
    hash(body) !== expectedHash
  )
    throw Error('Snapshot checksum mismatch');
  const manifest = JSON.parse(body);
  if (
    manifest.version !== 1 ||
    !Number.isSafeInteger(manifest.at) ||
    manifest.databases?.length !== 2 ||
    !Array.isArray(manifest.objects) ||
    manifest.objects.length > 256
  )
    throw Error('Invalid fixture manifest');
  const privacy = verifyJournal(journal, manifest.at);
  const staged = await newFixture();
  try {
    signal?.throwIfAborted();
    const targets = stores(staged);
    for (const [index, [db, tables]] of targets.entries()) {
      const { schema, data } = manifest.databases[index];
      if (
        (await describe(db)) !== schema ||
        Object.keys(data).length !== tables.length ||
        !tables.every((table) => Array.isArray(data[table]))
      )
        throw Error('Fixture schema mismatch');
    }
    if (
      manifest.databases
        .flatMap(({ data }) => Object.values(data))
        .reduce((n, rows) => n + rows.length, 0) > maxRows
    )
      throw Error('Fixture snapshot row ceiling');
    await emptyAuth(staged);
    for (const [index, [db, tables]] of targets.entries()) {
      signal?.throwIfAborted();
      await apply(db, tables, manifest.databases[index].data, index === 1);
      if (index === 1) await applyPrivacyJournal(db, privacy);
      if ((await db.prepare('PRAGMA foreign_key_check').all()).results.length)
        throw Error('Fixture foreign key check failed');
    }
    const keys = new Set();
    for (const { key, bytes, sha256 } of manifest.objects) {
      signal?.throwIfAborted();
      if (!/^media\/[a-z0-9-]{36}\/(?:full|thumb)$/u.test(key) || keys.has(key))
        throw Error('Invalid fixture object key');
      keys.add(key);
      const content = Buffer.from(bytes, 'base64');
      if (hash(content) !== sha256 || content.toString('base64') !== bytes)
        throw Error('Fixture object checksum mismatch');
      const photo = await staged.membership.db
        .prepare('SELECT state FROM photos WHERE id=?')
        .bind(key.split('/')[1])
        .first();
      if (!photo || photo.state === 'discard') continue;
      if (
        !(await staged.membership.bucket.put(key, content, {
          httpMetadata: {
            contentType: 'image/jpeg',
            cacheControl: 'private, no-store',
          },
        }))
      )
        throw Error('Fixture object restore failed');
    }
    signal?.throwIfAborted();
    return staged;
  } catch (error) {
    await staged.close();
    throw error;
  }
}
