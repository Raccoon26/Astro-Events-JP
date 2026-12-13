/** Version 1 of the astronomy content contract. No runtime bindings or storage. */
export const contentKinds = [
  'news',
  'research',
  'official-photo',
  'celestial-object',
  'fact',
  'history',
  'mission',
  'phenomenon',
  'space-weather',
  'observing-guide',
  'seasonal-target',
  'equipment',
] as const;
export type ContentKind = (typeof contentKinds)[number];

export const sourceClasses = [
  'observatory-data',
  'preprint',
  'peer-reviewed-paper',
  'institutional-release',
  'news-report',
  'editorial',
  'manufacturer-document',
] as const;
export type SourceClass = (typeof sourceClasses)[number];

export type PublicLink = string;
export type Instant = string;
export type DateOnly = string;
export type DateRange = { start: Instant; end: Instant };
export type SourceEvidence = {
  id: string;
  policyVersion: string;
  documentVersion: string;
  sourceClass: SourceClass;
  originalUrl: PublicLink;
  publisher: string;
  locator: string;
  checkedAt: Instant;
};

/** Preserve the original value and unit, including an explicitly unknown uncertainty. */
export type Quantity = {
  value: number;
  unit: string;
  uncertainty: number | null;
  method: string | null;
  referenceFrame: string | null;
};
export type Claim = {
  id: string;
  statementJa: string;
  nature: 'observation' | 'interpretation' | 'hypothesis';
  verification: 'confirmed' | 'unknown' | 'ambiguous' | 'conflicting';
  measurements: { evidenceId: string; quantity: Quantity }[];
  evidenceIds: string[];
};
export type ContentRevision = {
  number: number;
  previous: number | null;
  change: 'initial' | 'update' | 'correction' | 'withdrawal';
  reasonJa: string | null;
  evidenceIds: string[];
  updatedAt: Instant;
};

export const channels = [
  'app',
  'ad-app',
  'telegram',
  'x',
  'source-link',
] as const;
export type Channel = (typeof channels)[number];
export const rightsActions = [
  'collect',
  'store',
  'translate',
  'republish',
  'modify',
  'commercial',
  'link',
] as const;
export type RightsAction = (typeof rightsActions)[number];
export type Right = {
  channel: Channel;
  action: RightsAction;
  status: 'unknown' | 'permitted' | 'prohibited' | 'revoked';
  evidenceUrl: PublicLink | null;
  checkedAt: Instant;
  expiresAt: Instant | null;
  credit: string | null;
};
export type Media = {
  id: string;
  kind: 'photo' | 'illustration' | 'composite' | 'video';
  sourceId: string;
  sourceUrl: PublicLink;
  originalUrl: PublicLink | null;
  representativeUrl?: PublicLink | null;
  thumbnailUrl: PublicLink | null;
  owner: string | null;
  credit: string | null;
  width: number | null;
  height: number | null;
  capturedOn: DateOnly | null;
  instrument: string | null;
  rights: Right[];
};

export type DetailByKind = {
  news: { occurredOn: DateOnly | null };
  research: {
    identifiers: { doi: string | null; arxiv: string | null };
    review: 'preprint' | 'peer-reviewed' | 'unknown';
    publishedVersion: string | null;
  };
  'official-photo': {
    featuredMediaId: string;
    captionJa: string | null;
    objectIds: string[];
  };
  'celestial-object': {
    identifiers: {
      catalog: 'M' | 'NGC' | 'IC' | 'other';
      designation: string;
    }[];
    aliases: string[];
    classification: string | null;
    constellation: string | null;
    distanceClaimId: string | null;
    sizeClaimId: string | null;
  };
  fact: { topic: string; limitationsJa: string | null };
  history: {
    date: { precision: 'year' | 'month' | 'day'; value: string } | null;
    calendar: 'gregorian' | 'other' | 'unknown';
    historicalLabelJa: string | null;
  };
  mission: {
    missionId: string;
    milestone: 'planned' | 'delayed' | 'launched' | 'completed' | 'unknown';
    launchWindow: DateRange | null;
  };
  phenomenon: {
    window: DateRange | null;
    visibilityJa: string | null;
    region: string | null;
  };
  'space-weather': {
    productId: string;
    mode: 'observed' | 'forecast';
    issuedAt: Instant;
    window: DateRange;
    metricClaimIds: string[];
  };
  'observing-guide': {
    topic: string;
    level: 'beginner' | 'intermediate' | 'general';
    conditionsJa: string | null;
  };
  'seasonal-target': {
    objectIds: string[];
    months: number[];
    region: string;
    conditionsJa: string | null;
  };
  equipment: {
    manufacturer: string;
    model: string;
    specificationClaimIds: string[];
  };
};
export type ReviewState = 'draft' | 'in-review' | 'verified' | 'withdrawn';

type ContentFields = {
  version: 1;
  id: string;
  locale: 'ja-JP';
  titleJa: string;
  summaryJa: string;
  textOrigin: 'original-editorial' | 'translated';
  publishedAt: Instant | null;
  review: ReviewState;
  verification: {
    checkedAt: Instant;
    validUntil: Instant;
    ruleVersion: string;
  } | null;
  revision: ContentRevision;
  primarySourceId: string;
  sources: SourceEvidence[];
  claims: Claim[];
  media: Media[];
  textRights: Right[];
  tags: string[];
};
export type AstronomyContent = {
  [K in ContentKind]: ContentFields & { kind: K; detail: DetailByKind[K] };
}[ContentKind];

/** Only issued by the future approval reader. Fixture grants are never operational grants. */
export type CurrentPolicy = {
  currentRevision: number;
  sourceVersions: ReadonlyMap<string, string>;
  now: Instant;
};

export type SearchResult = {
  id: string;
  kind: ContentKind;
  titleJa: string;
  aliases: string[];
  identifiers: string[];
  tags: string[];
  revision: number;
};

export type AstronomySearchQuery = {
  text: string;
  kinds: ContentKind[];
  cursor: string | null;
  limit: number;
};

export type PublicMedia =
  | { type: 'image'; url: PublicLink; credits: string[] }
  | { type: 'link'; url: PublicLink; credits: string[] }
  | { type: 'hidden' };

export type PublicAstronomyContent = {
  [K in ContentKind]: {
    version: 1;
    kind: K;
    id: string;
    locale: 'ja-JP';
    titleJa: string;
    summaryJa: string;
    publishedAt: Instant;
    verifiedAt: Instant;
    validUntil: Instant;
    revision: number;
    corrected: boolean;
    primarySourceUrl: PublicLink | null;
    credits: string[];
    citations: Pick<
      SourceEvidence,
      'id' | 'publisher' | 'sourceClass' | 'documentVersion' | 'locator'
    >[];
    claims: Claim[];
    media: { id: string; presentation: PublicMedia }[];
    tags: string[];
    detail: DetailByKind[K];
  };
}[ContentKind];

export type NotificationPreferences = {
  enabled: boolean;
  timeZone: 'Asia/Tokyo';
  revision: number;
  quietHours: { startLocal: string; endLocal: string } | null;
  categories: Record<ContentKind, 'off' | 'immediate' | 'daily' | 'weekly'>;
};

export type NotificationIntent = {
  contentId: string;
  kind: ContentKind;
  revision: number;
  recipientId: string;
  channel: 'telegram';
  purpose: 'publication' | 'correction' | 'withdrawal';
  deliveryKey: string;
};
