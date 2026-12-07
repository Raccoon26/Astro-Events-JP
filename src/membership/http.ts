export interface CommunityEnv {
  DB: D1Database;
  MEDIA: R2Bucket;
  IDENTITY: Fetcher;
  IMAGE_DECODER: Fetcher;
  COMMUNITY_MODE?: string;
  STAFF_DIGEST?: string;
  BUDGET?: string;
  OPERATION_GATE?: Fetcher;
  APPEALS_MODE?: string;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export function reject(status: number, code: string): never {
  throw new HttpError(status, code);
}

export const json = (body: unknown, status = 200, headers?: HeadersInit) =>
  Response.json(body, {
    status,
    headers: {
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  });

export function db(
  env: CommunityEnv,
  sql: string,
  ...args: (number | string | null)[]
) {
  return env.DB.prepare(sql).bind(...args);
}

export function text(value: unknown, min: number, max: number) {
  if (typeof value !== 'string') return reject(400, 'invalid_text');
  const clean = value.trim().normalize('NFC');
  if (
    clean.length < min ||
    clean.length > max ||
    /[\p{Cc}\p{Cs}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(
      clean.replaceAll('\n', '').replaceAll('\t', ''),
    )
  ) {
    return reject(400, 'invalid_text');
  }
  return clean;
}

export function integer(value: unknown, fallback: number, max: number) {
  if (value == null) return fallback;
  if (typeof value !== 'string' && typeof value !== 'number')
    return reject(400, 'invalid_number');
  if (typeof value === 'string' && !/^(0|[1-9]\d*)$/.test(value))
    return reject(400, 'invalid_number');
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > max)
    return reject(400, 'invalid_number');
  return n;
}

export async function bytes(
  request: Request,
  limit: number,
): Promise<ArrayBuffer> {
  const declared = request.headers.get('content-length');
  if (
    declared !== null &&
    (!/^\d+$/.test(declared) || Number(declared) > limit)
  )
    return reject(413, 'too_large');
  const reader = request.body?.getReader();
  if (!reader) return reject(400, 'empty_body');
  const output = new Uint8Array(limit);
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return output.buffer.slice(0, total);
      if (total + value.length > limit) {
        await reader.cancel();
        return reject(413, 'too_large');
      }
      output.set(value, total);
      total += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function object(
  request: Request,
): Promise<Record<string, unknown>> {
  if (
    request.headers.get('content-type')?.split(';')[0]?.trim() !==
    'application/json'
  )
    return reject(415, 'json_required');
  const raw = await bytes(request, 16_384);
  try {
    const parsed: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(raw),
    );
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object')
      return reject(400, 'invalid_json');
    return parsed as Record<string, unknown>;
  } catch {
    return reject(400, 'invalid_json');
  }
}

export function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export async function hash(value: string | ArrayBuffer) {
  const bytes =
    typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export const bearer = (req: Request) =>
  /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('authorization') ?? '')?.[1];
export const normalizeSearch = (value: string) =>
  value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();

export const validUuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export async function operationOpen(
  env: CommunityEnv,
  lane: 'signup' | 'photo-upload' | 'community-write',
) {
  if (!env.OPERATION_GATE) return true;
  const result = await env.OPERATION_GATE.fetch(
    'https://operation-gate.invalid/' + lane,
  );
  return result.status === 204;
}
export function requestKey(request: Request) {
  const key = request.headers.get('idempotency-key');
  if (!key || !/^[A-Za-z0-9_-]{12,80}$/.test(key))
    return reject(400, 'request_key_required');
  return key;
}

export async function meter(
  env: CommunityEnv,
  scope: string,
  window: number,
  limit: number,
  errorStatus = 429,
) {
  const row = await db(
    env,
    'INSERT INTO usage VALUES (?, ?, 1) ON CONFLICT(scope,window) DO UPDATE SET total=total+1 WHERE total<? RETURNING total',
    scope,
    window,
    limit,
  ).first();
  if (!row)
    reject(
      errorStatus,
      errorStatus === 429 ? 'rate_limited' : 'budget_exhausted',
    );
}

export async function rate(env: CommunityEnv, owner: string, limit: number) {
  await meter(env, owner, Math.floor(Date.now() / 60_000), limit);
}
