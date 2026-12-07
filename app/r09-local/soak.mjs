import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import jpeg from 'jpeg-js';
import { preflight } from '../../scripts/path-policy.mjs';
import { openStorageFence } from './fence.mjs';
import { sealProtection } from './protection.mjs';
import { restore, snapshot } from './recovery.mjs';
import { isolatedRunner } from './runner.mjs';
import { isolatedIntegration } from './runtime.mjs';

const { root, localDriveVerified } = preflight();
if (!localDriveVerified)
  throw Error('Run only on the existing external-drive checkout');
const mode = process.argv[2];
const recoveryProbe = mode === '--recovery-probe';
const smoke = mode === '--smoke' || recoveryProbe;
if ((mode && !smoke) || process.argv.length > 3)
  throw Error('Unsupported soak option');
const directory = mkdtempSync(path.join(root, 'reports', 'dev-r09r-soak-'));
const out = (name, value) =>
  writeFileSync(
    path.join(directory, name + '.json'),
    JSON.stringify(value, null, 2),
  );
const samples = [];
const fence = openStorageFence(path.join(directory, 'fence.sqlite'));
const fixture = await isolatedIntegration({
  all: true,
  events: true,
  barrier: fence,
  identity: async () =>
    Response.json({
      issuer: 'https://securetoken.google.com/demo-hoshizora-r06',
      audience: 'demo-hoshizora-r06',
      uid: 'r09r-soak',
      email: 'r09r-soak@example.invalid',
      verified: true,
      authenticatedAt: Date.now() - 100,
    }),
});
const runners = [];
console.log(directory);
out('environment', {
  pid: process.pid,
  mode: recoveryProbe ? 'recovery-probe' : smoke ? 'smoke' : 'full',
  scope: 'detached loopback with two independent IPC runners',
  started: new Date().toISOString(),
});
try {
  const bundle = await build({
    entryPoints: ['tests/r09r-event-fixture.ts'],
    format: 'esm',
    platform: 'node',
    bundle: true,
    write: false,
  });
  const { seedLocalEvent } = await import(
    'data:text/javascript;base64,' +
      Buffer.from(bundle.outputFiles[0].text).toString('base64')
  );
  const seed = await fixture.runEvents('event.soak', (db) =>
    seedLocalEvent(db, fixture.studio.clock),
  );
  if (
    seed.state !== 'completed' ||
    (await (await fixture.eventRead()).json()).items[0]?.id !== seed.value.event
  )
    throw Error('Verified loopback event unavailable');
  const session = await fixture.memberFetch(
    'http://localhost/v1/session/firebase',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idToken: 'synthetic-soak-id-token' }),
    },
  );
  if (session.status !== 201) throw Error('Synthetic session unavailable');
  const auth = { authorization: 'Bearer ' + (await session.json()).access };
  let nextRenewal = Date.now() + 2_700_000;
  const member = (pathname) =>
    fixture.memberFetch('http://localhost' + pathname, { headers: auth });
  const memberWrite = (pathname, method, body, index) =>
    fixture.memberFetch('http://localhost' + pathname, {
      method,
      headers: {
        ...auth,
        'content-type': 'application/json',
        'idempotency-key': 'r09r-soak-case-' + index,
      },
      body: JSON.stringify(body),
    });
  const consent = await memberWrite(
    '/v1/me/terms',
    'PUT',
    { version: 'r06-isolated-v1', terms: true, privacy: true },
    0,
  );
  if (!consent.ok) throw Error('Synthetic member consent failed');
  const created = await memberWrite(
    '/v1/posts',
    'POST',
    {
      kind: 'board',
      board: 'observation',
      title: '合成観望メモ',
      body: 'ローカル試験用の投稿です',
    },
    1,
  );
  if (!created.ok)
    throw Error(
      'Synthetic post setup failed: ' +
        created.status +
        ' ' +
        (await created.text()),
    );
  const post = '/v1/posts/' + (await created.json()).id;
  const rgba = (width, height) =>
    jpeg.encode(
      { data: Buffer.alloc(width * height * 4, 64), width, height },
      85,
    ).data;
  const full = rgba(64, 32),
    thumbnail = rgba(16, 8);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(full.length);
  const image = Buffer.concat([length, full, thumbnail]);
  const upload = (index) =>
    fixture.memberFetch('http://localhost/v1/uploads/gallery', {
      method: 'POST',
      headers: {
        ...auth,
        'content-type': 'application/octet-stream',
        'idempotency-key': 'soak-image.' + index,
      },
      body: image,
    });
  if ((await upload(99881)).status !== 201)
    throw Error('Initial private photo fixture unavailable');
  const studioDb = fixture.studio.db;
  await studioDb.batch([
    studioDb.prepare(
      "INSERT INTO r08_staff VALUES('soak-operator','Fixture','system','fixture-credential','fixture-public',0,1)",
    ),
    studioDb.prepare(
      "INSERT INTO r08_staff VALUES('soak-rights','Fixture rights','rights','fixture-rights','fixture-public',0,1)",
    ),
    studioDb.prepare(
      "INSERT INTO r08_staff VALUES('soak-approver','Fixture approver','system','fixture-approver','fixture-public',0,1)",
    ),
  ]);
  let operatorSession, rightsSession, approverSession;
  const renewOperator = async () => {
    operatorSession = randomBytes(32).toString('hex');
    rightsSession = randomBytes(32).toString('hex');
    approverSession = randomBytes(32).toString('hex');
    const now = Date.now();
    await studioDb.batch([
      studioDb.prepare(
        "DELETE FROM r08_session WHERE actor IN ('soak-operator','soak-rights','soak-approver')",
      ),
      studioDb
        .prepare("INSERT INTO r08_session VALUES(?,'soak-operator',?,?)")
        .bind(
          createHash('sha256').update(operatorSession).digest('hex'),
          now,
          now + 900_000,
        ),
      studioDb
        .prepare("INSERT INTO r08_session VALUES(?,'soak-approver',?,?)")
        .bind(
          createHash('sha256').update(approverSession).digest('hex'),
          now,
          now + 900_000,
        ),
      studioDb
        .prepare("INSERT INTO r08_session VALUES(?,'soak-rights',?,?)")
        .bind(
          createHash('sha256').update(rightsSession).digest('hex'),
          now,
          now + 900_000,
        ),
    ]);
    return now + 600_000;
  };
  let nextOperatorRenewal = await renewOperator();
  let etag;
  const scenarios = [
    ['member', () => member('/v1/me')],
    ['board', () => member('/v1/posts')],
    ['gallery', () => member('/v1/posts?kind=gallery')],
    ['comments', () => member(post + '/comments')],
    [
      'placements',
      () => fixture.fetch(new Request(fixture.origin + '/v1/placements')),
    ],
    ['search', () => member('/v1/posts?q=' + encodeURIComponent('合成'))],
    [
      'read',
      async () => {
        const url = 'https://synthetic.invalid/v1/content/r07-news';
        const response = await fixture.read(
          new Request(url, { headers: etag ? { 'if-none-match': etag } : {} }),
        );
        if (response.status === 200) etag = response.headers.get('etag');
        return response;
      },
    ],
    ['thread', () => member(post)],
    ['saved', () => member('/v1/posts?saved=1')],
    ['events', () => fixture.eventRead()],
    [
      'admin',
      () =>
        fixture.fetch(
          new Request(fixture.origin + '/v1/admin/dashboard', {
            headers: { cookie: 'astro_r08_staff=' + operatorSession },
          }),
        ),
    ],
  ];
  const staffPost = (area, auth, body) =>
    fixture.fetch(
      new Request(fixture.origin + '/v1/admin/' + area, {
        method: 'POST',
        headers: {
          origin: fixture.origin,
          'content-type': 'application/json',
          cookie: 'astro_r08_staff=' + auth,
        },
        body: JSON.stringify(body),
      }),
    );
  const rightsTarget = await studioDb
    .prepare(
      "SELECT h.id,h.revision,h.epoch,r.body FROM r04_head h JOIN r04_revision r ON r.id=h.id AND r.revision=h.revision WHERE h.id='r07-fact'",
    )
    .first();
  const rightsSource = JSON.parse(rightsTarget.body).sources[0];
  const checkpoints = [];
  async function backup() {
    const start = performance.now();
    const at = fixture.studio.clock();
    const archive = await snapshot(fixture, at);
    const manifest = JSON.parse(archive.body);
    if (
      manifest.databases.length !== 3 ||
      manifest.objects.length < 2 ||
      !manifest.seal
    )
      throw Error('Missing coordinated recovery proof');
    const saved = {
      generation: manifest.seal.generation,
      objects: manifest.objects.length,
      bytes: Buffer.byteLength(archive.body),
      captureMs: performance.now() - start,
    };
    if (!checkpoints.length) {
      const key = await crypto.subtle.generateKey('Ed25519', false, [
        'sign',
        'verify',
      ]);
      const protectedState = await fence.forRunner('backup-verifier', () =>
        sealProtection(fixture, archive.sha256, at + 1000, key.privateKey),
      );
      const restoreStart = performance.now();
      const recovered = await fence.forRunner('backup-verifier', () =>
        restore(
          () => isolatedIntegration({ events: true }),
          archive.body,
          archive.sha256,
          {
            protection: protectedState,
            publicKey: key.publicKey,
            minimumProtectionAt: at + 1000,
            coordinator: fixture,
          },
        ),
      );
      try {
        if ((await (await recovered.eventRead()).json()).items.length)
          throw Error('Restored event was reactivated');
        saved.restoreMs = performance.now() - restoreStart;
      } finally {
        await recovered.close();
      }
    }
    checkpoints.push(saved);
    out('checkpoints', checkpoints);
    return Response.json({ generation: saved.generation });
  }
  const rightsHold = () =>
    staffPost('rights', rightsSession, {
      action: 'rights-hold',
      id: rightsTarget.id,
      revision: rightsTarget.revision,
      epoch: rightsTarget.epoch,
      reason: 'controlled rights removal',
      check: {
        sourceId: rightsSource.id,
        document: rightsSource.documentVersion,
        excerpt: 'synthetic restriction',
      },
    });
  const periodic = [
    [
      'draft',
      (key) =>
        fixture.runDelivery('soak-draft.' + key, () =>
          fixture.studio.studio.prepare('r07-news', 'x'),
        ),
    ],
    ['upload', upload],
  ];
  const faultId = 'soak-injected-fault';
  const commands = {
    async execute({ index, phase }) {
      let selected;
      if (phase === 'normal' && index === (smoke ? 1 : 35))
        selected = ['backup', backup];
      else if (phase === 'normal' && index === (smoke ? 2 : 80))
        selected = ['rights', rightsHold];
      else
        selected =
          index % (smoke ? 5 : 100) === 0
            ? periodic[Math.floor(index / (smoke ? 5 : 100)) % periodic.length]
            : scenarios[index % scenarios.length];
      const [name, run] = selected;
      try {
        const reply = await run(index);
        if (!(reply instanceof Response)) return { name, state: reply.state };
        const headers = Object.fromEntries(reply.headers);
        const body = await reply.arrayBuffer();
        return { name, response: { status: reply.status, headers, body } };
      } catch (error) {
        if (name === 'backup') out('backup-error', { reason: error.message });
        return {
          name,
          type: error?.name,
          cause: error?.message === 'STUDIO_BUDGET' ? 'limited' : 'error',
        };
      }
    },
  };
  runners.push(
    isolatedRunner(fence, commands),
    isolatedRunner(fence, commands),
  );
  out('runners', {
    authority: process.pid,
    executors: runners.map(({ pid }) => pid),
  });
  let seq = 0;
  for (const phase of [
    {
      name: 'normal',
      durationMs: smoke ? 15_000 : 3_600_000,
      concurrency: 1,
      intervalMs: smoke ? 200 : 3000,
    },
    {
      name: 'peak',
      durationMs: smoke ? 5000 : 900_000,
      concurrency: 4,
      intervalMs: smoke ? 200 : 1200,
    },
    {
      name: 'recovery',
      durationMs: smoke ? 2000 : 120_000,
      concurrency: 1,
      intervalMs: smoke ? 200 : 2500,
    },
  ]) {
    const result = {
      phase,
      status: {},
      paths: {},
      failures: {},
      samples: 0,
      bytes: 0,
      latencies: [],
      processObservations: [],
    };
    const started = performance.now(),
      cpu = process.cpuUsage();
    let nextCheckpoint = started + 60_000;
    if (phase.name === 'peak') {
      const injected = await fixture.runDelivery(faultId, () => ({
        state: 'uncertain',
      }));
      if (
        injected.state !== 'completed' ||
        injected.value.state !== 'uncertain'
      )
        throw Error('Uncertain provider result was not recorded');
    }
    if (phase.name === 'recovery') {
      if (recoveryProbe) {
        const held = await fixture.budget.reserve(
          'probe.exhaust-discretionary',
          'protection',
          { d1Reads: 2_500_000 },
        );
        if (held.state !== 'reserved')
          throw Error('Cannot establish controlled budget pressure');
      }
      const tryReplay = () =>
        fixture.runDelivery(faultId, () => {
          throw Error('Repeated uncertain operation');
        });
      const replay = await tryReplay();
      if (replay.state !== 'duplicate')
        throw Error('Uncertain delivery replayed');
      const protectedWork = await fixture.budget.reserve(
        'probe.protection-headroom',
        'protection',
        { d1Reads: 1 },
      );
      const status = () =>
        fixture
          .read(new Request('https://synthetic.invalid/v1/content/r07-news'))
          .then((reply) => reply.status);
      const before = await status();
      nextOperatorRenewal = await renewOperator();
      const emergency = await staffPost('emergency', operatorSession, {
        action: 'stop',
        lane: 'all',
        reason: 'controlled budget pressure',
        recovery: 'review after recovery',
      });
      if (emergency.status !== 200)
        throw Error('Authorized emergency stop was unavailable');
      if (
        recoveryProbe &&
        (before !== 503 || protectedWork.state !== 'reserved')
      )
        throw Error('Unverified account protection boundary');
      const nextUtcDay = new Date(fixture.studio.clock());
      nextUtcDay.setUTCHours(24, 0, 0, 0);
      fixture.studio.advance(nextUtcDay.getTime());
      const heldAfterRollover = await status();
      const request = await staffPost('emergency', operatorSession, {
        action: 'request-resume',
        lane: 'all',
        reason: 'verified after budget rollover',
      });
      const requested = await request.json();
      const approval = requested.approval;
      const resume = (session) =>
        staffPost('emergency', session, {
          action: 'resume',
          lane: 'all',
          approval,
        });
      const self = await resume(operatorSession);
      const separate = await resume(approverSession);
      const selfApproval = self.status;
      const separateApproval = separate.status;
      const after = await status();
      const nextReplay = await tryReplay();
      out('recovery-controls', {
        before,
        heldAfterRollover,
        request: request.status,
        requestError: requested.error?.code,
        selfApproval,
        selfError: self.ok ? undefined : (await self.json()).error?.code,
        separateApproval,
        separateError: separate.ok
          ? undefined
          : (await separate.json()).error?.code,
        after,
        nextReplay: nextReplay.state,
        phase: fence.state().phase,
      });
      if (
        heldAfterRollover !== 503 ||
        request.status !== 202 ||
        selfApproval !== 409 ||
        separateApproval !== 200 ||
        after !== 200 ||
        nextReplay.state !== 'conflict'
      )
        throw Error('Failed to recover at synthetic budget rollover');
      result.recovery = {
        sameDayReplay: replay.state,
        nextDayReplay: nextReplay.state,
        protection: protectedWork.state,
        before,
        heldAfterRollover,
        selfApproval,
        separateApproval,
        after,
        emergency: emergency.status,
        clock: 'synthetic UTC rollover',
      };
    }
    while (performance.now() - started < phase.durationMs) {
      const pollStarted = performance.now();
      if (Date.now() >= nextRenewal) {
        const renewed = await fixture.memberFetch(
          'http://localhost/v1/session/refresh',
          { method: 'POST', headers: auth },
        );
        if (!renewed.ok) throw Error('Loopback session renewal failed');
        auth.authorization = 'Bearer ' + (await renewed.json()).access;
        nextRenewal = Date.now() + 2_700_000;
      }
      if (Date.now() >= nextOperatorRenewal)
        nextOperatorRenewal = await renewOperator();
      await Promise.all(
        Array.from({ length: phase.concurrency }, async () => {
          const index = seq++;
          const first = performance.now();
          let status,
            name = 'runner';
          try {
            const operation = await runners[index % runners.length].submit(
              'execute',
              fence.state().generation,
              { index, phase: phase.name },
            );
            name = operation.name;
            if (operation.cause) {
              status = operation.cause;
              const key = name + ':' + (operation.type ?? 'unknown');
              result.failures[key] = (result.failures[key] ?? 0) + 1;
            } else if (operation.response) {
              const response = operation.response;
              const body = Buffer.from(response.body);
              result.bytes += body.byteLength;
              const code =
                response.status >= 400 &&
                response.headers['content-type']?.includes('application/json')
                  ? JSON.parse(body.toString()).error?.code
                  : undefined;
              status =
                response.status === 304
                  ? 'notModified'
                  : response.status >= 200 && response.status < 300
                    ? 'ok'
                    : response.headers['x-astro-catalog-reason']
                      ? response.headers['x-astro-catalog-reason']
                      : code === 'integration_contended'
                        ? 'contended'
                        : response.status === 429 ||
                            /limit|budget|quota/u.test(code ?? '')
                          ? 'limited'
                          : 'http-' + response.status;
            } else {
              status =
                operation.state === 'completed'
                  ? 'ok'
                  : operation.state === 'limited'
                    ? 'limited'
                    : operation.state;
            }
          } catch (error) {
            status = error?.message === 'STUDIO_BUDGET' ? 'limited' : 'error';
            const type = /^[A-Za-z0-9_]{1,48}$/.test(error?.name)
              ? error.name
              : 'unknown';
            result.failures[name + ':' + type] =
              (result.failures[name + ':' + type] ?? 0) + 1;
          }
          result.latencies.push(performance.now() - first);
          result.samples++;
          result.status[status] = (result.status[status] ?? 0) + 1;
          result.paths[name] ??= {};
          result.paths[name][status] = (result.paths[name][status] ?? 0) + 1;
        }),
      );
      if (performance.now() >= nextCheckpoint) {
        result.processObservations.push({
          elapsedMs: performance.now() - started,
          rssBytes: process.memoryUsage.rss(),
          handles: process.getActiveResourcesInfo().length,
        });
        out('progress', {
          completed: samples,
          active: { ...result, latencies: undefined },
        });
        nextCheckpoint += 60_000;
      }
      if (process.memoryUsage.rss() > 850 * 1024 * 1024)
        throw Error('Local soak memory boundary');
      const pause = Math.min(
        phase.intervalMs - (performance.now() - pollStarted),
        phase.durationMs - (performance.now() - started),
      );
      if (pause > 0) await delay(pause);
    }
    const sorted = result.latencies.sort((a, b) => a - b);
    const elapsedMs = performance.now() - started;
    samples.push({
      ...result,
      latencies: undefined,
      elapsedMs,
      successfulPerSecond:
        (((result.status.ok ?? 0) + (result.status.notModified ?? 0)) * 1000) /
        elapsedMs,
      latencyMs: [0.5, 0.95, 0.99, 1].map(
        (p) => sorted[Math.ceil(p * sorted.length) - 1],
      ),
      nodeCpuUs: process.cpuUsage(cpu),
      rssBytes: process.memoryUsage.rss(),
    });
    out('result', {
      mode: 'local synthetic integration, no external operations',
      smoke,
      recoveryProbe,
      samples,
      receipts: (
        await fixture.studio.db
          .prepare(
            `SELECT outcome,COUNT(*) AS n,COUNT(actual) AS metered,
              SUM(json_extract(actual,'$.d1Reads')) AS reads,SUM(json_extract(actual,'$.d1Writes')) AS writes,
              SUM(json_extract(actual,'$.r2A')) AS r2A,SUM(json_extract(actual,'$.r2B')) AS r2B,
              SUM(json_extract(actual,'$.r2Bytes')) AS r2Bytes FROM r09_receipt GROUP BY outcome`,
          )
          .all()
      ).results,
      notes:
        'D1 accounting includes metered local bindings and the isolated member worker. R2 counters cover member requests. Elapsed and Node CPU are not Cloudflare telemetry. A controlled UTC rollover tests recovery without waiting for a real provider quota reset.',
    });
    console.log(JSON.stringify(samples.at(-1)));
  }
  if (samples[0].paths.backup?.ok !== 1 || samples[0].paths.rights?.ok !== 1)
    throw Error('Missing coordinated backup or protective rights evidence');
} finally {
  await Promise.all(runners.map((runner) => runner.close()));
  await fixture.close();
  fence.close();
}
