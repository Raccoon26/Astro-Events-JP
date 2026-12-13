import type {
  AstronomyContent,
  Media,
  Quantity,
  Right,
  SourceClass,
} from '../contracts';
import { isInstant, validRights } from '../decode';

export const objectClasses = [
  'galaxy',
  'nebula',
  'cluster',
  'star',
  'planet',
  'dwarf-planet',
  'natural-satellite',
  'comet',
  'asteroid',
  'other',
] as const;
export const contentId = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(v);
export const sha256 = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
export const plain = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= max &&
  value.trim() === value &&
  !/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(value);
export function link(value: unknown): value is string {
  if (
    !plain(value, 2048) ||
    !value.startsWith('https://') ||
    /[\s\\]/u.test(value)
  )
    return false;
  try {
    const parsed = new URL(value);
    const authority = value.slice(8).split(/[/?#]/, 1)[0]?.toLowerCase();
    return (
      (authority === parsed.hostname ||
        authority === parsed.hostname + ':443') &&
      /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(parsed.hostname) &&
      !/^\d+(?:\.\d+)+$/.test(parsed.hostname) &&
      !/\.(?:local|internal|localhost)$/.test(parsed.hostname) &&
      [...parsed.searchParams.keys()].every(
        (k) =>
          !/^(?:key|api[_-]?key|token|access[_-]?token|signature|auth|secret|x-amz-.+)$/i.test(
            k,
          ),
      )
    );
  } catch {
    return false;
  }
}

export type EditorialInput = {
  explanationJa: string | null;
  limitationsJa: string | null;
  terminology: { term: string; explanationJa: string; sourceId: string }[];
  relatedObjectIds: string[];
  photoDetails: {
    id: string;
    observatory: string | null;
    thumbnailRights: Right[];
  }[];
};

export type EvidenceCheck = {
  target: string;
  sourceId: string;
  document: string;
  excerpt: string;
  interpretation: 'supports' | 'qualifies' | 'contradicts';
};

export type SourcePermission = {
  id: string;
  version: string;
  validUntil: string;
  classes: SourceClass[];
};
export const emptyInput: EditorialInput = {
  explanationJa: null,
  limitationsJa: null,
  terminology: [],
  relatedObjectIds: [],
  photoDetails: [],
};

const unitScale = new Map<string, { dimension: string; factor: number }>([
  ['m', { dimension: 'length', factor: 1 }],
  ['km', { dimension: 'length', factor: 1000 }],
  ['au', { dimension: 'length', factor: 149597870700 }],
  ['pc', { dimension: 'length', factor: 3.085677581491367e16 }],
  ['kpc', { dimension: 'length', factor: 3.085677581491367e19 }],
  ['ly', { dimension: 'length', factor: 9460730472580800 }],
  ['s', { dimension: 'time', factor: 1 }],
  ['h', { dimension: 'time', factor: 3600 }],
  ['kg', { dimension: 'mass', factor: 1 }],
  ['K', { dimension: 'temperature', factor: 1 }],
  ['Hz', { dimension: 'frequency', factor: 1 }],
  ['deg', { dimension: 'angle', factor: 1 }],
  ['Kp', { dimension: 'geomagnetic-index', factor: 1 }],
  ['mag', { dimension: 'magnitude', factor: 1 }],
  ['count', { dimension: 'count', factor: 1 }],
]);

export function scaleQuantity(quantity: Quantity) {
  const rule = unitScale.get(quantity.unit);
  if (!rule) return null;
  const value = quantity.value * rule.factor;
  const error =
    quantity.uncertainty === null ? null : quantity.uncertainty * rule.factor;
  return Number.isFinite(value) &&
    (error === null || Number.isFinite(error)) &&
    (quantity.unit !== 'Kp' || (value >= 0 && value <= 9))
    ? {
        dimension: rule.dimension,
        value,
        error,
        factor: rule.factor,
        rule: 'scale-v1',
      }
    : null;
}

export const searchTerm = (value: string) =>
  value.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ');
const compact = (value: string) => searchTerm(value).replace(/\s+/gu, '');
function catalogId(catalog: string, designation: string) {
  return catalog === 'other'
    ? compact(designation)
    : catalog.toLowerCase() + compact(designation).replace(/^0+(?=\d)/u, '');
}
export function identifiers(content: AstronomyContent): string[] {
  if (content.kind === 'celestial-object')
    return content.detail.identifiers.map(
      ({ catalog, designation }) => 'object:' + catalogId(catalog, designation),
    );
  if (content.kind === 'research') {
    const { doi, arxiv } = content.detail.identifiers;
    return [
      ...(doi ? ['doi:' + doi.toLowerCase()] : []),
      ...(arxiv ? ['arxiv:' + arxiv.replace(/v[1-9]\d*$/u, '')] : []),
    ];
  }
  return [];
}
export function terms(content: AstronomyContent) {
  const aliases =
    content.kind === 'celestial-object' ? content.detail.aliases : [];
  return [
    ...new Set(
      [
        content.titleJa,
        ...content.titleJa.split(/\s+/u),
        ...aliases,
        ...content.tags,
        ...identifiers(content).map((key) => key.slice(key.indexOf(':') + 1)),
      ]
        .map(searchTerm)
        .filter((term) => plain(term, 240)),
    ),
  ];
}
export function queryTerm(text: string) {
  const t = searchTerm(text),
    match = /^(m|messier|ngc|ic)\s*0*(\d+)([a-z]?)$/u.exec(t);
  return match?.[1] && match[2]
    ? (match[1] === 'messier' ? 'm' : match[1]) + match[2] + (match[3] ?? '')
    : t;
}
export function related(content: AstronomyContent, extra: EditorialInput) {
  return [
    ...new Set([
      ...extra.relatedObjectIds,
      ...(content.kind === 'official-photo' ||
      content.kind === 'seasonal-target'
        ? content.detail.objectIds
        : []),
    ]),
  ];
}

function measurements(content: AstronomyContent) {
  const holds: string[] = [];
  for (const c of content.claims) {
    const values = c.measurements.map((m) => ({
      scaled: scaleQuantity(m.quantity),
      quantity: m.quantity,
    }));
    if (values.some((v) => v.scaled === null)) holds.push('unit:' + c.id);
    for (const [i, a] of values.entries()) {
      for (const b of values.slice(i + 1)) {
        if (!a.scaled || !b.scaled) continue;
        const context =
          a.scaled.dimension === b.scaled.dimension &&
          a.quantity.referenceFrame === b.quantity.referenceFrame &&
          a.quantity.method === b.quantity.method;
        const agree =
          context &&
          Math.abs(a.scaled.value - b.scaled.value) <=
            (a.scaled.error ?? 0) +
              (b.scaled.error ?? 0) +
              Math.max(Math.abs(a.scaled.value), Math.abs(b.scaled.value)) *
                1e-14;
        if (!agree) holds.push('measurement-conflict:' + c.id);
      }
    }
  }
  return holds;
}

/** Automatic holds. Human evidence and editorial authorization are enforced in the store. */
export function automaticHolds(
  content: AstronomyContent,
  extra: EditorialInput,
) {
  const holds = new Set(measurements(content));
  if (
    content.claims.some(
      (c) => c.verification === 'ambiguous' || c.verification === 'conflicting',
    )
  )
    holds.add('unresolved-claim');
  if (!content.publishedAt || !safeEvidenceUrls(content, extra))
    holds.add('dates-or-url');
  if (content.kind === 'celestial-object') {
    const d = content.detail;
    if (
      d.classification !== null &&
      !objectClasses.some((c) => c === d.classification)
    )
      holds.add('classification');
    for (const id of [d.distanceClaimId, d.sizeClaimId]) {
      if (
        id &&
        !content.claims
          .find((c) => c.id === id)
          ?.measurements.some(
            (m) => scaleQuantity(m.quantity)?.dimension === 'length',
          )
      )
        holds.add('distance-size');
    }
  }
  if (content.kind === 'research') {
    const d = content.detail;
    const version = d.identifiers.arxiv?.match(/v[1-9]\d*$/u)?.[0];
    if (
      (!d.identifiers.doi && !d.identifiers.arxiv) ||
      !d.publishedVersion ||
      (d.review === 'preprint' && (!version || version !== d.publishedVersion))
    )
      holds.add('research-version');
  }
  if (
    content.kind === 'history' &&
    content.detail.calendar !== 'gregorian' &&
    content.detail.date
  )
    holds.add('calendar');
  return [...holds];
}

export function safeEvidenceUrls(
  content: AstronomyContent,
  extra: EditorialInput,
) {
  return (
    content.sources.every((s) => link(s.originalUrl)) &&
    content.media.every((m) =>
      [
        m.sourceUrl,
        m.originalUrl,
        m.thumbnailUrl,
        m.representativeUrl ?? null,
      ].every((u) => u === null || link(u)),
    ) &&
    [
      ...content.textRights,
      ...content.media.flatMap((m) => m.rights),
      ...extra.photoDetails.flatMap((m) => m.thumbnailRights),
    ].every((r) => r.evidenceUrl === null || link(r.evidenceUrl))
  );
}

export function validEvidence(
  content: AstronomyContent,
  input: EditorialInput,
  checks: EvidenceCheck[],
) {
  const targets = new Set(['document', ...content.claims.map((c) => c.id)]);
  const good = (e: EvidenceCheck) =>
    e.interpretation === 'supports' || e.interpretation === 'qualifies';
  if (
    !Array.isArray(checks) ||
    checks.length > 36 ||
    checks.some(
      (e) =>
        !e ||
        !targets.has(e.target) ||
        !['supports', 'qualifies', 'contradicts'].includes(e.interpretation) ||
        !plain(e.excerpt, 1200) ||
        !content.sources.some(
          (s) => s.id === e.sourceId && s.documentVersion === e.document,
        ),
    )
  )
    return false;
  const primary = content.sources.find((s) => s.id === content.primarySourceId);
  if (
    !checks.some(
      (e) => e.target === 'document' && e.sourceId === primary?.id && good(e),
    )
  )
    return false;
  const authorizes = (sourceId: string) =>
    checks.some((e) => e.sourceId === sourceId && good(e));
  if (
    !input.terminology.every((t) => authorizes(t.sourceId)) ||
    content.revision.evidenceIds.some((id) => !authorizes(id)) ||
    checks.some((e) => e.interpretation === 'contradicts')
  )
    return false;
  return content.claims.every(
    (c) =>
      c.evidenceIds.length > 0 &&
      c.evidenceIds.every((id) =>
        checks.some(
          (e) =>
            e.target === c.id &&
            e.sourceId === id &&
            e.interpretation === 'supports' &&
            content.sources.some(
              (s) =>
                s.id === id &&
                s.sourceClass !== 'news-report' &&
                s.sourceClass !== 'editorial' &&
                (c.nature !== 'observation' ||
                  s.sourceClass !== 'manufacturer-document' ||
                  content.kind === 'equipment'),
            ),
        ),
      ),
  );
}

export function forThumbnail(m: Media, extra: EditorialInput): Media {
  return {
    ...m,
    rights: [
      ...m.rights.filter((r) => r.channel === 'source-link'),
      ...(extra.photoDetails
        .find((p) => p.id === m.id)
        ?.thumbnailRights.filter((r) => r.channel !== 'source-link') ?? []),
    ],
  };
}

export function validEditorial(
  extra: EditorialInput,
  content: AstronomyContent,
) {
  if (!extra || typeof extra !== 'object' || Object.keys(extra).length !== 5)
    return false;
  const {
    explanationJa,
    limitationsJa,
    terminology,
    relatedObjectIds,
    photoDetails,
  } = extra;
  const note = (x: unknown) => x === null || plain(x, 1600);
  const labels = (v: unknown) => v === null || plain(v, 240);
  return (
    note(explanationJa) &&
    note(limitationsJa) &&
    Array.isArray(terminology) &&
    terminology.length <= 12 &&
    terminology.every(
      (t) =>
        t &&
        Object.keys(t).length === 3 &&
        plain(t.term, 120) &&
        plain(t.explanationJa, 240) &&
        content.sources.some((s) => s.id === t.sourceId),
    ) &&
    Array.isArray(relatedObjectIds) &&
    relatedObjectIds.length <= 12 &&
    relatedObjectIds.every(contentId) &&
    Array.isArray(photoDetails) &&
    photoDetails.length <= content.media.length &&
    new Set(photoDetails.map((m) => m?.id)).size === photoDetails.length &&
    photoDetails.every(
      (m) =>
        m &&
        Object.keys(m).length === 3 &&
        content.media.some((a) => a.id === m.id) &&
        labels(m.observatory) &&
        Array.isArray(m.thumbnailRights) &&
        validRights(m.thumbnailRights) &&
        m.thumbnailRights.every((r) => r.channel !== 'source-link'),
    )
  );
}

export function sourcePermission(p: SourcePermission) {
  return (
    p &&
    contentId(p.id) &&
    contentId(p.version) &&
    isInstant(p.validUntil) &&
    Array.isArray(p.classes) &&
    p.classes.length > 0
  );
}
