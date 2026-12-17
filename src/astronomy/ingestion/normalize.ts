import { parseBoundedHtml } from '../../collection/html';
import { inScope, redirectUrl, safeUrl } from '../../collection/policy';
import { displayText } from '../../collection/text';
import { CollectionError, DEFAULT_LIMITS } from '../../collection/types';
import type { ContentKind, Quantity } from '../contracts';
import { isInstant, validAstronomyDetail } from '../decode';
import type { ParseProfile } from './sources';

export const pageLimit = 12;
export const parserVersion = 'dev-r03-1';
export const limits = {
  ...DEFAULT_LIMITS,
  maxBytes: 256 * 1024,
  maxNodes: 6000,
  maxDepth: 24,
  maxLinks: pageLimit,
  maxItems: pageLimit,
};
const credentialParameter =
  /^(?:api[-_]?key|key|access[-_]?token|token|signature|auth(?:orization)?|password|secret|x-amz-.+)$/i;
const hasCredentials = (url: URL) =>
  [...url.searchParams.keys()].some((key) => credentialParameter.test(key));
export type Dict = Record<string, unknown>;
export type DateEvidence = {
  raw: string;
  value: string | null;
  precision: 'day' | 'instant' | 'unknown';
};
export type ObservedValue = { label: string; quantity: Quantity };
export type UnverifiedImage = {
  url: string;
  representativeUrl: string | null;
  originalUrl: string | null;
  pageUrl: string | null;
  credit: string | null;
  licenseHint: string | null;
  rights: 'unknown' | 'restricted';
  owner: string | null;
  observatory: string | null;
  instrument: string | null;
  captured: DateEvidence | null;
};
export type RawItem = {
  key?: unknown;
  url?: unknown;
  title?: unknown;
  original?: unknown;
  language?: unknown;
  publisher?: unknown;
  published?: unknown;
  modified?: unknown;
  documentVersion?: unknown;
  correction?: unknown;
  creators?: unknown;
  detail?: unknown;
  measurements?: unknown;
  image?:
    | {
        url?: unknown;
        originalUrl?: unknown;
        pageUrl?: unknown;
        credit?: unknown;
        licenseHint?: unknown;
        owner?: unknown;
        observatory?: unknown;
        instrument?: unknown;
        captured?: unknown;
      }
    | undefined;
};
export type NormalizedItem = {
  externalId: string;
  originalUrl: string;
  title: string;
  originalText: string | null;
  language: string | null;
  publisher: string | null;
  creators: string[];
  published: DateEvidence | null;
  modified: DateEvidence | null;
  documentVersion: string | null;
  correction: string | null;
  detail: unknown;
  measurements: ObservedValue[];
  image: UnverifiedImage | null;
};
export const object = (v: unknown): Dict | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Dict) : null;
export const asText = (value: unknown, max = 1600): string | null => {
  if (typeof value !== 'string') return null;
  return (
    displayText(
      value.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, ' ').replace(/[<>]/gu, ' '),
      max,
    ) || null
  );
};
const day = (x: string) => isInstant(x + 'T00:00:00.000Z');
const months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
export function dateEvidence(input: unknown): DateEvidence | null {
  const raw = asText(input, 160);
  if (!raw) return null;
  if (/^\d{4}-\d\d-\d\d$/.test(raw) && day(raw))
    return { raw, value: raw, precision: 'day' };
  const iso =
    /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/u.exec(
      raw,
    );
  const rfc =
    /^(?:[A-Za-z]{3}, )?(\d{1,2}) ([A-Za-z]{3}) (\d{4}) (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d (?:GMT|UT|[+-](?:0\d|1[0-4])[0-5]\d)$/u.exec(
      raw,
    );
  const rfcMonth = rfc?.[2] ? months.indexOf(rfc[2]) + 1 : 0;
  const validRfc =
    rfc &&
    rfcMonth > 0 &&
    day(
      rfc[3] +
        '-' +
        String(rfcMonth).padStart(2, '0') +
        '-' +
        rfc[1]?.padStart(2, '0'),
    );
  if ((iso?.[1] && day(iso[1])) || validRfc) {
    const t = Date.parse(raw);
    if (Number.isFinite(t))
      return { raw, value: new Date(t).toISOString(), precision: 'instant' };
  }
  return { raw, value: null, precision: 'unknown' };
}

function originalText(value: unknown) {
  if (typeof value !== 'string') return null;
  const root = parseBoundedHtml(value.slice(0, 8192), { limits });
  const safeText = (node: (typeof root)[number]): string => {
    if (
      'name' in node &&
      ['script', 'style', 'noscript', 'iframe', 'template'].includes(
        String(node.name),
      )
    )
      return '';
    return 'children' in node
      ? node.children.map(safeText).join(' ')
      : node.type === 'text'
        ? node.data
        : '';
  };
  return asText(root.map(safeText).join(' '));
}

export function referenceUrl(
  value: unknown,
  base: URL,
  hosts: readonly string[],
): string | null {
  if (typeof value !== 'string' || !value || value.length > 4096) return null;
  try {
    const url = redirectUrl(value, base, hosts);
    return hasCredentials(url) ? null : url.href;
  } catch {
    return null;
  }
}

export function documentUrl(raw: string, profile: ParseProfile) {
  const origin = new URL(profile.documentOrigin);
  const url = safeUrl(raw, [origin.hostname]);
  if (
    url.origin !== origin.origin ||
    hasCredentials(url) ||
    !inScope(url, profile.documentPaths)
  )
    throw new CollectionError('unsafe-redirect');
  return url;
}

export function nextPage(
  value: string | null,
  base: URL,
  profile: ParseProfile,
): string | null {
  if (value === null) return null;
  const href = referenceUrl(value, base, [base.hostname]);
  if (!href) throw new CollectionError('unsafe-redirect');
  const next = documentUrl(href, profile);
  if (next.pathname !== base.pathname)
    throw new CollectionError('unsafe-redirect');
  const seen = new Set<string>();
  for (const [key, val] of next.searchParams) {
    const rule = Object.hasOwn(profile.pageParameters, key)
      ? profile.pageParameters[key]
      : undefined;
    if (
      seen.has(key) ||
      !rule ||
      val.length > 512 ||
      (rule === 'fixed'
        ? base.searchParams.get(key) !== val
        : !/^\d{1,5}$/.test(val) ||
          Number(val) <= Number(base.searchParams.get(key) ?? 0))
    )
      throw new CollectionError('parse-error');
    seen.add(key);
  }
  for (const key of base.searchParams.keys())
    if (!seen.has(key)) throw new CollectionError('parse-error');
  if (![...seen].some((k) => profile.pageParameters[k] === 'integer'))
    throw new CollectionError('parse-error');
  return next.href;
}

function measurements(value: unknown): ObservedValue[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 8)
    throw new CollectionError('parse-error');
  return value.map((entry) => {
    const item = object(entry),
      q = object(item?.quantity);
    const label = asText(item?.label, 80),
      unit = asText(q?.unit, 80),
      number = q?.value,
      uncertainty = q?.uncertainty ?? null;
    if (
      !label ||
      !unit ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(unit) ||
      typeof number !== 'number' ||
      !Number.isFinite(number) ||
      !(
        uncertainty === null ||
        (typeof uncertainty === 'number' &&
          Number.isFinite(uncertainty) &&
          uncertainty >= 0)
      )
    )
      throw new CollectionError('parse-error');
    return {
      label,
      quantity: {
        value: number,
        unit,
        uncertainty,
        method: asText(q?.method, 240),
        referenceFrame: asText(q?.referenceFrame, 240),
      },
    };
  });
}

export function normalizeItem(
  raw: RawItem,
  base: URL,
  profile: ParseProfile,
  kind: ContentKind,
): NormalizedItem {
  const originalUrl = referenceUrl(raw.url, base, profile.referenceHosts);
  const title = originalText(raw.title);
  const key = typeof raw.key === 'string' ? raw.key.trim() : '';
  if (key.length > 240 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(key))
    throw new CollectionError('parse-error');
  const externalId = key || originalUrl;
  if (!originalUrl || !title || !externalId)
    throw new CollectionError('parse-error');
  const detail = raw.detail ?? null;
  if (detail !== null && !validAstronomyDetail(kind, detail))
    throw new CollectionError('parse-error');
  const representativeUrl = referenceUrl(
    raw.image?.url,
    base,
    profile.imageHosts,
  );
  const originalImageUrl = referenceUrl(
    raw.image?.originalUrl,
    base,
    profile.imageHosts,
  );
  const imagePageUrl = referenceUrl(
    raw.image?.pageUrl,
    base,
    profile.referenceHosts,
  );
  const url = representativeUrl ?? originalImageUrl;
  const hint = asText(raw.image?.licenseHint, 180);
  const image = url
    ? {
        url,
        representativeUrl,
        originalUrl: originalImageUrl,
        pageUrl: imagePageUrl,
        credit: asText(raw.image?.credit, 240),
        licenseHint: hint,
        owner: asText(raw.image?.owner, 240),
        observatory: asText(raw.image?.observatory, 240),
        instrument: asText(raw.image?.instrument, 240),
        captured: dateEvidence(raw.image?.captured),
        rights: /^(?:restricted|all rights reserved|copyrighted)$/i.test(
          hint ?? '',
        )
          ? ('restricted' as const)
          : ('unknown' as const),
      }
    : null;
  return {
    externalId,
    originalUrl,
    title,
    originalText: originalText(raw.original),
    language: asText(raw.language, 40),
    publisher: asText(raw.publisher, 240),
    creators: Array.isArray(raw.creators)
      ? raw.creators.slice(0, 16).flatMap((x) => asText(x, 160) ?? [])
      : [],
    published: dateEvidence(raw.published),
    modified: dateEvidence(raw.modified),
    documentVersion: asText(raw.documentVersion, 120),
    correction: asText(raw.correction, 600),
    detail,
    measurements: measurements(raw.measurements),
    image,
  };
}
