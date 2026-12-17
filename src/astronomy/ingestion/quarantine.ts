import { inScope } from '../../collection/policy';
import { digest } from '../../collection/text';
import { CollectionError } from '../../collection/types';
import {
  type AccountObservation,
  assess,
  COSTS,
} from '../../operations/policy';
import type { FirstOperation } from '../../release/first-operation';
import { type Capture, packCapture } from '../../unattended/envelope';
import { IsolatedCollectionStore } from '../../unattended/store';
import type { ContentKind } from '../contracts';
import { parseScienceDocument } from './adapters';
import { identify, type QuarantineItem } from './draft';
import { documentUrl, parserVersion } from './normalize';
import type { ParseProfile } from './sources';

const maxPages = 6;
const cost = {
  ...COSTS.collect,
  requests: 1,
  subrequests: 0,
  reads: 1500,
  writes: 100,
  databaseBytes: 512 * 1024,
};

export { cost as scienceQuarantineCost };

const dayMs = 86_400_000;
const maxAccountAttempts = 24;
const maxSourceAttempts = 6;
const leaseMs = 30_000;

/** Isolated fixture tables. No application binding, production code path or migration loads these. */
export const scienceFixtureSchema = [
  `CREATE TABLE r03_state (source_id TEXT NOT NULL, kind TEXT NOT NULL, generation INTEGER NOT NULL,
    approval TEXT NOT NULL, expected_url TEXT, last_fetched INTEGER NOT NULL, pages INTEGER NOT NULL,
    PRIMARY KEY(source_id,kind))`,
  `CREATE TABLE r03_page (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, kind TEXT NOT NULL,
    day TEXT NOT NULL, owner TEXT NOT NULL, parsed_at INTEGER NOT NULL)`,
  `CREATE TABLE r03_attempt (owner TEXT PRIMARY KEY, id TEXT NOT NULL, source_id TEXT NOT NULL,
    day TEXT NOT NULL, lease_until INTEGER NOT NULL, failure TEXT)`,
  'CREATE INDEX r03_attempt_day_source ON r03_attempt(day,source_id)',
  'CREATE INDEX r03_attempt_receipt ON r03_attempt(id)',
  `CREATE TABLE r03_item (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, kind TEXT NOT NULL,
    fingerprint TEXT NOT NULL, previous_fingerprint TEXT, approval TEXT NOT NULL,
    parser_version TEXT NOT NULL, body TEXT NOT NULL)`,
] as const;

type Target = {
  sourceId: string;
  kind: ContentKind;
  initialUrl: string;
  profile: ParseProfile;
};
type Inbox = { body: string; body_hash: string; received: number };
type Grant = { fingerprint: string; origin: string; paths: string };
type State = {
  generation: number;
  approval: string;
  expected_url: string | null;
  last_fetched: number;
  pages: number;
};
type Existing = {
  id: string;
  fingerprint: string;
  approval: string;
  parser_version: string;
};

export class ScienceQuarantine {
  constructor(
    private readonly db: D1Database,
    private readonly clock = Date.now,
    private readonly staging?: FirstOperation,
  ) {}
  private statement(query: string, ...args: unknown[]) {
    return this.db.prepare(query).bind(...args);
  }

  /** Consume only an authenticated receipt accepted by the DEV-R02 isolation namespace. */
  async consume(
    id: string,
    target: Target,
    evidence: AccountObservation | null,
    signal: AbortSignal,
  ) {
    await new IsolatedCollectionStore(this.db, this.staging).ready();
    const now = this.clock();
    if (signal.aborted) return { state: 'held', code: 'aborted' } as const;
    if (
      !/^[a-zA-Z0-9_-]{1,80}$/.test(id) ||
      !evidence ||
      evidence.provenance !== (this.staging ? 'cloudflare' : 'fixture') ||
      (this.staging && id !== (await this.staging.receiptId()))
    )
      return { state: 'held', code: 'metrics-unavailable' } as const;
    const inbox = await this.statement(
      "SELECT body,body_hash,received FROM r02_inbox WHERE id=? AND lane='astronomy' AND source_id=?",
      id,
      target.sourceId,
    ).first<Inbox>();
    if (!inbox || (await digest(inbox.body)) !== inbox.body_hash)
      return { state: 'held', code: 'no-receipt' } as const;
    let capture: Capture;
    try {
      capture = JSON.parse(inbox.body) as Capture;
      if (
        packCapture(capture) !== inbox.body ||
        capture.id !== id ||
        capture.lane !== 'astronomy' ||
        capture.sourceId !== target.sourceId ||
        capture.kind !== target.kind ||
        capture.fetchedAt > inbox.received ||
        inbox.received > now ||
        now - capture.fetchedAt >= dayMs
      )
        return { state: 'held', code: 'receipt-scope' } as const;
    } catch {
      return { state: 'held', code: 'no-receipt' } as const;
    }
    const grant = await this.statement(
      `SELECT fingerprint,origin,paths FROM r02_grants
      WHERE source_id=? AND lane='astronomy' AND fingerprint=? AND kind=? AND revoked=0 AND deadline>?`,
      target.sourceId,
      capture.approval,
      target.kind,
      now,
    ).first<Grant>();
    if (!grant) return { state: 'held', code: 'approval-held' } as const;
    let initial: string;
    let page: URL;
    let paths: unknown;
    try {
      initial = documentUrl(target.initialUrl, target.profile).href;
      page = documentUrl(capture.url, target.profile);
      paths = JSON.parse(grant.paths);
    } catch {
      return { state: 'held', code: 'scope-held' } as const;
    }
    if (
      page.origin !== grant.origin ||
      !Array.isArray(paths) ||
      !paths.every((p) => typeof p === 'string') ||
      !inScope(page, paths)
    )
      return { state: 'held', code: 'scope-held' } as const;
    if (
      await this.statement('SELECT id FROM r03_page WHERE id=?', id).first('id')
    )
      return { state: 'duplicate' } as const;
    const state = await this.statement(
      'SELECT * FROM r03_state WHERE source_id=? AND kind=?',
      target.sourceId,
      target.kind,
    ).first<State>();
    const continuation =
      state?.approval === capture.approval && state.expected_url !== null;
    const expected = continuation ? state.expected_url : initial;
    if (
      page.href !== expected ||
      (state && capture.fetchedAt <= state.last_fetched)
    )
      return { state: 'held', code: 'checkpoint-conflict' } as const;
    const pageNumber = continuation ? state.pages + 1 : 1;
    const day = new Date(now).toISOString().slice(0, 10);
    const totals = await this.statement(
      'SELECT COUNT(*) AS total,COALESCE(SUM(source_id=?),0) AS perSource FROM r03_attempt WHERE day=?',
      target.sourceId,
      day,
    ).first<{ total: number; perSource: number }>();
    if (
      !totals ||
      totals.total >= maxAccountAttempts ||
      totals.perSource >= maxSourceAttempts
    )
      return { state: 'held', code: 'budget-exhausted' } as const;
    // Match the R02 reservation for the event lane before charging this isolated parse.
    const event = COSTS.collect;
    const prior = {
      requests: totals.total * cost.requests + 16 * 3,
      reads: totals.total * cost.reads + 16 * event.reads,
      writes: totals.total * cost.writes + 16 * event.writes,
      databaseBytes: totals.total * cost.databaseBytes + 16 * 2_000_000,
      telemetry: totals.total * cost.telemetry + 16 * event.telemetry,
    };
    const budget = assess(evidence, prior, cost, now);
    if (!budget.allowed) return { state: 'held', code: budget.code } as const;
    const owner = crypto.randomUUID();
    const grantActive = `EXISTS(SELECT 1 FROM r02_grants WHERE source_id=? AND kind=? AND lane='astronomy'
      AND fingerprint=? AND origin=? AND paths=? AND revoked=0 AND deadline>?)`;
    const grantParams = [
      target.sourceId,
      target.kind,
      grant.fingerprint,
      grant.origin,
      grant.paths,
    ];
    const generation = state?.generation ?? 0;
    const startedAt = this.clock();
    const startFence = this.staging?.scienceFence(startedAt) ?? {
      sql: '1',
      args: [],
    };
    if (
      signal.aborted ||
      new Date(startedAt).toISOString().slice(0, 10) !== day ||
      !assess(evidence, prior, cost, startedAt).allowed
    )
      return { state: 'held', code: 'budget-changed' } as const;
    const claim = await this.statement(
      `INSERT INTO r03_attempt (owner,id,source_id,day,lease_until)
      SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM r03_attempt WHERE day=?)=?
      AND COALESCE((SELECT generation FROM r03_state WHERE source_id=? AND kind=?),0)=?
      AND NOT EXISTS(SELECT 1 FROM r03_page WHERE id=?)
      AND (SELECT COUNT(*) FROM r03_attempt WHERE id=?)<2
      AND NOT EXISTS(SELECT 1 FROM r03_attempt WHERE id=? AND (lease_until>? OR failure IS NOT NULL))
      AND ${grantActive} AND ${startFence.sql}`,
      owner,
      id,
      target.sourceId,
      day,
      startedAt + leaseMs,
      day,
      totals.total,
      target.sourceId,
      target.kind,
      generation,
      id,
      id,
      id,
      startedAt,
      ...grantParams,
      startedAt,
      ...startFence.args,
    ).run();
    if (claim.meta.changes !== 1)
      return { state: 'held', code: 'checkpoint-conflict' } as const;
    const fail = async (code: string) => {
      await this.statement(
        'UPDATE r03_attempt SET failure=? WHERE owner=?',
        code,
        owner,
      ).run();
      return { state: 'held', code } as const;
    };
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(1500)]);
    const started = performance.now();
    let parsed: ReturnType<typeof parseScienceDocument>;
    try {
      parsed = parseScienceDocument(
        capture.content,
        capture.contentType,
        page.href,
        target.profile,
        target.kind,
        deadline,
      );
    } catch (error) {
      return fail(
        error instanceof CollectionError ? error.code : 'parse-error',
      );
    }
    if (parsed.nextUrl !== null && !inScope(new URL(parsed.nextUrl), paths))
      return fail('pagination-bound');
    const capped = parsed.nextUrl !== null && pageNumber >= maxPages;
    const nextUrl = capped ? null : parsed.nextUrl;
    const records = new Map<
      string,
      { item: (typeof parsed.items)[number]; fingerprint: string }
    >();
    for (const item of parsed.items) {
      const row = await identify(item, target.sourceId, target.kind);
      const prior = records.get(row.id);
      if (prior && prior.fingerprint !== row.fingerprint)
        return fail('duplicate-conflict');
      records.set(row.id, { item, fingerprint: row.fingerprint });
    }
    const ids = [...records.keys()];
    const known = ids.length
      ? await this.statement(
          `SELECT id,fingerprint,approval,parser_version FROM r03_item WHERE id IN (${ids.map(() => '?').join(',')})`,
          ...ids,
        ).all<Existing>()
      : { results: [] };
    const previous = new Map(known.results.map((row) => [row.id, row]));
    const ownsPage = 'EXISTS(SELECT 1 FROM r03_page WHERE id=? AND owner=?)';
    const writes = [];
    let unchanged = 0,
      changed = 0;
    for (const [rowId, { item, fingerprint }] of records) {
      const old = previous.get(rowId);
      const same = old?.fingerprint === fingerprint;
      if (same) {
        unchanged++;
        if (
          old.approval === capture.approval &&
          old.parser_version === parserVersion
        )
          continue;
      } else changed++;
      const body: QuarantineItem = {
        ...item,
        id: rowId,
        sourceId: target.sourceId,
        kind: target.kind,
        sourceClass: target.profile.sourceClass,
        approval: capture.approval,
        captureId: id,
        captureUrl: capture.url,
        fetchedAt: capture.fetchedAt,
        parserVersion,
        fingerprint,
        change: old
          ? same
            ? 'refresh'
            : item.correction
              ? 'correction'
              : 'update'
          : 'new',
      };
      writes.push(
        this.statement(
          `INSERT INTO r03_item SELECT ?,?,?,?,?,?,?,? WHERE ${ownsPage}
        ON CONFLICT(id) DO UPDATE SET
          previous_fingerprint=CASE WHEN r03_item.fingerprint=excluded.fingerprint
            THEN r03_item.previous_fingerprint ELSE excluded.previous_fingerprint END,
          fingerprint=excluded.fingerprint,approval=excluded.approval,parser_version=excluded.parser_version,body=excluded.body`,
          rowId,
          target.sourceId,
          target.kind,
          fingerprint,
          old?.fingerprint ?? null,
          capture.approval,
          parserVersion,
          JSON.stringify(body),
          id,
          owner,
        ),
      );
    }
    const committedAt = this.clock();
    if (deadline.aborted || performance.now() - started >= 1500)
      return { state: 'held', code: 'aborted' } as const;
    if (
      new Date(committedAt).toISOString().slice(0, 10) !== day ||
      !assess(evidence, prior, cost, committedAt).allowed
    )
      return { state: 'held', code: 'budget-changed' } as const;
    // Capture, cursor and candidate upserts are fenced by one transaction and the same grant.
    const commitFence = this.staging?.scienceFence(committedAt) ?? {
      sql: '1',
      args: [],
    };
    const result = await this.db.batch([
      this.statement(
        `INSERT INTO r03_page SELECT ?,?,?,?,?,? WHERE
        EXISTS(SELECT 1 FROM r03_attempt WHERE owner=? AND id=? AND lease_until>? AND failure IS NULL) AND
        COALESCE((SELECT generation FROM r03_state WHERE source_id=? AND kind=?),0)=? AND
        EXISTS(SELECT 1 FROM r02_inbox WHERE id=? AND body_hash=?) AND
        ${grantActive} AND ${commitFence.sql}
        ON CONFLICT(id) DO NOTHING`,
        id,
        target.sourceId,
        target.kind,
        day,
        owner,
        committedAt,
        owner,
        id,
        committedAt,
        target.sourceId,
        target.kind,
        generation,
        id,
        inbox.body_hash,
        ...grantParams,
        committedAt,
        ...commitFence.args,
      ),
      ...writes,
      this.statement(
        `INSERT INTO r03_state SELECT ?,?,?,?,?,?,? WHERE ${ownsPage}
        ON CONFLICT(source_id,kind) DO UPDATE SET generation=excluded.generation,approval=excluded.approval,
        expected_url=excluded.expected_url,last_fetched=excluded.last_fetched,pages=excluded.pages`,
        target.sourceId,
        target.kind,
        (state?.generation ?? 0) + 1,
        capture.approval,
        nextUrl,
        capture.fetchedAt,
        pageNumber,
        id,
        owner,
      ),
    ]);
    return result[0]?.meta.changes === 1
      ? ({ state: 'quarantined', changed, unchanged, nextUrl, capped } as const)
      : ({ state: 'held', code: 'checkpoint-conflict' } as const);
  }
}
