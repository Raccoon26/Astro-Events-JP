import { astronomyRead } from '../../src/astronomy/catalog/api';
import { catalogFixtureSchema } from '../../src/astronomy/catalog/schema';
import { emptyInput } from '../../src/astronomy/catalog/science';
import { AstronomyCatalog } from '../../src/astronomy/catalog/store';
import type {
  ContentKind,
  DetailByKind,
  Right,
} from '../../src/astronomy/contracts';
import { scienceFixtureSchema } from '../../src/astronomy/ingestion/quarantine';
import { fixtureSchema } from '../../src/unattended/store';

const forever = '2026-12-29T00:00:00.000Z';
const end = '2026-12-20T00:00:00.000Z';
const base = 'https://fixture.example.org/astro';
export const clock = '2026-12-06T12:00:00.000Z';
const weatherEnd = '2026-12-07T00:00:00.000Z';
const window = { start: clock, end: weatherEnd };
const right = (
  action: Right['action'],
  channel: Right['channel'] = 'app',
): Right => ({
  channel,
  action,
  status: 'permitted',
  checkedAt: '2026-12-01T00:00:00.000Z',
  expiresAt: end,
  evidenceUrl: base + '/rights',
  credit: '星空ひろば 合成試料',
});
const details: DetailByKind = {
  news: { occurredOn: '2026-12-01' },
  research: {
    identifiers: { doi: null, arxiv: '2612.00001v2' },
    publishedVersion: 'v2',
    review: 'preprint',
  },
  'official-photo': {
    featuredMediaId: 'sample-photo',
    captionJa: '架空の星雲を使った画像権利の確認例です。',
    objectIds: ['sample-andromeda'],
  },
  'celestial-object': {
    identifiers: [
      { catalog: 'M', designation: '31' },
      { catalog: 'NGC', designation: '224' },
    ],
    aliases: ['アンドロメダ', 'アンドロメダ銀河'],
    classification: 'galaxy',
    constellation: 'アンドロメダ座',
    distanceClaimId: null,
    sizeClaimId: null,
  },
  fact: {
    topic: '天体の見かけの明るさ',
    limitationsJa: '単位と尺度を区別するための例です。',
  },
  history: {
    date: { precision: 'month', value: '1900-01' },
    calendar: 'gregorian',
    historicalLabelJa: '試料の記録月',
  },
  mission: {
    missionId: 'sample-mission',
    milestone: 'planned',
    launchWindow: window,
  },
  phenomenon: {
    window,
    visibilityJa: '時間帯は表示例です。実際の観測には使用できません。',
    region: '日本',
  },
  'space-weather': {
    productId: 'sample-kp',
    mode: 'forecast',
    issuedAt: '2026-12-02T00:00:00.000Z',
    window,
    metricClaimIds: ['sample-value'],
  },
  'observing-guide': {
    topic: '初めての星空観察',
    level: 'beginner',
    conditionsJa: '周囲の安全と観察場所の規則をご確認ください。',
  },
  'seasonal-target': {
    objectIds: ['sample-andromeda'],
    months: [11, 12],
    region: '日本',
    conditionsJa: null,
  },
  equipment: {
    manufacturer: '合成機材テスト',
    model: 'Sample 80',
    specificationClaimIds: ['sample-value'],
  },
};
const fixtures: {
  kind: ContentKind;
  id: string;
  title: string;
  summary: string;
  special?: 'duplicate' | 'correction' | 'withdrawn' | 'stale';
}[] = [
  {
    kind: 'celestial-object',
    id: 'sample-andromeda',
    title: 'アンドロメダ銀河',
    summary: '名称とカタログ番号で探せる天体図鑑の表示例です。',
  },
  {
    kind: 'celestial-object',
    id: 'sample-andromeda-region',
    title: 'アンドロメダ座の合成天体',
    summary: '同じ別名に複数の候補がある場合の閲覧例です。',
    special: 'duplicate',
  },
  {
    kind: 'history',
    id: 'sample-history',
    title: '観測記録と資料の読み方',
    summary: '公開日と記録された年月を区別する例です。',
  },
  {
    kind: 'fact',
    id: 'sample-fact',
    title: '星の明るさをどう比べる？',
    summary: '天文学の用語や観測の基礎に触れる読み物です。',
  },
  {
    kind: 'mission',
    id: 'sample-mission',
    title: '探査ミッションの計画を読む',
    summary: '打ち上げの予定と実績を分けて見るための表示例です。',
  },
  {
    kind: 'observing-guide',
    id: 'sample-guide',
    title: 'はじめての星空観察',
    summary: '場所と時間、目を暗さに慣らす方法を確認します。',
  },
  {
    kind: 'seasonal-target',
    id: 'sample-seasonal',
    title: '冬の星空を見上げよう',
    summary: '季節ごとの星や見つけ方をたどる表示例です。',
  },
  {
    kind: 'equipment',
    id: 'sample-equipment',
    title: '口径と倍率の基礎',
    summary: '望遠鏡を選ぶときの用語や仕様の読み方を紹介します。',
  },
  {
    kind: 'space-weather',
    id: 'sample-stale',
    title: '期限切れの試料',
    summary: '古い予報を表示しないための試料です。',
    special: 'stale',
  },
  {
    kind: 'space-weather',
    id: 'sample-weather',
    title: '宇宙天気と地磁気の予報',
    summary: 'Kp 指数の予報と有効期間の見方を確認します。',
  },
  {
    kind: 'research',
    id: 'sample-withdrawn',
    title: '取り下げ前の合成研究',
    summary: '公開終了の画面検証に使う試料です。',
    special: 'withdrawn',
  },
  {
    kind: 'phenomenon',
    id: 'sample-phenomenon',
    title: '空の現象を観察する',
    summary: '地域、見え方、観察できる期間を確認できます。',
  },
  {
    kind: 'official-photo',
    id: 'sample-nebula',
    title: '星が生まれる雲のかたち',
    summary: '天体観測とクレジットを確認する合成画像の見本です。',
  },
  {
    kind: 'research',
    id: 'sample-paper',
    title: '銀河の構造を読み解く',
    summary: '研究の出典、版、査読状況の確認方法を紹介します。',
  },
  {
    kind: 'news',
    id: 'sample-news',
    title: '星空をもっと知るための新しい資料',
    summary: '観測の結果と解釈を見分けるための天文ニュースです。',
    special: 'correction',
  },
];

export async function buildFixture(db: D1Database) {
  for (const sql of [
    ...fixtureSchema,
    ...scienceFixtureSchema,
    ...catalogFixtureSchema,
  ])
    await db.prepare(sql).run();
  let now = Date.parse('2026-12-01T00:00:00.000Z');
  const catalog = new AstronomyCatalog(
    db,
    () => ({
      checkedAt: new Date(now).toISOString(),
      plan: 'free',
      provenance: 'fixture',
      cronTriggers: 0,
      cpuP99Ms: 1,
      projectDatabaseBytes: 0,
      telemetry: 0,
      telemetryUnit: 'bytes',
      requests: 0,
      reads: 0,
      writes: 0,
      databaseBytes: 0,
    }),
    () => now,
  );
  function requireState(result: { state: string }, state: string) {
    if (result.state !== state)
      throw Error('Catalog fixture state mismatch: ' + JSON.stringify(result));
  }
  if (
    !(await catalog.allowSource({
      id: 'r05-sample',
      version: 'fixture-1',
      validUntil: forever,
      classes: ['institutional-release', 'preprint', 'observatory-data'],
    }))
  )
    throw Error('Catalog source fixture');
  for (const [i, item] of fixtures.entries()) {
    now =
      Date.parse('2026-12-02T00:00:00.000Z') +
      Math.floor(i / 3) * 86400000 +
      (i % 3) * 3600000;
    if (item.special === 'stale') now = Date.parse('2026-12-04T06:00:00.000Z');
    if (item.special === 'withdrawn')
      now = Date.parse('2026-12-05T06:00:00.000Z');
    const at = new Date(now).toISOString();
    const validUntil =
      item.special === 'stale' ? '2026-12-05T00:00:00.000Z' : end;
    const kind = item.special === 'stale' ? 'space-weather' : item.kind;
    const version =
      item.special === 'withdrawn' ? '2612.00002v1' : '2612.00001v2';
    const detail =
      item.special === 'duplicate'
        ? {
            ...details['celestial-object'],
            identifiers: [{ catalog: 'IC', designation: '100' }],
            aliases: ['アンドロメダ', '合成天体'],
          }
        : kind === 'research'
          ? {
              ...details.research,
              identifiers: { doi: null, arxiv: version },
              publishedVersion: version.slice(-2),
            }
          : details[kind];
    const claims =
      kind === 'space-weather' || kind === 'equipment'
        ? [
            {
              id: 'sample-value',
              statementJa: '単位と不確かさの表示を確かめる合成値です。',
              nature: 'observation',
              verification: 'unknown',
              evidenceIds: ['r05-sample'],
              measurements: [
                {
                  evidenceId: 'r05-sample',
                  quantity: {
                    unit: kind === 'equipment' ? 'm' : 'Kp',
                    value: kind === 'equipment' ? 0.08 : 2,
                    uncertainty: null,
                    method: '合成試料',
                    referenceFrame: null,
                  },
                },
              ],
            },
          ]
        : [];
    const dto = {
      version: 1,
      id: item.id,
      kind,
      locale: 'ja-JP',
      titleJa: item.title,
      summaryJa: item.summary,
      textOrigin: 'original-editorial',
      publishedAt: at,
      review: 'draft',
      verification: null,
      revision: {
        number: 1,
        previous: null,
        change: 'initial',
        reasonJa: null,
        evidenceIds: ['r05-sample'],
        updatedAt: at,
      },
      primarySourceId: 'r05-sample',
      sources: [
        {
          id: 'r05-sample',
          policyVersion: 'fixture-1',
          documentVersion: 'sample-1',
          sourceClass: kind === 'research' ? 'preprint' : 'observatory-data',
          originalUrl: base + '/' + item.id,
          publisher: '星空ひろば 合成観測室',
          locator: 'r05 isolated fixture',
          checkedAt: at,
        },
      ],
      claims,
      media:
        kind === 'official-photo'
          ? [
              {
                id: 'sample-photo',
                kind: 'photo',
                sourceId: 'r05-sample',
                sourceUrl: base + '/nebula',
                originalUrl: null,
                thumbnailUrl: null,
                owner: '星空ひろば 合成観測室',
                credit: '星空ひろば 合成試料',
                width: null,
                height: null,
                capturedOn: null,
                instrument: null,
                rights: [right('link', 'source-link')],
              },
            ]
          : [],
      textRights: [right('republish'), right('link', 'source-link')],
      tags: [kind, '天文'],
      detail,
    };
    const extra = {
      ...emptyInput,
      relatedObjectIds:
        kind === 'research' || kind === 'news' ? ['sample-andromeda'] : [],
      explanationJa: item.summary + ' この資料は画面確認用の合成例です。',
    };
    const checks = ['document', ...claims.map((c) => c.id)].map((target) => ({
      target,
      sourceId: 'r05-sample',
      document: 'sample-1',
      excerpt: '実サービスから分離した画面確認用の合成試料です。',
      interpretation: 'supports' as const,
    }));
    requireState(
      await catalog.append(JSON.stringify(dto), extra, {
        revision: 0,
        epoch: 0,
      }),
      'saved',
    );
    requireState(
      await catalog.compareEvidence(
        item.id,
        { revision: 1, epoch: 1 },
        'fixture-science',
        checks,
      ),
      'compared',
    );
    requireState(
      await catalog.approve(
        item.id,
        { revision: 1, epoch: 1 },
        'fixture-editor',
        '画面確認用',
        validUntil,
      ),
      'visible',
    );
    if (item.special === 'withdrawn') {
      const proof = checks[0];
      if (!proof) throw Error('Missing withdrawal fixture');
      requireState(
        await catalog.hold(
          item.id,
          { revision: 1, epoch: 2 },
          'fixture-editor',
          '取り下げの合成試料',
          { ...proof, interpretation: 'contradicts' },
          'withdrawal',
        ),
        'withdrawal',
      );
    }
    if (item.special === 'correction') {
      requireState(
        await catalog.append(
          JSON.stringify({
            ...dto,
            revision: {
              ...dto.revision,
              number: 2,
              previous: 1,
              change: 'correction',
              reasonJa: '合成資料の訂正例',
            },
          }),
          extra,
          { revision: 1, epoch: 2 },
        ),
        'saved',
      );
      requireState(
        await catalog.compareEvidence(
          item.id,
          { revision: 2, epoch: 3 },
          'fixture-science',
          checks,
        ),
        'compared',
      );
      requireState(
        await catalog.approve(
          item.id,
          { revision: 2, epoch: 3 },
          'fixture-editor',
          '訂正例',
          validUntil,
        ),
        'visible',
      );
    }
  }
  now = Date.parse(clock);
  async function read(path: string) {
    const r = await astronomyRead(
      new Request(base.replace('/astro', '') + path),
      catalog,
    );
    if (r.status !== 200 && r.status !== 410)
      throw Error('Fixture read failed: ' + path + ' ' + r.status);
    return r.json();
  }
  const content: unknown[] = [];
  for (const kind of Object.keys(details)) {
    const list = (await read('/v1/content?kind=' + kind)) as {
      items: unknown[];
    };
    content.push(...list.items);
  }
  const detailsById: Record<string, unknown> = {};
  for (const item of fixtures)
    detailsById[item.id] = await read('/v1/content/' + item.id);
  const related = await read('/v1/objects/sample-andromeda/related');
  const search = await read(
    '/v1/search?scope=information&q=' + encodeURIComponent('アンドロメダ'),
  );
  return {
    clock,
    fixture: true,
    content,
    details: detailsById,
    related,
    search,
    events: events(),
  };
}

function events() {
  return [
    [
      'demo-stars',
      '星空観望会',
      'astronomy',
      13,
      '三鷹市',
      'みたか天文台（サンプル）',
      'observatory',
      '2026-12-12T09:00:00.000Z',
      true,
      '無料',
    ],
    [
      'demo-dome',
      'プラネタリウム特別上映',
      'astronomy',
      28,
      '明石市',
      'プラネタリウム（サンプル）',
      'planetarium',
      '2026-12-13T05:00:00.000Z',
      false,
      null,
    ],
    [
      'demo-science',
      '宇宙科学の公開講座',
      'research',
      14,
      '相模原市',
      '科学館（サンプル）',
      'science-museum',
      '2026-12-16T10:00:00.000Z',
      null,
      null,
    ],
    [
      'demo-vtuber',
      'VTuber と学ぶ冬の星',
      'vtuber',
      null,
      null,
      'オンライン',
      'online',
      '2026-12-19T11:00:00.000Z',
      true,
      null,
    ],
    [
      'demo-museum',
      '宇宙の歩みをたどる企画展',
      'facility',
      1,
      '札幌市',
      '博物館（サンプル）',
      'museum',
      null,
      false,
      null,
    ],
    [
      'demo-outreach',
      '星空を探す市民観測会',
      'local',
      47,
      '石垣市',
      '市民観察会（サンプル）',
      'observatory',
      '2026-12-20T10:00:00.000Z',
      null,
      null,
    ],
  ].map(
    ([
      stableEventId,
      title,
      category,
      prefecture,
      municipality,
      venue,
      facilityType,
      at,
      reservationRequired,
      participationFee,
    ]) => ({
      stableEventId,
      title,
      category,
      prefecture,
      municipality,
      venue,
      facilityType,
      officialUrl: base + '/event/' + stableEventId,
      datePrecision: at ? 'datetime' : 'date',
      startDatetime: at,
      endDatetime:
        typeof at === 'string'
          ? new Date(Date.parse(at) + 90 * 60000).toISOString()
          : null,
      startDate: at ? null : '2026-12-20',
      timezone: 'Asia/Tokyo',
      status: 'scheduled',
      verificationStatus: 'Verified',
      lastVerifiedAt: clock,
      validUntil: end,
      reservationRequired,
      participationFee,
      applicationDeadline: null,
    }),
  );
}
