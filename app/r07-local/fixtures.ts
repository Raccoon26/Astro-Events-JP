import { catalogFixtureSchema } from '../../src/astronomy/catalog/schema';
import {
  type EditorialInput,
  emptyInput,
} from '../../src/astronomy/catalog/science';
import { AstronomyCatalog } from '../../src/astronomy/catalog/store';
import {
  type AstronomyContent,
  type Claim,
  type ContentKind,
  contentKinds,
  type DetailByKind,
  type Right,
} from '../../src/astronomy/contracts';
import { scienceFixtureSchema } from '../../src/astronomy/ingestion/quarantine';
import { studioSchema } from '../../src/editorial/schema';
import { ZERO } from '../../src/operations/policy';
import { fixtureSchema } from '../../src/unattended/store';

export const seedTime = Date.parse('2026-12-06T12:00:00.000Z');
const published = '2026-12-02T00:00:00.000Z',
  expires = '2026-12-20T12:00:00.000Z';
const domain = 'https://example.jp/r07';
const launch = {
  start: '2026-12-08T00:00:00.000Z',
  end: '2026-12-08T01:00:00.000Z',
};
const forecast = { start: published, end: '2026-12-09T00:00:00.000Z' };
export function observation(at: number) {
  return {
    ...ZERO,
    plan: 'free',
    provenance: 'fixture',
    checkedAt: new Date(at).toISOString(),
    cronTriggers: 0,
    cpuP99Ms: 1,
    projectDatabaseBytes: 0,
    telemetryUnit: 'bytes',
  } as const;
}
export function grant(
  action: Right['action'],
  channel: Right['channel'],
): Right {
  return {
    action,
    channel,
    status: 'permitted',
    checkedAt: published,
    expiresAt: expires,
    evidenceUrl: domain + '/rights',
    credit: null,
  };
}

const categories: DetailByKind = {
  news: { occurredOn: '2026-12-04' },
  research: {
    identifiers: { doi: null, arxiv: '2612.12345v2' },
    review: 'preprint',
    publishedVersion: 'v2',
  },
  'official-photo': {
    featuredMediaId: 'r07-photo',
    captionJa: '試験画像の色は観測範囲を示します。',
    objectIds: ['r07-celestial-object'],
  },
  'celestial-object': {
    identifiers: [
      { catalog: 'M', designation: '31' },
      { catalog: 'NGC', designation: '224' },
    ],
    aliases: ['アンドロメダ', 'Andromeda Galaxy'],
    classification: 'galaxy',
    constellation: 'アンドロメダ座',
    distanceClaimId: null,
    sizeClaimId: null,
  },
  fact: {
    topic: '光年は距離の単位',
    limitationsJa: '実際の天体までの距離はこの例で扱いません。',
  },
  history: {
    date: { precision: 'month', value: '1900-02' },
    calendar: 'gregorian',
    historicalLabelJa: '合成の記録簿',
  },
  mission: {
    missionId: 'r07-probe',
    milestone: 'planned',
    launchWindow: launch,
  },
  phenomenon: {
    window: launch,
    visibilityJa: '合成の時間帯です。',
    region: '日本',
  },
  'space-weather': {
    productId: 'r07-kp',
    mode: 'forecast',
    issuedAt: published,
    window: forecast,
    metricClaimIds: ['r07-metric'],
  },
  'observing-guide': {
    topic: '暗さに目を慣らす',
    level: 'beginner',
    conditionsJa: '許可された安全な場所で行う。',
  },
  'seasonal-target': {
    objectIds: ['r07-celestial-object'],
    months: [11, 12],
    region: '日本',
    conditionsJa: null,
  },
  equipment: {
    manufacturer: '架空の観測機器メーカー',
    model: 'Demo 80',
    specificationClaimIds: ['r07-metric'],
  },
};
const examples: Record<ContentKind, [string, string]> = {
  news: ['天文資料の公開', '合成の観測記録を公開しました。'],
  research: ['銀河の構造の解析', '合成の観測資料を用いた解析です。'],
  'official-photo': [
    '星雲画像の読み方',
    '架空の星雲画像で表示の違いを説明します。',
  ],
  'celestial-object': ['アンドロメダ銀河', 'M 31としても知られる銀河です。'],
  fact: ['光年と時間の違い', '光年は光が一年に進む距離を表す単位です。'],
  history: ['観測記録の残し方', '合成史料に年月の記載があります。'],
  mission: ['探査機の打ち上げ計画', '架空の探査機の計画を示します。'],
  phenomenon: ['観測時間帯の案内', '合成の観測時間帯を示します。'],
  'space-weather': ['地磁気活動の見通し', '合成の地磁気予報です。'],
  'observing-guide': [
    'はじめての星空観察',
    '明るい画面を避け、目が暗さに慣れる時間を確保します。',
  ],
  'seasonal-target': [
    '季節の天体を探す',
    '冬の観測対象を探すための合成資料です。',
  ],
  equipment: ['口径と倍率を区別する', '架空の望遠鏡の口径を示します。'],
};
export function sample(
  kind: ContentKind,
  options: {
    id?: string;
    translated?: boolean;
    x?: boolean;
    telegram?: boolean;
    photo?: 'attachment' | 'thumbnail' | 'link' | 'hidden';
    revision?: number;
    correction?: boolean;
    sourceUrl?: string;
    astronomyAlias?: boolean;
    expires?: string;
  } = {},
) {
  const id = options.id ?? 'r07-' + kind;
  const primary = 'r07-source';
  const sourceClass = kind === 'research' ? 'preprint' : 'observatory-data';
  const merits: Claim[] =
    kind === 'equipment' || kind === 'space-weather'
      ? [
          {
            id: 'r07-metric',
            nature: kind === 'space-weather' ? 'interpretation' : 'observation',
            statementJa:
              kind === 'space-weather'
                ? '地磁気活動を予報しています。'
                : '検査用の口径を記録しました。',
            verification: 'unknown',
            evidenceIds: [primary],
            measurements: [
              {
                evidenceId: primary,
                quantity: {
                  unit: kind === 'space-weather' ? 'Kp' : 'm',
                  value: kind === 'space-weather' ? 2 : 0.08,
                  uncertainty: kind === 'space-weather' ? null : 0.002,
                  method: '合成試料',
                  referenceFrame: null,
                },
              },
            ],
          },
        ]
      : kind === 'research'
        ? [
            {
              id: 'r07-reading',
              nature: 'hypothesis',
              statementJa: '分布の違いに関する仮説を示しています。',
              verification: 'unknown',
              evidenceIds: [primary],
              measurements: [],
            },
          ]
        : [];
  const eligibility = options.photo ?? 'link';
  const byChannel = (ch: 'x' | 'telegram', allowed: boolean) =>
    allowed ? [grant('republish', ch)] : [];
  const revision = options.revision ?? 1;
  const variant =
    options.astronomyAlias && kind === 'celestial-object'
      ? {
          ...categories['celestial-object'],
          identifiers: [{ catalog: 'IC', designation: '93' }],
        }
      : categories[kind];
  const content = {
    version: 1,
    id,
    kind,
    locale: 'ja-JP',
    titleJa: options.astronomyAlias
      ? 'アンドロメダと呼ばれる合成候補'
      : examples[kind][0],
    summaryJa: examples[kind][1],
    textOrigin: options.translated ? 'translated' : 'original-editorial',
    review: 'draft',
    verification: null,
    publishedAt: published,
    primarySourceId: primary,
    revision: {
      number: revision,
      previous: revision === 1 ? null : revision - 1,
      change: options.correction
        ? 'correction'
        : revision === 1
          ? 'initial'
          : 'update',
      reasonJa: options.correction ? '合成資料の記載を訂正しました。' : null,
      evidenceIds: [primary],
      updatedAt: published,
    },
    sources: [
      {
        id: primary,
        policyVersion: 'r07-fixture-1',
        documentVersion: 'sample-' + revision,
        sourceClass,
        originalUrl: options.sourceUrl ?? domain + '/' + id,
        publisher: '星空ひろば 合成観測室',
        locator: 'synthetic specimen',
        checkedAt: published,
      },
    ],
    claims: merits,
    media:
      kind === 'official-photo'
        ? [
            {
              id: 'r07-photo',
              kind: 'photo',
              sourceId: primary,
              sourceUrl: domain + '/photo-source',
              originalUrl: domain + '/synthetic.jpg',
              thumbnailUrl: domain + '/thumb.jpg',
              owner: '星空ひろば 合成観測室',
              credit: '星空ひろば 合成画像',
              width: 360,
              height: 240,
              capturedOn: null,
              instrument: null,
              rights:
                eligibility === 'attachment'
                  ? [
                      grant('republish', 'telegram'),
                      grant('republish', 'x'),
                      grant('link', 'source-link'),
                    ]
                  : eligibility === 'hidden'
                    ? [grant('republish', 'app')]
                    : [grant('link', 'source-link')],
            },
          ]
        : [],
    textRights: [
      grant('republish', 'app'),
      grant('link', 'source-link'),
      ...byChannel('x', options.x !== false),
      ...byChannel('telegram', options.telegram !== false),
      ...(options.translated
        ? [grant('translate', 'app'), grant('translate', 'telegram')]
        : []),
    ],
    tags: ['天文', '合成資料'],
    detail: variant,
  } as AstronomyContent;
  const extra: EditorialInput = {
    ...emptyInput,
    limitationsJa:
      kind === 'research'
        ? '合成資料のため、実際の銀河に一般化できません。'
        : null,
    relatedObjectIds:
      kind === 'research' || kind === 'news' ? ['r07-celestial-object'] : [],
    photoDetails:
      kind === 'official-photo'
        ? [
            {
              id: 'r07-photo',
              observatory: null,
              thumbnailRights:
                eligibility === 'thumbnail'
                  ? [
                      grant('republish', 'telegram'),
                      grant('modify', 'telegram'),
                    ]
                  : eligibility === 'hidden'
                    ? [grant('republish', 'app'), grant('modify', 'app')]
                    : [],
            },
          ]
        : [],
  };
  return { content, extra, expires: options.expires ?? expires };
}
export async function seedOne(
  catalog: AstronomyCatalog,
  data: ReturnType<typeof sample>,
  prior = { revision: 0, epoch: 0 },
) {
  const a = await catalog.append(
    JSON.stringify(data.content),
    data.extra,
    prior,
  );
  if (a.state !== 'saved')
    throw Error('R07_FIXTURE_APPEND_' + JSON.stringify(a));
  const { id, claims, sources } = data.content,
    source = sources[0]!;
  const expected = { revision: a.revision, epoch: a.epoch };
  const b = await catalog.compareEvidence(
    id,
    expected,
    'fixture-reviewer',
    ['document', ...claims.map((c) => c.id)].map((target) => ({
      target,
      sourceId: source.id,
      document: source.documentVersion,
      excerpt: 'テスト用資料に対応する合成の根拠です。',
      interpretation: 'supports',
    })),
  );
  if (b.state !== 'compared')
    throw Error('R07_FIXTURE_EVIDENCE_' + JSON.stringify(b));
  const approval = await catalog.approve(
    id,
    expected,
    'fixture-editor',
    '隔離試験の承認',
    data.expires,
  );
  if (approval.state !== 'visible')
    throw Error('R07_FIXTURE_REVIEW_' + JSON.stringify(approval));
  return approval;
}

export async function harnessData(db: D1Database, all = false) {
  await db.batch(
    [
      ...fixtureSchema,
      ...scienceFixtureSchema,
      ...catalogFixtureSchema,
      ...studioSchema,
    ].map((query) => db.prepare(query)),
  );
  let at = Date.parse(published);
  const catalog = new AstronomyCatalog(
    db,
    () => observation(at),
    () => at,
  );
  const allowed = await catalog.allowSource({
    id: 'r07-source',
    version: 'r07-fixture-1',
    validUntil: expires,
    classes: ['preprint', 'observatory-data', 'institutional-release'],
  });
  if (!allowed) throw Error('R07_FIXTURE_SOURCE');
  if (all) {
    const order: ContentKind[] = [
      'celestial-object',
      ...contentKinds.filter((kind) => kind !== 'celestial-object'),
    ];
    for (const [index, kind] of order.entries()) {
      at = Date.parse(published) + Math.floor(index / 4) * 86400000;
      await seedOne(catalog, sample(kind));
    }
  }
  at = seedTime;
  return {
    catalog,
    clock: () => at,
    advance: (time: number) => {
      at = time;
    },
  };
}
