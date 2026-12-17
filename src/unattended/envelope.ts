import { type ContentKind, contentKinds } from '../astronomy/contracts';
import { digest } from '../collection/text';

export type Lane = 'events' | 'astronomy';
export type Capture = {
  id: string;
  lane: Lane;
  kind: 'event' | ContentKind;
  sourceId: string;
  approval: string;
  fetchedAt: number;
  url: string;
  contentType: string;
  content: string;
};
export type KeyScope = {
  key: CryptoKey;
  lane: Lane;
  notBefore: number;
  notAfter: number;
};
const fixtureAudience = 'astro-r02-controlled-v1';
export const stagingScienceAudience = 'astro-r02-first-staging-science-v1';
type Audience = typeof fixtureAudience | typeof stagingScienceAudience;
const maxLifetime = 5 * 60_000;
const maxCaptureAge = 24 * 60 * 60_000;
const bytes = new TextEncoder();
const identifier = /^[A-Za-z0-9_-]{1,80}$/;
const sha = /^[0-9a-f]{64}$/;
const instant = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x > 0 && x < 8.64e15;
function record(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}
function validCapture(x: unknown): x is Capture {
  return (
    record(x) &&
    Object.keys(x).length === 9 &&
    typeof x.id === 'string' &&
    identifier.test(x.id) &&
    (x.lane === 'events'
      ? x.kind === 'event'
      : x.lane === 'astronomy' && contentKinds.some((k) => k === x.kind)) &&
    typeof x.sourceId === 'string' &&
    identifier.test(x.sourceId) &&
    typeof x.approval === 'string' &&
    sha.test(x.approval) &&
    instant(x.fetchedAt) &&
    typeof x.url === 'string' &&
    x.url.length <= 4096 &&
    x.url.startsWith('https://') &&
    !/[\s\\]/u.test(x.url) &&
    typeof x.contentType === 'string' &&
    /^[\x20-\x7e]{1,128}$/.test(x.contentType) &&
    typeof x.content === 'string' &&
    x.content.length > 0 &&
    bytes.encode(x.content).byteLength <= 256 * 1024
  );
}
function hex(input: ArrayBuffer) {
  return Array.from(new Uint8Array(input), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
function unhex(input: string) {
  return Uint8Array.from(input.match(/.{2}/g) ?? [], (s) =>
    Number.parseInt(s, 16),
  );
}
function signedPart(
  audience: Audience,
  keyId: string,
  at: number,
  bodyHash: string,
) {
  return bytes.encode(
    JSON.stringify([audience, keyId, at, at + maxLifetime, bodyHash]),
  );
}
export function packCapture(capture: Capture) {
  if (!validCapture(capture)) throw Error('R02_INVALID_CAPTURE');
  const {
    id,
    lane,
    kind,
    sourceId,
    approval,
    fetchedAt,
    url,
    contentType,
    content,
  } = capture;
  const body = JSON.stringify({
    id,
    lane,
    kind,
    sourceId,
    approval,
    fetchedAt,
    url,
    contentType,
    content,
  });
  if (bytes.encode(body).byteLength > 320 * 1024)
    throw Error('R02_INVALID_CAPTURE');
  return body;
}

export async function sealCapture(
  capture: Capture,
  keyId: string,
  key: CryptoKey,
  now: number,
  audience: Audience = fixtureAudience,
) {
  if (
    !identifier.test(keyId) ||
    !instant(now) ||
    capture.fetchedAt > now ||
    key.type !== 'private'
  )
    throw Error('R02_SIGNING_SCOPE');
  const body = packCapture(capture),
    bodyHash = await digest(body);
  const signature = await crypto.subtle.sign(
    'Ed25519',
    key,
    signedPart(audience, keyId, now, bodyHash),
  );
  return JSON.stringify({
    audience,
    keyId,
    issuedAt: now,
    bodyHash,
    body,
    signature: hex(signature),
  });
}

/** The receiver selects the audience from its trusted database context. */
export async function openCapture(
  wire: string,
  keys: ReadonlyMap<string, KeyScope>,
  now: number,
  audience: Audience = fixtureAudience,
) {
  if (
    !instant(now) ||
    typeof wire !== 'string' ||
    wire.length > 2 * 1024 * 1024 ||
    bytes.encode(wire).byteLength > 2 * 1024 * 1024
  )
    return null;
  try {
    const e: unknown = JSON.parse(wire);
    if (
      !record(e) ||
      Object.keys(e).length !== 6 ||
      e.audience !== audience ||
      typeof e.keyId !== 'string' ||
      !identifier.test(e.keyId) ||
      !instant(e.issuedAt) ||
      e.issuedAt > now ||
      now - e.issuedAt >= maxLifetime ||
      typeof e.bodyHash !== 'string' ||
      !sha.test(e.bodyHash) ||
      typeof e.body !== 'string' ||
      typeof e.signature !== 'string' ||
      !/^[0-9a-f]{128}$/.test(e.signature)
    )
      return null;
    const scope = keys.get(e.keyId);
    if (
      !scope ||
      scope.key.type !== 'public' ||
      !instant(scope.notBefore) ||
      !instant(scope.notAfter) ||
      e.issuedAt < scope.notBefore ||
      now >= scope.notAfter
    )
      return null;
    if (
      !(await crypto.subtle.verify(
        'Ed25519',
        scope.key,
        unhex(e.signature),
        signedPart(audience, e.keyId, e.issuedAt, e.bodyHash),
      )) ||
      (await digest(e.body)) !== e.bodyHash
    )
      return null;
    const capture: unknown = JSON.parse(e.body);
    if (
      !validCapture(capture) ||
      capture.lane !== scope.lane ||
      capture.fetchedAt > e.issuedAt ||
      now - capture.fetchedAt >= maxCaptureAge ||
      e.body !== packCapture(capture)
    )
      return null;
    return { capture, bodyHash: e.bodyHash };
  } catch {
    return null;
  }
}
