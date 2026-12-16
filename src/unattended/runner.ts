import type { ContentKind } from '../astronomy/contracts';
import { SafeHttpCollector } from '../collection/http';
import { assertApproval } from '../collection/policy';
import { digest } from '../collection/text';
import {
  type Approval,
  CollectionError,
  type Limits,
  type Transport,
} from '../collection/types';
import type { AccountObservation } from '../operations/policy';
import type { Registration } from '../registry';
import type { Capture } from './envelope';
import { IsolatedCollectionStore, requestLimit } from './store';

export type ScheduledSource =
  | { lane: 'events'; kind: 'event'; sourceId: string }
  | { lane: 'astronomy'; kind: ContentKind; sourceId: string };
export type ApprovedSource = { source: Registration; approval: Approval };
type SourceReader = (sourceId: string) => Promise<ApprovedSource | null>;
const retryable = new Set([
  'timeout',
  'network-error',
  'rate-limited',
  'temporary-server-error',
]);

export async function approvalFingerprint(snapshot: ApprovedSource) {
  const { source, approval } = snapshot;
  return digest(
    JSON.stringify({
      approval,
      id: source.id,
      state: source.state,
      officialUrl: source.officialUrl,
      allowedHosts: source.allowedHosts,
      format: source.format,
      parserApproved: source.parserApproved,
      officialStatus: source.officialStatus,
      robotsStatus: source.robotsStatus,
      robotsCheckedAt: source.robotsCheckedAt,
      termsStatus: source.termsStatus,
      termsReviewedAt: source.termsReviewedAt,
      minIntervalSeconds: source.minIntervalSeconds,
    }),
  );
}

/** One bounded slot entry. Source selection/approval is provided by the isolated registry. */
export class ScheduledCollector {
  constructor(
    private readonly store: IsolatedCollectionStore,
    private readonly readSource: SourceReader,
    private readonly transport: Transport,
    private readonly clock = Date.now,
    private readonly httpLimits: Partial<
      Pick<Limits, 'maxRequests' | 'maxRedirects' | 'maxRetries'>
    > = {},
  ) {}

  async tick(
    target: ScheduledSource,
    scheduled: number,
    evidence: AccountObservation | null,
    signal: AbortSignal,
  ) {
    await this.store.ready();
    if (signal.aborted) return { state: 'blocked', code: 'aborted' } as const;
    if (this.transport.assurance !== 'fixture')
      return { state: 'blocked', code: 'controlled-fixture-required' } as const;
    const now = this.clock();
    const snapshot = await this.readSource(target.sourceId);
    if (!snapshot || snapshot.source.id !== target.sourceId)
      return { state: 'blocked', code: 'approval-held' } as const;
    try {
      assertApproval(
        snapshot.source,
        snapshot.approval,
        new Date(now).toISOString(),
      );
    } catch {
      return { state: 'blocked', code: 'approval-held' } as const;
    }
    const fingerprint = await approvalFingerprint(snapshot);
    const claim = await this.store.claim(
      { ...target, approval: fingerprint },
      now,
      scheduled,
      Math.max(
        snapshot.source.minIntervalSeconds ?? 0,
        snapshot.approval.minIntervalSeconds,
      ),
      evidence,
    );
    if (claim.state !== 'claimed') return claim;
    const { lease } = claim,
      stepSignal = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
    const check = async () => {
      if (stepSignal.aborted) throw new CollectionError('aborted');
      const checkedAt = this.clock();
      const current = await this.readSource(target.sourceId);
      if (
        !current ||
        fingerprint !== (await approvalFingerprint(current)) ||
        !(await this.store.active(lease, checkedAt))
      )
        throw new CollectionError('policy-changed');
      assertApproval(
        current.source,
        current.approval,
        new Date(checkedAt).toISOString(),
      );
    };
    let http: SafeHttpCollector | undefined;
    try {
      await check();
      const last = await this.store.latest({
        ...target,
        approval: fingerprint,
      });
      const prior = last ? (JSON.parse(last.body) as Capture) : null;
      const validators =
        prior?.approval === fingerprint &&
        prior.kind === target.kind &&
        prior.url === snapshot.source.officialUrl &&
        last
          ? { etag: last.etag, lastModified: last.lastModified }
          : { etag: null, lastModified: null };
      http = new SafeHttpCollector(
        this.transport,
        snapshot.approval,
        {
          ...this.httpLimits,
          maxRequests: Math.min(
            this.httpLimits.maxRequests ?? requestLimit,
            requestLimit,
          ),
        },
        true,
        this.clock,
        undefined,
        check,
      );
      const page = await http.fetchDocument(
        snapshot.source,
        stepSignal,
        snapshot.source.officialUrl,
        validators,
      );
      await check();
      if (
        page.status === 304 &&
        (!prior || (!validators.etag && !validators.lastModified))
      )
        throw new CollectionError('parse-error');
      const id = await digest(
        JSON.stringify([
          target.lane,
          target.kind,
          target.sourceId,
          fingerprint,
          page.url,
          page.digest,
        ]),
      );
      if (page.status === 304 || (await this.store.contains(id))) {
        const finished = await this.store.finish(
          lease,
          this.clock(),
          'done',
          'unchanged',
        );
        return {
          state: finished ? 'unchanged' : 'lease-lost',
          requests: http.requests,
        } as const;
      }
      const capture: Capture = {
        ...target,
        id,
        approval: fingerprint,
        fetchedAt: Date.parse(page.fetchedAt),
        url: page.url,
        contentType: page.contentType,
        content: page.content,
      };
      const committed = await this.store.record(
        lease,
        capture,
        page,
        this.clock(),
      );
      return committed
        ? ({
            state: 'captured',
            captureId: id,
            requests: http.requests,
          } as const)
        : ({ state: 'lease-lost', requests: http.requests } as const);
    } catch (error) {
      const safe =
        error instanceof CollectionError
          ? error
          : new CollectionError('checkpoint-conflict');
      const finished = this.clock();
      const retryAt = retryable.has(safe.code)
        ? Math.max(
            finished + 60_000 * 2 ** (lease.attempt - 1),
            Date.parse(safe.retryAt ?? '') || 0,
          )
        : null;
      const stored = await this.store.finish(
        lease,
        finished,
        retryAt !== null && lease.attempt < 2 ? 'retry' : 'failed',
        safe.code,
        retryAt,
      );
      return {
        state: stored ? 'failed' : 'lease-lost',
        code: safe.code,
        retryAt,
        requests: http?.requests ?? 0,
      } as const;
    }
  }
}
