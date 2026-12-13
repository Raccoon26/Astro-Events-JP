import { digest } from '../../collection/text';
import type { ContentKind, SourceClass } from '../contracts';
import { decodeAstronomyContent } from '../decode';
import type { NormalizedItem } from './normalize';

export type QuarantineItem = NormalizedItem & {
  id: string;
  sourceId: string;
  kind: ContentKind;
  sourceClass: SourceClass;
  approval: string;
  captureId: string;
  captureUrl: string;
  parserVersion: string;
  fetchedAt: number;
  fingerprint: string;
  change: 'new' | 'update' | 'correction' | 'refresh';
};

export async function identify(
  item: NormalizedItem,
  sourceId: string,
  kind: ContentKind,
) {
  const id = await digest(JSON.stringify([sourceId, kind, item.externalId]));
  return { id, fingerprint: await digest(canonical(item)) };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => JSON.stringify(k) + ':' + canonical(v))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}

/** Future editorial caller supplies Japanese copy. No translations or permissions are inferred here. */
export function toAstronomyDraft(
  item: QuarantineItem,
  copy: {
    titleJa: string;
    summaryJa: string;
    textOrigin: 'translated' | 'original-editorial';
  },
) {
  const when = new Date(item.fetchedAt).toISOString();
  const mappedDetail =
    item.detail ??
    (item.kind === 'news'
      ? { occurredOn: null }
      : item.kind === 'official-photo' && item.image
        ? { featuredMediaId: 'media-1', captionJa: null, objectIds: [] }
        : null);
  return decodeAstronomyContent(
    JSON.stringify({
      version: 1,
      id: item.id,
      kind: item.kind,
      locale: 'ja-JP',
      titleJa: copy.titleJa,
      summaryJa: copy.summaryJa,
      textOrigin: copy.textOrigin,
      publishedAt:
        item.published?.precision === 'instant' &&
        item.published.value &&
        item.published.value <= when
          ? item.published.value
          : null,
      review: 'draft',
      verification: null,
      revision: {
        number: 1,
        previous: null,
        change: 'initial',
        reasonJa: null,
        evidenceIds: [item.sourceId],
        updatedAt: when,
      },
      primarySourceId: item.sourceId,
      sources: [
        {
          id: item.sourceId,
          policyVersion: item.approval,
          documentVersion: item.fingerprint,
          sourceClass: item.sourceClass,
          originalUrl: item.originalUrl,
          publisher: item.publisher ?? item.sourceId,
          locator: 'capture ' + item.captureId,
          checkedAt: when,
        },
      ],
      claims: item.measurements.map((m, i) => ({
        id: 'claim-' + (i + 1),
        statementJa: '原資料の測定項目「' + m.label + '」',
        nature: 'observation',
        verification: 'unknown',
        measurements: [{ evidenceId: item.sourceId, quantity: m.quantity }],
        evidenceIds: [item.sourceId],
      })),
      media: item.image
        ? [
            {
              id: 'media-1',
              kind: 'photo',
              sourceId: item.sourceId,
              sourceUrl: item.image.pageUrl ?? item.originalUrl,
              originalUrl: item.image.originalUrl ?? null,
              representativeUrl: item.image.representativeUrl ?? null,
              thumbnailUrl: null,
              owner: item.image.owner,
              credit: item.image.credit,
              width: null,
              height: null,
              capturedOn:
                item.image.captured?.precision === 'day'
                  ? item.image.captured.value
                  : null,
              instrument: item.image.instrument,
              rights: [],
            },
          ]
        : [],
      textRights: [],
      tags: [],
      detail: mappedDetail,
    }),
  );
}
