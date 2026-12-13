import { validateSourceUrl } from '../security';
import {
  type AstronomyContent,
  type ContentKind,
  channels,
  contentKinds,
  rightsActions,
  sourceClasses,
} from './contracts';

type RecordValue = Record<string, unknown>;
type Check = (value: unknown) => boolean;

const record = (value: unknown): value is RecordValue =>
  value !== null &&
  typeof value === 'object' &&
  Object.getPrototypeOf(value) === Object.prototype;
const shape = (
  value: unknown,
  fields: Readonly<Record<string, Check>>,
): boolean =>
  record(value) &&
  Object.keys(value).length === Object.keys(fields).length &&
  Object.entries(fields).every(
    ([key, check]) => Object.hasOwn(value, key) && check(value[key]),
  );
const oneOf =
  (choices: readonly string[]): Check =>
  (value) =>
    typeof value === 'string' && choices.includes(value);
const nullable =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);
const list =
  (check: Check, max: number, min = 0): Check =>
  (value) =>
    Array.isArray(value) &&
    value.length >= min &&
    value.length <= max &&
    value.every(check);
const plain = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= max &&
  value.trim() === value &&
  !/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(value);
const note = (value: unknown): value is string => plain(value, 1600);
const label = (value: unknown): value is string => plain(value, 240);
const id = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(value);
const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const integer =
  (min: number, max: number): Check =>
  (value) =>
    finite(value) &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max;
const revisionNumber = integer(1, 1_000_000);
const ids = list(id, 24);

export function isInstant(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
  )
    return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}
const date = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(value) &&
  isInstant(value + 'T00:00:00.000Z');
const window: Check = (value) =>
  record(value) &&
  shape(value, { start: isInstant, end: isInstant }) &&
  isInstant(value.start) &&
  isInstant(value.end) &&
  value.start <= value.end;

const link: Check = (value) => {
  if (
    !plain(value, 2048) ||
    !value.startsWith('https://') ||
    /[\s\\]/u.test(value)
  )
    return false;
  try {
    const parsed = new URL(value);
    const authority = value
      .slice('https://'.length)
      .split(/[/?#]/u, 1)[0]
      ?.toLowerCase();
    if (authority !== parsed.hostname && authority !== parsed.hostname + ':443')
      return false;
    validateSourceUrl(value, [parsed.hostname]);
    return !parsed.hostname
      .split('.')
      .some((part) => !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(part));
  } catch {
    return false;
  }
};
const source: Check = (value) =>
  shape(value, {
    id,
    policyVersion: id,
    documentVersion: id,
    sourceClass: oneOf(sourceClasses),
    originalUrl: link,
    publisher: label,
    locator: label,
    checkedAt: isInstant,
  });
const quantity: Check = (value) =>
  shape(value, {
    value: finite,
    unit: id,
    uncertainty: nullable((n) => finite(n) && n >= 0),
    method: nullable(label),
    referenceFrame: nullable(label),
  });
const claim: Check = (value) =>
  shape(value, {
    id,
    statementJa: note,
    nature: oneOf(['observation', 'interpretation', 'hypothesis']),
    verification: oneOf(['confirmed', 'unknown', 'ambiguous', 'conflicting']),
    evidenceIds: ids,
    measurements: list(
      (entry) => shape(entry, { evidenceId: id, quantity }),
      8,
    ),
  });
const revision: Check = (value) =>
  shape(value, {
    number: revisionNumber,
    previous: nullable(revisionNumber),
    change: oneOf(['initial', 'update', 'correction', 'withdrawal']),
    reasonJa: nullable(note),
    evidenceIds: ids,
    updatedAt: isInstant,
  });
const right: Check = (value) =>
  shape(value, {
    channel: oneOf(channels),
    action: oneOf(rightsActions),
    status: oneOf(['unknown', 'permitted', 'prohibited', 'revoked']),
    evidenceUrl: nullable(link),
    checkedAt: isInstant,
    expiresAt: nullable(isInstant),
    credit: nullable(label),
  });
const rights = list(right, channels.length * rightsActions.length);
export function validRights(value: unknown): boolean {
  return rights(value);
}
const media: Check = (value) =>
  shape(value, {
    id,
    kind: oneOf(['photo', 'illustration', 'composite', 'video']),
    sourceId: id,
    sourceUrl: link,
    originalUrl: nullable(link),
    ...(record(value) && Object.hasOwn(value, 'representativeUrl')
      ? { representativeUrl: nullable(link) }
      : {}),
    thumbnailUrl: nullable(link),
    owner: nullable(label),
    credit: nullable(label),
    width: nullable(integer(1, 100_000)),
    height: nullable(integer(1, 100_000)),
    capturedOn: nullable(date),
    instrument: nullable(label),
    rights,
  });
const calendarDate: Check = (value) => {
  if (
    !record(value) ||
    typeof value.value !== 'string' ||
    Object.keys(value).length !== 2
  )
    return false;
  switch (value.precision) {
    case 'year':
      return /^\d{4}$/.test(value.value);
    case 'month':
      return /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value.value);
    case 'day':
      return date(value.value);
    default:
      return false;
  }
};
const doi: Check = (v) => label(v) && /^10\.\d{4,9}\/[^\s]+$/.test(v);
const arxiv: Check = (v) =>
  label(v) && /^(?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v[1-9]\d*)?$/.test(v);
const detail: Record<ContentKind, Check> = {
  news: (v) => shape(v, { occurredOn: nullable(date) }),
  research: (v) =>
    shape(v, {
      identifiers: (x) =>
        shape(x, { doi: nullable(doi), arxiv: nullable(arxiv) }),
      review: oneOf(['preprint', 'peer-reviewed', 'unknown']),
      publishedVersion: nullable(label),
    }),
  'official-photo': (v) =>
    shape(v, {
      featuredMediaId: id,
      captionJa: nullable(note),
      objectIds: ids,
    }),
  'celestial-object': (v) =>
    shape(v, {
      identifiers: list(
        (x) =>
          shape(x, {
            catalog: oneOf(['M', 'NGC', 'IC', 'other']),
            designation: label,
          }),
        24,
        1,
      ),
      aliases: list(label, 24),
      classification: nullable(label),
      constellation: nullable(label),
      distanceClaimId: nullable(id),
      sizeClaimId: nullable(id),
    }),
  fact: (v) => shape(v, { topic: label, limitationsJa: nullable(note) }),
  history: (v) =>
    shape(v, {
      date: nullable(calendarDate),
      calendar: oneOf(['gregorian', 'other', 'unknown']),
      historicalLabelJa: nullable(label),
    }),
  mission: (v) =>
    shape(v, {
      missionId: id,
      milestone: oneOf([
        'planned',
        'delayed',
        'launched',
        'completed',
        'unknown',
      ]),
      launchWindow: nullable(window),
    }),
  phenomenon: (v) =>
    shape(v, {
      window: nullable(window),
      visibilityJa: nullable(note),
      region: nullable(label),
    }),
  'space-weather': (v) =>
    shape(v, {
      productId: id,
      mode: oneOf(['observed', 'forecast']),
      issuedAt: isInstant,
      window,
      metricClaimIds: ids,
    }),
  'observing-guide': (v) =>
    shape(v, {
      topic: label,
      level: oneOf(['beginner', 'intermediate', 'general']),
      conditionsJa: nullable(note),
    }),
  'seasonal-target': (v) =>
    shape(v, {
      objectIds: list(id, 24, 1),
      months: list(integer(1, 12), 12, 1),
      region: label,
      conditionsJa: nullable(note),
    }),
  equipment: (v) =>
    shape(v, { manufacturer: label, model: label, specificationClaimIds: ids }),
};

const unique = (keys: readonly unknown[]): boolean =>
  new Set(keys).size === keys.length;
const allKnown = (
  keys: readonly string[],
  known: ReadonlySet<string>,
): boolean => unique(keys) && keys.every((key) => known.has(key));

function references(content: AstronomyContent): boolean {
  const { sources, claims, media, revision: r, verification: v } = content;
  const sourceIds = new Set(sources.map((s) => s.id));
  const claimIds = new Set(claims.map((c) => c.id));
  const mediaIds = new Set(media.map((m) => m.id));
  if (
    sourceIds.size !== sources.length ||
    claimIds.size !== claims.length ||
    mediaIds.size !== media.length ||
    !sourceIds.has(content.primarySourceId) ||
    !allKnown(r.evidenceIds, sourceIds) ||
    !claims.every(
      (c) =>
        allKnown(c.evidenceIds, sourceIds) &&
        c.measurements.every((m) => c.evidenceIds.includes(m.evidenceId)) &&
        (c.verification !== 'confirmed' || c.evidenceIds.length > 0),
    ) ||
    !media.every((m) => sourceIds.has(m.sourceId)) ||
    !unique(content.tags)
  )
    return false;

  if (
    (r.number === 1) !== (r.change === 'initial') ||
    r.previous !== (r.number === 1 ? null : r.number - 1) ||
    (content.review === 'withdrawn') !== (r.change === 'withdrawal') ||
    ((r.change === 'correction' || r.change === 'withdrawal') &&
      (!r.reasonJa || !r.evidenceIds.length)) ||
    (content.publishedAt !== null && content.publishedAt > r.updatedAt) ||
    (v !== null &&
      (v.checkedAt < r.updatedAt || v.checkedAt >= v.validUntil)) ||
    ((content.review === 'verified' || content.review === 'withdrawn') &&
      (!v || !content.publishedAt || !r.evidenceIds.length))
  )
    return false;

  for (const grants of [content.textRights, ...media.map((m) => m.rights)]) {
    if (!unique(grants.map((r) => r.channel + ':' + r.action))) return false;
    if (
      grants.some(
        (r) =>
          (r.status === 'permitted' && !r.evidenceUrl) ||
          (r.expiresAt !== null && r.expiresAt <= r.checkedAt),
      )
    )
      return false;
  }

  switch (content.kind) {
    case 'official-photo':
      return (
        mediaIds.has(content.detail.featuredMediaId) &&
        unique(content.detail.objectIds)
      );
    case 'celestial-object': {
      const d = content.detail;
      return (
        unique(
          d.identifiers.map(
            (x) =>
              x.catalog +
              ':' +
              x.designation.normalize('NFKC').toUpperCase().replaceAll(' ', ''),
          ),
        ) &&
        unique(d.aliases) &&
        [d.distanceClaimId, d.sizeClaimId].every(
          (x) => x === null || claimIds.has(x),
        )
      );
    }
    case 'research':
      return (
        content.detail.review !== 'peer-reviewed' ||
        sources.some(
          (s) =>
            s.sourceClass === 'peer-reviewed-paper' &&
            r.evidenceIds.includes(s.id),
        )
      );
    case 'space-weather':
      return (
        allKnown(content.detail.metricClaimIds, claimIds) &&
        (content.detail.mode === 'observed'
          ? content.detail.issuedAt >= content.detail.window.end
          : content.detail.issuedAt <= content.detail.window.start)
      );
    case 'seasonal-target':
      return unique(content.detail.months) && unique(content.detail.objectIds);
    case 'equipment':
      return allKnown(content.detail.specificationClaimIds, claimIds);
    default:
      return true;
  }
}

export type DecodeResult =
  | { ok: true; content: AstronomyContent }
  | { ok: false; reason: 'size' | 'json' | 'shape' | 'references' };

/** Shared draft shape for acquisition before reference/approval review. */
export function validAstronomyDetail(
  kind: ContentKind,
  input: unknown,
): boolean {
  return detail[kind](input);
}

/** Untrusted JSON boundary. No URL is fetched by this module. */
export function decodeAstronomyContent(json: unknown): DecodeResult {
  if (typeof json !== 'string') return { ok: false, reason: 'shape' };
  if (
    json.length > 96 * 1024 ||
    new TextEncoder().encode(json).length > 96 * 1024
  )
    return { ok: false, reason: 'size' };
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'json' };
  }
  if (
    !record(value) ||
    typeof value.kind !== 'string' ||
    !Object.hasOwn(detail, value.kind)
  )
    return { ok: false, reason: 'shape' };
  const kind = value.kind as ContentKind;
  if (
    !contentKinds.includes(kind) ||
    !shape(value, {
      version: (n) => n === 1,
      id,
      locale: oneOf(['ja-JP']),
      kind: oneOf([kind]),
      titleJa: label,
      summaryJa: note,
      textOrigin: oneOf(['original-editorial', 'translated']),
      publishedAt: nullable(isInstant),
      review: oneOf(['draft', 'in-review', 'verified', 'withdrawn']),
      verification: nullable((v) =>
        shape(v, {
          checkedAt: isInstant,
          validUntil: isInstant,
          ruleVersion: id,
        }),
      ),
      revision,
      primarySourceId: id,
      sources: list(source, 24, 1),
      claims: list(claim, 24),
      media: list(media, 12),
      textRights: rights,
      tags: list(label, 16),
      detail: detail[kind],
    })
  )
    return { ok: false, reason: 'shape' };
  const content = value as AstronomyContent;
  return references(content)
    ? { ok: true, content }
    : { ok: false, reason: 'references' };
}
