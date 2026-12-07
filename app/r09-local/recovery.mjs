import { createHash } from 'node:crypto';
import { meterD1 } from '../../scripts/d1-meter.mjs';
import { applyPrivacyJournal, verifyJournal } from './privacy.mjs';
import { applyProtection, openProtection } from './protection.mjs';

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
  'r08_creative',
  'r08_announcement',
  'r08_ad_daily',
  'r08_ad_receipt',
  'r08_receipt_budget',
  'r09_budget_period',
  'r09_reservation',
  'r09_receipt',
  'r09_suppressed_effect',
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
  ...(fixture.events ? [[fixture.events.db, fixture.events.tables]] : []),
];
const selectSchema =
  'SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name';
const photoKey = /^media\/[a-z0-9-]{36}\/(?:full|thumb)$/u;
const creativeKey = /^creative\/[a-z0-9-]{36}$/u;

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
  return fixture.checkpoint
    ? fixture.checkpoint((report, seal) => capture(fixture, at, report, seal))
    : capture(fixture, at);
}

async function capture(fixture, at, report = () => {}, seal) {
  if (!Number.isSafeInteger(at)) throw Error('Invalid snapshot clock');
  let rowBudget = maxRows,
    byteBudget = maxBytes;
  const consume = (size) => {
    byteBudget -= size;
    if (byteBudget < 0) throw Error('Fixture snapshot byte ceiling');
  };
  const databases = [];
  let d1Reads = 0,
    d1Writes = 0;
  for (const [source, tables] of stores(fixture)) {
    const { db, usage } = meterD1(source);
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
    databases.push({
      schema: await describe(db),
      ...(seal ? { generation: seal.generation } : {}),
      data,
    });
    d1Reads += usage.rowsRead;
    d1Writes += usage.rowsWritten;
  }
  const objects = [];
  const bucket = fixture.membership.bucket;
  const page = await bucket.list({ limit: 256 });
  if (page.truncated) throw Error('Fixture snapshot object ceiling');
  for (const { key, size } of page.objects) {
    if (!photoKey.test(key) && !creativeKey.test(key))
      throw Error('Not a fixture photo key');
    consume(Math.ceil(size / 3) * 4);
    const object = await bucket.get(key);
    if (!object || size !== object.size)
      throw Error('Fixture changed while stopped');
    const content = Buffer.from(await object.arrayBuffer());
    if (content.length !== size) throw Error('Fixture changed while stopped');
    objects.push({
      key,
      ...(seal ? { generation: seal.generation } : {}),
      sha256: hash(content),
      bytes: content.toString('base64'),
      metadata: {
        contentType: object.httpMetadata?.contentType ?? 'image/jpeg',
        cacheControl: 'private, no-store',
      },
    });
  }
  const body = JSON.stringify({
    version: 1,
    at,
    ...(seal ? { seal } : {}),
    databases,
    objects,
  });
  if (Buffer.byteLength(body) > maxBytes)
    throw Error('Fixture snapshot byte ceiling');
  report({ workerRequests: 1, d1Reads, d1Writes, r2A: 1, r2B: objects.length });
  return { body, sha256: hash(body) };
}

async function apply(db, tables, data, index) {
  const membership = index === 1;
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
  } else if (index === 0) {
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
  } else {
    queries.push(
      ...[
        "UPDATE sources SET state='paused',state_reason='restore-review' WHERE state='active'",
        'DELETE FROM source_approvals',
        "UPDATE events SET verification_status='Review Required' WHERE verification_status='Verified'",
        "UPDATE collection_jobs SET state='deferred',owner=NULL,lease_until=NULL WHERE state='fetching'",
        "UPDATE notification_deliveries SET state='uncertain',lease_until=NULL,lease_owner=NULL,next_attempt_at=NULL,retryable=0 WHERE state IN ('pending','sending','failed')",
        "UPDATE notification_callback_acks SET state='uncertain',owner=NULL,lease_until=NULL,next_attempt_at=NULL WHERE state IN ('pending','sending','failed')",
        "UPDATE notification_callbacks SET consumed_at=COALESCE(consumed_at,expires_at),result=COALESCE(result,'restore-review')",
        "UPDATE weekend_outbox SET state='uncertain',owner=NULL,lease_until=NULL,next_attempt=NULL WHERE state IN ('pending','sending','failed')",
        "UPDATE ops_jobs SET state='failed',owner=NULL,lease_until=NULL,error='restore-review' WHERE state IN ('pending','running','retry')",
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
  {
    signal,
    journal,
    protection,
    publicKey,
    minimumProtectionAt,
    coordinator,
  } = {},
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
    ![2, 3].includes(manifest.databases?.length) ||
    !Array.isArray(manifest.objects) ||
    manifest.objects.length > 256
  )
    throw Error('Invalid fixture manifest');
  if (
    manifest.seal &&
    (typeof manifest.seal.authority !== 'string' ||
      !/^[a-f0-9-]{36}$/u.test(manifest.seal.authority) ||
      !Number.isSafeInteger(manifest.seal.generation) ||
      manifest.seal.generation < 2 ||
      [...manifest.databases, ...manifest.objects].some(
        (part) => part?.generation !== manifest.seal.generation,
      ))
  )
    throw Error('Fixture snapshot generation mismatch');
  if (
    manifest.databases.length === 3 &&
    !Number.isSafeInteger(minimumProtectionAt)
  )
    throw Error('Independent protection watermark required');
  const protectionClaims =
    manifest.databases.length === 3
      ? await openProtection(
          protection,
          publicKey,
          expectedHash,
          Math.max(manifest.at, minimumProtectionAt),
        )
      : null;
  const privacy =
    protectionClaims?.privacy ?? verifyJournal(journal, manifest.at);
  if (manifest.databases.length === 3) {
    if (!coordinator?.recoveryAdmission)
      throw Error('Fixture restore admission required');
    const cost = {
      workerRequests: 1,
      d1Reads: 125_000,
      d1Writes:
        4_000 +
        16 * archiveRows(manifest) +
        2 * protectionClaims.effects.length,
      d1Bytes: Buffer.byteLength(body),
      r2A: manifest.objects.length,
      r2Bytes: manifest.objects.reduce(
        (size, object) => size + Math.ceil((object.bytes?.length ?? 0) * 0.75),
        0,
      ),
    };
    return coordinator.recoveryAdmission(cost, (report, guard) =>
      restoreDetached(
        newFixture,
        manifest,
        privacy,
        protectionClaims,
        signal,
        report,
        guard,
      ),
    );
  }
  return restoreDetached(
    newFixture,
    manifest,
    privacy,
    protectionClaims,
    signal,
  );
}

function archiveRows(manifest) {
  const tables = manifest.databases.flatMap(({ data }) => Object.values(data));
  if (tables.some((rows) => !Array.isArray(rows)))
    throw Error('Invalid fixture data');
  const size = tables.reduce((n, rows) => n + rows.length, 0);
  if (size > maxRows) throw Error('Fixture snapshot row ceiling');
  return size;
}

async function restoreDetached(
  newFixture,
  manifest,
  privacy,
  protectionClaims,
  signal,
  report = () => {},
  guard = () => {},
) {
  const staged = await newFixture();
  try {
    signal?.throwIfAborted();
    const meters = stores(staged).map(([db]) => meterD1(db, guard));
    const target = {
      studio: { db: meters[0].db },
      membership: { ...staged.membership, db: meters[1].db },
      ...(staged.events
        ? { events: { ...staged.events, db: meters[2].db } }
        : {}),
    };
    const targets = stores(target);
    if (targets.length !== manifest.databases.length)
      throw Error('Fixture schema mismatch');
    for (const [index, [db, tables]] of targets.entries()) {
      const { schema, data } = manifest.databases[index];
      if (
        (await describe(db)) !== schema ||
        Object.keys(data).length !== tables.length ||
        !tables.every((table) => Array.isArray(data[table]))
      )
        throw Error('Fixture schema mismatch');
    }
    archiveRows(manifest);
    await emptyAuth(target);
    for (const [index, [db, tables]] of targets.entries()) {
      signal?.throwIfAborted();
      await apply(db, tables, manifest.databases[index].data, index);
      if (index === 1) await applyPrivacyJournal(db, privacy);
      if ((await db.prepare('PRAGMA foreign_key_check').all()).results.length)
        throw Error('Fixture foreign key check failed');
    }
    if (protectionClaims) await applyProtection(target, protectionClaims);
    const keys = new Set();
    const expected = new Set(
      manifest.databases[1].data.photos
        .filter((photo) => photo.state === 'ready')
        .flatMap((photo) =>
          (photo.purpose === 'avatar' ? ['full'] : ['full', 'thumb']).map(
            (variant) => 'media/' + photo.id + '/' + variant,
          ),
        ),
    );
    const creatives = new Map(
      manifest.databases[0].data.r08_creative.map((asset) => [
        'creative/' + asset.id,
        asset.digest,
      ]),
    );
    for (const key of creatives.keys()) expected.add(key);
    let r2A = 0;
    let r2Bytes = 0;
    for (const { key, bytes, sha256, metadata } of manifest.objects) {
      signal?.throwIfAborted();
      if ((!photoKey.test(key) && !creativeKey.test(key)) || keys.has(key))
        throw Error('Invalid fixture object key');
      keys.add(key);
      expected.delete(key);
      const content = Buffer.from(bytes, 'base64');
      if (hash(content) !== sha256 || content.toString('base64') !== bytes)
        throw Error('Fixture object checksum mismatch');
      if (creativeKey.test(key)) {
        if (!creatives.has(key)) continue;
        if (creatives.get(key) !== sha256)
          throw Error('Fixture creative digest mismatch');
      } else {
        const photo = await target.membership.db
          .prepare('SELECT state FROM photos WHERE id=?')
          .bind(key.split('/')[1])
          .first();
        if (!photo || photo.state === 'discard') continue;
      }
      guard();
      r2A++;
      if (
        metadata &&
        (metadata.cacheControl !== 'private, no-store' ||
          !['image/jpeg', 'image/png'].includes(metadata.contentType))
      )
        throw Error('Invalid fixture object metadata');
      if (
        !(await staged.membership.bucket.put(key, content, {
          httpMetadata: {
            contentType: metadata?.contentType ?? 'image/jpeg',
            cacheControl: 'private, no-store',
          },
        }))
      )
        throw Error('Fixture object restore failed');
      r2Bytes += content.byteLength;
    }
    if (expected.size) throw Error('Fixture photo object missing');
    signal?.throwIfAborted();
    report({
      workerRequests: 1,
      d1Reads: meters.reduce((total, meter) => total + meter.usage.rowsRead, 0),
      d1Writes: meters.reduce(
        (total, meter) => total + meter.usage.rowsWritten,
        0,
      ),
      r2A,
      r2Bytes,
    });
    return staged;
  } catch (error) {
    await staged.close();
    throw error;
  }
}
