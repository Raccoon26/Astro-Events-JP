import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { preflight } from '../../scripts/path-policy.mjs';
import {
  jpegVerifier,
  runtime as membershipFixture,
} from '../r06-local/runtime.mjs';
import { isolatedStudio } from '../r07-local/miniflare.mjs';

let bundle;

export async function isolatedAdmin({
  port = 8790,
  fixtureAds = false,
  all = true,
  clock = Date.now,
  usage,
  sources,
  identity = () => new Response(null, { status: 404 }),
  admitMemberOperation,
  bindDatabase = (db) => db,
  bindImageBucket = (bucket) => bucket,
  allowAppeals = false,
  allowCreative = false,
  accountMeter = false,
  memberDecoder,
  meterEffectGate,
  globalEmergency,
  finance,
} = {}) {
  preflight();
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
    throw Error('Invalid isolated admin port');
  bundle ??= build({
    entryPoints: ['app/r08-local/runtime.ts'],
    format: 'esm',
    platform: 'node',
    bundle: true,
    write: false,
  }).then(
    ({ outputFiles }) =>
      import(
        'data:text/javascript;base64,' +
          Buffer.from(outputFiles[0].text).toString('base64')
      ),
  );
  const { consoleFixture, moderationSchema, limits } = await bundle;
  const studio = await isolatedStudio(all, bindDatabase);
  let membership;
  try {
    let admin;
    membership = await membershipFixture({
      identity,
      decoder: memberDecoder,
      meterEffectGate,
      allowAppeals,
      accountMeter,
      operationGate: async (request) => {
        const lane = new URL(request.url).pathname.slice(1);
        if (
          !['signup', 'photo-upload', 'community-write'].includes(lane) ||
          !admin
        )
          return new Response(null, { status: 403 });
        if (
          (await admin.stopped(lane)) ||
          (admitMemberOperation && !(await admitMemberOperation(lane)))
        )
          return new Response(null, { status: 503 });
        return new Response(null, { status: 204 });
      },
    });
    await membership.db.batch(
      moderationSchema.map((query) => membership.db.prepare(query)),
    );
    const origin = 'http://localhost:' + port;
    const bootstrap = randomBytes(32).toString('hex');
    const zero = Object.fromEntries(Object.keys(limits).map((key) => [key, 0]));
    const observation =
      usage ??
      (() => ({
        source: 'synthetic',
        checkedAt: clock(),
        account: zero,
        reserved: { ...zero, d1Reads: 784_800, d1Writes: 63_280 },
      }));
    admin = await consoleFixture({
      db: bindDatabase(studio.db),
      membership: bindDatabase(membership.db),
      catalog: studio.catalog,
      studio: studio.studio,
      delivery: studio.delivery,
      simulator: studio.simulator,
      auth: {
        origin,
        rpId: 'localhost',
        bootstrapDigest: createHash('sha256').update(bootstrap).digest('hex'),
      },
      clock,
      fixtureAds,
      usage: observation,
      globalEmergency,
      finance,
      ...(allowCreative
        ? {
            creative: {
              bucket: bindImageBucket(membership.bucket),
              decode: jpegVerifier(),
            },
          }
        : {}),
      sources:
        sources ??
        ['sources', 'vtubers'].flatMap((name) =>
          JSON.parse(
            readFileSync(
              new URL('../../data/' + name + '.json', import.meta.url),
              'utf8',
            ),
          ),
        ),
      eventOverview: JSON.parse(
        readFileSync(
          new URL('../hoshizora_hiroba/assets/catalog.json', import.meta.url),
          'utf8',
        ),
      ).events,
    });
    return {
      ...admin,
      origin,
      bootstrap,
      studio,
      membership,
      async close() {
        await Promise.all([
          studio.runtime.dispose(),
          membership.emulator.dispose(),
        ]);
      },
    };
  } catch (error) {
    await Promise.allSettled([
      studio.runtime.dispose(),
      membership?.emulator.dispose(),
    ]);
    throw error;
  }
}

export async function seedAdmin(instance) {
  const db = instance.studio.db,
    members = instance.membership.db;
  const now = Date.now(),
    start = now - 600_000,
    end = now + 86_400_000;
  const demoId = randomUUID();
  await db.batch([
    db
      .prepare(`INSERT INTO r08_advertiser VALUES (?,?,?)`)
      .bind(demoId, '合成・星空観測会', now),
    db
      .prepare(`INSERT INTO r08_announcement VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(
        randomUUID(),
        'maintenance',
        'メンテナンスのお知らせ',
        '合成プレビュー用のお知らせです。通常どおり閲覧できます。',
        start,
        end,
        50,
        1,
        'scheduled',
        0,
        now,
      ),
    db
      .prepare(`INSERT INTO r08_campaign
      (id,advertiser,slot,kind,title,body,destination,starts,ends,priority,pinned,state,revision,changed)
      VALUES (?,NULL,'top','house',?,?,NULL,?,?,10,0,'scheduled',0,?)`)
      .bind(
        randomUUID(),
        '自社アプリの紹介プレビュー',
        '合成の表示例です。ストアへの誘導はありません。',
        start,
        end,
        now,
      ),
    db
      .prepare(`INSERT INTO r08_campaign
      (id,advertiser,slot,kind,title,body,destination,starts,ends,priority,pinned,state,revision,changed)
      VALUES (?,?,'bottom','banner',?,?,?,?,?,10,0,'scheduled',0,?)`)
      .bind(
        randomUUID(),
        demoId,
        '星空観測会（合成広告）',
        'バナーの表示サイズを確認できます。',
        'https://example.invalid/r08',
        start,
        end,
        now,
      ),
  ]);
  const member = randomUUID();
  await members.batch([
    members
      .prepare(
        'INSERT INTO members(id,provider_uid,email,name,name_search) VALUES (?,?,?,?,?)',
      )
      .bind(
        member,
        'r08-fixture-subject',
        'moderation@example.invalid',
        '合成メンバー',
        '合成メンバー',
      ),
    members
      .prepare(`INSERT INTO posts(member,kind,board,title,body,search,shooting,requested_key,request_hash,created)
      VALUES (?,'board','observation','試験用の投稿','モデレーション確認用の合成データです。','試験','{}','r08-preview','synthetic',?)`)
      .bind(member, now),
    members
      .prepare(`INSERT INTO reports(member,kind,target,reason,description,created)
      SELECT ?,'post',CAST(id AS TEXT),'spam','合成の通報',? FROM posts WHERE member=?`)
      .bind(member, now, member),
  ]);
  await instance.studio.studio.prepare('r07-news', 'x');
  await instance.studio.studio.prepare('r07-celestial-object', 'x', true);
}
