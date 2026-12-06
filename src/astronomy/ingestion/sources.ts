import { type ContentKind, contentKinds, type SourceClass } from '../contracts';

export type Adapter =
  | 'rss'
  | 'atom'
  | 'arxiv'
  | 'apod'
  | 'nasa-media'
  | 'swpc-kp'
  | 'html-meta'
  | 'reference-json';

export type ParseProfile = {
  adapter: Adapter;
  kinds: readonly ContentKind[];
  documentOrigin: string;
  documentPaths: readonly string[];
  referenceHosts: readonly string[];
  imageHosts: readonly string[];
  pageParameters: Readonly<Record<string, 'integer' | 'fixed'>>;
  sourceClass: SourceClass;
};

type Candidate = {
  id: string;
  publisher: string;
  enabled: false;
  approval: null;
  profile: ParseProfile;
  evidenceUrl: string;
  rightsUrl: string;
  access: 'public-candidate' | 'key-candidate' | 'pending';
  providerLimit: string | null;
  minimumIntervalHours: number;
};

function candidate(
  id: string,
  publisher: string,
  adapter: Adapter,
  kinds: readonly ContentKind[],
  documentOrigin: string,
  documentPaths: readonly string[],
  evidenceUrl: string,
  rightsUrl: string,
  options: Partial<
    Pick<Candidate, 'access' | 'providerLimit' | 'minimumIntervalHours'>
  > & {
    refs?: string[];
    images?: string[];
    pages?: ParseProfile['pageParameters'];
    sourceClass?: SourceClass;
  } = {},
): Candidate {
  return {
    id,
    publisher,
    enabled: false,
    approval: null,
    evidenceUrl,
    rightsUrl,
    access: options.access ?? 'pending',
    providerLimit: options.providerLimit ?? null,
    minimumIntervalHours: options.minimumIntervalHours ?? 24,
    profile: {
      adapter,
      kinds,
      documentOrigin,
      documentPaths,
      referenceHosts: options.refs ?? [new URL(documentOrigin).hostname],
      imageHosts: options.images ?? [],
      pageParameters: options.pages ?? {},
      sourceClass: options.sourceClass ?? 'institutional-release',
    },
  };
}

/** Evidence-backed candidates only. This directory does not seed or modify the event registry. */
export const scienceSourceCandidates: readonly Candidate[] = [
  candidate(
    'nasa',
    'NASA',
    'rss',
    ['news', 'mission'],
    'https://www.nasa.gov',
    ['/news-release/feed/'],
    'https://www.nasa.gov/rss-feeds/',
    'https://www.nasa.gov/nasa-brand-center/images-and-media/',
    { access: 'public-candidate', minimumIntervalHours: 12 },
  ),
  candidate(
    'nasa-apod',
    'NASA APOD',
    'apod',
    ['official-photo'],
    'https://api.nasa.gov',
    ['/planetary/apod'],
    'https://github.com/nasa/apod-api',
    'https://www.nasa.gov/nasa-brand-center/images-and-media/',
    {
      access: 'key-candidate',
      providerLimit:
        'api.data.gov baseline 1,000/h per registered key, service-specific quota pending',
      refs: ['apod.nasa.gov', 'science.nasa.gov'],
      images: ['apod.nasa.gov', 'science.nasa.gov'],
    },
  ),
  candidate(
    'nasa-library',
    'NASA Image and Video Library',
    'nasa-media',
    ['official-photo', 'history'],
    'https://images-api.nasa.gov',
    ['/search'],
    'https://images.nasa.gov/docs/images.nasa.gov_api_docs.pdf',
    'https://www.nasa.gov/nasa-brand-center/images-and-media/',
    {
      access: 'public-candidate',
      refs: ['images.nasa.gov'],
      images: ['images-assets.nasa.gov'],
      pages: {
        page: 'integer',
        page_size: 'fixed',
        q: 'fixed',
        media_type: 'fixed',
      },
    },
  ),
  candidate(
    'esa',
    'ESA',
    'rss',
    ['news', 'mission'],
    'https://www.esa.int',
    ['/rssfeed'],
    'https://www.esa.int/Space_in_Member_States/United_Kingdom/RSS_feeds',
    'https://photolibrary.esa.int/terms-and-conditions/',
    { minimumIntervalHours: 12 },
  ),
  candidate(
    'esa-hubble',
    'ESA/Hubble',
    'html-meta',
    ['official-photo', 'news'],
    'https://esahubble.org',
    ['/images', '/news'],
    'https://esahubble.org/copyright/',
    'https://esahubble.org/copyright/',
    { images: ['esahubble.org', 'cdn.esahubble.org'] },
  ),
  candidate(
    'esa-webb',
    'ESA/Webb',
    'html-meta',
    ['official-photo', 'news'],
    'https://esawebb.org',
    ['/images', '/news'],
    'https://esawebb.org/copyright/',
    'https://esawebb.org/copyright/',
    { images: ['esawebb.org', 'cdn.esawebb.org'] },
  ),
  candidate(
    'eso',
    'ESO',
    'html-meta',
    ['official-photo', 'news', 'observing-guide'],
    'https://www.eso.org',
    ['/public/images', '/public/news'],
    'https://www.eso.org/public/newsletters/',
    'https://www.eso.org/public/outreach/copyright/',
    { images: ['www.eso.org', 'cdn.eso.org'] },
  ),
  candidate(
    'jaxa',
    'JAXA',
    'html-meta',
    ['news', 'mission'],
    'https://www.jaxa.jp',
    ['/press'],
    'https://www.jaxa.jp/press/about/index_j.html',
    'https://www.jaxa.jp/policy_j.html',
    { minimumIntervalHours: 6 },
  ),
  candidate(
    'isas',
    'ISAS',
    'html-meta',
    ['news', 'mission', 'research'],
    'https://www.isas.jaxa.jp',
    ['/topics', '/missions'],
    'https://www.isas.jaxa.jp/outreach/faq/index.html',
    'https://www.jaxa.jp/policy_j.html',
  ),
  candidate(
    'naoj',
    '国立天文台',
    'html-meta',
    ['news', 'phenomenon', 'seasonal-target', 'observing-guide'],
    'https://www.nao.ac.jp',
    ['/news', '/astro'],
    'https://www.nao.ac.jp/mailnews/',
    'https://www.nao.ac.jp/terms/copyright.html',
  ),
  candidate(
    'nipr',
    '国立極地研究所',
    'html-meta',
    ['news', 'research'],
    'https://www.nipr.ac.jp',
    ['/info', '/research'],
    'https://www.nipr.ac.jp/research/open-science-policy/',
    'https://www.nipr.ac.jp/contact/contact-press.html',
  ),
  candidate(
    'noaa-swpc',
    'NOAA SWPC',
    'swpc-kp',
    ['space-weather'],
    'https://services.swpc.noaa.gov',
    ['/products/noaa-planetary-k-index.json'],
    'https://www.spaceweather.gov/content/data-access',
    'https://www.weather.gov/disclaimer',
    {
      access: 'public-candidate',
      refs: [
        'www.spaceweather.gov',
        'www.swpc.noaa.gov',
        'services.swpc.noaa.gov',
      ],
      sourceClass: 'observatory-data',
      minimumIntervalHours: 3,
    },
  ),
  candidate(
    'arxiv',
    'arXiv',
    'arxiv',
    ['research'],
    'https://export.arxiv.org',
    ['/api/query'],
    'https://info.arxiv.org/help/api/user-manual.html',
    'https://info.arxiv.org/help/license/index.html',
    {
      providerLimit:
        'one connection, no more than one request every three seconds; robots review required',
      refs: ['arxiv.org', 'export.arxiv.org'],
      pages: { start: 'integer', max_results: 'fixed', search_query: 'fixed' },
      sourceClass: 'preprint',
    },
  ),
  candidate(
    'utokyo',
    '東京大学 天文学専攻',
    'html-meta',
    ['research', 'news'],
    'https://www.astron.s.u-tokyo.ac.jp',
    ['/research_post', '/news_post'],
    'https://www.astron.s.u-tokyo.ac.jp/',
    'https://www.astron.s.u-tokyo.ac.jp/',
  ),
  candidate(
    'cfa',
    'Center for Astrophysics | Harvard & Smithsonian',
    'html-meta',
    ['research', 'news', 'official-photo'],
    'https://www.cfa.harvard.edu',
    ['/news'],
    'https://www.cfa.harvard.edu/news/image-use-policy',
    'https://www.cfa.harvard.edu/news/image-use-policy',
    { images: ['www.cfa.harvard.edu'] },
  ),
];

export const syntheticReferenceProfile: ParseProfile = {
  adapter: 'reference-json',
  kinds: contentKinds,
  documentOrigin: 'https://fixture.example.org',
  documentPaths: ['/science'],
  referenceHosts: ['fixture.example.org'],
  imageHosts: ['fixture.example.org'],
  pageParameters: { page: 'integer', category: 'fixed' },
  sourceClass: 'editorial',
};
