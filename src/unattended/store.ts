import { inScope, safeUrl } from '../collection/policy';
import type { AccountObservation } from '../operations/policy';
import { assess, COSTS } from '../operations/policy';
import {
  type FirstOperation,
  firstNasaScope,
} from '../release/first-operation';
import {
  type Capture,
  type KeyScope,
  type Lane,
  openCapture,
  packCapture,
  stagingScienceAudience,
} from './envelope';

const period = 3 * 60 * 60_000;
const leaseMs = 60_000;
const maximumAttempts = 2;
const policyCost = {
  ...COSTS.collect,
  requests: 3,
  subrequests: 4,
  databaseBytes: 2_000_000,
};
export const requestLimit = policyCost.subrequests;

/** Executed only by the isolated D1 test setup. Never targeted at a Wrangler binding. */
export const fixtureSchema = [
  "CREATE TABLE r02_identity (mode TEXT PRIMARY KEY CHECK(mode='isolated-v1'))",
  "INSERT INTO r02_identity VALUES ('isolated-v1')",
  `CREATE TABLE r02_grants (source_id TEXT PRIMARY KEY, lane TEXT NOT NULL, fingerprint TEXT NOT NULL,
    revoked INTEGER NOT NULL DEFAULT 0, deadline INTEGER NOT NULL,
    origin TEXT NOT NULL, paths TEXT NOT NULL, kind TEXT NOT NULL)`,
  `CREATE TABLE r02_attempts (lane TEXT NOT NULL, slot INTEGER NOT NULL, attempt INTEGER NOT NULL,
    owner TEXT NOT NULL UNIQUE, source_id TEXT NOT NULL, fingerprint TEXT NOT NULL, day TEXT NOT NULL,
    started INTEGER NOT NULL, lease_until INTEGER NOT NULL, retry_at INTEGER,
    state TEXT NOT NULL DEFAULT 'leased', code TEXT, PRIMARY KEY(lane,slot,attempt))`,
  'CREATE INDEX r02_attempt_day ON r02_attempts(day)',
  'CREATE INDEX r02_attempt_source ON r02_attempts(source_id,started)',
  `CREATE TABLE r02_outbox (id TEXT PRIMARY KEY, owner TEXT NOT NULL, body TEXT NOT NULL,
    lane TEXT NOT NULL, source_id TEXT NOT NULL, etag TEXT, last_modified TEXT, recorded INTEGER NOT NULL)`,
  'CREATE INDEX r02_outbox_source ON r02_outbox(lane,source_id,recorded)',
  `CREATE TABLE r02_inbox (id TEXT PRIMARY KEY, body_hash TEXT NOT NULL, body TEXT NOT NULL,
    lane TEXT NOT NULL, source_id TEXT NOT NULL, received INTEGER NOT NULL)`,
] as const;

type Previous = {
  attempt: number;
  state: string;
  lease_until: number;
  retry_at: number | null;
};
type Scope = Pick<Capture, 'lane' | 'sourceId' | 'approval' | 'kind'>;
type Lease = Scope & {
  slot: number;
  owner: string;
  attempt: number;
  until: number;
};
type ClaimResult =
  | { state: 'claimed'; lease: Lease }
  | { state: 'blocked'; code: string };

export class IsolatedCollectionStore {
  constructor(
    private readonly db: D1Database,
    private readonly staging?: FirstOperation,
  ) {}
  private statement(query: string, ...values: unknown[]) {
    return this.db.prepare(query).bind(...values);
  }
  async ready() {
    if (this.staging) {
      if (!(await this.staging.readyForScience(this.db)))
        throw Error('R02_STAGING_HELD');
      return;
    }
    if (
      (await this.statement(
        "SELECT mode FROM r02_identity WHERE mode='isolated-v1'",
      ).first('mode')) !== 'isolated-v1'
    )
      throw Error('R02_ISOLATED_ONLY');
  }
  async current(scope: Scope, now: number) {
    return !!(await this.statement(
      `SELECT 1 AS present FROM r02_grants
      WHERE source_id=? AND lane=? AND fingerprint=? AND kind=? AND revoked=0 AND deadline>?`,
      scope.sourceId,
      scope.lane,
      scope.approval,
      scope.kind,
      now,
    ).first('present'));
  }
  async claim(
    scope: Scope,
    now: number,
    scheduled: number,
    intervalSeconds: number,
    evidence: AccountObservation | null,
  ): Promise<ClaimResult> {
    if (this.staging)
      return { state: 'blocked', code: 'staging-private-receiver' };
    await this.ready();
    const slot = Math.floor(now / period) * period;
    if (
      !Number.isSafeInteger(now) ||
      now <= 0 ||
      slot !== scheduled ||
      now + leaseMs > slot + period
    )
      return { state: 'blocked', code: 'missed-slot' };
    if (!Number.isSafeInteger(intervalSeconds) || intervalSeconds < 1)
      return { state: 'blocked', code: 'invalid-interval' };
    if (!evidence || evidence.provenance !== 'fixture')
      return { state: 'blocked', code: 'metrics-unavailable' };
    const day = new Date(now).toISOString().slice(0, 10);
    const taken =
      (await this.statement(
        'SELECT COUNT(*) AS n FROM r02_attempts WHERE day=?',
        day,
      ).first<number>('n')) ?? 0;
    // Serialized with the atomic INSERT below. Reservations are charged even after a crash.
    // Astronomy admission leaves room for all 16 possible event attempts this UTC day.
    const reservations = taken + (scope.lane === 'astronomy' ? 16 : 0);
    const reserved = {
      requests: reservations * policyCost.requests,
      reads: reservations * policyCost.reads,
      writes: reservations * policyCost.writes,
      databaseBytes: reservations * policyCost.databaseBytes,
      telemetry: reservations * policyCost.telemetry,
    };
    const gate = assess(evidence, reserved, policyCost, now);
    if (!gate.allowed) return { state: 'blocked', code: gate.code };
    const previous = await this.statement(
      `SELECT attempt,state,lease_until,retry_at FROM r02_attempts
      WHERE lane=? AND slot=? ORDER BY attempt DESC LIMIT 1`,
      scope.lane,
      slot,
    ).first<Previous>();
    if (
      previous &&
      (previous.attempt >= maximumAttempts ||
        !['leased', 'retry'].includes(previous.state) ||
        (previous.state === 'leased' && previous.lease_until > now) ||
        (previous.retry_at ?? 0) > now)
    )
      return { state: 'blocked', code: 'slot-held' };
    const attempt = (previous?.attempt ?? 0) + 1,
      owner = crypto.randomUUID(),
      until = now + leaseMs;
    const result = await this.statement(
      `INSERT INTO r02_attempts
      (lane,slot,attempt,owner,source_id,fingerprint,day,started,lease_until)
      SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM r02_attempts WHERE day=?)=?
        AND (SELECT COUNT(*) FROM r02_attempts WHERE lane=? AND slot=?)=?
        AND (?=1 OR EXISTS(SELECT 1 FROM r02_attempts
          WHERE lane=? AND slot=? AND attempt=? AND source_id=? AND fingerprint=? AND
          ((state='leased' AND lease_until<=?) OR (state='retry' AND retry_at<=?))))
        AND NOT EXISTS(SELECT 1 FROM r02_attempts WHERE lane=? AND state='leased' AND lease_until>?)
        AND NOT EXISTS(SELECT 1 FROM r02_attempts WHERE source_id=? AND started>?)
        AND NOT EXISTS(SELECT 1 FROM r02_attempts WHERE source_id=? AND retry_at>?)
        AND (SELECT COUNT(*) FROM r02_attempts WHERE source_id=? AND day=?)<8
        AND EXISTS(SELECT 1 FROM r02_grants WHERE source_id=? AND lane=? AND fingerprint=? AND kind=? AND revoked=0 AND deadline>?)
      ON CONFLICT DO NOTHING`,
      scope.lane,
      slot,
      attempt,
      owner,
      scope.sourceId,
      scope.approval,
      day,
      now,
      until,
      day,
      taken,
      scope.lane,
      slot,
      attempt - 1,
      attempt,
      scope.lane,
      slot,
      attempt - 1,
      scope.sourceId,
      scope.approval,
      now,
      now,
      scope.lane,
      now,
      scope.sourceId,
      now - intervalSeconds * 1000,
      scope.sourceId,
      now,
      scope.sourceId,
      day,
      scope.sourceId,
      scope.lane,
      scope.approval,
      scope.kind,
      now,
    ).run();
    return result.meta.changes === 1
      ? { state: 'claimed', lease: { ...scope, slot, attempt, owner, until } }
      : { state: 'blocked', code: 'claim-fenced' };
  }
  async active(lease: Lease, now: number) {
    const live = await this.statement(
      `SELECT 1 AS present FROM r02_attempts
      WHERE owner=? AND lane=? AND state='leased' AND lease_until>?`,
      lease.owner,
      lease.lane,
      now,
    ).first('present');
    return !!live && (await this.current(lease, now));
  }
  async latest(scope: Scope) {
    return await this.statement(
      `SELECT id,body,etag,last_modified AS lastModified FROM r02_outbox
      WHERE lane=? AND source_id=? ORDER BY recorded DESC LIMIT 1`,
      scope.lane,
      scope.sourceId,
    ).first<{
      id: string;
      body: string;
      etag: string | null;
      lastModified: string | null;
    }>();
  }
  async contains(id: string) {
    return !!(await this.statement(
      'SELECT 1 AS present FROM r02_outbox WHERE id=?',
      id,
    ).first('present'));
  }
  async capture(id: string, now: number): Promise<Capture | null> {
    await this.ready();
    const body = await this.statement(
      'SELECT body FROM r02_outbox WHERE id=?',
      id,
    ).first<string>('body');
    if (!body) return null;
    const capture = JSON.parse(body) as Capture;
    return (await this.current(capture, now)) ? capture : null;
  }
  async record(
    lease: Lease,
    capture: Capture,
    validators: { etag: string | null; lastModified: string | null },
    now: number,
  ) {
    if (
      capture.sourceId !== lease.sourceId ||
      capture.approval !== lease.approval ||
      capture.lane !== lease.lane ||
      capture.kind !== lease.kind ||
      capture.fetchedAt < lease.until - leaseMs ||
      capture.fetchedAt > now
    )
      throw Error('R02_CAPTURE_LEASE');
    const result = await this.db.batch([
      this.statement(
        `INSERT INTO r02_outbox (id,owner,body,lane,source_id,etag,last_modified,recorded)
        SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM r02_attempts a JOIN r02_grants g
          ON g.source_id=a.source_id AND g.lane=a.lane AND g.fingerprint=a.fingerprint
          WHERE a.owner=? AND a.state='leased' AND a.lease_until>? AND g.revoked=0 AND g.deadline>? AND g.kind=?)
        ON CONFLICT(id) DO NOTHING`,
        capture.id,
        lease.owner,
        packCapture(capture),
        lease.lane,
        lease.sourceId,
        validators.etag,
        validators.lastModified,
        now,
        lease.owner,
        now,
        now,
        capture.kind,
      ),
      this.statement(
        `UPDATE r02_attempts SET state='done',code='captured'
        WHERE owner=? AND state='leased' AND lease_until>? AND EXISTS(
          SELECT 1 FROM r02_outbox WHERE owner=? AND id=?)`,
        lease.owner,
        now,
        lease.owner,
        capture.id,
      ),
    ]);
    return result[0]?.meta.changes === 1 && result[1]?.meta.changes === 1;
  }
  async finish(
    lease: Lease,
    now: number,
    state: 'done' | 'retry' | 'failed',
    code: string,
    retryAt: number | null = null,
  ) {
    const result = await this.statement(
      `UPDATE r02_attempts SET state=?,code=?,retry_at=?
      WHERE owner=? AND state='leased' AND lease_until>?`,
      state,
      code,
      retryAt,
      lease.owner,
      now,
    ).run();
    return result.meta.changes === 1;
  }
  async receive(
    wire: string,
    keys: ReadonlyMap<string, KeyScope>,
    now: number,
    exactScope?: Pick<Capture, 'lane' | 'kind' | 'sourceId' | 'url'>,
  ) {
    await this.ready();
    const opened = await openCapture(
      wire,
      keys,
      now,
      this.staging ? stagingScienceAudience : undefined,
    );
    if (!opened) return 'invalid-signature' as const;
    const { capture, bodyHash } = opened;
    if (this.staging) {
      if (capture.id !== (await this.staging.receiptId()))
        return 'scope-held' as const;
      exactScope = firstNasaScope;
    }
    if (
      exactScope &&
      (capture.lane !== exactScope.lane ||
        capture.kind !== exactScope.kind ||
        capture.sourceId !== exactScope.sourceId ||
        capture.url !== exactScope.url)
    )
      return 'scope-held' as const;
    const grant = await this.statement(
      `SELECT origin,paths FROM r02_grants
      WHERE source_id=? AND lane=? AND fingerprint=? AND kind=? AND deadline>? AND revoked=0`,
      capture.sourceId,
      capture.lane,
      capture.approval,
      capture.kind,
      now,
    ).first<{ origin: string; paths: string }>();
    if (!grant) return 'approval-held' as const;
    try {
      const allowed = new URL(grant.origin);
      const url = safeUrl(capture.url, [allowed.hostname]);
      const paths: unknown = JSON.parse(grant.paths);
      if (
        url.origin !== allowed.origin ||
        !Array.isArray(paths) ||
        !paths.every((p) => typeof p === 'string') ||
        !inScope(url, paths)
      )
        return 'scope-held' as const;
    } catch {
      return 'scope-held' as const;
    }
    // The insert fences approval and persists replay state in the same SQL statement.
    const fence = this.staging?.scienceFence(now) ?? { sql: '1', args: [] };
    const written = await this.statement(
      `INSERT INTO r02_inbox
      SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM r02_grants
        WHERE source_id=? AND lane=? AND fingerprint=? AND kind=? AND deadline>? AND revoked=0 AND origin=? AND paths=?)
      AND ${fence.sql}
      ON CONFLICT(id) DO NOTHING`,
      capture.id,
      bodyHash,
      packCapture(capture),
      capture.lane,
      capture.sourceId,
      now,
      capture.sourceId,
      capture.lane,
      capture.approval,
      capture.kind,
      now,
      grant.origin,
      grant.paths,
      ...fence.args,
    ).run();
    if (written.meta.changes === 1) return 'accepted' as const;
    if (!(await this.current(capture, now))) return 'approval-held' as const;
    const existing = await this.statement(
      'SELECT body_hash FROM r02_inbox WHERE id=?',
      capture.id,
    ).first('body_hash');
    return existing === bodyHash
      ? ('duplicate' as const)
      : ('conflict' as const);
  }
}
