import { link } from '../astronomy/catalog/science';
import type { AstronomyCatalog } from '../astronomy/catalog/store';
import type {
  AstronomyContent,
  ContentKind,
  Quantity,
} from '../astronomy/contracts';
import { digest } from '../collection/text';
import { extractUrls, plain, validateLength } from '../posts/length';

export const editionFormat = 'r07-ja-v1';
export const labels = {
  news: '天文ニュース',
  research: '研究・論文',
  'official-photo': '公式天体写真',
  'celestial-object': '天体図鑑',
  fact: '天文知識',
  history: '天文と宇宙開発の歴史',
  mission: '宇宙開発・探査',
  phenomenon: '天文現象',
  'space-weather': '宇宙天気',
  'observing-guide': '観測ガイド',
  'seasonal-target': '季節の星空',
  equipment: '観測機材',
} satisfies Record<ContentKind, string>;
const tags = {
  news: '天文ニュース',
  research: '天文学',
  'official-photo': '天体写真',
  'celestial-object': '天体図鑑',
  fact: '天文知識',
  history: '宇宙開発史',
  mission: '宇宙探査',
  phenomenon: '天文現象',
  'space-weather': '宇宙天気',
  'observing-guide': '天体観測',
  'seasonal-target': '星空観察',
  equipment: '観測機材',
} satisfies Record<ContentKind, string>;

export type Lane = 'x' | 'telegram';
export type ChannelEdition = Extract<
  Awaited<ReturnType<AstronomyCatalog['editorial']>>,
  { state: 'ready' }
>;
export type Purpose =
  | 'publication'
  | 'personal-photo'
  | 'correction'
  | 'withdrawal';
export type PhotoPlan = {
  type: 'attachment' | 'source-link';
  variant: 'original' | 'thumbnail' | 'representative' | 'link';
  url: string;
  credits: string[];
};
export type Prepared = {
  state: 'draft' | 'editorial-wait';
  item: string;
  revision: number;
  epoch: number;
  purpose: Purpose;
  channel: Lane;
  kind: ContentKind;
  importance: number;
  origin: 'original-editorial' | 'translated' | 'notice';
  checkedAt: string;
  publishedAt: string;
  evidence: { claimId: string; nature: string; sourceIds: string[] }[];
  title: string;
  text: string;
  parts: { text: string; weightedLength: number }[];
  preview: PhotoPlan[];
  sourceUrl: string | null;
  fingerprint: string;
};

const time = new Intl.DateTimeFormat('ja-JP', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Tokyo',
});
export const jst = (iso: string) => time.format(new Date(iso)) + ' JST';
const jaDate = (value: string) =>
  value
    .split('-')
    .map(
      (section, index) => String(Number(section)) + ['年', '月', '日'][index],
    )
    .join('');
const contextLabel = {
  observation: '観測',
  interpretation: '解釈',
  hypothesis: '仮説',
} as const;
const objectNames: Record<string, string> = {
  galaxy: '銀河',
  nebula: '星雲',
  'star-cluster': '星団',
  star: '恒星',
  planet: '惑星',
  'dwarf-planet': '準惑星',
  'natural-satellite': '衛星',
  comet: '彗星',
  asteroid: '小惑星',
  other: 'その他',
};
const unitNames: Record<string, string> = {
  ly: '光年',
  au: '天文単位',
  count: '件',
  deg: '度',
};
function quantity(q: Quantity) {
  const unit = unitNames[q.unit] ?? plain(q.unit);
  const uncertainty =
    q.uncertainty === null ? '誤差は未確認' : '±' + String(q.uncertainty);
  const numeric =
    String(q.value) +
    (q.uncertainty === null ? '' : ' ' + uncertainty) +
    ' ' +
    unit;
  return [
    numeric,
    ...(q.uncertainty === null ? [uncertainty] : []),
    ...(q.method ? [plain(q.method)] : []),
    ...(q.referenceFrame ? [plain(q.referenceFrame)] : []),
  ].join('、');
}
const field = (label: string, value: string | null) =>
  value ? label + '：' + plain(value) : null;
const present = (rows: (string | null)[]) =>
  rows.filter((row): row is string => row !== null);
function interval(value: { start: string; end: string } | null) {
  return value ? jst(value.start) + ' ～ ' + jst(value.end) : null;
}
function details(c: AstronomyContent) {
  switch (c.kind) {
    case 'news':
      return present([
        field(
          '出来事の日付',
          c.detail.occurredOn ? jaDate(c.detail.occurredOn) : null,
        ),
      ]);
    case 'research': {
      const v = c.detail;
      return present([
        field(
          '掲載区分',
          v.review === 'preprint'
            ? 'プレプリント（査読前）'
            : v.review === 'peer-reviewed'
              ? '査読済み'
              : '査読状況は未確認',
        ),
        field('DOI', v.identifiers.doi),
        field('arXiv', v.identifiers.arxiv),
        field('版', v.publishedVersion),
      ]);
    }
    case 'official-photo':
      return present([field('画像の説明', c.detail.captionJa)]);
    case 'celestial-object': {
      const v = c.detail;
      return present([
        field(
          '分類',
          v.classification
            ? (objectNames[v.classification] ?? v.classification)
            : null,
        ),
        field('星座', v.constellation),
        field(
          'カタログ',
          v.identifiers
            .map((i) =>
              i.catalog === 'other'
                ? i.designation
                : i.catalog + ' ' + i.designation,
            )
            .join('・') || null,
        ),
      ]);
    }
    case 'fact':
      return present([field('テーマ', c.detail.topic)]);
    case 'history': {
      const v = c.detail;
      return present([
        field(
          '年代',
          v.calendar === 'gregorian' && v.date ? jaDate(v.date.value) : null,
        ),
        field('資料上の表記', v.historicalLabelJa),
      ]);
    }
    case 'mission': {
      const v = c.detail;
      const status = {
        planned: '予定',
        delayed: '延期',
        launched: '打ち上げ済み',
        completed: '完了',
        unknown: '未確認',
      }[v.milestone];
      return present([
        field('計画の状況', status),
        field('打ち上げ期間', interval(v.launchWindow)),
      ]);
    }
    case 'phenomenon': {
      const v = c.detail;
      return present([
        field('現象の期間', interval(v.window)),
        field('地域', v.region),
        field('見え方', v.visibilityJa),
      ]);
    }
    case 'space-weather': {
      const v = c.detail;
      return present([
        field('種類', v.mode === 'forecast' ? '予報' : '観測報告'),
        field('発表時刻', jst(v.issuedAt)),
        field('対象期間', interval(v.window)),
      ]);
    }
    case 'observing-guide':
      return present([
        field('対象', c.detail.topic),
        field('条件', c.detail.conditionsJa),
      ]);
    case 'seasonal-target':
      return present([
        field(
          '観測月',
          c.detail.months.map((m) => m + '月').join('・') || null,
        ),
        field('地域', c.detail.region),
        field('条件', c.detail.conditionsJa),
      ]);
    case 'equipment':
      return present([
        field('メーカー', c.detail.manufacturer),
        field('機種', c.detail.model),
      ]);
  }
}
function linksAreExact(text: string, expected: string[]) {
  const urls = extractUrls(text).map((item) => item.url);
  return (
    urls.length === expected.length &&
    urls.every((url, i) => url === expected[i])
  );
}

export function planX(
  title: string,
  blocks: string[],
  caveat: string[],
  ends: string[],
  urls: string[],
) {
  if (
    [title, ...blocks, ...caveat].some((block) =>
      /\b[a-z][a-z0-9+.-]*:\/\/|\bwww\./iu.test(block),
    )
  )
    return [];
  const candidate = [title, ...blocks, ...caveat, ...ends]
    .filter(Boolean)
    .join('\n');
  const measure = (text: string) => {
    const m = validateLength(text);
    return m.valid && linksAreExact(text, urls)
      ? { text, weightedLength: m.weightedLength }
      : null;
  };
  const single = measure(candidate);
  if (single) return [single];
  // Split only between reviewed blocks. Each part carries its own caveats,
  // sources and credits because it can be read or copied independently.
  const render = (n: number, body: string[], total = 8) =>
    [title + '（' + n + '/' + total + '）', ...body, ...caveat, ...ends].join(
      '\n',
    );
  const groups: string[][] = [];
  let active: string[] = [];
  for (const line of blocks) {
    if (measure(render(groups.length + 1, [...active, line])))
      active.push(line);
    else {
      if (!active.length || groups.length >= 7) return [];
      groups.push(active);
      active = [line];
      if (!measure(render(groups.length + 1, active))) return [];
    }
  }
  if (active.length) groups.push(active);
  const parts = groups.map((group, i) =>
    measure(render(i + 1, group, groups.length)),
  );
  return parts.every((p) => p !== null) ? parts : [];
}

export async function compose(
  edition: ChannelEdition,
  channel: Lane,
  personal = false,
): Promise<Prepared | null> {
  const c = edition.content;
  if (
    !c.verification ||
    !c.publishedAt ||
    c.claims.some((claim) => claim.verification !== 'confirmed') ||
    (personal && (channel !== 'x' || c.kind !== 'celestial-object'))
  )
    return null;
  const purpose = personal
    ? 'personal-photo'
    : c.revision.change === 'correction'
      ? 'correction'
      : 'publication';
  const featured =
    c.kind === 'official-photo' ? c.detail.featuredMediaId : null;
  const assets = featured
    ? edition.media.filter((m) => m.id === featured)
    : edition.media;
  const preview: PhotoPlan[] = [];
  let readyCopy = true;
  let headline = '',
    text = '';
  let parts: Prepared['parts'] = [];
  try {
    if (!personal)
      for (const m of assets.slice(0, 4)) {
        if (m.representative) {
          for (const [variant, choice] of [
            ['representative', m.representative],
            ['original', m.original],
          ] as const) {
            if (choice.type === 'image' && link(choice.url))
              preview.push({
                type: 'attachment',
                variant,
                url: choice.url,
                credits: choice.credits.map(plain),
              });
          }
          if (m.page?.type === 'link' && link(m.page.url))
            preview.push({
              type: 'source-link',
              variant: 'link',
              url: m.page.url,
              credits: m.page.credits.map(plain),
            });
          continue;
        }
        const choices = [
          { variant: 'original' as const, choice: m.original },
          { variant: 'thumbnail' as const, choice: m.thumbnail },
        ];
        const attachment = choices.find(
          (item) => item.choice.type === 'image' && link(item.choice.url),
        );
        if (attachment?.choice.type === 'image')
          preview.push({
            type: 'attachment',
            variant: attachment.variant,
            url: attachment.choice.url,
            credits: attachment.choice.credits.map(plain),
          });
        else if (m.original.type === 'link' && link(m.original.url))
          preview.push({
            type: 'source-link',
            variant: 'link',
            url: m.original.url,
            credits: m.original.credits.map(plain),
          });
      }
    const links = [
      ...new Set(
        [
          edition.sourceUrl,
          ...preview.filter((p) => p.type === 'source-link').map((p) => p.url),
          ...(channel === 'telegram'
            ? preview
                .filter(
                  (p) =>
                    p.type === 'attachment' &&
                    (p.variant === 'representative' ||
                      assets.some(
                        (a) =>
                          a.representative &&
                          a.original.type === 'image' &&
                          a.original.url === p.url,
                      )),
                )
                .map((p) => p.url)
            : []),
        ].filter((u): u is string => u !== null),
      ),
    ];
    if (!links.length || links.some((url) => !link(url))) readyCopy = false;
    const credit = [
      ...new Set(
        [...edition.credits, ...preview.flatMap((a) => a.credits)].map(plain),
      ),
    ];
    const caveats = present([
      field('研究の限界', edition.extra.limitationsJa),
      c.kind === 'fact' ? field('適用範囲', c.detail.limitationsJa) : null,
      purpose === 'correction' ? field('訂正内容', c.revision.reasonJa) : null,
    ]);
    if (c.kind === 'research' && c.detail.review === 'preprint')
      caveats.push(
        'プレプリントの報告です。査読済みの結果としては扱いません。',
      );
    if (c.kind === 'space-weather')
      caveats.push(
        c.detail.mode === 'forecast'
          ? '発表時点の予報です。観測結果ではありません。'
          : '観測期間内の報告です。',
      );
    if (purpose === 'correction' && !c.revision.reasonJa) readyCopy = false;
    if (c.kind === 'official-photo' && !preview.length) readyCopy = false;
    headline = plain(c.titleJa);
    const summary = plain(c.summaryJa);
    const title =
      (purpose === 'correction'
        ? '【訂正】'
        : personal
          ? '【撮影した天体】'
          : '【' + labels[c.kind] + '】') + headline;
    const blocks = [
      ...new Set([
        ...(summary === headline ? [] : [summary]),
        ...details(c),
        '公開：' + jst(c.publishedAt),
        ...(edition.extra.explanationJa
          ? [plain(edition.extra.explanationJa)]
          : []),
        ...edition.extra.terminology.map(
          (term) =>
            '用語「' + plain(term.term) + '」：' + plain(term.explanationJa),
        ),
        ...c.claims.map(
          (claim) =>
            contextLabel[claim.nature] +
            '：' +
            plain(claim.statementJa) +
            (claim.measurements.length
              ? '（' +
                claim.measurements.map((m) => quantity(m.quantity)).join('／') +
                '）'
              : ''),
        ),
      ]),
    ];
    const enhancedTelegram =
      channel === 'telegram' && assets.some((a) => a.representative);
    const labelsForLink = (url: string) => {
      const roles: string[] = preview
        .filter((p) => p.url === url)
        .map((p) =>
          p.variant === 'representative'
            ? '代表画像'
            : p.variant === 'original'
              ? '高解像度原版'
              : p.variant === 'thumbnail'
                ? 'サムネイル'
                : '画像掲載元',
        );
      if (url === edition.sourceUrl) roles.unshift('公式記事');
      return roles.length ? [...new Set(roles)].join('・') + ' ' + url : url;
    };
    const ends = [
      ...(credit.length ? ['クレジット：' + credit.join('／')] : []),
      ...(enhancedTelegram && preview.length
        ? [
            ...(preview.some((p) => p.type === 'attachment')
              ? ['直接画像：許可範囲内で利用可・クレジット必須']
              : []),
            ...(preview.some((p) => p.type === 'source-link')
              ? ['掲載元リンク：ページの画像利用条件を確認']
              : []),
          ]
        : []),
      ...(enhancedTelegram ? links.map(labelsForLink) : links),
      ...(channel === 'x' ? ['#' + tags[c.kind]] : []),
    ];
    text = [title, ...blocks, ...caveats, ...ends].join('\n');
    if (channel === 'x' && readyCopy)
      parts = planX(title, blocks, caveats, ends, links);
    if (
      channel === 'telegram' &&
      (text.length > 3600 ||
        !linksAreExact(text, links) ||
        validateLength(text).weightedLength < 0)
    )
      readyCopy = false;
  } catch {
    readyCopy = false;
    text = '';
    preview.length = 0;
  }
  if (channel === 'x' && !parts.length) readyCopy = false;
  const state = readyCopy ? 'draft' : 'editorial-wait';
  const data = {
    state,
    item: c.id,
    revision: c.revision.number,
    epoch: edition.epoch,
    purpose,
    channel,
    kind: c.kind,
    importance:
      purpose === 'correction'
        ? 100
        : c.kind === 'space-weather'
          ? 80
          : c.kind === 'phenomenon'
            ? 70
            : 30,
    origin: c.textOrigin,
    checkedAt: c.verification.checkedAt,
    publishedAt: c.publishedAt,
    evidence: c.claims.map(({ id, nature, evidenceIds }) => ({
      claimId: id,
      nature,
      sourceIds: evidenceIds,
    })),
    title: headline,
    text,
    parts,
    preview,
    sourceUrl: edition.sourceUrl,
  } as const satisfies Omit<Prepared, 'fingerprint'>;
  return { ...data, fingerprint: await draftFingerprint(data) };
}

export async function draftFingerprint(value: Omit<Prepared, 'fingerprint'>) {
  return digest(
    JSON.stringify([
      editionFormat,
      value.channel,
      value.purpose,
      value.item,
      value.revision,
      value.epoch,
      value.state,
      value.text,
      value.parts,
      value.preview,
    ]),
  );
}
