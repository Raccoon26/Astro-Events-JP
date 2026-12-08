import { createHash, randomBytes } from 'node:crypto';
import jpeg from 'jpeg-js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { sealProtection } from '../app/r09-local/protection.mjs';
import { restore, snapshot } from '../app/r09-local/recovery.mjs';
import { isolatedIntegration } from '../app/r09-local/runtime.mjs';
import { limits } from '../src/admin/policy';
import { IntegrationBudget } from '../src/integration/budget';
import { usage } from './collection-fixtures';
import { seedLocalEvent } from './r09r-event-fixture';

let fixture;
const seed = () =>
  isolatedIntegration({
    events: true,
    identity: async (request) => {
      const { idToken } = await request.json();
      const uid =
        idToken === 'synthetic-r09r-owner-login'
          ? 'r09r-owner'
          : idToken === 'synthetic-r09r-other-login'
            ? 'r09r-other'
            : null;
      return uid
        ? Response.json({
            issuer: 'https://securetoken.google.com/demo-hoshizora-r06',
            audience: 'demo-hoshizora-r06',
            uid,
            email: uid + '@example.invalid',
            verified: true,
            authenticatedAt: Date.now() - 10,
          })
        : new Response(null, { status: 401 });
    },
  });
beforeAll(async () => {
  fixture = await seed();
}, 25_000);
afterAll(async () => fixture?.close());

const date = '2026-12-06T12:00:00.000Z';
it('preserves event headroom and an independent protection reserve at the account boundary', async () => {
  const { db, clock } = fixture.studio;
  const baseline = Object.fromEntries(
    Object.keys(limits).map((key) => [key, 0]),
  );
  let accountReads = 3_200_000 - 784_800;
  let stamp = clock();
  const budget = new IntegrationBudget(
    db,
    () => ({
      source: 'synthetic',
      checkedAt: stamp,
      account: { ...baseline, d1Reads: accountReads },
      reserved: baseline,
    }),
    clock,
  );
  const cost = { d1Reads: 1 };
  expect(await budget.reserve('headroom-member', 'member', cost)).toEqual({
    state: 'limited',
    metric: 'd1Reads',
  });
  expect(await budget.reserve('headroom-event', 'events', cost)).toEqual({
    state: 'reserved',
  });
  accountReads = 3_600_000 - 784_800;
  expect(await budget.reserve('headroom-next-event', 'events', cost)).toEqual({
    state: 'limited',
    metric: 'd1Reads',
  });
  expect(
    await budget.reserve('headroom-protection', 'protection', cost),
  ).toEqual({ state: 'reserved' });
  stamp -= 900_000;
  expect(await budget.reserve('headroom-stale', 'protection', cost)).toEqual({
    state: 'unavailable',
  });
});
it('charges a public read against the already planned portion of the catalog', async () => {
  const cost = { workerRequests: 1, d1Reads: 600, d1Writes: 3 };
  expect(
    await fixture.budget.reserve('planned-catalog', 'science', cost, true),
  ).toEqual({ state: 'reserved' });
  expect(
    await fixture.budget.reserve('planned-catalog', 'science', cost, true),
  ).toEqual({ state: 'duplicate' });
  expect(
    await fixture.budget.reserve('planned-catalog', 'science', cost),
  ).toEqual({ state: 'conflict' });
  expect(
    await fixture.studio.db
      .prepare('SELECT SUM(catalog_reads) AS reads FROM r09_budget_period')
      .first('reads'),
  ).toBe(1);
});
it('freezes ordinary reservations when measured work exceeds its bound and retains receipts', async () => {
  expect(
    await fixture.budget.reserve('receipt-case', 'delivery', { d1Reads: 10 }),
  ).toMatchObject({ state: 'reserved' });
  expect(
    await fixture.budget.settle('receipt-case', 'completed', { d1Reads: 20 }),
  ).toBe('overrun');
  expect(
    await fixture.budget.settle('receipt-case', 'completed', { d1Reads: 20 }),
  ).toBe('duplicate');
  expect(
    await fixture.budget.settle('receipt-case', 'failed', { d1Reads: 2 }),
  ).toBe('conflict');
  expect(
    await fixture.budget.reserve('next-case', 'admin', { d1Reads: 1 }),
  ).toEqual({ state: 'limited', metric: 'account-overrun' });
  expect(
    await fixture.budget.reserve('safety-case', 'protection', { d1Reads: 1 }),
  ).toMatchObject({ state: 'reserved' });
  // Test-owned cleanup after verifying the halt. The runtime has no reset operation.
  await fixture.studio.db
    .prepare("DELETE FROM r09_receipt WHERE id='receipt-case'")
    .run();
});

it('writes one atomic receipt for concurrent identical results and keeps reservations charged', async () => {
  const { budget, studio } = fixture;
  expect(await budget.settle('no-such-reservation', 'uncertain')).toBe(
    'missing',
  );
  const cost = { d1Reads: 10, d1Writes: 2 };
  expect(await budget.reserve('one-receipt', 'member', cost)).toEqual({
    state: 'reserved',
  });
  const attempts = await Promise.all([
    budget.settle('one-receipt', 'completed', { d1Reads: 5 }),
    budget.settle('one-receipt', 'completed', { d1Reads: 5 }),
  ]);
  expect(attempts.sort()).toEqual(['completed', 'duplicate']);
  expect(await budget.settle('one-receipt', 'uncertain')).toBe('conflict');
  expect(await budget.reserve('one-receipt', 'member', cost)).toEqual({
    state: 'duplicate',
  });
  const stored = await studio.db
    .prepare(
      "SELECT amounts,actual FROM r09_reservation JOIN r09_receipt USING(id) WHERE id='one-receipt'",
    )
    .first();
  expect(JSON.parse(stored.amounts)).toMatchObject(cost);
  expect(JSON.parse(stored.actual)).toEqual({ d1Reads: 5 });
});

it('returns detached member response bytes after the workerd operation has settled', async () => {
  const response = await fixture.memberFetch(
    'http://localhost/v1/session/firebase',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken: 'synthetic-r09r-owner-login' }),
    },
  );
  expect(response.status).toBe(201);
  expect(response.headers.has('x-astro-isolated-usage')).toBe(false);
  // The time and a separate invocation allow the source reply to be released.
  await new Promise((resolve) => setImmediate(resolve));
  expect((await fixture.memberFetch('http://localhost/v1/ready')).status).toBe(
    200,
  );
  expect(await response.json()).toMatchObject({
    id: expect.any(String),
    access: expect.any(String),
  });
});

it('drains coordinated event writes before sealing one event, studio, member and R2 generation', async () => {
  const member = fixture.membership.db;
  const removed = '250caeff-8390-4d13-af7e-e577dc413291';
  const retained = '56e58bc1-6162-446f-a017-1c6ba87c9e43';
  const photo = jpeg.encode(
    { data: Buffer.alloc(8 * 8 * 4, 0x85), width: 8, height: 8 },
    85,
  ).data;
  await member.batch([
    member.prepare(`INSERT INTO members(id,provider_uid,email,name,name_search) VALUES
      ('r09r-blocker','fixture-blocker','blocker@example.invalid','Synthetic','synthetic'),
      ('r09r-target','fixture-target','target@example.invalid','Target','target')`),
    member.prepare(`INSERT INTO posts(id,member,kind,board,title,body,search,shooting,requested_key,request_hash,created,state)
      VALUES (79,'r09r-target','board','observation','Synthetic','Test','test','{}','fixture-r09r-recovery','fixture',1,'visible')`),
    ...[removed, retained].map((id) =>
      member
        .prepare(
          "INSERT INTO photos(id,member,purpose,digest,bytes,width,height,created,lease_until,state) VALUES (?,'r09r-target','avatar',?,?,8,8,1,1,'ready')",
        )
        .bind(id, id, photo.byteLength),
    ),
    member
      .prepare("UPDATE members SET avatar=? WHERE id='r09r-target'")
      .bind(removed),
  ]);
  for (const id of [removed, retained])
    await fixture.membership.bucket.put('media/' + id + '/full', photo, {
      httpMetadata: {
        contentType: 'image/jpeg',
        cacheControl: 'private, no-store',
      },
    });
  let proceed, begin;
  const started = new Promise((resolve) => {
    begin = resolve;
  });
  const pending = fixture.runEvents('event.snapshot-r09r', async (db) => {
    await db
      .prepare(`INSERT INTO sources(source_id,name,official_url,allowed_hosts_json,category,format,state,next_crawl_at)
      VALUES('r09r','Synthetic','https://example.invalid/events','["example.invalid"]','astronomy','html','active',?)`)
      .bind(date)
      .run();
    await new Promise((resolve) => {
      proceed = resolve;
      begin();
    });
    await db
      .prepare(`INSERT INTO events(stable_event_id,source_id,title,category,official_url,status,verification_status,first_seen_at,start_datetime)
      VALUES('fixture-r09r','r09r','Synth','astronomy','https://example.invalid/events/1','scheduled','Verified',?,'2027-01-01T00:00:00Z')`)
      .bind(date)
      .run();
    await db
      .prepare(`INSERT INTO notification_deliveries(delivery_id,idempotency_key,event_id,channel,revision,message_part,state,expires_at)
      VALUES('r09r-flight','r09r-flight','fixture-r09r','telegram',1,'post','sending','2027-01-01T00:00:00Z')`)
      .run();
    return 'event-complete';
  });
  await started;
  const at = fixture.studio.clock();
  const sealing = snapshot(fixture, at);
  try {
    expect((await fixture.eventRead()).status).toBe(503);
  } finally {
    proceed();
  }
  expect(await pending).toMatchObject({ state: 'completed' });
  const archive = await sealing;
  const manifest = JSON.parse(archive.body);
  expect(manifest.databases).toHaveLength(3);
  expect(manifest.databases[2].data.events[0].stable_event_id).toBe(
    'fixture-r09r',
  );
  const keys = await crypto.subtle.generateKey('Ed25519', false, [
    'sign',
    'verify',
  ]);
  await member.batch([
    member.prepare(
      "INSERT INTO blocks(member,target) VALUES('r09r-blocker','r09r-target')",
    ),
    member.prepare("UPDATE posts SET state='hidden' WHERE id=79"),
    member.prepare('DELETE FROM photos WHERE id=?').bind(removed),
  ]);
  await fixture.membership.bucket.delete('media/' + removed + '/full');
  const protection = await sealProtection(
    fixture,
    archive.sha256,
    at + 100,
    keys.privateKey,
  );
  await expect(restore(seed, archive.body, archive.sha256)).rejects.toThrow(
    'protection watermark',
  );
  await expect(
    restore(seed, archive.body, archive.sha256, {
      protection,
      publicKey: keys.publicKey,
      minimumProtectionAt: at + 101,
    }),
  ).rejects.toThrow('watermark or archive');
  await expect(
    restore(seed, archive.body, archive.sha256, {
      protection: { ...protection, body: protection.body + ' ' },
      publicKey: keys.publicKey,
      minimumProtectionAt: at + 100,
    }),
  ).rejects.toThrow('signature mismatch');
  const recovered = await restore(seed, archive.body, archive.sha256, {
    protection,
    publicKey: keys.publicKey,
    minimumProtectionAt: at + 100,
    coordinator: fixture,
  });
  try {
    expect(
      await recovered.events.db
        .prepare("SELECT state FROM sources WHERE source_id='r09r'")
        .first('state'),
    ).toBe('paused');
    expect(
      await recovered.events.db
        .prepare(
          "SELECT state FROM notification_deliveries WHERE delivery_id='r09r-flight'",
        )
        .first('state'),
    ).toBe('uncertain');
    expect(await (await recovered.eventRead()).json()).toEqual({ items: [] });
    expect(
      await recovered.membership.db
        .prepare("SELECT target FROM blocks WHERE member='r09r-blocker'")
        .first('target'),
    ).toBe('r09r-target');
    expect(
      await recovered.membership.db
        .prepare('SELECT state FROM posts WHERE id=79')
        .first('state'),
    ).toBe('hidden');
    expect(
      await recovered.membership.db
        .prepare("SELECT avatar,auth_floor FROM members WHERE id='r09r-target'")
        .first(),
    ).toEqual({ avatar: null, auth_floor: at + 100 });
    expect(
      await recovered.membership.db
        .prepare('SELECT state FROM photos WHERE id=?')
        .bind(removed)
        .first('state'),
    ).toBe('discard');
    expect(
      await recovered.membership.bucket.get('media/' + removed + '/full'),
    ).toBe(null);
    expect(
      (await recovered.membership.bucket.get('media/' + retained + '/full'))
        ?.httpMetadata,
    ).toMatchObject({
      contentType: 'image/jpeg',
      cacheControl: 'private, no-store',
    });
    expect(
      await fixture.events.db
        .prepare("SELECT state FROM sources WHERE source_id='r09r'")
        .first('state'),
    ).toBe('active');
  } finally {
    await recovered.close();
    await fixture.membership.bucket.delete('media/' + retained + '/full');
  }
}, 30_000);

it('connects approved synthetic event collection to the current verification gate in the native event database', async () => {
  const work = await fixture.runEvents('event.native-r09r', (db) =>
    seedLocalEvent(db, fixture.studio.clock),
  );
  expect(work).toMatchObject({
    state: 'completed',
    value: { event: expect.any(String) },
  });
  expect(await (await fixture.eventRead()).json()).toMatchObject({
    items: [{ id: work.value.event, title: '合成観望会' }],
  });
  await fixture.studio.db
    .prepare("UPDATE r08_stop SET stopped=1 WHERE lane='science-collection'")
    .run();
  try {
    let cursor = 0,
      complete = false;
    for (let step = 0; step < 4 && !complete; step++) {
      const enqueued = await fixture.prepareEventDelivery(
        'event.prepare-r09r.' + cursor,
        work.value.event,
        usage,
        cursor,
      );
      expect(enqueued.state).toBe('completed');
      ({ nextCursor: cursor, complete } = enqueued.value);
    }
    expect(complete).toBe(true);
    const rows = (
      await fixture.events.db
        .prepare(
          'SELECT delivery_id,channel,message_part FROM notification_deliveries WHERE event_id=?',
        )
        .bind(work.value.event)
        .all()
    ).results;
    const copy = rows.find(
      (row) => row.channel === 'telegram' && row.message_part === 'post',
    );
    const issue = rows.find((row) => row.channel === 'github-issue');
    expect(copy).toBeTruthy();
    expect(issue).toBeTruthy();
    expect(
      await fixture.dispatchEvent('event.copy-r09r', copy.delivery_id, usage),
    ).toMatchObject({ state: 'completed', value: { state: 'sent' } });
    expect(
      await fixture.dispatchEvent('event.copy-r09r', copy.delivery_id, usage),
    ).toEqual({ state: 'duplicate' });
    expect(
      await fixture.dispatchEvent('event.issue-r09r', issue.delivery_id, usage),
    ).toMatchObject({ state: 'completed', value: { state: 'sent' } });
    expect(
      await fixture.reconcileEventIssue(
        'event.issue-reconcile-r09r',
        issue.delivery_id,
        usage,
      ),
    ).toMatchObject({ state: 'completed', value: { state: 'sent' } });
    expect(fixture.studio.simulator.issues.size).toBe(1);
  } finally {
    await fixture.studio.db
      .prepare("UPDATE r08_stop SET stopped=0 WHERE lane='science-collection'")
      .run();
  }
  await fixture.runEvents('event.revoke-r09r', async (db) => {
    await db
      .prepare("UPDATE sources SET state='paused' WHERE source_id=?")
      .bind(work.value.source)
      .run();
  });
  expect(await (await fixture.eventRead()).json()).toEqual({ items: [] });
}, 15_000);

it('accepts appeals only from the affected member and charges the protection lane', async () => {
  const open = async (subject) => {
    const res = await fixture.memberFetch(
      'http://localhost/v1/session/firebase',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          idToken: 'synthetic-r09r-' + subject + '-login',
        }),
      },
    );
    expect(res.status).toBe(201);
    const value = await res.json();
    const headers = {
      authorization: 'Bearer ' + value.access,
      'content-type': 'application/json',
    };
    expect(
      (
        await fixture.memberFetch('http://localhost/v1/me/terms', {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            version: 'r06-isolated-v1',
            terms: true,
            privacy: true,
          }),
        })
      ).status,
    ).toBe(200);
    return headers;
  };
  const owner = await open('owner');
  const other = await open('other');
  const db = fixture.membership.db;
  await db.batch([
    db.prepare(`INSERT INTO posts(id,member,kind,board,title,body,search,shooting,requested_key,request_hash,created,state)
      SELECT 99,id,'board','observation','Synthetic','Hidden','hidden','{}','r09r-appeal-fixture','fixture',1,'hidden'
      FROM members WHERE provider_uid='r09r-owner'`),
    db.prepare(`INSERT INTO reports(id,member,kind,target,reason,description,state,created)
      SELECT 101,id,'post','99','privacy','protected reporter note','resolved',2
      FROM members WHERE provider_uid='r09r-other'`),
    db.prepare(
      "INSERT INTO r08_moderation_log(report,target,actor,action,reason,at) VALUES (101,'99','staff','hide','fixture review',3)",
    ),
  ]);
  const get = (headers) =>
    fixture.memberFetch('http://localhost/v1/me/appeals?report=101', {
      headers,
    });
  const post = (headers) =>
    fixture.memberFetch('http://localhost/v1/me/appeals', {
      method: 'POST',
      headers,
      body: JSON.stringify({ report: 101, body: 'Reviewed reply' }),
    });
  expect((await get(other)).status).toBe(404);
  expect((await post(other)).status).toBe(404);
  expect((await post(owner)).status).toBe(201);
  expect(await (await get(owner)).json()).toEqual({
    report: 101,
    kind: 'post',
    target: '99',
    appeal: 'open',
  });
  expect((await post(owner)).status).toBe(404);
  expect(
    await fixture.studio.db
      .prepare(
        "SELECT COUNT(*) AS n FROM r09_reservation r JOIN r09_receipt s ON s.id=r.id WHERE r.lane='protection' AND r.id LIKE 'protection.%' AND s.outcome='completed'",
      )
      .first('n'),
  ).toBe(1);
}, 20_000);

it('quarantines only valid JPEGs from recently authenticated staff without publishing the campaign', async () => {
  const { db } = fixture.studio;
  const now = Date.now();
  const session = randomBytes(32).toString('hex');
  await db.batch([
    db.prepare(
      "INSERT INTO r08_staff VALUES('fixture-promotion','Promotions','promotion','fixture-credential','fixture-public',0,1)",
    ),
    db
      .prepare("INSERT INTO r08_session VALUES(?,'fixture-promotion',?,?)")
      .bind(
        createHash('sha256').update(session).digest('hex'),
        now,
        now + 60_000,
      ),
    db
      .prepare(`INSERT INTO r08_campaign
      (id,slot,kind,title,body,starts,ends,priority,pinned,state,revision,changed)
      VALUES ('fixture-creative','top','house','Test','Test',1,2,0,0,'draft',1,?)`)
      .bind(now),
  ]);
  const body = jpeg.encode(
    { data: Buffer.alloc(32 * 24 * 4, 64), width: 32, height: 24 },
    85,
  ).data;
  const post = (data, authenticated) =>
    fixture.fetch(
      new Request(
        fixture.origin + '/v1/admin/ads/creative?campaign=fixture-creative',
        {
          method: 'POST',
          body: data,
          headers: {
            origin: fixture.origin,
            'content-type': 'image/jpeg',
            ...(authenticated ? { cookie: 'astro_r08_staff=' + session } : {}),
          },
        },
      ),
    );
  expect((await post(body, false)).status).toBe(401);
  expect((await post(Uint8Array.of(0xff, 0xd8, 0xff, 0xd9), true)).status).toBe(
    422,
  );
  const saved = await post(body, true);
  expect(saved.status).toBe(201);
  const creative = await saved.json();
  expect(creative).toEqual({ id: expect.any(String), state: 'quarantine' });
  expect(await (await post(body, true)).json()).toEqual(creative);
  const status = (authenticated) =>
    fixture.fetch(
      new Request(
        fixture.origin + '/v1/admin/ads/creative?campaign=fixture-creative',
        authenticated
          ? { headers: { cookie: 'astro_r08_staff=' + session } }
          : undefined,
      ),
    );
  expect((await status(false)).status).toBe(401);
  const quarantined = await (await status(true)).json();
  expect(quarantined.items).toHaveLength(1);
  expect(Object.keys(quarantined.items[0]).sort()).toEqual([
    'bytes',
    'created',
    'height',
    'id',
    'state',
    'width',
  ]);
  expect(quarantined.items[0].state).toBe('quarantine');
  expect(
    (await fixture.membership.bucket.list({ prefix: 'creative/' })).objects,
  ).toHaveLength(1);
  expect(
    await db
      .prepare(
        "SELECT state,image FROM r08_campaign WHERE id='fixture-creative'",
      )
      .first(),
  ).toEqual({ state: 'draft', image: null });
  expect(
    await db
      .prepare(
        "SELECT COUNT(*) AS n FROM r08_audit WHERE event='creative-quarantined'",
      )
      .first('n'),
  ).toBe(1);
}, 15_000);

it('retains a queued ad receipt on budget denial and settles the eventual flush once', async () => {
  const baseline = Object.fromEntries(
    Object.keys(limits).map((key) => [key, 0]),
  );
  const now = Date.parse(date);
  let accountReads = 0;
  const isolated = await isolatedIntegration({
    fixtureAds: true,
    clock: () => now,
    usage: () => ({
      source: 'synthetic',
      checkedAt: now,
      account: { ...baseline, d1Reads: accountReads },
      reserved: baseline,
    }),
  });
  const { db } = isolated.studio;
  try {
    await db
      .prepare(
        "INSERT INTO r08_campaign(id,slot,kind,title,body,starts,ends,priority,pinned,state,revision,changed) VALUES ('r09r-flush','top','house','Fixture','Fixture',?,?,0,0,'scheduled',1,?)",
      )
      .bind(now - 1, now + 60_000, now)
      .run();
    const response = await isolated.fetch(
      new Request(isolated.origin + '/v1/placements?surface=home'),
    );
    const body = await response.json();
    expect(response.status, JSON.stringify(body)).toBe(200);
    const { ads } = body;
    expect(ads).toHaveLength(1);
    const tracked = await isolated.fetch(
      new Request(isolated.origin + '/v1/placements/events', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: isolated.origin,
        },
        body: JSON.stringify({ kind: 'impression', receipt: ads[0].receipt }),
      }),
    );
    expect(tracked.status).toBe(202);
    const impression = () =>
      db
        .prepare(
          "SELECT impressions FROM r08_ad_daily WHERE campaign='r09r-flush'",
        )
        .first('impressions');
    accountReads = 3_200_000 - 784_800;
    expect(await isolated.placements.flush()).toEqual({
      state: 'limited',
      metric: 'd1Reads',
    });
    expect(await impression()).toBe(null);
    accountReads = 0;
    expect(await isolated.placements.flush()).toMatchObject({
      state: 'completed',
    });
    expect(await impression()).toBe(1);
    expect(
      await db
        .prepare(
          "SELECT json_extract(r.actual,'$.d1Writes') AS writes FROM r09_receipt r JOIN r09_reservation p ON p.id=r.id WHERE p.lane='ads' AND r.outcome='completed' AND json_extract(p.amounts,'$.d1Writes')=400",
        )
        .first('writes'),
    ).toBeGreaterThan(0);
    expect(await isolated.placements.flush()).toEqual({ state: 'idle' });
    expect(await impression()).toBe(1);
  } finally {
    await isolated.close();
  }
}, 15_000);
