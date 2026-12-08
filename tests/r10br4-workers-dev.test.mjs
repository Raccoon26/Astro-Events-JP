import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import endpoint from '../src/unattended/trial-endpoint';
import {
  approvedRrsets,
  exactTrialCron,
  publicTrialIPv6,
  trialDnsResolver,
  trialHostname,
  workersDevTrial,
  workersDevTrialSchema,
} from '../src/unattended/workers-dev-trial';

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
  await db.batch(workersDevTrialSchema.map((sql) => db.prepare(sql)));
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
