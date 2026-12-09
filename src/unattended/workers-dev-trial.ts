import { publicIPv4, USER_AGENT } from '../collection/policy';
import { robotsPolicy } from '../collection/robots';
import { decodeDocument, digest } from '../collection/text';
import { CollectionError, DEFAULT_LIMITS } from '../collection/types';
import { scanXmlEntries } from '../collection/xml';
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

export type TrialEnv = {
  TRIAL_DB?: D1Database;
  TRIAL_SIGNING_KEY?: string;
  TRIAL_VERIFY_KEY?: string;
};
export type TrialIo = {
  resolve(signal: AbortSignal): Promise<Rrsets>;
  fetch(request: Request): Promise<Response>;
};

async function boundedText(
  response: Response,
  signal: AbortSignal,
  limit = maxBytes,
) {
  const length = response.headers.get('Content-Length');
  const encoding = response.headers.get('Content-Encoding');
  if (encoding && encoding.toLowerCase() !== 'identity')
    throw new CollectionError('invalid-encoding');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit))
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
      if (size > limit) throw new CollectionError('body-too-large');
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

function dnsAddresses(payload: unknown, type: 1 | 28): string[] {
  const same = (record: unknown) =>
    record !== null &&
    typeof record === 'object' &&
    'name' in record &&
    (record.name === trialHostname || record.name === trialHostname + '.') &&
    'type' in record &&
    record.type === type;
  if (
    payload === null ||
    typeof payload !== 'object' ||
    !('Status' in payload) ||
    payload.Status !== 0 ||
    !('TC' in payload) ||
    payload.TC !== false ||
    !('Question' in payload) ||
    !Array.isArray(payload.Question) ||
    payload.Question.length !== 1 ||
    !same(payload.Question[0])
  )
    throw new CollectionError('dns-protection-unavailable');
  if (!('Answer' in payload)) return [];
  if (!Array.isArray(payload.Answer) || payload.Answer.length > 32)
    throw new CollectionError('dns-protection-unavailable');
  return payload.Answer.map((answer: unknown) => {
    if (
      !same(answer) ||
      answer === null ||
      typeof answer !== 'object' ||
      !('data' in answer) ||
      typeof answer.data !== 'string'
    )
      throw new CollectionError('dns-protection-unavailable');
    return answer.data;
  });
}

export function trialDnsResolver(
  fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
) {
  return async (signal: AbortSignal): Promise<Rrsets> => {
    const resolve = async (type: 1 | 28) => {
      const url = new URL('https://cloudflare-dns.com/dns-query');
      url.searchParams.set('name', trialHostname);
      url.searchParams.set('type', String(type));
      const response = await fetcher(url, {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: {
          Accept: 'application/dns-json',
          'Accept-Encoding': 'identity',
        },
      });
      if (
        response.status !== 200 ||
        response.redirected ||
        (response.url && response.url !== url.href) ||
        response.headers.get('Content-Type')?.split(';')[0]?.trim() !==
          'application/dns-json'
      ) {
        void response.body?.cancel().catch(() => {});
        throw new CollectionError('dns-protection-unavailable');
      }
      return dnsAddresses(
        JSON.parse(await boundedText(response, signal, 8192)),
        type,
      );
    };
    try {
      const [a, aaaa] = await Promise.all([resolve(1), resolve(28)]);
      return { a, aaaa };
    } catch {
      throw new CollectionError('dns-protection-unavailable');
    }
  };
}

export async function acquireTrialResponse(
  path: '/robots.txt' | typeof trialRssPath,
  {
    io,
    signal,
    check,
    reserveRequest,
    recordDns,
  }: {
    io: TrialIo;
    signal: AbortSignal;
    check(): Promise<void>;
    reserveRequest(): Promise<boolean>;
    recordDns(snapshot: string, v4: number, v6: number): void;
  },
) {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
  await check();
  requestSignal.throwIfAborted();
  const rrsets = await io.resolve(requestSignal);
  requestSignal.throwIfAborted();
  const snapshot = approvedRrsets(rrsets);
  recordDns(snapshot, rrsets.a.length, rrsets.aaaa.length);
  await check();
  if (!(await reserveRequest())) throw new CollectionError('budget-exhausted');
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
}

export function verifyTrialRobots(text: string) {
  if (text !== trialRobots || !robotsPolicy(text, feedUrl).allowed)
    throw new CollectionError('robots-denied');
}

export function verifyTrialRss(text: string) {
  if (text !== trialRss) throw new CollectionError('parse-error');
}

export function importTrialKey(key: string, privateKey: boolean) {
  return crypto.subtle.importKey(
    privateKey ? 'pkcs8' : 'raw',
    Uint8Array.from(atob(key), (byte) => byte.charCodeAt(0)),
    'Ed25519',
    false,
    privateKey ? ['sign'] : ['verify'],
  );
}

async function trialIdentity(text: string, slot: number, armedAt: number) {
  return {
    approval: await digest(JSON.stringify([sourceId, feedUrl, slot, armedAt])),
    id: await digest(JSON.stringify([sourceId, feedUrl, text])),
  };
}

export async function sealTrialCapture(
  raw: { type: string; text: string },
  fetchedAt: number,
  slot: number,
  armedAt: number,
  key: CryptoKey,
  now: () => number,
) {
  verifyTrialRss(raw.text);
  const { id, approval } = await trialIdentity(raw.text, slot, armedAt);
  return sealCapture(
    {
      id,
      sourceId,
      lane: 'astronomy',
      kind: 'news',
      approval,
      fetchedAt,
      url: feedUrl,
      contentType: raw.type,
      content: raw.text,
    },
    keyId,
    key,
    now(),
  );
}

export async function verifyTrialCapture(
  wire: string,
  slot: number,
  armedAt: number,
  key: CryptoKey,
  now: number,
) {
  const opened = await openCapture(
    wire,
    new Map([
      [
        keyId,
        {
          key,
          lane: 'astronomy',
          notBefore: slot,
          notAfter: slot + 6 * 60_000,
        },
      ],
    ]),
    now,
  );
  if (!opened) throw new CollectionError('policy-changed');
  const capture = opened.capture;
  verifyTrialRss(capture.content);
  const { id, approval } = await trialIdentity(capture.content, slot, armedAt);
  if (
    capture.id !== id ||
    capture.sourceId !== sourceId ||
    capture.kind !== 'news' ||
    capture.url !== feedUrl ||
    capture.approval !== approval
  )
    throw new CollectionError('policy-changed');
  if (capture.contentType.split(';')[0]?.trim() !== 'application/rss+xml')
    throw new CollectionError('invalid-content-type');
  const parsed = scanXmlEntries(
    capture.content,
    { limits: DEFAULT_LIMITS },
    true,
  );
  if (
    parsed.root !== 'rss' ||
    parsed.rootUri !== '' ||
    parsed.entries.length !== 1 ||
    parsed.total !== 1 ||
    parsed.entries[0]?.name !== 'item' ||
    parsed.entries[0].uri !== '' ||
    parsed.truncated ||
    parsed.next !== null
  )
    throw new CollectionError('parse-error');
  return { id, parsedItems: parsed.entries.length };
}

export function trialFailure(error: unknown, signal: AbortSignal) {
  return error instanceof CollectionError
    ? error.code
    : error instanceof Error && /^http-[1-5][0-9]{2}$/.test(error.message)
      ? error.message
      : signal.aborted
        ? 'aborted'
        : 'network-or-trial-failure';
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
  const acquire = (path: '/robots.txt' | typeof trialRssPath) =>
    acquireTrialResponse(path, {
      io,
      signal,
      check,
      reserveRequest,
      recordDns(snapshot, a, aaaa) {
        if (previous !== undefined && previous !== snapshot)
          throw new CollectionError('dns-protection-unavailable');
        previous = snapshot;
        v4 = a;
        v6 = aaaa;
      },
    });
  try {
    const [privateKey, publicKey] = await Promise.all([
      importTrialKey(env.TRIAL_SIGNING_KEY, true),
      importTrialKey(env.TRIAL_VERIFY_KEY, false),
    ]);
    const robots = await acquire('/robots.txt');
    verifyTrialRobots(robots.text);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const raw = await acquire(trialRssPath);
    const wire = await sealTrialCapture(
      raw,
      now(),
      slot,
      arm.armed_at,
      privateKey,
      now,
    );
    const { id, parsedItems } = await verifyTrialCapture(
      wire,
      slot,
      arm.armed_at,
      publicKey,
      now(),
    );
    await check();
    await db.batch([
      db
        .prepare(
          'INSERT OR IGNORE INTO r10br4_quarantine SELECT ?,?,? WHERE EXISTS(' +
            activeSlot +
            ')',
        )
        .bind(id, wire, parsedItems, slot, arm.mode, arm.armed_at),
      record('signed-quarantine', v4, v6, id),
    ]);
  } catch (error) {
    await record(trialFailure(error, signal), v4, v6).run();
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
