import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import endpoint from '../src/unattended/trial-endpoint';
import { trialQueueConsumer } from '../src/unattended/trial-queue';
import {
  trialQueueScheduler,
  trialStageSchema,
} from '../src/unattended/trial-queue-scheduler';
import {
  approvedRrsets,
  exactTrialCron,
  publicTrialIPv6,
  trialDnsResolver,
  trialHostname,
  workersDevTrial,
  workersDevTrialSchema,
} from '../src/unattended/workers-dev-trial';

import { buildTrialQueue } from '../trials/r10br2/staged-bundle.mjs';

const slot = Date.parse('2026-12-08T15:40:00Z');
const dual = { a: ['104.18.32.7'], aaaa: ['2606:4700::6812:2007'] };
const header = { ENDPOINT_HOST: trialHostname };
let mf, db, env;

beforeAll(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {}',
      host: '127.0.0.1',
      port: 0,
      compatibilityDate: '2026-11-11',
      d1Databases: ['TRIAL_DB'],
    }),
  );
  db = await mf.getD1Database('TRIAL_DB');
  await db.batch(
    [...workersDevTrialSchema, trialStageSchema].map((sql) => db.prepare(sql)),
  );
  const pair = await crypto.subtle.generateKey('Ed25519', true, [
    'sign',
    'verify',
  ]);
  const encoding = (data) => Buffer.from(data).toString('base64');
  env = {
    TRIAL_DB: db,
    TRIAL_SIGNING_KEY: encoding(
      await crypto.subtle.exportKey('pkcs8', pair.privateKey),
    ),
    TRIAL_VERIFY_KEY: encoding(
      await crypto.subtle.exportKey('raw', pair.publicKey),
    ),
  };
});
afterAll(async () => mf?.dispose());
beforeEach(async () => {
  const clear = [
    'r10br5_stage',
    'r10br4_result',
    'r10br4_arm',
    'r10br4_quarantine',
    'r10br2_slots',
    'r10br2_control',
  ];
  await db.batch([
    ...clear.map((table) => db.prepare('DELETE FROM ' + table)),
    db.prepare('INSERT INTO r10br2_control VALUES(1,0)'),
    db
      .prepare('INSERT INTO r10br2_slots(ordinal,scheduled_at) VALUES(1,?)')
      .bind(slot),
  ]);
});
const arm = (mode, time = slot - 10_000) =>
  db
    .prepare('INSERT INTO r10br4_arm VALUES(?,?,?)')
    .bind(slot, time, mode)
    .run();
const result = () =>
  db.prepare('SELECT * FROM r10br4_result WHERE slot=?').bind(slot).first();
const run = (io, scheduledTime = slot, cron = exactTrialCron(slot)) =>
  workersDevTrial(io, () => slot + 2500).scheduled(
    { cron, scheduledTime },
    env,
  );

it('allows the assigned IPv6 edge and normalizes compressed notation', () => {
  expect(publicTrialIPv6('2606:4700:0000:0:0:0:6812:2007')).toBe(
    '2606:4700::6812:2007',
  );
  expect(publicTrialIPv6('2A06:98C4::1')).toBe('2a06:98c4::1');
  expect(approvedRrsets({ a: dual.a, aaaa: [] })).toContain(dual.a[0]);
  expect(approvedRrsets({ a: [], aaaa: dual.aaaa })).toContain(dual.aaaa[0]);
  expect(approvedRrsets(dual)).toBe(
    approvedRrsets({
      a: dual.a,
      aaaa: ['2606:4700:0000:0:0:0:6812:2007'],
    }),
  );
});

it('runs the packaged collector through native Workers fetch with bounded synthetic I/O', async () => {
  const bundle = await build({
    entryPoints: ['trials/r10br2/workers-dev-collector.ts'],
    bundle: true,
    format: 'esm',
    minify: true,
    write: false,
  });
  const calls = [];
  const core = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      host: '127.0.0.1',
      port: 0,
      compatibilityDate: '2026-11-11',
      compatibilityFlags: [
        'no_nodejs_compat',
        'no_nodejs_compat_v2',
        'global_fetch_strictly_public',
      ],
      script: bundle.outputFiles[0].text,
      d1Databases: ['TRIAL_DB'],
      bindings: {
        TRIAL_SIGNING_KEY: env.TRIAL_SIGNING_KEY,
        TRIAL_VERIFY_KEY: env.TRIAL_VERIFY_KEY,
      },
      async outboundService(request) {
        const url = new URL(request.url);
        calls.push(url.hostname + url.pathname);
        if (
          url.origin === 'https://cloudflare-dns.com' &&
          url.pathname === '/dns-query'
        ) {
          expect(url.searchParams.get('name')).toBe(trialHostname);
          const type = Number(url.searchParams.get('type'));
          expect([1, 28]).toContain(type);
          return Response.json(
            {
              Status: 0,
              TC: false,
              Question: [{ name: trialHostname, type }],
              Answer: [
                {
                  name: trialHostname,
                  type,
                  data: type === 1 ? dual.a[0] : dual.aaaa[0],
                },
              ],
            },
            { headers: { 'Content-Type': 'application/dns-json' } },
          );
        }
        expect(url.hostname).toBe(trialHostname);
        return endpoint.fetch(request, header);
      },
    }),
  );
  try {
    const active = Math.floor(Date.now() / 60_000) * 60_000;
    const native = await core.getD1Database('TRIAL_DB');
    await native.batch(workersDevTrialSchema.map((sql) => native.prepare(sql)));
    await native.batch([
      native.prepare('INSERT INTO r10br2_control VALUES(1,0)'),
      native
        .prepare('INSERT INTO r10br2_slots(ordinal,scheduled_at) VALUES(1,?)')
        .bind(active),
      native
        .prepare('INSERT INTO r10br4_arm VALUES(?,?,?)')
        .bind(active, active, 'https'),
    ]);
    await (await core.getWorker()).scheduled({
      cron: exactTrialCron(active),
      scheduledTime: new Date(active),
    });
    expect(
      await native.prepare('SELECT result, v4, v6 FROM r10br4_result').first(),
    ).toEqual({ result: 'signed-quarantine', v4: 1, v6: 1 });
    expect(calls).toEqual([
      'cloudflare-dns.com/dns-query',
      'cloudflare-dns.com/dns-query',
      trialHostname + '/robots.txt',
      'cloudflare-dns.com/dns-query',
      'cloudflare-dns.com/dns-query',
      trialHostname + '/r10br2/rss.xml',
    ]);
  } finally {
    await core.dispose();
  }
}, 20_000);

it('rejects the entire RRset if any answer is outside the trial address policy', () => {
  for (const ip of [
    '::',
    '::1',
    'fe80::1',
    'fc00::1',
    'ff02::1',
    '::ffff:192.0.2.1',
    '0:0:0:0:0:ffff:6812:2007',
    '64:ff9b::6812:2007',
    '2001::1',
    '2002::1',
    '2001:db8::1',
    '2620:4f:8000::1',
    '3fff::1',
    '3000::1',
    '2606:4700::1%7',
    '2606:4700::1::2',
    '2606:4700::192.0.2.1',
    '2606:4700::1\n',
  ]) {
    expect(publicTrialIPv6(ip)).toBeNull();
    expect(() =>
      approvedRrsets({ a: dual.a, aaaa: [...dual.aaaa, ip] }),
    ).toThrow();
  }
  expect(() => approvedRrsets({ a: ['127.0.0.1'], aaaa: dual.aaaa })).toThrow();
  expect(() => approvedRrsets({ a: [], aaaa: [] })).toThrow();
});

it('accepts only complete DNS replies for the fixed hostname and requested type', async () => {
  const answer = (type) => ({
    Status: 0,
    TC: false,
    Question: [{ name: trialHostname, type }],
    Answer: [
      {
        name: trialHostname + '.',
        type,
        data: type === 1 ? dual.a[0] : dual.aaaa[0],
      },
    ],
  });
  const wrap = (value) =>
    new Response(JSON.stringify(value), {
      headers: { 'Content-Type': 'application/dns-json' },
    });
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async (url) =>
    wrap(answer(Number(url.searchParams.get('type')))),
  );
  await expect(trialDnsResolver(fetcher)(signal)).resolves.toEqual(dual);
  expect(
    fetcher.mock.calls.map(([url, options]) => [
      url.hostname,
      url.searchParams.get('name'),
      options.redirect,
    ]),
  ).toEqual([
    ['cloudflare-dns.com', trialHostname, 'manual'],
    ['cloudflare-dns.com', trialHostname, 'manual'],
  ]);
  fetcher.mockImplementation(async (url) => {
    const type = Number(url.searchParams.get('type'));
    return wrap(type === 28 ? { ...answer(type), TC: true } : answer(type));
  });
  await expect(trialDnsResolver(fetcher)(signal)).rejects.toThrow();
  fetcher.mockImplementation(async (url) => {
    const type = Number(url.searchParams.get('type'));
    return wrap({
      ...answer(type),
      Answer: [{ name: 'other.workers.dev.', type, data: dual.a[0] }],
    });
  });
  await expect(trialDnsResolver(fetcher)(signal)).rejects.toThrow();
  fetcher.mockResolvedValue(
    new Response(null, {
      status: 302,
      headers: { Location: 'https://example.org/dns-query' },
    }),
  );
  await expect(trialDnsResolver(fetcher)(signal)).rejects.toThrow();
});

it('uses bounded UTF-8 JSON for both DNS record types', async () => {
  const signal = new AbortController().signal;
  const resolver = (body, contentType) =>
    trialDnsResolver(async (url) => {
      const type = Number(url.searchParams.get('type'));
      const json = JSON.stringify({
        Status: 0,
        TC: false,
        Question: [{ name: trialHostname, type }],
        Answer: [
          {
            name: trialHostname,
            type,
            data: type === 1 ? dual.a[0] : dual.aaaa[0],
          },
        ],
      });
      return new Response(body(json), {
        headers: { 'Content-Type': contentType },
      });
    })(signal);
  await expect(
    resolver((json) => json, 'application/dns-json; charset="utf-8"'),
  ).resolves.toEqual(dual);
  await expect(
    resolver((json) => json, 'application/dns-json; charset=shift_jis'),
  ).rejects.toMatchObject({ code: 'dns-protection-unavailable' });
  await expect(
    resolver(() => new Uint8Array([0xff]), 'application/dns-json'),
  ).rejects.toMatchObject({ code: 'dns-protection-unavailable' });
  await expect(
    resolver((json) => json + ' '.repeat(8192), 'application/dns-json'),
  ).rejects.toMatchObject({ code: 'dns-protection-unavailable' });
});

it('signs and quarantines the fixed feed once under duplicate scheduling', async () => {
  await arm('https');
  const io = {
    resolve: vi.fn(async () => dual),
    fetch: vi.fn(async (r) => endpoint.fetch(r, header)),
  };
  await Promise.all([run(io), run(io)]);
  expect(await result()).toMatchObject({
    result: 'signed-quarantine',
    v4: 1,
    v6: 1,
  });
  expect(
    await db.prepare('SELECT count(*) AS n FROM r10br4_quarantine').first('n'),
  ).toBe(1);
  expect(io.resolve).toHaveBeenCalledTimes(2);
  expect(
    io.fetch.mock.calls.map(([r]) => [
      new URL(r.url).pathname,
      r.method,
      r.redirect,
      r.headers.has('Cookie'),
      r.headers.has('Authorization'),
    ]),
  ).toEqual([
    ['/robots.txt', 'GET', 'manual', false, false],
    ['/r10br2/rss.xml', 'GET', 'manual', false, false],
  ]);
});

it('does not follow a redirect or issue another HTTPS call after DNS changes', async () => {
  await arm('https');
  const io = {
    resolve: vi
      .fn()
      .mockResolvedValueOnce(dual)
      .mockResolvedValue({ ...dual, aaaa: ['2606:4700::2'] }),
    fetch: vi.fn(async (r) => endpoint.fetch(r, header)),
  };
  await run(io);
  expect(await result()).toMatchObject({
    result: 'dns-protection-unavailable',
  });
  expect(io.fetch).toHaveBeenCalledTimes(1);
  await db.batch([
    db.prepare('DELETE FROM r10br4_result'),
    db.prepare('UPDATE r10br2_slots SET started_at=NULL,finished=0,requests=0'),
  ]);
  io.resolve.mockResolvedValue(dual);
  io.fetch.mockResolvedValue(
    new Response(null, {
      status: 302,
      headers: { Location: 'https://example.org/' },
    }),
  );
  await run(io);
  expect(await result()).toMatchObject({ result: 'unsafe-redirect' });
  expect(io.fetch).toHaveBeenCalledTimes(2);
});

it('keeps public ingress, stale authorization, cancellation and the independent PC slot isolated', async () => {
  const io = { resolve: vi.fn(), fetch: vi.fn() };
  expect(
    workersDevTrial(io).fetch(new Request('https://example.org/anything'))
      .status,
  ).toBe(404);
  await arm('pc-off');
  await run(io, slot - 60_000, '0 */3 * * *');
  expect(await result()).toBeNull();
  await db.prepare('UPDATE r10br2_control SET stopped=1').run();
  await run(io, slot + 1234, '40 15 8 DEC *');
  expect(await result()).toBeNull();
  await db.prepare('UPDATE r10br2_control SET stopped=0').run();
  await run(io, slot + 1234, '40 15 8 DEC *');
  expect(await result()).toMatchObject({ result: 'cron-only' });
  expect(io.resolve).not.toHaveBeenCalled();
  expect(io.fetch).not.toHaveBeenCalled();
  await db.batch([
    db.prepare('DELETE FROM r10br4_result'),
    db.prepare('UPDATE r10br4_arm SET armed_at=?').bind(slot - 31 * 60_000),
    db.prepare('UPDATE r10br2_slots SET started_at=NULL,finished=0,requests=0'),
  ]);
  await run(io);
  expect(await result()).toBeNull();
});

describe('bounded trial queue', () => {
  const createHarness = async (resolve = async () => dual) => {
    await arm('https');
    let now = slot + 1000;
    const pending = [];
    const hits = [];
    const bindings = {
      ...env,
      TRIAL_QUEUE: {
        send: async (work) => {
          pending.push(work);
        },
      },
    };
    const scheduler = trialQueueScheduler(() => now);
    const stage = trialQueueConsumer(
      {
        resolve,
        async fetch(req) {
          hits.push(new URL(req.url).pathname);
          return endpoint.fetch(req, header);
        },
      },
      () => now,
    );
    const start = () =>
      scheduler.scheduled({ scheduledTime: slot + 11_000 }, bindings);
    const deliver = (work) =>
      stage.queue({ messages: [{ body: work }] }, bindings);
    return {
      pending,
      hits,
      bindings,
      start,
      deliver,
      advance: (ms) => {
        now += ms;
      },
    };
  };

  it('runs all four queue deliveries and blocks duplicates and out-of-order messages', async () => {
    const { pending, hits, start, deliver, advance } = await createHarness();
    await Promise.all([start(), start()]);
    expect(pending).toHaveLength(1);
    await deliver({ ...pending[0], phase: 6 });
    for (const phase of [0, 2, 4, 6]) {
      const message = pending.shift();
      expect(message.phase).toBe(phase);
      advance(1100);
      await Promise.all([deliver(message), deliver(message)]);
    }
    expect(hits).toEqual(['/robots.txt', '/r10br2/rss.xml']);
    expect(pending).toHaveLength(0);
    expect(await result()).toMatchObject({
      result: 'signed-quarantine',
      v4: 1,
      v6: 1,
    });
    expect(
      await db.prepare('SELECT requests, finished FROM r10br2_slots').first(),
    ).toEqual({ requests: 2, finished: 1 });
    expect(
      await db.prepare('SELECT COUNT(*) AS n FROM r10br4_quarantine').first(),
    ).toEqual({ n: 1 });
    expect(
      await db.prepare('SELECT raw_text FROM r10br5_stage').first(),
    ).toEqual({ raw_text: null });
  });

  it('stops after approval changes while work is waiting in the queue', async () => {
    const { pending, hits, start, deliver } = await createHarness();
    await start();
    await deliver(pending.shift());
    await db.prepare('UPDATE r10br4_arm SET armed_at=armed_at+1').run();
    await deliver(pending.shift());
    expect(hits).toEqual(['/robots.txt']);
    expect(await result()).toBeNull();
  });

  it('does not reserve HTTPS if approval is revoked during a staged DNS lookup', async () => {
    const { pending, hits, start, deliver } = await createHarness(async () => {
      await db.prepare('UPDATE r10br2_control SET stopped=1 WHERE id=1').run();
      return dual;
    });
    await start();
    await deliver(pending.shift());
    expect(hits).toEqual([]);
    expect(await result()).toBeNull();
    expect(
      await db.prepare('SELECT requests, finished FROM r10br2_slots').first(),
    ).toEqual({ requests: 0, finished: 0 });
  });

  it('rejects expired and unrecognized message generations without egress', async () => {
    const { pending, hits, start, deliver, advance } = await createHarness();
    await start();
    const next = pending.shift();
    await deliver({ ...next, generation: next.generation + 1 });
    await deliver({ ...next, url: 'https://example.invalid/' });
    advance(30_000);
    await deliver(next);
    expect(hits).toEqual([]);
    expect(await result()).toBeNull();
  });

  it('fails closed after a reserved queue send is interrupted', async () => {
    const { bindings, start, hits } = await createHarness();
    bindings.TRIAL_QUEUE.send = async () => {
      throw Error('synthetic interruption');
    };
    await expect(start()).rejects.toThrow('synthetic interruption');
    await expect(start()).resolves.toBeUndefined();
    expect(hits).toEqual([]);
    expect(
      await db.prepare('SELECT requests, finished FROM r10br2_slots').first(),
    ).toEqual({ requests: 0, finished: 0 });
  });

  it('refuses to collect RSS when the complete DNS set changes between deliveries', async () => {
    const resolver = vi
      .fn()
      .mockResolvedValueOnce(dual)
      .mockResolvedValue({ a: ['1.1.1.1'], aaaa: dual.aaaa });
    const { pending, hits, start, deliver, advance } =
      await createHarness(resolver);
    await start();
    await deliver(pending.shift());
    advance(1100);
    await deliver(pending.shift());
    expect(hits).toEqual(['/robots.txt']);
    expect(await result()).toMatchObject({
      result: 'dns-protection-unavailable',
    });
  });
});

it('keeps capture and XML code behind deferred modules in the Queue deployment bundle', async () => {
  const { metafile } = await buildTrialQueue('trial-build-test');
  const outputs = metafile.outputs;
  const bootstrap = Object.keys(outputs).find((path) =>
    path.endsWith('/staged-consumer.js'),
  );
  expect(bootstrap).toBeDefined();
  const startup = new Set();
  const pending = [bootstrap];
  while (pending.length) {
    const path = pending.pop();
    if (startup.has(path)) continue;
    startup.add(path);
    for (const edge of outputs[path].imports) {
      if (edge.kind !== 'dynamic-import' && !edge.external)
        pending.push(edge.path);
    }
  }
  const loadedSources = [...startup].flatMap((path) =>
    Object.keys(outputs[path].inputs),
  );
  expect(loadedSources).toContain('src/unattended/trial-transport.ts');
  expect(loadedSources).not.toContain('src/unattended/trial-worker.ts');
  expect(loadedSources).not.toContain('src/operations/policy.ts');
  for (const file of [
    'src/unattended/envelope.ts',
    'src/unattended/trial-capture.ts',
    'src/unattended/trial-quarantine.ts',
    'src/collection/xml.ts',
  ]) {
    expect(loadedSources).not.toContain(file);
    expect(Object.keys(metafile.inputs)).toContain(file);
  }
});

it('defers capture and XML in the protected R10C Queue entrypoint', async () => {
  const { metafile } = await build({
    stdin: {
      contents: `
        import { protectedTrialConsumer } from './trials/r10c/protected-trial.ts';
        import { trialDnsResolver } from './src/unattended/trial-transport.ts';
        export default { queue: protectedTrialConsumer({resolve:trialDnsResolver(),fetch:(r)=>fetch(r)}) };
      `,
      resolveDir: process.cwd(),
    },
    outdir: 'dist/test-protected-queue',
    bundle: true,
    format: 'esm',
    platform: 'browser',
    splitting: true,
    minify: true,
    metafile: true,
    write: false,
  });
  const modules = metafile.outputs;
  const bootstrap = Object.keys(modules).find((path) =>
    path.endsWith('/stdin.js'),
  );
  expect(bootstrap).toBeDefined();
  const startup = new Set([bootstrap]);
  for (const path of startup) {
    for (const edge of modules[path].imports) {
      if (edge.kind !== 'dynamic-import' && !edge.external)
        startup.add(edge.path);
    }
  }
  const sources = [...startup].flatMap((path) =>
    Object.keys(modules[path].inputs),
  );
  expect(sources).toContain('src/unattended/trial-transport.ts');
  for (const file of [
    'src/unattended/workers-dev-trial.ts',
    'src/unattended/trial-capture.ts',
    'src/unattended/trial-quarantine.ts',
    'src/collection/xml.ts',
    'node_modules/saxes/saxes.js',
  ]) {
    expect(sources).not.toContain(file);
  }
  expect(Object.keys(metafile.inputs)).toContain('src/collection/xml.ts');
});
