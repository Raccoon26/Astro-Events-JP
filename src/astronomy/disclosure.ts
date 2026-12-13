import type {
  AstronomyContent,
  Channel,
  CurrentPolicy,
  Instant,
  Media,
  NotificationIntent,
  PublicAstronomyContent,
  PublicMedia,
  Right,
  RightsAction,
  SearchResult,
} from './contracts';
import { isInstant } from './decode';

type Denial =
  | 'superseded'
  | 'source-hold'
  | 'review'
  | 'withdrawn'
  | 'stale'
  | 'claim-hold'
  | 'rights';
type VisibleChannel = Exclude<Channel, 'source-link'>;

function currentReview(
  content: AstronomyContent,
  policy: CurrentPolicy,
): Exclude<Denial, 'rights' | 'claim-hold'> | null {
  const { verification: v, revision: r, sources, review } = content;
  if (r.number !== policy.currentRevision) return 'superseded';
  if (
    !sources.every((s) => policy.sourceVersions.get(s.id) === s.policyVersion)
  )
    return 'source-hold';
  if (review !== 'verified' && review !== 'withdrawn') return 'review';
  if (
    !v ||
    !content.publishedAt ||
    !isInstant(policy.now) ||
    policy.now < v.checkedAt ||
    policy.now < content.publishedAt ||
    sources.some((s) => s.checkedAt > v.checkedAt)
  )
    return 'review';
  if (policy.now >= v.validUntil) return 'stale';
  if (review === 'withdrawn') return 'withdrawn';
  if (
    content.kind === 'space-weather' &&
    (policy.now < content.detail.issuedAt ||
      policy.now >= content.detail.window.end)
  )
    return 'stale';
  return null;
}

function approved(
  grants: Right[],
  channel: Channel,
  actions: readonly RightsAction[],
  now: Instant,
): string[] | null {
  const credits: string[] = [];
  for (const action of actions) {
    const grant = grants.find(
      (r) => r.channel === channel && r.action === action,
    );
    if (
      grant?.status !== 'permitted' ||
      !grant.evidenceUrl ||
      grant.checkedAt > now ||
      (grant.expiresAt !== null && now >= grant.expiresAt)
    )
      return null;
    if (grant.credit) credits.push(grant.credit);
  }
  return [...new Set(credits)];
}

/** Photo rendering and sending both use republish permission. A thumbnail also needs modify. */
export function mediaDisclosure(
  content: AstronomyContent,
  mediaId: string,
  channel: VisibleChannel,
  policy: CurrentPolicy,
  variant: 'original' | 'thumbnail' | 'representative',
): PublicMedia {
  const m = content.media.find((item) => item.id === mediaId);
  if (!m || publicationDecision(content, channel, policy).state !== 'ready')
    return { type: 'hidden' };
  return presentMedia(m, channel, policy.now, variant);
}

function presentMedia(
  m: Media,
  channel: VisibleChannel,
  now: Instant,
  variant: 'original' | 'thumbnail' | 'representative',
): PublicMedia {
  if (m.kind !== 'video') {
    const actions: RightsAction[] = ['republish'];
    if (variant !== 'original') actions.push('modify');
    if (channel === 'ad-app') actions.push('commercial');
    const credits = approved(m.rights, channel, actions, now);
    const url =
      variant === 'original'
        ? m.originalUrl
        : variant === 'representative'
          ? m.representativeUrl
          : m.thumbnailUrl;
    if (credits && url && m.owner && m.credit)
      return {
        type: 'image',
        url,
        credits: [...new Set([m.credit, ...credits])],
      };
  }
  return mediaLink(m, now);
}

function mediaLink(
  m: Media,
  now: Instant,
): { type: 'link'; url: string; credits: string[] } | { type: 'hidden' } {
  const credits = approved(m.rights, 'source-link', ['link'], now);
  return credits
    ? {
        type: 'link',
        url: m.sourceUrl,
        credits: [...new Set([...(m.credit ? [m.credit] : []), ...credits])],
      }
    : { type: 'hidden' };
}

export function mediaSourceLink(
  content: AstronomyContent,
  id: string,
  channel: VisibleChannel,
  policy: CurrentPolicy,
): PublicMedia {
  const media = content.media.find((value) => value.id === id);
  return media &&
    publicationDecision(content, channel, policy).state === 'ready'
    ? mediaLink(media, policy.now)
    : { type: 'hidden' };
}

export type PublicationDecision =
  | { state: 'ready'; credits: string[]; sourceUrl: string | null }
  | { state: Denial };

export function publicationDecision(
  content: AstronomyContent,
  channel: VisibleChannel,
  policy: CurrentPolicy,
): PublicationDecision {
  const reviewed = currentReview(content, policy);
  if (reviewed) return { state: reviewed };
  // v1 has no links from text segments to individual claims. Every attached claim gates the summary.
  if (content.claims.some((claim) => claim.verification !== 'confirmed'))
    return { state: 'claim-hold' };
  const actions: RightsAction[] =
    channel === 'ad-app' ? ['republish', 'commercial'] : ['republish'];
  if (content.textOrigin === 'translated') actions.push('translate');
  const credits = approved(content.textRights, channel, actions, policy.now);
  if (!credits) return { state: 'rights' };
  const origin = content.sources.find((s) => s.id === content.primarySourceId);
  const linkCredits = approved(
    content.textRights,
    'source-link',
    ['link'],
    policy.now,
  );
  return {
    state: 'ready',
    credits: [...new Set([...credits, ...(linkCredits ?? [])])],
    sourceUrl: linkCredits && origin ? origin.originalUrl : null,
  };
}

/** Source-link permission is evaluated independently of reproducing the source text. */
export function sourceLink(
  content: AstronomyContent,
  policy: CurrentPolicy,
): { url: string; credits: string[] } | null {
  if (currentReview(content, policy)) return null;
  const origin = content.sources.find((s) => s.id === content.primarySourceId);
  const credits = approved(
    content.textRights,
    'source-link',
    ['link'],
    policy.now,
  );
  return origin && credits ? { url: origin.originalUrl, credits } : null;
}

export function searchResult(
  content: AstronomyContent,
  policy: CurrentPolicy,
): SearchResult | null {
  if (publicationDecision(content, 'app', policy).state !== 'ready')
    return null;
  const object = content.kind === 'celestial-object' ? content.detail : null;
  const identifiers =
    object?.identifiers.map(({ catalog, designation }) =>
      catalog === 'other' ? designation : catalog + ' ' + designation,
    ) ?? [];
  return {
    id: content.id,
    revision: content.revision.number,
    kind: content.kind,
    titleJa: content.titleJa,
    aliases: object?.aliases ?? [],
    identifiers,
    tags: content.tags,
  };
}

/** Project a reviewed document without exposing private policy or media URLs. */
export function publicContent(
  content: AstronomyContent,
  channel: 'app' | 'ad-app',
  policy: CurrentPolicy,
): PublicAstronomyContent | null {
  const decision = publicationDecision(content, channel, policy);
  const { verification, publishedAt } = content;
  if (decision.state !== 'ready' || !verification || !publishedAt) return null;
  return {
    version: 1,
    kind: content.kind,
    id: content.id,
    locale: content.locale,
    titleJa: content.titleJa,
    summaryJa: content.summaryJa,
    publishedAt,
    verifiedAt: verification.checkedAt,
    validUntil: verification.validUntil,
    revision: content.revision.number,
    corrected: content.revision.change === 'correction',
    primarySourceUrl: decision.sourceUrl,
    credits: decision.credits,
    citations: content.sources.map(
      ({ id, publisher, sourceClass, documentVersion, locator }) => ({
        id,
        publisher,
        sourceClass,
        documentVersion,
        locator,
      }),
    ),
    claims: content.claims,
    media: content.media.map((m) => ({
      id: m.id,
      presentation: presentMedia(m, channel, policy.now, 'thumbnail'),
    })),
    tags: content.tags,
    detail: content.detail,
  } as PublicAstronomyContent; // kind and detail are taken from the same discriminated input.
}

/** Pure intent generation. Consent, quotas, current approval and Outbox claims are separate checks. */
export function notificationIntent(
  content: AstronomyContent,
  policy: CurrentPolicy,
  recipient: {
    id: string;
    enabled: boolean;
    previouslyDeliveredRevision: number | null;
  },
): NotificationIntent | null {
  const { revision } = content;
  if (
    !recipient.enabled ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(recipient.id)
  )
    return null;
  if (
    recipient.previouslyDeliveredRevision !== null &&
    (!Number.isSafeInteger(recipient.previouslyDeliveredRevision) ||
      recipient.previouslyDeliveredRevision < 1 ||
      recipient.previouslyDeliveredRevision >= revision.number)
  )
    return null;
  const decision = publicationDecision(content, 'telegram', policy);
  const purpose =
    revision.change === 'withdrawal'
      ? 'withdrawal'
      : revision.change === 'correction' &&
          recipient.previouslyDeliveredRevision !== null
        ? 'correction'
        : 'publication';
  if (purpose === 'withdrawal') {
    // Only a state-change marker may be sent. The withdrawn text/media never enter the intent.
    if (
      decision.state !== 'withdrawn' ||
      recipient.previouslyDeliveredRevision === null
    )
      return null;
  } else if (decision.state !== 'ready') return null;
  return {
    contentId: content.id,
    kind: content.kind,
    revision: revision.number,
    recipientId: recipient.id,
    channel: 'telegram',
    purpose,
    deliveryKey: [
      content.id,
      revision.number,
      'telegram',
      purpose,
      recipient.id,
    ].join(':'),
  };
}
