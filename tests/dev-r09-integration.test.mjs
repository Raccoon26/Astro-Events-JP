import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deletionJournal } from '../app/r09-local/privacy.mjs';
import { restore, snapshot } from '../app/r09-local/recovery.mjs';
import { isolatedIntegration } from '../app/r09-local/runtime.mjs';
import { limits } from '../src/admin/policy';
import { emptyInput } from '../src/astronomy/catalog/science';
import { sealCapture } from '../src/unattended/envelope';
import { notificationHarness } from './notification-harness.mjs';

const sourceId = 'r09-science',
  approval = 'a'.repeat(64);
const origin = 'https://fixture.example.org',
  url = origin + '/science';
const first = { revision: 0, epoch: 0 };
const seed = () => isolatedIntegration();
const request = (path, headers) =>
  new Request('https://local.invalid' + path, { headers });
const sha = (text) => createHash('sha256').update(text).digest('hex');
const zero = Object.fromEntries(Object.keys(limits).map((key) => [key, 0]));
let fixture, id, now, etag, account, archived, journal;

beforeAll(async () => {
  fixture = await isolatedIntegration({
    usage: () => account,
    identity: async (request) => {
      const { idToken } = await request.json();
      if (idToken !== 'isolated-r09-identity')
        return new Response(null, { status: 401 });
      return Response.json({
        issuer: 'https://securetoken.google.com/demo-hoshizora-r06',
        audience: 'demo-hoshizora-r06',
        uid: 'r09-gated-member',
        email: 'budget@example.invalid',
        verified: true,
        authenticatedAt: Date.now() - 10,
      });
    },
  });
  now = fixture.studio.clock();
}, 30_000);
afterAll(async () => fixture?.close());

describe('isolated DEV-R09 connections', () => {
  it('reserves shared resources once under lane contention and rejects stale observations', async () => {
    expect(
      await fixture.budget.reserve('unknown', 'science', { d1Reads: 1 }),
    ).toEqual({ state: 'unavailable' });
    account = {
      source: 'synthetic',
      checkedAt: now - 900001,
      account: zero,
      reserved: zero,
    };
    expect(await fixture.budget.reserve('stale', 'science', {})).toEqual({
      state: 'unavailable',
    });
    account = {
      ...account,
      checkedAt: now,
      account: { ...zero, r2A: 799_999 },
    };
    const result = await Promise.all([
      fixture.budget.reserve('science-budget', 'science', { r2A: 1 }),
      fixture.budget.reserve('member-budget', 'member', { r2A: 1 }),
    ]);
    expect(result.map((r) => r.state).sort()).toEqual(['limited', 'reserved']);
    const id =
      result[0].state === 'reserved' ? 'science-budget' : 'member-budget';
    const lane = result[0].state === 'reserved' ? 'science' : 'member';
    expect(await fixture.budget.reserve(id, lane, { r2A: 1 })).toEqual({
      state: 'duplicate',
    });
    expect(await fixture.budget.reserve(id, lane, { r2A: 0 })).toEqual({
      state: 'conflict',
    });
    expect(
      await fixture.budget.reserve('priority', 'protection', { r2A: 1 }),
    ).toEqual({ state: 'reserved' });
    account = { ...account, account: zero };
  });

  it('enforces the common account ceiling before an isolated member signup', async () => {
    const signUp = () =>
      fixture.membership.emulator.dispatchFetch(
        'http://localhost/v1/session/firebase',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ idToken: 'isolated-r09-identity' }),
        },
      );
    account = { ...account, account: { ...zero, workerRequests: 64000 } };
    expect((await signUp()).status).toBe(503);
    account = { ...account, account: zero };
    expect((await signUp()).status).toBe(201);
    const count = await fixture.studio.db
      .prepare(
        "SELECT COUNT(*) AS total FROM r09_reservation WHERE lane='member' AND id LIKE 'member.%'",
      )
      .first('total');
    expect(count).toBe(1);
  });

  it('takes a signed capture from intake to quarantine and independently reviewed public DTO', async () => {
    const { db, catalog, observation } = fixture.studio;
    const expires = new Date(now + 900_000).toISOString();
    expect(
      await catalog.allowSource({
        id: sourceId,
        version: approval,
        validUntil: expires,
        classes: ['editorial'],
      }),
    ).toBe(true);
    await db
      .prepare(
        'INSERT INTO r02_grants (source_id,lane,fingerprint,deadline,origin,paths,kind) VALUES (?,?,?,?,?,?,?)',
      )
      .bind(
        sourceId,
        'astronomy',
        approval,
        now + 900_000,
        origin,
        '["/science"]',
        'news',
      )
      .run();
    const key = await crypto.subtle.generateKey('Ed25519', false, [
      'sign',
      'verify',
    ]);
    const capture = {
      id: 'r09-capture',
      lane: 'astronomy',
      kind: 'news',
      sourceId,
      approval,
      fetchedAt: now,
      url,
      contentType: 'application/json',
      content: JSON.stringify({
        schemaVersion: 1,
        entries: [
          {
            key: 'r09-record',
            url: url + '/record',
            title: '合成根拠の記録',
            published: '2026-12-05T00:00:00Z',
            detail: { occurredOn: null },
          },
        ],
        next: null,
      }),
    };
    const wire = await sealCapture(capture, 'r09-key', key.privateKey, now);
    const input = {
      wire,
      keys: new Map([
        [
          'r09-key',
          {
            key: key.publicKey,
            lane: 'astronomy',
            notBefore: now - 1000,
            notAfter: now + 900_000,
          },
        ],
      ]),
      target: { sourceId, kind: 'news', initialUrl: url },
      observation: observation(now),
      signal: AbortSignal.timeout(8000),
    };
    expect(
      await fixture.receiveScience({
        ...input,
        wire: wire.replace('r09-key', 'other'),
      }),
    ).toMatchObject({ state: 'intake-held' });
    await db
      .prepare("UPDATE r08_stop SET stopped=1 WHERE lane='science-collection'")
      .run();
    expect(await fixture.receiveScience(input)).toEqual({ state: 'stopped' });
    await db
      .prepare("UPDATE r08_stop SET stopped=0 WHERE lane='science-collection'")
      .run();
    account = {
      ...account,
      account: { ...zero, d1Reads: 3_200_000 - 784_800 - 1200 },
    };
    expect(await fixture.receiveScience(input)).toEqual({
      state: 'limited',
      metric: 'd1Reads',
    });
    account = { ...account, account: zero };
    expect(await fixture.receiveScience(input)).toMatchObject({
      state: 'quarantined',
    });
    expect(await fixture.receiveScience(input)).toMatchObject({
      state: 'duplicate',
    });
    id = await db.prepare('SELECT id FROM r03_item').first('id');
    const detail = '/v1/content/' + id;
    expect(
      await catalog.ingest(
        id,
        {
          titleJa: '合成天文ニュース',
          summaryJa: '合成資料の要旨です。',
          textOrigin: 'original-editorial',
        },
        first,
      ),
    ).toMatchObject({ state: 'saved' });
    expect((await fixture.read(request(detail))).status).toBe(404);
    const raw = await db
      .prepare('SELECT body FROM r04_revision WHERE id=?')
      .bind(id)
      .first('body');
    const item = JSON.parse(raw);
    const ref = item.sources[0];
    const rights = (channel, action) => ({
      channel,
      action,
      status: 'permitted',
      evidenceUrl: url + '/rights',
      checkedAt: new Date(now).toISOString(),
      expiresAt: expires,
      credit: null,
    });
    const revision = {
      ...item,
      revision: {
        ...item.revision,
        number: 2,
        previous: 1,
        change: 'update',
        reasonJa: '隔離試験の権利確認',
        updatedAt: new Date(now).toISOString(),
      },
      textRights: [
        rights('app', 'republish'),
        rights('x', 'link'),
        rights('x', 'republish'),
        rights('telegram', 'link'),
        rights('telegram', 'republish'),
        rights('source-link', 'link'),
      ],
    };
    expect(
      await catalog.append(JSON.stringify(revision), emptyInput, {
        revision: 1,
        epoch: 1,
      }),
    ).toMatchObject({ state: 'saved', revision: 2 });
    const expected = { revision: 2, epoch: 2 };
    expect(
      await catalog.compareEvidence(id, expected, 'fixture-reader', [
        {
          target: 'document',
          sourceId: ref.id,
          document: ref.documentVersion,
          excerpt: '合成根拠の記録',
          interpretation: 'supports',
        },
      ]),
    ).toMatchObject({ state: 'compared' });
    expect(
      await catalog.approve(
        id,
        expected,
        'fixture-reader',
        '隔離試験の承認',
        expires,
      ),
    ).not.toMatchObject({ state: 'visible' });
    expect(
      await catalog.approve(
        id,
        expected,
        'fixture-editor',
        '隔離試験の承認',
        expires,
      ),
    ).toMatchObject({ state: 'visible' });
    const publicDetail = await fixture.read(request(detail));
    expect(publicDetail.status).toBe(200);
    etag = publicDetail.headers.get('etag');
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    expect(await publicDetail.json()).toMatchObject({
      id,
      titleJa: '合成天文ニュース',
    });
    expect(
      (await fixture.read(request(detail, { 'If-None-Match': etag }))).status,
    ).toBe(304);
    const x = await fixture.studio.studio.prepare(id, 'x');
    expect(x?.id).toMatch(/^[0-9a-f]{64}$/);
    expect(await fixture.studio.studio.prepare(id, 'x')).toEqual(x);
  }, 20_000);

  it('publishes only synthetic receipts from the same signed science intake', async () => {
    const { studio, delivery, simulator, db } = fixture.studio;
    const telegram = await studio.prepare(id, 'telegram');
    expect(telegram?.state).toBe('draft');
    expect(
      await studio.approve(
        telegram.id,
        telegram.fingerprint,
        'r09r-editor',
        true,
      ),
    ).toBe(true);
    const { contentKinds } = await import('../src/astronomy/contracts');
    await delivery.preferences(
      'r09r-reader',
      '1100',
      {
        enabled: true,
        timeZone: 'Asia/Tokyo',
        revision: 1,
        quietHours: { startLocal: '22:00', endLocal: '07:00' },
        dailyAt: '07:30',
        weeklyAt: '09:00',
        weeklyDay: 1,
        minimumImportance: 0,
        categories: Object.fromEntries(
          contentKinds.map((kind) => [
            kind,
            kind === 'news' ? 'immediate' : 'off',
          ]),
        ),
      },
      0,
    );
    expect(await delivery.schedule('r09r-reader', telegram.id)).not.toBeNull();
    const batch = await delivery.assemble('r09r-reader');
    const [copy, management] = batch.parts;
    expect(copy.part).toBe('copy');
    expect(management.part).toBe('management');
    expect(
      await fixture.runDelivery('r09r-science-copy', () =>
        delivery.dispatch(copy.id, simulator),
      ),
    ).toMatchObject({ state: 'completed', value: { state: 'sent' } });
    simulator.faults.push(() => ({ status: 503, body: {} }));
    expect(
      await fixture.runDelivery('r09r-science-manage', () =>
        delivery.dispatch(management.id, simulator),
      ),
    ).toMatchObject({ state: 'completed', value: { state: 'uncertain' } });
    expect(
      await fixture.runDelivery('r09r-science-manage', () =>
        delivery.dispatch(management.id, simulator),
      ),
    ).toEqual({ state: 'duplicate' });
    expect(
      await db
        .prepare(
          "SELECT outcome FROM r09_receipt WHERE id='r09r-science-manage'",
        )
        .first('outcome'),
    ).toBe('uncertain');
    const x = await studio.prepare(id, 'x');
    expect(await studio.approve(x.id, x.fingerprint, 'r09r-editor', true)).toBe(
      true,
    );
    expect(
      await fixture.runDelivery('r09r-manual-x', () =>
        studio.recordPosted(x.id, x.fingerprint, 'r09r-editor', null),
      ),
    ).toMatchObject({ state: 'completed', value: { postedAt: now } });
  }, 20_000);

  it('exports and restores a detached D1 and private R2 fixture with revoked authority', async () => {
    const { db, bucket } = fixture.membership;
    await db
      .prepare(
        "INSERT INTO members(id,provider_uid,email,name,name_search) VALUES ('r09-member','r09-subject','test@example.invalid','合成','合成')",
      )
      .run();
    await bucket.put(
      'media/00000000-0000-4000-8000-000000000009/full',
      'synthetic private object',
    );
    const gone = '00000000-0000-4000-8000-000000000010';
    await db.batch([
      db.prepare(
        "INSERT INTO members(id,provider_uid,email,name,name_search) VALUES ('r09-gone','r09-gone','gone@example.invalid','削除','削除')",
      ),
      db
        .prepare(`INSERT INTO photos (id,member,purpose,digest,bytes,width,height,created,lease_until,state)
          VALUES ('00000000-0000-4000-8000-000000000009','r09-member','avatar','fixture',24,100,100,1,2,'ready'),
          (?,'r09-gone','avatar','fixture',24,100,100,1,2,'ready')`)
        .bind(gone),
    ]);
    await bucket.put('media/' + gone + '/full', 'deleted private object');
    archived = await snapshot(fixture, now);
    await db
      .prepare("UPDATE members SET status='deleted' WHERE id='r09-gone'")
      .run();
    journal = await deletionJournal(db, now + 1000);
    const recovered = await restore(seed, archived.body, archived.sha256, {
      journal,
    });
    try {
      expect(
        (
          await recovered.read(
            request('/v1/content/' + id, { 'If-None-Match': etag }),
          )
        ).status,
      ).toBe(410);
      expect(
        await recovered.studio.db
          .prepare('SELECT COUNT(*) FROM r04_revision WHERE id=?')
          .bind(id)
          .first('COUNT(*)'),
      ).toBe(2);
      expect(await recovered.stopped('science-collection')).toBe(true);
      expect(
        await recovered.membership.db
          .prepare("SELECT status FROM members WHERE id='r09-member'")
          .first('status'),
      ).toBe('suspended');
      const privateObject = await recovered.membership.bucket.get(
        'media/00000000-0000-4000-8000-000000000009/full',
      );
      expect(await privateObject.text()).toBe('synthetic private object');
      expect(
        await recovered.membership.bucket.get('media/' + gone + '/full'),
      ).toBeNull();
      expect(
        await recovered.membership.db
          .prepare("SELECT status,email FROM members WHERE id='r09-gone'")
          .first(),
      ).toEqual({ status: 'deleted', email: '' });
    } finally {
      await recovered.close();
    }
  }, 25_000);

  it('rejects tampering and schema mismatches, discards aborted restores, and allows renewed runs', async () => {
    await expect(
      restore(seed, archived.body + ' ', archived.sha256),
    ).rejects.toThrow('checksum');
    const parsed = JSON.parse(archived.body);
    parsed.databases[0].schema = 'different';
    const body = JSON.stringify(parsed);
    await expect(restore(seed, body, sha(body), { journal })).rejects.toThrow(
      'schema',
    );
    await expect(restore(seed, archived.body, archived.sha256)).rejects.toThrow(
      'journal',
    );
    await expect(
      restore(seed, archived.body, archived.sha256, {
        signal: AbortSignal.abort(),
        journal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    const recovered = await restore(seed, archived.body, archived.sha256, {
      journal,
    });
    await recovered.close();
  }, 25_000);

  it('does not validate an old ETag after collector approval revocation', async () => {
    await fixture.studio.db
      .prepare('UPDATE r02_grants SET revoked=1 WHERE source_id=?')
      .bind(sourceId)
      .run();
    const response = await fixture.read(
      request('/v1/content/' + id, { 'If-None-Match': etag }),
    );
    expect([404, 410]).toContain(response.status);
    expect(response.headers.get('etag')).toBeNull();
    expect(await response.text()).not.toContain('合成天文ニュース');
  });

  it('keeps verified event delivery available when the science lane is stopped', async () => {
    const event = await notificationHarness();
    try {
      await fixture.studio.db
        .prepare(
          "UPDATE r08_stop SET stopped=1 WHERE lane='science-collection'",
        )
        .run();
      const reservation = await fixture.budget.reserve(
        'event-delivery',
        'events',
        {
          workerRequests: 3,
          d1Reads: 1200,
          d1Writes: 150,
        },
      );
      expect(reservation.state).toBe('reserved');
      const verified = await event.seed();
      expect((await event.enqueue(verified)).complete).toBe(true);
      for (const row of await event.rows())
        await event.send(verified, row, fixture.studio.simulator);
      const rows = await event.rows();
      expect(
        rows.some((row) => row.part === 'copy' && row.state === 'sent'),
      ).toBe(true);
      expect(
        rows.some((row) => row.part === 'issue' && row.state === 'sent'),
      ).toBe(true);
      expect(fixture.studio.simulator.messages.size).toBeGreaterThanOrEqual(2);
      expect(fixture.studio.simulator.issues.size).toBe(1);
      expect((await event.enqueue(verified)).complete).toBe(true);
      expect(await event.rows()).toEqual(rows);
    } finally {
      await event.mf.dispose();
    }
  }, 25_000);

  it('closes the detached target after a mid-restore R2 write failure', async () => {
    let closed = false;
    const failing = async () => {
      const stage = await seed();
      stage.membership.bucket = { put: async () => null };
      return {
        ...stage,
        async close() {
          closed = true;
          await stage.close();
        },
      };
    };
    await expect(
      restore(failing, archived.body, archived.sha256, { journal }),
    ).rejects.toThrow('object restore failed');
    expect(closed).toBe(true);
    expect((await fixture.membership.bucket.list()).objects).toHaveLength(2);
  }, 20_000);
});
