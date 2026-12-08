import { parseScienceDocument } from '../astronomy/ingestion/adapters';
import { publicIPv4, USER_AGENT } from '../collection/policy';
import { robotsPolicy } from '../collection/robots';
import { decodeDocument, digest } from '../collection/text';
import { CollectionError } from '../collection/types';
import { openCapture, sealCapture } from './envelope';
import { trialRobots, trialRss, trialRssPath } from './trial-endpoint';
import {
  createTrialWorker,
  type TrialRun,
  trialSchemaFor,
} from './trial-worker';

export const trialHostname = 'astro-r10br2-fixture.33raccoon33.workers.dev';
const origin = 'https://' + trialHostname;
const sourceId = 'r10br4-workers-dev-fixture';
const feedUrl = origin + trialRssPath;
const maxBytes = 256 * 1024;
const dayMs = 86_400_000;
const maxArmAgeMs = 30 * 60_000;
const keyId = 'r10br4-temporary';

// IANA-assigned ARIN and RIPE space, narrowed to Cloudflare's published
// IPv6 edge prefixes for this fixed workers.dev endpoint.
export function publicTrialIPv6(raw: string): string | null {
  if (raw.length < 2 || raw.length > 39 || /[^0-9a-f:]/i.test(raw)) return null;
  try {
    const ip = new URL('https://[' + raw + ']/').hostname.slice(1, -1);
    return /^(?:2606:4700:|2a06:98c[0-7]:)/.test(ip) ? ip : null;
  } catch {
    return null;
  }
}

type Rrsets = { a: readonly string[]; aaaa: readonly string[] };
export function approvedRrsets({ a, aaaa }: Rrsets) {
  if (
    !Array.isArray(a) ||
    !Array.isArray(aaaa) ||
    a.length + aaaa.length < 1 ||
    a.length + aaaa.length > 32 ||
    !a.every((ip) => typeof ip === 'string' && publicIPv4(ip))
  )
    throw new CollectionError('dns-protection-unavailable');
  const v6 = aaaa.map((ip) =>
    typeof ip === 'string' ? publicTrialIPv6(ip) : null,
  );
  if (v6.some((ip) => ip === null))
    throw new CollectionError('dns-protection-unavailable');
  return JSON.stringify([[...new Set(a)].sort(), [...new Set(v6)].sort()]);
}

export const workersDevTrialSchema = [
  ...trialSchemaFor(true),
  "CREATE TABLE r10br4_arm (slot INTEGER PRIMARY KEY REFERENCES r10br2_slots(scheduled_at), armed_at INTEGER NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('https','pc-off')))",
  'CREATE TABLE r10br4_result (slot INTEGER PRIMARY KEY REFERENCES r10br2_slots(scheduled_at), result TEXT NOT NULL, completed_at INTEGER NOT NULL, v4 INTEGER, v6 INTEGER, capture_id TEXT)',
  'CREATE TABLE r10br4_quarantine (capture_id TEXT PRIMARY KEY, signed_body TEXT NOT NULL, parsed_items INTEGER NOT NULL)',
] as const;

export function exactTrialCron(slot: number) {
  if (!Number.isSafeInteger(slot) || slot <= 0 || slot % 60_000) return null;
  const utc = new Date(slot);
  if (!Number.isFinite(utc.getTime())) return null;
  return [
    utc.getUTCMinutes(),
    utc.getUTCHours(),
    utc.getUTCDate(),
    utc.getUTCMonth() + 1,
    '*',
  ].join(' ');
}

type TrialEnv = {
  TRIAL_DB?: D1Database;
  TRIAL_SIGNING_KEY?: string;
  TRIAL_VERIFY_KEY?: string;
};
type TrialIo = {
  resolve(signal: AbortSignal): Promise<Rrsets>;
  fetch(request: Request): Promise<Response>;
};

async function boundedText(response: Response, signal: AbortSignal) {
  const length = response.headers.get('Content-Length');
  const encoding = response.headers.get('Content-Encoding');
  if (encoding && encoding.toLowerCase() !== 'identity')
    throw new CollectionError('invalid-encoding');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes))
    throw new CollectionError('body-too-large');
  const reader = response.body?.getReader();
  if (!reader) throw new CollectionError('parse-error');
  const abort = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', abort, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const part = await reader.read();
      signal.throwIfAborted();
      if (part.done) break;
      size += part.value.length;
      if (size > maxBytes) throw new CollectionError('body-too-large');
      chunks.push(part.value);
    }
  } catch (error) {
    abort();
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return decodeDocument(bytes, response.headers.get('Content-Type') ?? '');
}

const activeSlot =
  'SELECT 1 FROM r10br2_slots s JOIN r10br4_arm a ON a.slot=s.scheduled_at WHERE s.scheduled_at=? AND s.started_at IS NOT NULL AND s.finished=0 AND a.mode=? AND a.armed_at=? AND EXISTS(SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=0)';

async function runTrial(
  run: TrialRun,
  env: TrialEnv,
  io: TrialIo,
  now: () => number,
) {
  const { db, slot, signal, reserveRequest } = run;
  const arm = await db
    .prepare('SELECT armed_at,mode FROM r10br4_arm WHERE slot=?')
    .bind(slot)
    .first<{ armed_at: number; mode: string }>();
  if (
    !arm ||
    arm.armed_at > slot ||
    slot - arm.armed_at >= maxArmAgeMs ||
    Math.floor(arm.armed_at / dayMs) !== Math.floor(slot / dayMs)
  )
    return;
  const check = async () => {
    signal.throwIfAborted();
    if (
      !(await db.prepare(activeSlot).bind(slot, arm.mode, arm.armed_at).first())
    )
      throw new CollectionError('policy-changed');
    signal.throwIfAborted();
  };
  const record = (status: string, v4 = 0, v6 = 0, id: string | null = null) =>
    db
      .prepare(
        'INSERT INTO r10br4_result SELECT ?,?,?,?,?,? WHERE EXISTS(' +
          activeSlot +
          ')',
      )
      .bind(slot, status, now(), v4, v6, id, slot, arm.mode, arm.armed_at);
  await check();
  if (arm.mode === 'pc-off') {
    await record('cron-only').run();
    return;
  }
  if (arm.mode !== 'https' || !env.TRIAL_SIGNING_KEY || !env.TRIAL_VERIFY_KEY)
    return;
  let previous: string | undefined;
  let v4 = 0;
  let v6 = 0;
  const acquire = async (path: '/robots.txt' | typeof trialRssPath) => {
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
    await check();
    requestSignal.throwIfAborted();
    const rrsets = await io.resolve(requestSignal);
    requestSignal.throwIfAborted();
    const snapshot = approvedRrsets(rrsets);
    if (previous !== undefined && previous !== snapshot)
      throw new CollectionError('dns-protection-unavailable');
    previous = snapshot;
    v4 = rrsets.a.length;
    v6 = rrsets.aaaa.length;
    await check();
    if (!(await reserveRequest()))
      throw new CollectionError('budget-exhausted');
    requestSignal.throwIfAborted();
    const url = origin + path;
    const response = await io.fetch(
      new Request(url, {
        method: 'GET',
        redirect: 'manual',
        cache: 'no-store',
        signal: requestSignal,
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Encoding': 'identity',
          Accept: path === '/robots.txt' ? 'text/plain' : 'application/rss+xml',
        },
      }),
    );
    try {
      if (
        response.redirected ||
        (response.url && response.url !== url) ||
        (response.status >= 300 && response.status < 400)
      )
        throw new CollectionError('unsafe-redirect');
      if (response.status !== 200) throw Error('http-' + response.status);
      const type = response.headers.get('Content-Type') ?? '';
      return { type, text: await boundedText(response, requestSignal) };
    } catch (error) {
      if (!response.body?.locked) void response.body?.cancel().catch(() => {});
      throw error;
    }
  };
  try {
    const decode = (key: string) =>
      Uint8Array.from(atob(key), (byte) => byte.charCodeAt(0));
    const [privateKey, publicKey] = await Promise.all([
      crypto.subtle.importKey(
        'pkcs8',
        decode(env.TRIAL_SIGNING_KEY),
        'Ed25519',
        false,
        ['sign'],
      ),
      crypto.subtle.importKey(
        'raw',
        decode(env.TRIAL_VERIFY_KEY),
        'Ed25519',
        false,
        ['verify'],
      ),
    ]);
    const robots = await acquire('/robots.txt');
    if (
      robots.text !== trialRobots ||
      !robotsPolicy(robots.text, feedUrl).allowed
    )
      throw new CollectionError('robots-denied');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const raw = await acquire(trialRssPath);
    if (raw.text !== trialRss) throw new CollectionError('parse-error');
    const approval = await digest(
      JSON.stringify([sourceId, feedUrl, slot, arm.armed_at]),
    );
    const id = await digest(JSON.stringify([sourceId, feedUrl, raw.text]));
    const capture = {
      id,
      sourceId,
      lane: 'astronomy',
      kind: 'news',
      approval,
      fetchedAt: now(),
      url: feedUrl,
      contentType: raw.type,
      content: raw.text,
    } as const;
    const wire = await sealCapture(capture, keyId, privateKey, now());
    const opened = await openCapture(
      wire,
      new Map([
        [
          keyId,
          {
            key: publicKey,
            lane: 'astronomy',
            notBefore: slot,
            notAfter: slot + 6 * 60_000,
          },
        ],
      ]),
      now(),
    );
    if (
      !opened ||
      opened.capture.id !== id ||
      opened.capture.sourceId !== sourceId ||
      opened.capture.kind !== 'news' ||
      opened.capture.url !== feedUrl ||
      opened.capture.approval !== approval
    )
      throw new CollectionError('policy-changed');
    const parsed = parseScienceDocument(
      opened.capture.content,
      opened.capture.contentType,
      feedUrl,
      {
        adapter: 'rss',
        kinds: ['news'],
        documentOrigin: origin,
        documentPaths: [trialRssPath],
        referenceHosts: [trialHostname],
        imageHosts: [],
        pageParameters: {},
        sourceClass: 'institutional-release',
      },
      'news',
      signal,
    );
    if (parsed.items.length !== 1 || parsed.nextUrl)
      throw new CollectionError('parse-error');
    await check();
    await db.batch([
      db
        .prepare(
          'INSERT OR IGNORE INTO r10br4_quarantine SELECT ?,?,? WHERE EXISTS(' +
            activeSlot +
            ')',
        )
        .bind(id, wire, parsed.items.length, slot, arm.mode, arm.armed_at),
      record('signed-quarantine', v4, v6, id),
    ]);
  } catch (error) {
    const safe =
      error instanceof CollectionError
        ? error.code
        : error instanceof Error && /^http-[1-5][0-9]{2}$/.test(error.message)
          ? error.message
          : signal.aborted
            ? 'aborted'
            : 'network-or-trial-failure';
    await record(safe, v4, v6).run();
  }
}

export function workersDevTrial(
  io: TrialIo,
  now = Date.now,
): ExportedHandler<TrialEnv> {
  return {
    fetch: () => new Response(null, { status: 404 }),
    async scheduled(event, env, ctx) {
      // Cloudflare can attach sub-minute precision or rewrite the trigger
      // expression. The non-public scheduled handler and the exact pre-armed
      // UTC minute in D1 are the authorization boundary.
      const scheduledTime = Math.floor(event.scheduledTime / 60_000) * 60_000;
      await createTrialWorker(
        (run) => runTrial(run, env, io, now),
        now,
        ({ scheduledTime }) => exactTrialCron(scheduledTime) !== null,
      ).scheduled?.(
        {
          cron: event.cron,
          scheduledTime,
          noRetry: () => event.noRetry(),
        },
        env,
        ctx,
      );
    },
  };
}
