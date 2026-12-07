import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { expect, it } from 'vitest';
import { jpegVerifier } from '../app/r06-local/runtime.mjs';
import { sample } from '../app/r07-local/fixtures';
import { openStorageFence } from '../app/r09-local/fence.mjs';
import { sealProtection } from '../app/r09-local/protection.mjs';
import { restore, snapshot } from '../app/r09-local/recovery.mjs';
import { isolatedRunner } from '../app/r09-local/runner.mjs';
import { isolatedIntegration } from '../app/r09-local/runtime.mjs';
import { limits } from '../src/admin/policy';
import { astronomyRead } from '../src/astronomy/catalog/api';
import { usage } from './collection-fixtures';
import { seedLocalEvent } from './r09r-event-fixture';

const zero = Object.fromEntries(Object.keys(limits).map((key) => [key, 0]));
const authorization = async (db, now, id, role, authenticated = now) => {
  const value = randomBytes(32).toString('hex');
  await db.batch([
    db
      .prepare('INSERT INTO r08_staff VALUES(?,?,?,?,?,0,1)')
      .bind(id, 'Fixture', role, 'credential-' + id, 'fixture'),
    db
      .prepare('INSERT INTO r08_session VALUES(?,?,?,?)')
      .bind(
        createHash('sha256').update(value).digest('hex'),
        id,
        authenticated,
        now + 900000,
      ),
  ]);
  return 'astro_r08_staff=' + value;
};
const post = (fixture, path, body, cookie) =>
  fixture.fetch(
    new Request(fixture.origin + '/v1/admin/' + path, {
      method: 'POST',
      headers: {
        origin: fixture.origin,
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
  );

it('admits authenticated rights holds and emergency stops after ordinary capacity is closed', async () => {
  const now = Date.parse('2026-12-06T12:00:00.000Z');
  let stamp = now;
  let reads = 3_200_000 - 784800;
  const fixture = await isolatedIntegration({
    all: true,
    clock: () => now,
    usage: () => ({
      source: 'synthetic',
      checkedAt: stamp,
      account: { ...zero, d1Reads: reads },
      reserved: zero,
    }),
  });
  const { db } = fixture.studio;
  try {
    const operator = await authorization(db, now, 'r2-system', 'system');
    const old = await authorization(
      db,
      now,
      'r2-old-system',
      'system',
      now - 300001,
    );
    const rights = await authorization(db, now, 'r2-rights', 'rights');
    const editor = await authorization(db, now, 'r2-editor', 'editor');
    const stop = {
      action: 'stop',
      lane: 'telegram',
      reason: 'controlled test',
      recovery: 'review before restart',
    };
    expect(
      await fixture.receiveScience({
        get wire() {
          throw Error(
            'Science envelope must not be examined without admitted budget',
          );
        },
      }),
    ).toMatchObject({ state: 'limited' });
    expect((await post(fixture, 'emergency', stop)).status).toBe(401);
    expect((await post(fixture, 'emergency', stop, old)).status).toBe(403);
    expect((await post(fixture, 'emergency', stop, rights)).status).toBe(403);
    expect(
      (
        await post(
          fixture,
          'emergency',
          { ...stop, action: 'request-resume' },
          operator,
        )
      ).status,
    ).toBe(503);
    expect((await post(fixture, 'emergency', stop, operator)).status).toBe(200);
    expect((await post(fixture, 'emergency', stop, operator)).status).toBe(409);
    const head = await db
      .prepare(
        "SELECT h.id,h.revision,h.epoch,r.body FROM r04_head h JOIN r04_revision r ON r.id=h.id AND r.revision=h.revision WHERE h.id='r07-news'",
      )
      .first();
    const source = JSON.parse(head.body).sources[0];
    await db.prepare('UPDATE r04_usage SET writes=16').run();
    const held = await post(
      fixture,
      'rights',
      {
        action: 'rights-hold',
        id: head.id,
        revision: head.revision,
        epoch: head.epoch,
        reason: 'fixture rights revoked',
        check: {
          sourceId: source.id,
          document: source.documentVersion,
          excerpt: 'fixture rights revoked',
        },
      },
      rights,
    );
    expect(held.status, await held.text()).toBe(200);
    expect(
      await db
        .prepare("SELECT state FROM r04_head WHERE id='r07-news'")
        .first('state'),
    ).toBe('rights-held');
    const current = await db
      .prepare("SELECT id,revision,epoch FROM r04_head WHERE id='r07-fact'")
      .first();
    const correction = sample('fact', {
      revision: current.revision + 1,
      correction: true,
    });
    const input = {
      ...current,
      action: 'revision',
      reason: 'synthetic factual correction',
      content: correction.content,
      editorial: correction.extra,
    };
    const ordinaryRevision = {
      ...input,
      content: {
        ...input.content,
        revision: { ...input.content.revision, change: 'update' },
      },
    };
    expect(
      (await post(fixture, 'corrections', ordinaryRevision, editor)).status,
    ).toBe(503);
    const corrected = await post(fixture, 'corrections', input, editor);
    expect(corrected.status, await corrected.text()).toBe(200);
    expect(
      await db
        .prepare("SELECT state FROM r04_head WHERE id='r07-fact'")
        .first('state'),
    ).toBe('pending');
    const records = (
      await db
        .prepare(
          "SELECT p.lane,r.outcome,json_extract(r.actual,'$.workerRequests') AS requests FROM r09_receipt r JOIN r09_reservation p ON p.id=r.id ORDER BY r.finished,r.id",
        )
        .all()
    ).results;
    expect(
      records.filter(
        (row) => row.lane === 'protection' && row.outcome === 'completed',
      ),
    ).toHaveLength(3);
    expect(
      records
        .filter((row) => row.lane === 'protection')
        .every((row) => row.requests === 0),
    ).toBe(true);
    expect(
      records.filter(
        (row) => row.lane === 'protection-check' && row.outcome === 'failed',
      ),
    ).toHaveLength(3);
    const next = { ...stop, lane: 'publication' };
    stamp -= 900001;
    expect((await post(fixture, 'emergency', next, operator)).status).toBe(503);
    stamp = now;
    reads = 4_000_000;
    expect((await post(fixture, 'emergency', next, operator)).status).toBe(503);
    expect(await fixture.stopped('publication')).toBe(false);
  } finally {
    await fixture.close();
  }
}, 20000);

it('classifies a reproducible catalog quota denial separately from a thrown storage error', async () => {
  const fixture = await isolatedIntegration({ all: true });
  const request = () =>
    new Request('https://fixture.invalid/v1/content/r07-news');
  try {
    expect((await fixture.read(request())).status).toBe(200);
    await fixture.studio.db.prepare('UPDATE r04_usage SET reads=160').run();
    const over = await fixture.read(request());
    expect(over.status).toBe(503);
    expect(over.headers.get('x-astro-catalog-reason')).toBe('catalog-quota');
    const bad = await astronomyRead(request(), {
      async detailResult() {
        throw Error('fixture store disconnected');
      },
    });
    expect(bad.status).toBe(503);
    expect(bad.headers.has('x-astro-catalog-reason')).toBe(false);
  } finally {
    await fixture.close();
  }
}, 15000);

function fenceFile() {
  return join(mkdtempSync(join(tmpdir(), 'astro-r09r2-')), 'fence.sqlite');
}

it('drains two independent runner processes before sealing three D1 stores and rejects stale writes', async () => {
  const filename = fenceFile();
  const fence = openStorageFence(filename);
  const fixture = await isolatedIntegration({ events: true, barrier: fence });
  const at = fixture.studio.clock();
  const now = Date.now();
  const administrator = await authorization(
    fixture.studio.db,
    now,
    'global-stop',
    'system',
  );
  const approver = await authorization(
    fixture.studio.db,
    now,
    'global-approval',
    'system',
  );
  let start, release;
  const waiting = new Promise((resolve) => {
    start = resolve;
  });
  const pause = new Promise((resolve) => {
    release = resolve;
  });
  const commands = {
    seed: () =>
      fixture.runEvents('multi.event', async (db) => {
        start();
        await pause;
        return seedLocalEvent(db, fixture.studio.clock);
      }),
    read: async () => (await fixture.eventRead()).status,
    snapshot: () => snapshot(fixture, at),
    emergency: async ({ cookie, ...input }) => {
      const response = await post(
        fixture,
        'emergency',
        { lane: 'all', ...input },
        cookie,
      );
      return { status: response.status, body: await response.json() };
    },
  };
  const a = isolatedRunner(fence, commands),
    b = isolatedRunner(fence, commands);
  try {
    expect(a.pid).not.toBe(b.pid);
    expect(() => openStorageFence(filename)).toThrow(
      'explicit detached recovery',
    );
    const pending = a.submit('seed', 1);
    await waiting;
    const archivePromise = b.submit('snapshot', 1);
    await expect.poll(() => fence.state().phase).toBe('draining');
    expect(await b.submit('read', 1)).toBe(503);
    release();
    expect((await pending).state).toBe('completed');
    const archive = await archivePromise;
    const manifest = JSON.parse(archive.body);
    expect(manifest.seal.generation).toBe(2);
    expect(manifest.databases).toHaveLength(3);
    expect(manifest.databases[2].data.events).toHaveLength(1);
    const mixed = JSON.parse(archive.body);
    mixed.databases[2].generation--;
    const body = JSON.stringify(mixed);
    await expect(
      restore(
        () => {
          throw Error('Invalid archive must never open a target');
        },
        body,
        createHash('sha256').update(body).digest('hex'),
      ),
    ).rejects.toThrow('snapshot generation mismatch');
    expect(await a.submit('read', 1)).toBe(503);
    expect(await a.submit('read', 2)).toBe(200);
    const lateEffect = 'r09r2-after-snapshot';
    await fixture.runEvents('multi.delivery-after-snapshot', (db) =>
      db
        .prepare(
          "INSERT INTO notification_deliveries(delivery_id,idempotency_key,event_id,channel,revision,message_part,state,expires_at) VALUES(?,?,?,'telegram',1,'post','sending','2027-01-01T00:00:00Z')",
        )
        .bind(
          lateEffect,
          lateEffect,
          manifest.databases[2].data.events[0].stable_event_id,
        )
        .run(),
    );
    const stop = {
      action: 'stop',
      reason: 'controlled stop',
      recovery: 'confirm recovery',
    };
    expect((await a.submit('emergency', 2, stop)).status).toBe(401);
    expect(
      (await a.submit('emergency', 2, { ...stop, cookie: administrator }))
        .status,
    ).toBe(200);
    expect(await b.submit('read', 2)).toBe(503);
    const requested = await a.submit('emergency', 2, {
      cookie: administrator,
      action: 'request-resume',
      reason: 'confirm detached restore',
    });
    expect(requested.status).toBe(202);
    const resume = { action: 'resume', approval: requested.body.approval };
    expect(
      (await a.submit('emergency', 2, { ...resume, cookie: administrator }))
        .status,
    ).toBe(409);
    expect(
      (await b.submit('emergency', 1, { ...resume, cookie: approver })).status,
    ).toBe(503);
    const keys = await crypto.subtle.generateKey('Ed25519', false, [
      'sign',
      'verify',
    ]);
    const protectedState = await sealProtection(
      fixture,
      archive.sha256,
      at + 1000,
      keys.privateKey,
    );
    const recovered = await restore(
      () => isolatedIntegration({ events: true }),
      archive.body,
      archive.sha256,
      {
        protection: protectedState,
        publicKey: keys.publicKey,
        minimumProtectionAt: at + 1000,
        coordinator: fixture,
      },
    );
    try {
      expect(await (await recovered.eventRead()).json()).toEqual({ items: [] });
      expect(
        await recovered.events.db
          .prepare(
            'SELECT delivery_id FROM notification_deliveries WHERE delivery_id=?',
          )
          .bind(lateEffect)
          .first(),
      ).toBe(null);
      expect(
        await recovered.dispatchEvent(
          'restored.late-effect',
          lateEffect,
          usage,
        ),
      ).toMatchObject({ state: 'completed', value: { state: 'uncertain' } });
      expect(recovered.studio.simulator.requests).toEqual([]);
      expect(
        (await recovered.events.db.prepare('PRAGMA foreign_key_check').all())
          .results,
      ).toEqual([]);
    } finally {
      await recovered.close();
    }
    const recoveryGeneration = fence.state().generation;
    expect(recoveryGeneration).toBeGreaterThan(2);
    expect(
      (
        await b.submit('emergency', recoveryGeneration, {
          ...resume,
          cookie: approver,
        })
      ).status,
    ).toBe(409);
    const confirmed = await a.submit('emergency', recoveryGeneration, {
      cookie: administrator,
      action: 'request-resume',
      reason: 'confirm new recovery generation',
    });
    expect(confirmed.status).toBe(202);
    const resumed = await b.submit('emergency', recoveryGeneration, {
      ...resume,
      approval: confirmed.body.approval,
      cookie: approver,
    });
    expect(
      resumed.status,
      JSON.stringify({ body: resumed.body, phase: fence.state().phase }),
    ).toBe(200);
    expect(fence.state()).toMatchObject({
      generation: recoveryGeneration + 1,
      phase: 'open',
      approver: 'global-approval',
    });
    expect(await a.submit('read', recoveryGeneration)).toBe(503);
    expect(await a.submit('read', recoveryGeneration + 1)).toBe(200);
  } finally {
    release();
    await Promise.all([a.close(), b.close()]);
    await fixture.close();
    fence.close();
  }
}, 30000);

it('revokes a disconnected runner at the effect boundary and leaves uncertain storage quarantined', async () => {
  const fence = openStorageFence(fenceFile());
  let commit = false,
    enter,
    release;
  const started = new Promise((resolve) => {
    enter = resolve;
  });
  const wait = new Promise((resolve) => {
    release = resolve;
  });
  const writer = isolatedRunner(fence, {
    effect: () =>
      fence.run(async () => {
        enter();
        await wait;
        fence.guard();
        commit = true;
      }),
  });
  const reader = isolatedRunner(fence, {
    snapshot: () => fence.exclusive(() => null),
  });
  try {
    const denied = writer.submit('effect', 1).catch((error) => error.message);
    await started;
    await writer.close();
    release();
    expect(await denied).toBe('Isolated runner disconnected');
    await expect(reader.submit('snapshot', 1)).rejects.toThrow(
      'Unsettled storage leases',
    );
    expect(commit).toBe(false);
    expect(fence.state().phase).toBe('quarantined');
    expect(
      await fence.run(
        () => {
          throw Error('Quarantined approval started');
        },
        { protective: true },
      ),
    ).toEqual({ state: 'stopped' });
  } finally {
    release();
    await Promise.all([writer.close(), reader.close()]);
    fence.close();
  }
}, 10000);

it('never revives a stopped writer to drain an emergency snapshot', async () => {
  const fence = openStorageFence(fenceFile());
  let entered,
    release,
    wrote = false;
  const admitted = new Promise((resolve) => {
    entered = resolve;
  });
  const delay = new Promise((resolve) => {
    release = resolve;
  });
  const writer = fence
    .run(async () => {
      entered();
      await delay;
      fence.guard();
      wrote = true;
    })
    .catch((error) => error.message);
  try {
    await admitted;
    expect(
      await fence.run(
        () =>
          fence.emergency('stop', 'authorised-fixture', {
            reason: 'test stop',
            recovery: 'resolve unsettled writer',
          }),
        { protective: true },
      ),
    ).toBe(true);
    const snapshot = fence
      .exclusive(() => {
        throw Error('Invalid snapshot sealed');
      })
      .catch((error) => error.message);
    expect(fence.state().phase).toBe('draining-stopped');
    release();
    expect(await writer).toBe('Storage fence rejected this effect');
    expect(await snapshot).toBe('Unsettled storage leases');
    expect(wrote).toBe(false);
    expect(fence.state().phase).toBe('quarantined');
  } finally {
    release();
    await writer;
    fence.close();
  }
});

it('drains a real private image upload before sealing its metadata and both objects', async () => {
  const fence = openStorageFence(fenceFile());
  let enter, release;
  const started = new Promise((resolve) => {
    enter = resolve;
  });
  const wait = new Promise((resolve) => {
    release = resolve;
  });
  const decode = jpegVerifier();
  const fixture = await isolatedIntegration({
    events: true,
    barrier: fence,
    async memberDecoder(request) {
      enter();
      await wait;
      return decode(request);
    },
    identity: () =>
      Response.json({
        issuer: 'https://securetoken.google.com/demo-hoshizora-r06',
        audience: 'demo-hoshizora-r06',
        uid: 'r09r2-image',
        email: 'r09r2-image@example.invalid',
        verified: true,
        authenticatedAt: Date.now() - 10,
      }),
  });
  const a = isolatedRunner(fence, {
    upload: async ({ auth, image }) => {
      const result = await fixture.memberFetch(
        'http://localhost/v1/uploads/gallery',
        {
          method: 'POST',
          headers: {
            authorization: auth,
            'content-type': 'application/octet-stream',
            'idempotency-key': 'r09r2-photo-upload',
          },
          body: image,
        },
      );
      return result.status;
    },
  });
  const b = isolatedRunner(fence, {
    snapshot: () => snapshot(fixture, fixture.studio.clock()),
  });
  try {
    const logged = await fixture.memberFetch(
      'http://localhost/v1/session/firebase',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ idToken: 'synthetic-r09r2-image' }),
      },
    );
    const auth = 'Bearer ' + (await logged.json()).access;
    const consent = await fixture.memberFetch('http://localhost/v1/me/terms', {
      method: 'PUT',
      headers: { authorization: auth, 'content-type': 'application/json' },
      body: JSON.stringify({
        version: 'r06-isolated-v1',
        terms: true,
        privacy: true,
      }),
    });
    expect(consent.status).toBe(200);
    const imageAt = (width, height) =>
      jpeg.encode(
        {
          data: Buffer.alloc(width * height * 4, 64),
          width,
          height,
        },
        85,
      ).data;
    const primary = imageAt(64, 32);
    const thumb = imageAt(16, 8);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(primary.length);
    const image = Buffer.concat([length, primary, thumb]);
    const upload = a.submit('upload', 1, { auth, image });
    await started;
    const backup = b.submit('snapshot', 1);
    await expect.poll(() => fence.state().phase).toBe('draining');
    expect(await a.submit('upload', 1, { auth, image })).toBe(503);
    release();
    expect(await upload).toBe(201);
    const manifest = JSON.parse((await backup).body);
    const [photo] = manifest.databases[1].data.photos;
    expect(photo.state).toBe('ready');
    expect(
      manifest.objects.map(({ key, generation, metadata }) => [
        key,
        generation,
        metadata.cacheControl,
      ]),
    ).toEqual([
      ['media/' + photo.id + '/full', 2, 'private, no-store'],
      ['media/' + photo.id + '/thumb', 2, 'private, no-store'],
    ]);
    expect(
      (
        await fixture.memberFetch('http://localhost/__r09/media-sweep', {
          method: 'POST',
        })
      ).status,
    ).toBe(404);
    expect((await fixture.memberSweep()).status).toBe(204);
    expect(
      await fixture.studio.db
        .prepare(
          "SELECT count(*) AS n FROM r09_reservation WHERE lane='member' AND json_extract(amounts,'$.d1Writes')=500",
        )
        .first('n'),
    ).toBe(1);
  } finally {
    release();
    await Promise.all([a.close(), b.close()]);
    await fixture.close();
    fence.close();
  }
}, 20000);

it('never grants an expired lease a late commit after a paused heartbeat', async () => {
  let now = Date.now();
  const fence = openStorageFence(fenceFile(), () => now);
  try {
    await expect(
      fence.run(async () => {
        now += 6001;
        fence.guard();
      }),
    ).rejects.toThrow('Storage fence rejected this effect');
    await expect(fence.exclusive(() => null)).rejects.toThrow(
      'Unsettled storage leases',
    );
    expect(fence.state().phase).toBe('quarantined');
  } finally {
    fence.close();
  }
});

it('keeps an interrupted authority closed on process restart', async () => {
  const filename = fenceFile();
  const service = new URL('../app/r09-local/fence.mjs', import.meta.url).href;
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      "const { openStorageFence } = await import(process.argv[1]); const fence = openStorageFence(process.argv[2]); void fence.run(async () => { process.stdout.write('armed\\n'); return new Promise(() => {}); });",
      service,
      filename,
    ],
    {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    },
  );
  const exited = once(child, 'exit');
  try {
    const [output] = await once(child.stdout, 'data');
    expect(output.toString().trim()).toBe('armed');
    expect(child.kill()).toBe(true);
    await exited;
    expect(() => openStorageFence(filename)).toThrow(
      'explicit detached recovery',
    );
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exited;
  }
}, 10000);
