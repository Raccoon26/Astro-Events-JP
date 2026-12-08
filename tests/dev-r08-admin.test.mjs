import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { grant } from '../app/r07-local/fixtures';
import { isolatedAdmin, seedAdmin } from '../app/r08-local/runtime.mjs';

let fixture;
let now = Date.now();
let observation;
const accounts = new Map();
const digest = (value) => createHash('sha256').update(value).digest('hex');
const nonce = () => randomBytes(32).toString('hex');

async function addStaff(role) {
  const { db } = fixture.studio;
  const id = randomUUID(),
    key = nonce();
  await db.batch([
    db
      .prepare('INSERT INTO r08_staff VALUES (?,?,?,?,?,0,1)')
      .bind(id, '合成担当者', role, nonce(), 'fixture'),
    db
      .prepare('INSERT INTO r08_session VALUES (?,?,?,?)')
      .bind(digest(key), id, now, now + 900_000),
  ]);
  const actor = { id, cookie: 'astro_r08_staff=' + key };
  accounts.set(role, actor);
  return actor;
}

async function call(
  path,
  { role, actor = accounts.get(role), body, origin, headers } = {},
) {
  return fixture.fetch(
    new Request(fixture.origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(actor ? { cookie: actor.cookie } : {}),
        ...(body === undefined
          ? {}
          : {
              'content-type': 'application/json',
              origin: origin ?? fixture.origin,
            }),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}
const admin = (path, options) => call('/v1/admin/' + path, options);
const publicSlots = async (query = 'surface=home') =>
  call('/v1/placements?' + query).then((response) => response.json());
const save = (path, body, role = 'system') => admin(path, { role, body });
let ready = false;

describe('R08 isolated console and placement contracts', () => {
  beforeAll(async () => {
    const zero = {
      workerRequests: 0,
      workerCpuMs: 0,
      d1Reads: 0,
      d1Writes: 0,
      d1Bytes: 0,
      r2Bytes: 0,
      r2A: 0,
      r2B: 0,
    };
    observation = {
      source: 'synthetic',
      checkedAt: now,
      account: zero,
      reserved: zero,
    };
    fixture = await isolatedAdmin({
      fixtureAds: true,
      clock: () => now,
      usage: () => observation,
      sources: [],
      all: false,
      finance: {
        provenance: 'synthetic',
        plan: 'free',
        forecastAdYen: 9000,
        billedCostYen: 100,
        paidAdYen: 0,
      },
    });
    for (const role of [
      'system',
      'source',
      'editor',
      'science',
      'rights',
      'community',
      'promotion',
    ])
      await addStaff(role);
    for (const kind of ['celestial-object', 'news', 'official-photo']) {
      await fixture.studio.seedOne(
        fixture.studio.catalog,
        fixture.studio.sample(kind),
      );
    }
    await seedAdmin(fixture);
    ready = true;
  }, 180_000);

  afterAll(async () => {
    if (fixture) await fixture.close();
  }, 30_000);

  it('isolates admin API and privileges from member tokens and other staff', async () => {
    expect(ready).toBe(true);
    expect((await admin('dashboard')).status).toBe(401);
    expect(
      (
        await admin('dashboard', {
          headers: { authorization: 'Bearer ' + nonce() },
        })
      ).status,
    ).toBe(404);
    expect((await admin('community', { role: 'system' })).status).toBe(403);
    expect((await admin('audit', { role: 'community' })).status).toBe(403);
    expect((await admin('staff', { role: 'promotion' })).status).toBe(403);
    expect((await admin('dashboard', { role: 'system' })).status).toBe(200);
  });

  it('labels synthetic finance and calculates coverage only from a payout and bill', async () => {
    expect((await admin('budget')).status).toBe(401);
    expect((await admin('budget', { role: 'community' })).status).toBe(403);
    const response = await admin('budget', { role: 'system' });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.finance).toMatchObject({
      provenance: 'synthetic',
      plan: 'free',
      forecastAdYen: 9000,
      billedCostYen: 100,
      finalizedAdYen: null,
      paidAdYen: 0,
      cashNetYen: -100,
      coveragePercent: 0,
      planChangeRequiresApproval: true,
    });
  });

  it('checks the exact request origin for mutations and rejects stale sessions', async () => {
    const body = {
      action: 'stop',
      lane: 'ads',
      reason: '確認試験',
      recovery: '確認後に再開する',
    };
    expect(
      (
        await admin('emergency', {
          role: 'system',
          body,
          origin: 'http://localhost:8791',
        })
      ).status,
    ).toBe(403);
    const db = fixture.studio.db;
    const system = accounts.get('system');
    await db
      .prepare('UPDATE r08_session SET authenticated=? WHERE actor=?')
      .bind(now - 300001, system.id)
      .run();
    expect((await admin('emergency', { role: 'system', body })).status).toBe(
      403,
    );
    await db
      .prepare('UPDATE r08_session SET authenticated=? WHERE actor=?')
      .bind(now, system.id)
      .run();
    const user = await addStaff('promotion');
    await db
      .prepare('UPDATE r08_session SET expires=? WHERE actor=?')
      .bind(now, user.id)
      .run();
    expect((await admin('ads', { actor: user })).status).toBe(401);
    await addStaff('promotion');
  });

  it('starts isolated passkey challenges and consumes unsuccessful challenges only once', async () => {
    const start = await admin('auth/login-start', { body: {} });
    expect(start.status).toBe(200);
    const { id, options } = await start.json();
    expect(options.rpId).toBe('localhost');
    expect(options.userVerification).toBe('required');
    expect(
      (
        await admin('auth/login-finish', {
          body: { id, response: { id: 'faux' } },
        })
      ).status,
    ).toBe(401);
    const replay = await admin('auth/login-finish', {
      body: { id, response: { id: 'faux' } },
    });
    expect(await replay.json()).toEqual({
      error: { code: 'challenge_expired' },
    });
  });

  it('allows source review without enabling a collection job and retires a permission', async () => {
    const body = {
      action: 'approve',
      id: 'nasa',
      version: 'r08-fixture-review',
      validUntil: new Date(now + 86400000).toISOString(),
      evidence: 'https://example.invalid/r08',
      reason: '合成の出典審査',
    };
    expect((await save('sources', body, 'editor')).status).toBe(403);
    const approved = await save('sources', body, 'source');
    expect(await approved.json()).toEqual({
      approved: true,
      collection: 'disabled',
    });
    expect(
      (await save('sources', { ...body, action: 'revoke' }, 'source')).status,
    ).toBe(200);
    expect((await save('sources', body, 'source')).status).toBe(409);
  });

  it('protects report detail, applies hide and restore through the existing visibility state', async () => {
    const report = (
      await (await admin('moderation', { role: 'community' })).json()
    ).items[0];
    expect(
      (await admin('moderation?id=' + report.id, { role: 'editor' })).status,
    ).toBe(403);
    const data = await (
      await admin('moderation?id=' + report.id, { role: 'community' })
    ).json();
    expect(data.report).not.toHaveProperty('member');
    const body = {
      report: report.id,
      revision: data.target.revision,
      reason: '合成試験の非表示',
    };
    expect(
      (await save('moderation', { ...body, action: 'hide' }, 'community'))
        .status,
    ).toBe(200);
    expect(
      (await save('moderation', { ...body, action: 'restore' }, 'community'))
        .status,
    ).toBe(409);
    expect(
      (
        await save(
          'moderation',
          { ...body, action: 'restore', revision: body.revision + 1 },
          'community',
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await save(
          'moderation',
          { ...body, action: 'intake-appeal', body: '合成の異議申し立て' },
          'community',
        )
      ).status,
    ).toBe(200);
  });

  it('shows up to two contextual ads and one independent notice', async () => {
    const before = await publicSlots();
    expect(before.notice.kind).toBe('maintenance');
    expect(before.ads.map((item) => item.kind)).toEqual(['house', 'banner']);
    const { advertisers } = await (
      await admin('ads', { role: 'promotion' })
    ).json();
    const body = {
      title: '直接広告の合成例',
      body: '試験の広告',
      slot: 'top',
      kind: 'direct',
      advertiser: advertisers[0].id,
      destination: 'https://example.invalid/r08',
      starts: now - 1000,
      ends: now + 6000,
      priority: 50,
      pinned: true,
      state: 'scheduled',
      scope: ['category:event', 'prefecture:13', 'region:kanto'],
    };
    expect(
      (await save('ads', { ...body, slot: 'bottom' }, 'promotion')).status,
    ).toBe(400);
    const saved = await save('ads', body, 'promotion');
    expect(saved.status).toBe(201);
    const context = 'surface=events&category=event&prefecture=13&region=kanto';
    expect((await publicSlots(context)).ads.map((item) => item.kind)).toEqual([
      'direct',
      'banner',
    ]);
    expect((await publicSlots(context.replace('=13', '=27'))).ads[0].kind).toBe(
      'house',
    );
    expect(
      (await publicSlots('surface=detail&content=nonexistent')).ads,
    ).toEqual([]);
    now += 6001;
    expect((await publicSlots(context)).ads[0].kind).toBe('house');
  });

  it('checks commercial and app disclosure from one catalog reservation', async () => {
    const { db, catalog, sample, seedOne, clock } = fixture.studio;
    const allowed = sample('news', { id: 'r10a-commercial' });
    allowed.content.textRights.push(
      grant('republish', 'ad-app'),
      grant('commercial', 'ad-app'),
    );
    await seedOne(catalog, allowed);
    const day = new Date(clock()).toISOString().slice(0, 10);
    const reads = () =>
      db
        .prepare('SELECT reads FROM r04_usage WHERE day=?')
        .bind(day)
        .first('reads');
    const before = (await reads()) ?? 0;
    const eligible = await publicSlots(
      'surface=detail&content=r10a-commercial',
    );
    expect(eligible.ads).toHaveLength(2);
    expect(await reads()).toBe(before + 1);
    const restricted = await publicSlots(
      'surface=detail&content=r07-official-photo',
    );
    expect(restricted.ads).toEqual([]);
    expect(restricted.notice.kind).toBe('maintenance');
    expect(await reads()).toBe(before + 2);
  });

  it('counts duplicate receipt events once per type across batches without personal fields', async () => {
    const banner = (await publicSlots()).ads[1];
    const emit = (kind) =>
      call('/v1/placements/events', {
        body: { kind, receipt: banner.receipt },
      });
    expect((await emit('impression')).status).toBe(202);
    expect((await emit('impression')).status).toBe(202);
    await fixture.placements.flush();
    expect((await emit('impression')).status).toBe(202);
    expect((await emit('click')).status).toBe(202);
    await fixture.placements.flush();
    const { stats } = await (await admin('ads', { role: 'promotion' })).json();
    expect(stats.find((row) => row.campaign === banner.id)).toMatchObject({
      impressions: 1,
      clicks: 1,
      ctr: 100,
    });
  });

  it('renders unknown and exhausted budget states and keeps announcements available', async () => {
    const saved = observation;
    observation = undefined;
    const unavailable = await (
      await admin('budget', { role: 'system' })
    ).json();
    expect(unavailable.items.every((item) => item.status === 'unknown')).toBe(
      true,
    );
    expect((await publicSlots()).ads).toEqual([]);
    expect((await publicSlots()).notice).not.toBeNull();
    observation = {
      ...saved,
      checkedAt: now,
      account: { ...saved.account, d1Reads: 4_294_800 },
    };
    expect((await publicSlots()).ads).toEqual([]);
    observation = { ...saved, checkedAt: now };
  });

  it('requires an independent reviewer to resume a stopped lane and preserves the audit', async () => {
    const first = accounts.get('system');
    const lane = 'ads',
      reason = '隔離試験の停止';
    expect(
      (
        await save('emergency', {
          action: 'stop',
          lane,
          reason,
          recovery: '安全を確認する',
        })
      ).status,
    ).toBe(200);
    expect((await publicSlots()).ads).toEqual([]);
    expect((await publicSlots()).notice).not.toBeNull();
    const request = await save('emergency', {
      action: 'request-resume',
      lane,
      reason,
    });
    const { approval } = await request.json();
    const body = { action: 'resume', lane, approval };
    expect((await admin('emergency', { actor: first, body })).status).toBe(409);
    await addStaff('system');
    expect((await save('emergency', body)).status).toBe(200);
    expect((await publicSlots()).ads).toHaveLength(2);
    const audit = await (await admin('audit', { role: 'system' })).json();
    expect(audit.items.map((item) => item.event)).toEqual(
      expect.arrayContaining(['emergency.stopped', 'emergency.resumed']),
    );
  });

  it('uses the existing astronomy and editorial stores for verified lookup and current X previews', async () => {
    const query = await admin('object-lookup?q=M31', { role: 'science' });
    expect(query.status).toBe(200);
    expect((await query.json()).items).toHaveLength(1);
    const drafts = await (await admin('x-drafts', { role: 'editor' })).json();
    expect(drafts.items).not.toHaveLength(0);
    expect(
      (await admin('x-drafts?id=' + drafts.items[0].id, { role: 'editor' }))
        .status,
    ).toBe(200);
    expect((await admin('telegram', { role: 'editor' })).status).toBe(200);
    expect(
      (await admin('content?id=r07-official-photo', { role: 'science' }))
        .status,
    ).toBe(200);
  });

  it('rechecks weighted X edits and records the approved manual copy once', async () => {
    const { items } = await (
      await admin('x-drafts', { role: 'editor' })
    ).json();
    let selected;
    let part = 0;
    for (const item of items) {
      const draft = await (
        await admin('x-drafts?id=' + item.id, { role: 'editor' })
      ).json();
      const index = draft.preview?.parts.findIndex(
        ({ weightedLength }) => weightedLength < 260,
      );
      if (index >= 0) {
        selected = draft;
        part = index + 1;
        break;
      }
    }
    expect(selected).toBeDefined();
    const intent = {
      id: selected.id,
      fingerprint: selected.fingerprint,
      reason: '合成試験の編集',
    };
    const response = await save(
      'x-drafts',
      { ...intent, action: 'edit', part, note: '観測例です。' },
      'editor',
    );
    expect(response.status).toBe(200);
    const changed = await response.json();
    expect(changed.fingerprint).not.toBe(intent.fingerprint);
    expect(
      (
        await save(
          'x-drafts',
          { ...intent, action: 'approve', thread: true },
          'editor',
        )
      ).status,
    ).toBe(409);
    const latest = { ...intent, fingerprint: changed.fingerprint };
    expect(
      (
        await save(
          'x-drafts',
          { ...latest, action: 'approve', thread: true },
          'editor',
        )
      ).status,
    ).toBe(200);
    const record = {
      ...latest,
      action: 'record',
      url: 'https://x.com/r08_fixture/status/99999999999999999999',
    };
    expect((await save('x-drafts', record, 'editor')).status).toBe(200);
    expect(
      (await save('x-drafts', { ...record, url: null }, 'editor')).status,
    ).toBe(409);
  }, 30_000);

  it('keeps public catalog projections current when a source permission is retired', async () => {
    expect((await call('/v1/content/r07-news')).status).toBe(200);
    const disabled = await save(
      'sources',
      {
        action: 'revoke',
        id: 'r07-source',
        version: 'r07-fixture-1',
        reason: '合成の出典撤回',
      },
      'source',
    );
    expect(disabled.status).toBe(200);
    expect((await call('/v1/content/r07-news')).status).toBe(410);
    const feed = await (await call('/v1/content')).json();
    expect(feed.items).toEqual([]);
    const drafts = await (await admin('x-drafts', { role: 'editor' })).json();
    const stale = await (
      await admin('x-drafts?id=' + drafts.items[0].id, { role: 'editor' })
    ).json();
    expect(stale.preview).toBeNull();
  }, 30_000);

  it('preserves SQLite integrity in the isolated catalog and membership schemas', async () => {
    for (const database of [fixture.studio.db, fixture.membership.db]) {
      expect(
        await database.prepare('PRAGMA quick_check').first('quick_check'),
      ).toBe('ok');
      expect(
        (await database.prepare('PRAGMA foreign_key_check').all()).results,
      ).toEqual([]);
    }
  });
});
