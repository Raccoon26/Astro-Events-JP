import { digest } from '../../collection/text';
import type { FirstOperation } from '../../release/first-operation';
import { type Capture, packCapture } from '../../unattended/envelope';
import type {
  AstronomyContent,
  Channel,
  ContentKind,
  CurrentPolicy,
} from '../contracts';
import { sourceClasses } from '../contracts';
import { decodeAstronomyContent, isInstant } from '../decode';
import {
  mediaDisclosure,
  mediaSourceLink,
  publicationDecision,
  publicContent,
} from '../disclosure';
import {
  identify,
  type QuarantineItem,
  toAstronomyDraft,
} from '../ingestion/draft';
import { caps, catalogAllowance, type Observation } from './budget';
import {
  automaticHolds,
  contentId,
  type EditorialInput,
  type EvidenceCheck,
  emptyInput,
  forThumbnail,
  identifiers,
  plain,
  related,
  type SourcePermission,
  safeEvidenceUrls,
  scaleQuantity,
  sha256,
  sourcePermission,
  terms,
  validEditorial,
  validEvidence,
} from './science';

type Head = {
  id: string;
  kind: ContentKind;
  revision: number;
  epoch: number;
  state: string;
  published: string | null;
  expires: string | null;
  primary_source: string | null;
};
type Row = Head & {
  body: string;
  input: string;
  hash: string;
  capture: string | null;
  capture_fingerprint: string | null;
  capture_id: string | null;
  checked: string | null;
  source_until: string | null;
};
type EvidenceRow = { actor: string; at: string; evidence: string };
type Comparison = { checks: EvidenceCheck[] };
type Ref = {
  id: string;
  policyVersion: string;
  documentVersion: string;
  sourceClass: string;
};
type Guard = {
  head: Head;
  content: AstronomyContent;
  extra: EditorialInput;
  row: Row;
};
type CaptureRef = {
  capture: string;
  capture_fingerprint: string;
  capture_id: string;
};
type Expected = { revision: number; epoch: number };
type Result =
  | { state: 'saved' | 'unchanged'; revision: number; epoch: number }
  | { state: 'held'; code: string };
const deny = (code: string) => ({ state: 'held', code }) as const;
const maxDays = 30 * 24 * 60 * 60 * 1000;
const policySql = `NOT EXISTS(SELECT 1 FROM r04_reference x
  LEFT JOIN r04_source s ON s.id=x.source_id AND s.version=x.policy
  WHERE x.id=h.id AND x.revision=h.revision AND (s.id IS NULL OR s.enabled<>1 OR s.valid_until<=?))`;
const currentCapture = `EXISTS(SELECT 1 FROM r03_item q JOIN r03_page p ON p.id=json_extract(q.body,'$.captureId')
  JOIN r02_inbox i ON i.id=p.id AND i.lane='astronomy' AND i.source_id=q.source_id
  JOIN r02_grants g ON g.source_id=q.source_id AND g.lane='astronomy' AND g.kind=q.kind
  WHERE q.id=r.capture AND q.fingerprint=r.capture_fingerprint AND p.id=r.capture_id
  AND g.fingerprint=q.approval AND g.revoked=0 AND g.deadline>?)`;
const currentRefs = `(SELECT MIN(s.valid_until) FROM r04_reference x JOIN r04_source s
  ON s.id=x.source_id AND s.version=x.policy WHERE x.id=h.id AND x.revision=h.revision)`;
const captureExpiry = `(SELECT strftime('%Y-%m-%dT%H:%M:%fZ',g.deadline/1000.0,'unixepoch') FROM r03_item q
  JOIN r02_grants g ON g.source_id=q.source_id WHERE q.id=r.capture)`;
const select = `SELECT h.*,r.body,r.input,r.hash,r.capture,r.capture_fingerprint,r.capture_id,e.at AS checked,
  CASE WHEN r.capture IS NULL THEN ${currentRefs} ELSE MIN(${currentRefs},${captureExpiry}) END AS source_until
  FROM r04_head h JOIN r04_revision r ON r.id=h.id AND r.revision=h.revision
  LEFT JOIN r04_action e ON e.id=h.id AND e.revision=h.revision AND e.action='editorial'`;
const visible = `h.state='visible' AND h.published<=? AND h.expires>? AND ${policySql}
  AND (r.capture IS NULL OR ${currentCapture})`;

/** Private catalog store for isolated fixtures and the approved first staging operation. */
export class AstronomyCatalog {
  constructor(
    private readonly db: D1Database,
    private readonly observe: Observation,
    private readonly clock = Date.now,
    private readonly staging?: FirstOperation,
  ) {}
  private sql(query: string, ...args: unknown[]) {
    return this.db.prepare(query).bind(...args);
  }
  private async reserve(kind: keyof typeof caps, at: number) {
    return (await this.reservation(kind, at)) === 'allowed';
  }

  private async reservation(kind: keyof typeof caps, at: number) {
    if (this.staging && !(await this.staging.readyForScience(this.db)))
      return 'catalog-identity';
    const day = new Date(at).toISOString().slice(0, 10);
    const count = await this.sql(
      `SELECT COALESCE(u.writes,0) AS writes,COALESCE(u.reads,0) AS reads,
      COALESCE(u.protection,0) AS protection FROM
      ${this.staging ? '(SELECT 1)' : "(SELECT 1 FROM r04_identity WHERE mode='astronomy-fixture-v1')"}
      LEFT JOIN r04_usage u ON u.day=?`,
      day,
    ).first<Record<keyof typeof caps, number>>();
    if (!count) return 'catalog-identity';
    if (count[kind] >= caps[kind]) return 'catalog-quota';
    if (
      this.staging
        ? kind === 'reads'
          ? count.reads >= 24
          : count.writes + count.protection >= 8
        : !catalogAllowance(this.observe(), count, kind, at)
    )
      return 'catalog-budget';
    const fence = this.staging?.scienceFence(at) ?? { sql: '1', args: [] };
    const result = await this.sql(
      `INSERT INTO r04_usage(day,writes,reads,protection) SELECT ?,?,?,? WHERE ${fence.sql}
      ON CONFLICT(day) DO UPDATE SET ${kind}=${kind}+1 WHERE writes=? AND reads=? AND protection=?`,
      day,
      kind === 'writes' ? 1 : 0,
      kind === 'reads' ? 1 : 0,
      kind === 'protection' ? 1 : 0,
      ...fence.args,
      count.writes,
      count.reads,
      count.protection,
    ).run();
    return result.meta.changes === 1 ? 'allowed' : 'catalog-contended';
  }
  /** Administrative fixture setup. A retired (source, version) stays retired. */
  async allowSource(p: SourcePermission) {
    const now = this.clock();
    if (
      !sourcePermission(p) ||
      p.validUntil <= new Date(now).toISOString() ||
      !p.classes.every((c) => sourceClasses.includes(c)) ||
      !(await this.reserve('writes', now))
    )
      return false;
    const result = await this.sql(
      'INSERT INTO r04_source(id,version,enabled,valid_until,classes) VALUES(?,?,1,?,?) ON CONFLICT DO NOTHING',
      p.id,
      p.version,
      p.validUntil,
      JSON.stringify(p.classes),
    ).run();
    return result.meta.changes === 1;
  }
  async revokeSource(id: string, version: string) {
    if (
      !contentId(id) ||
      !contentId(version) ||
      !(await this.reserve('protection', this.clock()))
    )
      return false;
    return (
      (
        await this.sql(
          'UPDATE r04_source SET enabled=0 WHERE id=? AND version=? AND enabled=1',
          id,
          version,
        ).run()
      ).meta.changes === 1
    );
  }
  private async row(id: string) {
    return this.sql(select + ' WHERE h.id=?', id).first<Row>();
  }
  private decode(row: Row): Guard | null {
    const response = decodeAstronomyContent(row.body);
    if (!response.ok) return null;
    const extra = JSON.parse(row.input) as EditorialInput;
    return validEditorial(extra, response.content)
      ? { head: row, row, content: response.content, extra }
      : null;
  }
  /** R03 unsigned editorial copy cannot change capture identity, source or measurement provenance. */
  async ingest(
    id: string,
    copy: {
      titleJa: string;
      summaryJa: string;
      textOrigin: 'translated' | 'original-editorial';
    },
    expected: Expected,
  ) {
    const at = this.clock();
    if (!sha256(id) || !(await this.reserve('writes', at)))
      return deny('intake-held');
    const q = await this.sql(
      `SELECT q.body,q.fingerprint,p.id AS receipt,i.body AS signed_body,i.body_hash FROM r03_item q
      JOIN r03_page p ON p.id=json_extract(q.body,'$.captureId')
      JOIN r02_inbox i ON i.id=p.id AND i.lane='astronomy' AND i.source_id=q.source_id
      JOIN r02_grants g ON g.source_id=q.source_id AND g.kind=q.kind AND g.lane='astronomy'
      WHERE q.id=? AND q.approval=g.fingerprint AND g.revoked=0 AND g.deadline>?`,
      id,
      at,
    ).first<{
      body: string;
      fingerprint: string;
      receipt: string;
      signed_body: string;
      body_hash: string;
    }>();
    if (!q || (await digest(q.signed_body)) !== q.body_hash)
      return deny('intake-held');
    let item: QuarantineItem;
    try {
      item = JSON.parse(q.body) as QuarantineItem;
      const capture = JSON.parse(q.signed_body) as Capture;
      const {
        id: storedId,
        sourceId,
        kind,
        sourceClass: _sourceClass,
        approval,
        captureId,
        captureUrl,
        parserVersion: _parserVersion,
        fetchedAt,
        fingerprint,
        change: _change,
        ...normalized
      } = item;
      const current = await identify(normalized, sourceId, kind);
      if (
        storedId !== id ||
        current.id !== id ||
        fingerprint !== q.fingerprint ||
        current.fingerprint !== fingerprint ||
        packCapture(capture) !== q.signed_body ||
        capture.lane !== 'astronomy' ||
        capture.id !== q.receipt ||
        capture.id !== captureId ||
        capture.sourceId !== sourceId ||
        capture.kind !== kind ||
        capture.fetchedAt !== fetchedAt ||
        capture.approval !== approval ||
        capture.url !== captureUrl
      )
        return deny('intake-held');
    } catch {
      return deny('intake-held');
    }
    const draft = toAstronomyDraft(item, copy);
    if (!draft.ok) return deny('intake-shape');
    const current = await this.row(id);
    if (current?.capture_id === q.receipt)
      return {
        state: 'unchanged',
        revision: current.revision,
        epoch: current.epoch,
      } as const;
    const content = {
      ...draft.content,
      revision: {
        ...draft.content.revision,
        number: expected.revision + 1,
        previous: expected.revision || null,
        change: expected.revision
          ? item.change === 'correction'
            ? 'correction'
            : 'update'
          : 'initial',
        reasonJa:
          item.change === 'correction'
            ? '原資料の訂正を検証待ちとして記録'
            : null,
      },
    } as AstronomyContent;
    const input = {
      ...emptyInput,
      photoDetails: item.image
        ? [
            {
              id: 'media-1',
              observatory: item.image.observatory,
              thumbnailRights: [],
            },
          ]
        : [],
    };
    return this.save(
      content,
      input,
      expected,
      {
        capture: id,
        capture_fingerprint: q.fingerprint,
        capture_id: q.receipt,
      },
      at,
    );
  }

  async append(
    json: string,
    extra: EditorialInput,
    expected: Expected,
  ): Promise<Result> {
    const at = this.clock();
    const d = decodeAstronomyContent(json);
    if (
      !d.ok ||
      !(await this.reserve(
        d.content.revision.change === 'correction' && expected.revision > 0
          ? 'protection'
          : 'writes',
        at,
      ))
    )
      return deny('input-or-budget');
    const current = await this.row(d.content.id);
    const capture = current?.capture
      ? {
          capture: current.capture,
          capture_id: current.capture_id ?? '',
          capture_fingerprint: current.capture_fingerprint ?? '',
        }
      : null;
    return this.save(d.content, extra, expected, capture, at);
  }
  private async save(
    c: AstronomyContent,
    extra: EditorialInput,
    expected: Expected,
    capture: CaptureRef | null,
    at: number,
  ): Promise<Result> {
    const now = new Date(at).toISOString(),
      current = await this.row(c.id);
    if (
      !Number.isSafeInteger(expected.revision) ||
      !Number.isSafeInteger(expected.epoch) ||
      c.review !== 'draft' ||
      c.verification ||
      c.revision.change === 'withdrawal' ||
      c.revision.updatedAt > now ||
      c.sources.some((s) => s.checkedAt > now) ||
      c.revision.number !== expected.revision + 1 ||
      (capture &&
        !c.sources.some(
          (s) =>
            s.id === c.primarySourceId &&
            s.documentVersion === capture.capture_fingerprint,
        )) ||
      !validEditorial(extra, c) ||
      !safeEvidenceUrls(c, extra) ||
      !decodeAstronomyContent(
        JSON.stringify({
          ...c,
          media: c.media.map((m) => forThumbnail(m, extra)),
        }),
      ).ok
    )
      return deny('draft-shape');
    const input = JSON.stringify(extra);
    if (new TextEncoder().encode(input).length > 24_000)
      return deny('input-size');
    const identity = identifiers(c);
    if (new Set(identity).size !== identity.length)
      return deny('duplicate-identifier');
    const keys = related(c, extra);
    if (keys.includes(c.id) || keys.length > 24) return deny('relationship');
    const old = current ? this.decode(current)?.content : null;
    if (old?.kind === 'research' && c.kind === 'research') {
      const a = old.detail.identifiers.arxiv?.match(/v(\d+)$/u)?.[1];
      const b = c.detail.identifiers.arxiv?.match(/v(\d+)$/u)?.[1];
      if (
        a &&
        b &&
        old.detail.identifiers.arxiv?.replace(/v\d+$/u, '') ===
          c.detail.identifiers.arxiv?.replace(/v\d+$/u, '') &&
        BigInt(b) < BigInt(a)
      )
        return deny('older-paper-version');
    }
    const body = JSON.stringify(c),
      hash = await digest(body + input);
    if (current?.hash === hash)
      return {
        state: 'unchanged',
        revision: current.revision,
        epoch: current.epoch,
      };
    if (
      (current?.revision ?? 0) !== expected.revision ||
      (current?.epoch ?? 0) !== expected.epoch ||
      (current &&
        (current.kind !== c.kind ||
          current.primary_source !== c.primarySourceId ||
          current.state === 'withdrawn' ||
          !old ||
          c.revision.updatedAt < old.revision.updatedAt))
    )
      return deny('revision-conflict');
    if (current?.state === 'rights-held') {
      const heldAt = await this.sql(
        "SELECT at FROM r04_action WHERE id=? AND revision=? AND action='rights-hold'",
        c.id,
        current.revision,
      ).first<string>('at');
      if (
        !heldAt ||
        [
          ...c.textRights,
          ...c.media.flatMap((m) => m.rights),
          ...extra.photoDetails.flatMap((m) => m.thumbnailRights),
        ].some((r) => r.status === 'permitted' && r.checkedAt <= heldAt)
      )
        return deny('rights-refresh-required');
    }
    const refs: Ref[] = c.sources;
    const auth = `NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN r04_source s
      ON s.id=json_extract(j.value,'$.id') AND s.version=json_extract(j.value,'$.policyVersion')
      WHERE s.id IS NULL OR s.enabled<>1 OR s.valid_until<=? OR NOT EXISTS(
        SELECT 1 FROM json_each(s.classes) k WHERE k.value=json_extract(j.value,'$.sourceClass')))`;
    const nonce = crypto.randomUUID(),
      owns = 'EXISTS(SELECT 1 FROM r04_head WHERE id=? AND nonce=?)';
    const captureGuard = capture
      ? `AND EXISTS(SELECT 1 FROM (SELECT ? AS capture, ? AS capture_fingerprint, ? AS capture_id) r
      WHERE ${currentCapture})`
      : 'AND NOT EXISTS(SELECT 1 FROM r03_item WHERE id=?)';
    const result = await this.db.batch([
      this.sql(
        `INSERT INTO r04_head(id,kind,revision,epoch,state,published,expires,primary_source,nonce)
        SELECT ?,?,?,?,'pending',?,NULL,?,? WHERE ${auth}
        AND NOT EXISTS(SELECT 1 FROM r04_identifier WHERE key IN (SELECT value FROM json_each(?)) AND id<>?)
        AND NOT EXISTS(SELECT 1 FROM json_each(?) j LEFT JOIN r04_head h ON h.id=j.value AND h.kind='celestial-object' WHERE h.id IS NULL)
        AND (?=0 OR EXISTS(SELECT 1 FROM r04_head WHERE id=?))
        ${captureGuard}
        ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,epoch=excluded.epoch,state='pending',
          published=excluded.published,expires=NULL,nonce=excluded.nonce
        WHERE r04_head.revision=? AND r04_head.epoch=? AND r04_head.state<>'withdrawn'`,
        c.id,
        c.kind,
        c.revision.number,
        expected.epoch + 1,
        c.publishedAt,
        c.primarySourceId,
        nonce,
        JSON.stringify(refs),
        now,
        JSON.stringify(identity),
        c.id,
        JSON.stringify(keys),
        expected.revision,
        c.id,
        ...(capture
          ? [
              capture.capture,
              capture.capture_fingerprint,
              capture.capture_id,
              at,
            ]
          : [c.id]),
        expected.revision,
        expected.epoch,
      ),
      this.sql(
        `INSERT INTO r04_revision SELECT ?,?,?,?,?,?,?,? WHERE ${owns}`,
        c.id,
        c.revision.number,
        hash,
        body,
        input,
        capture?.capture ?? null,
        capture?.capture_fingerprint ?? null,
        capture?.capture_id ?? null,
        c.id,
        nonce,
      ),
      this.sql(
        `INSERT INTO r04_reference SELECT ?,?,json_extract(value,'$.id'),json_extract(value,'$.policyVersion'),
        json_extract(value,'$.documentVersion') FROM json_each(?) WHERE ${owns}`,
        c.id,
        c.revision.number,
        JSON.stringify(refs),
        c.id,
        nonce,
      ),
      this.sql(
        `INSERT INTO r04_identifier SELECT value,? FROM json_each(?) WHERE ${owns} ON CONFLICT DO NOTHING`,
        c.id,
        JSON.stringify(identity),
        c.id,
        nonce,
      ),
      this.sql(
        `DELETE FROM r04_search WHERE id=? AND ${owns}`,
        c.id,
        c.id,
        nonce,
      ),
      this.sql(
        `DELETE FROM r04_relation WHERE id=? AND ${owns}`,
        c.id,
        c.id,
        nonce,
      ),
      this.sql(
        `INSERT INTO r04_search SELECT value,?,?,? FROM json_each(?) WHERE ${owns}`,
        c.id,
        c.revision.number,
        c.publishedAt,
        JSON.stringify(terms(c)),
        c.id,
        nonce,
      ),
      this.sql(
        `INSERT INTO r04_relation SELECT value,?,?,? FROM json_each(?) WHERE ${owns}`,
        c.id,
        c.revision.number,
        c.publishedAt,
        JSON.stringify(keys),
        c.id,
        nonce,
      ),
    ]);
    return result[0]?.meta.changes === 1
      ? {
          state: 'saved',
          revision: c.revision.number,
          epoch: expected.epoch + 1,
        }
      : deny('authority-or-conflict');
  }

  async compareEvidence(
    id: string,
    expected: Expected,
    actor: string,
    checks: EvidenceCheck[],
  ) {
    const at = this.clock();
    const g = await this.pending(id, expected, actor, at);
    if (
      !g ||
      !validEvidence(g.content, g.extra, checks) ||
      automaticHolds(g.content, g.extra).length
    )
      return deny('scientific-hold');
    const attempt = await this.sql(
      `INSERT INTO r04_action SELECT h.id,h.revision,'evidence',?,?,'official comparison',?
      FROM r04_head h JOIN r04_revision r ON r.id=h.id AND r.revision=h.revision
      WHERE h.id=? AND h.revision=? AND h.epoch=? AND h.state='pending' AND ${policySql}
      AND (r.capture IS NULL OR ${currentCapture}) ON CONFLICT DO NOTHING`,
      actor,
      new Date(at).toISOString(),
      JSON.stringify({
        checks,
        measurements: g.content.claims.flatMap((claim) =>
          claim.measurements.map((m) => ({
            claimId: claim.id,
            ...m,
            conversion: scaleQuantity(m.quantity),
          })),
        ),
      }),
      id,
      expected.revision,
      expected.epoch,
      new Date(at).toISOString(),
      at,
    ).run();
    return attempt.meta.changes === 1
      ? ({ state: 'compared' } as const)
      : deny('authority-or-conflict');
  }

  async approve(
    id: string,
    expected: Expected,
    actor: string,
    reason: string,
    validUntil: string,
  ) {
    const at = this.clock(),
      now = new Date(at).toISOString();
    if (
      !isInstant(validUntil) ||
      validUntil <= now ||
      Date.parse(validUntil) - at > maxDays ||
      !plain(reason, 600)
    )
      return deny('expiry-or-reason');
    const g = await this.pending(id, expected, actor, at);
    if (!g) return deny('revision-conflict');
    const e = await this.sql(
      "SELECT actor,at,evidence FROM r04_action WHERE id=? AND revision=? AND action='evidence'",
      id,
      expected.revision,
    ).first<EvidenceRow>();
    if (
      !e ||
      e.actor === actor ||
      e.at > now ||
      !g.row.source_until ||
      validUntil > g.row.source_until ||
      !validEvidence(
        g.content,
        g.extra,
        (JSON.parse(e.evidence) as Comparison).checks,
      )
    )
      return deny('editorial-hold');
    const v = this.verified(g.content, now, validUntil);
    if (
      !v ||
      automaticHolds(v, g.extra).length ||
      !this.project(v, g.extra, 'app', now)
    )
      return deny('publication-held');
    const nonce = crypto.randomUUID();
    const result = await this.db.batch([
      this.sql(
        `UPDATE r04_head AS h SET state='visible',epoch=epoch+1,expires=?,nonce=?
        WHERE h.id=? AND h.revision=? AND h.epoch=? AND h.state='pending' AND ${policySql}
        AND EXISTS(SELECT 1 FROM r04_revision r WHERE r.id=h.id AND r.revision=h.revision
          AND (r.capture IS NULL OR ${currentCapture}))`,
        validUntil,
        nonce,
        id,
        expected.revision,
        expected.epoch,
        now,
        at,
      ),
      this.sql(
        `INSERT INTO r04_action SELECT id,revision,'editorial',?,?,?,?
        FROM r04_head WHERE id=? AND nonce=?`,
        actor,
        now,
        reason,
        JSON.stringify({ validUntil, comparedAt: e.at }),
        id,
        nonce,
      ),
    ]);
    return result[0]?.meta.changes === 1
      ? ({ state: 'visible', epoch: expected.epoch + 1 } as const)
      : deny('authority-or-conflict');
  }

  async hold(
    id: string,
    expected: Expected,
    actor: string,
    reason: string,
    check: EvidenceCheck,
    action: 'withdrawal' | 'rights-hold',
  ) {
    const at = this.clock(),
      now = new Date(at).toISOString();
    if (
      !contentId(id) ||
      !contentId(actor) ||
      !plain(reason, 600) ||
      !plain(check?.excerpt, 1200) ||
      !['withdrawal', 'rights-hold'].includes(action) ||
      !(await this.reserve('protection', at))
    )
      return deny('hold-input');
    const row = await this.row(id),
      g = row && this.decode(row);
    // A moderation hold may be issued immediately. A withdrawal requires current documentary authority.
    if (
      !g ||
      !g.content.sources.some(
        (s) => s.id === check.sourceId && s.documentVersion === check.document,
      ) ||
      (action === 'withdrawal' &&
        (check.interpretation !== 'contradicts' ||
          check.target !== 'document' ||
          check.sourceId !== g.content.primarySourceId))
    )
      return deny('hold-evidence');
    const nonce = crypto.randomUUID();
    const result = await this.db.batch([
      this.sql(
        `UPDATE r04_head AS h SET state=?,epoch=epoch+1,nonce=?
        WHERE id=? AND revision=? AND epoch=? AND state NOT IN ('withdrawn',?)
        AND (?='rights-hold' OR ${policySql})`,
        action === 'withdrawal' ? 'withdrawn' : 'rights-held',
        nonce,
        id,
        expected.revision,
        expected.epoch,
        action === 'withdrawal' ? 'withdrawn' : 'rights-held',
        action,
        now,
      ),
      this.sql(
        `INSERT INTO r04_action SELECT id,revision,?,?,?,?,?
        FROM r04_head WHERE id=? AND nonce=?`,
        action,
        actor,
        now,
        reason,
        JSON.stringify(check),
        id,
        nonce,
      ),
    ]);
    return result[0]?.meta.changes === 1
      ? ({ state: action, epoch: expected.epoch + 1 } as const)
      : deny('revision-conflict');
  }

  private async pending(
    id: string,
    expected: Expected,
    actor: string,
    at: number,
  ) {
    if (
      !contentId(id) ||
      !contentId(actor) ||
      !(await this.reserve('writes', at))
    )
      return null;
    const row = await this.row(id);
    return row?.state === 'pending' &&
      row.revision === expected.revision &&
      row.epoch === expected.epoch
      ? this.decode(row)
      : null;
  }

  private verified(
    input: AstronomyContent,
    checkedAt: string,
    validUntil: string,
  ) {
    const d = decodeAstronomyContent(
      JSON.stringify({
        ...input,
        review: 'verified',
        claims: input.claims.map((c) => ({ ...c, verification: 'confirmed' })),
        verification: { checkedAt, validUntil, ruleVersion: 'r04-science-v1' },
      }),
    );
    return d.ok ? d.content : null;
  }
  private policy(content: AstronomyContent, now: string): CurrentPolicy {
    // SQL has already checked every pinned source policy and the current head in the same statement.
    return {
      currentRevision: content.revision.number,
      sourceVersions: new Map(
        content.sources.map((s) => [s.id, s.policyVersion]),
      ),
      now,
    };
  }
  private project(
    c: AstronomyContent,
    extra: EditorialInput,
    channel: 'app' | 'ad-app',
    now: string,
  ) {
    const policy = this.policy(c, now);
    const thumbnails = {
      ...c,
      media: c.media.map((m) => forThumbnail(m, extra)),
    };
    const dto = publicContent(thumbnails, channel, policy);
    if (!dto) return null;
    if (
      c.kind === 'official-photo' &&
      !dto.media.some(
        (m) =>
          m.id === c.detail.featuredMediaId && m.presentation.type !== 'hidden',
      )
    )
      return null;
    return {
      ...dto,
      fixture: true as const,
      explanationJa: extra.explanationJa,
      limitationsJa: extra.limitationsJa,
      terminology: extra.terminology.map(({ term, explanationJa }) => ({
        term,
        explanationJa,
      })),
      citations: dto.citations.map(
        ({ id, publisher, sourceClass, documentVersion }) => ({
          id,
          publisher,
          sourceClass,
          documentVersion,
        }),
      ),
      media: dto.media.map((m) => {
        const original = mediaDisclosure(c, m.id, channel, policy, 'original');
        const asset = c.media.find((x) => x.id === m.id);
        const metadata =
          (m.presentation.type === 'hidden' && original.type === 'hidden') ||
          !asset
            ? null
            : {
                capturedOn: asset.capturedOn,
                instrument: asset.instrument,
                owner: asset.owner,
                observatory:
                  extra.photoDetails.find((x) => x.id === m.id)?.observatory ??
                  null,
              };
        return { ...m, original, metadata };
      }),
    };
  }
  private verifiedRow(row: Row) {
    const g = this.decode(row);
    const expiry =
      row.expires && row.source_until
        ? row.expires < row.source_until
          ? row.expires
          : row.source_until
        : null;
    return g && row.checked && expiry
      ? { ...g, verified: this.verified(g.content, row.checked, expiry) }
      : null;
  }

  async detail(id: string, channel: 'app' | 'ad-app' = 'app') {
    return (await this.detailResult(id, channel)).content;
  }
  private async currentDetail(id: string) {
    const at = this.clock(),
      now = new Date(at).toISOString();
    if (!contentId(id)) return { state: 'missing', content: null } as const;
    const allowance = await this.reservation('reads', at);
    if (allowance !== 'allowed')
      return {
        state: 'unavailable',
        content: null,
        reason: allowance,
      } as const;
    const row = await this.sql(
      select + ' WHERE h.id=? AND ' + visible,
      id,
      now,
      now,
      now,
      at,
    ).first<Row>();
    return { state: 'loaded', row: row && this.verifiedRow(row) } as const;
  }
  async detailResult(id: string, channel: 'app' | 'ad-app' = 'app') {
    const result = await this.currentDetail(id);
    if (result.state !== 'loaded') return result;
    const g = result.row;
    const content = g?.verified
      ? this.project(
          g.verified,
          g.extra,
          channel,
          new Date(this.clock()).toISOString(),
        )
      : null;
    return { state: content ? 'available' : 'missing', content } as const;
  }
  /** Both rights decisions come from the same current revision. */
  async advertisingPair(id: string) {
    const result = await this.currentDetail(id);
    if (result.state !== 'loaded' || !result.row?.verified) return null;
    const { verified, extra } = result.row;
    const now = new Date(this.clock()).toISOString();
    const allowed = this.project(verified, extra, 'ad-app', now);
    if (!allowed) return null;
    const ordinary = this.project(verified, extra, 'app', now);
    return ordinary ? { ordinary, allowed } : null;
  }
  async marker(id: string) {
    const at = this.clock(),
      now = new Date(at).toISOString();
    if (!contentId(id) || !(await this.reserve('reads', at))) return null;
    return this.sql(
      `SELECT id,revision, CASE WHEN state='withdrawn' THEN 'withdrawn'
      WHEN state='rights-held' THEN 'restricted' ELSE 'stale' END AS state FROM r04_head h
      WHERE id=? AND (state='withdrawn' OR state='rights-held' OR (state='visible' AND (expires<=? OR NOT (${policySql}))))
      AND EXISTS(SELECT 1 FROM r04_action a WHERE a.id=h.id AND a.action='editorial')`,
      id,
      now,
      now,
    ).first();
  }
  async list(filter: CatalogFilter) {
    const at = this.clock(),
      now = new Date(at).toISOString();
    if (!(await this.reserve('reads', at))) return null;
    const wheres = [visible],
      args: unknown[] = [now, now, now, at];
    if (filter.kinds.length) {
      wheres.push('h.kind IN (SELECT value FROM json_each(?))');
      args.push(JSON.stringify(filter.kinds));
    }
    if (filter.source) {
      wheres.push('h.primary_source=?');
      args.push(filter.source);
    }
    if (filter.from) {
      wheres.push('h.published>=?');
      args.push(filter.from);
    }
    if (filter.to) {
      wheres.push('h.published<?');
      args.push(filter.to);
    }
    const ordered = filter.term || filter.objectId ? 't' : 'h';
    if (filter.cursor) {
      wheres.push(
        `(${ordered}.published<? OR (${ordered}.published=? AND ${ordered}.id>?))`,
      );
      args.push(filter.cursor.at, filter.cursor.at, filter.cursor.id);
    }
    const joined = filter.term
      ? ' JOIN r04_search t ON t.id=h.id AND t.revision=h.revision'
      : filter.objectId
        ? ' JOIN r04_relation t ON t.id=h.id AND t.revision=h.revision'
        : '';
    if (filter.term) {
      wheres.push('t.term=?');
      args.push(filter.term);
    }
    if (filter.objectId) {
      wheres.push(`t.object_id=? AND EXISTS(SELECT 1 FROM r04_head h
        JOIN r04_revision r ON r.id=h.id AND r.revision=h.revision
        WHERE h.id=? AND h.kind='celestial-object' AND ${visible})`);
      args.push(filter.objectId, filter.objectId, now, now, now, at);
    }
    const rows = await this.sql(
      select +
        joined +
        ' WHERE ' +
        wheres.join(' AND ') +
        ` ORDER BY ${ordered}.published DESC,${ordered}.id LIMIT ?`,
      ...args,
      filter.limit + 1,
    ).all<Row>();
    const projectedAt = new Date(this.clock()).toISOString();
    const items = rows.results.slice(0, filter.limit).flatMap((row) => {
      const g = this.verifiedRow(row),
        projected =
          g?.verified && this.project(g.verified, g.extra, 'app', projectedAt);
      if (!projected) return [];
      return [
        {
          id: projected.id,
          kind: projected.kind,
          revision: projected.revision,
          titleJa: projected.titleJa,
          summaryJa: projected.summaryJa,
          publishedAt: projected.publishedAt,
          validUntil: projected.validUntil,
          verified: true as const,
          aliases:
            g?.verified?.kind === 'celestial-object'
              ? g.verified.detail.aliases
              : [],
          identifiers:
            g?.verified?.kind === 'celestial-object'
              ? g.verified.detail.identifiers
              : [],
          credits: projected.credits,
        },
      ];
    });
    const last = rows.results[filter.limit - 1];
    return {
      fixture: true,
      items,
      next:
        rows.results.length > filter.limit && last?.published
          ? { at: last.published, id: last.id }
          : null,
    };
  }

  /** Fixture-only review history. Deliberately unused by the read API. */
  async history(id: string, before = 1_000_001) {
    if (
      !contentId(id) ||
      !Number.isSafeInteger(before) ||
      before < 1 ||
      !(await this.reserve('reads', this.clock()))
    )
      return null;
    const rows = await this.sql(
      `SELECT r.revision,r.hash,r.body,r.input,
      (SELECT json_group_array(json_object('action',action,'actor',actor,'at',at,'reason',reason,'evidence',json(evidence)))
        FROM r04_action a WHERE a.id=r.id AND a.revision=r.revision) AS actions
      FROM r04_revision r WHERE r.id=? AND r.revision<? ORDER BY r.revision DESC LIMIT 5`,
      id,
      before,
    ).all<{
      revision: number;
      hash: string;
      body: string;
      input: string;
      actions: string;
    }>();
    return rows.results.map((r, i) => {
      const content = JSON.parse(r.body) as AstronomyContent;
      const older = rows.results[i + 1];
      const prior = older ? (JSON.parse(older.body) as AstronomyContent) : null;
      return {
        revision: r.revision,
        hash: r.hash,
        content,
        extra: JSON.parse(r.input),
        actions: JSON.parse(r.actions),
        changed: prior
          ? Object.entries(content)
              .filter(
                ([k, v]) =>
                  k !== 'revision' &&
                  JSON.stringify(v) !==
                    JSON.stringify(prior[k as keyof AstronomyContent]),
              )
              .map(([k]) => k)
          : null,
      };
    });
  }

  /** Internal fixture projection for the editorial workbench. Never return it from a member API. */
  async editorial(id: string, channel: Extract<Channel, 'x' | 'telegram'>) {
    const at = this.clock(),
      now = new Date(at).toISOString();
    if (
      !contentId(id) ||
      !['x', 'telegram'].includes(channel) ||
      !(await this.reserve('reads', at))
    )
      return { state: 'unavailable' as const };
    const row = await this.sql(
      select + ' WHERE h.id=? AND ' + visible,
      id,
      now,
      now,
      now,
      at,
    ).first<Row>();
    const g = row && this.verifiedRow(row);
    if (!g?.verified) {
      const tombstone = await this.sql(
        `SELECT id,revision,epoch FROM r04_head h WHERE h.id=? AND state='withdrawn'
        AND EXISTS(SELECT 1 FROM r04_action a WHERE a.id=h.id AND a.action='editorial')`,
        id,
      ).first<{ id: string; revision: number; epoch: number }>();
      return tombstone
        ? { state: 'withdrawn' as const, ...tombstone }
        : { state: 'review' as const };
    }
    const v = g.verified,
      policy = this.policy(v, new Date(this.clock()).toISOString()),
      decision = publicationDecision(v, channel, policy);
    if (decision.state !== 'ready') return { state: decision.state };
    const thumbnails = {
      ...v,
      media: v.media.map((m) => forThumbnail(m, g.extra)),
    };
    return {
      state: 'ready' as const,
      revisionHash: g.row.hash,
      epoch: g.row.epoch,
      content: v,
      extra: g.extra,
      sourceUrl: decision.sourceUrl,
      credits: decision.credits,
      media: v.media.map((m) => ({
        id: m.id,
        original: mediaDisclosure(v, m.id, channel, policy, 'original'),
        representative:
          m.representativeUrl !== undefined
            ? mediaDisclosure(
                thumbnails,
                m.id,
                channel,
                policy,
                'representative',
              )
            : undefined,
        page:
          m.representativeUrl !== undefined
            ? mediaSourceLink(v, m.id, channel, policy)
            : undefined,
        thumbnail: mediaDisclosure(
          thumbnails,
          m.id,
          channel,
          policy,
          'thumbnail',
        ),
      })),
    };
  }

  /** A copyable receipt still needs to match the current D1 head and source fence at commit. */
  editorialFence(id: string, revision: number, epoch: number, at: number) {
    const now = new Date(at).toISOString();
    const scope = this.staging?.scienceFence(at) ?? { sql: '1', args: [] };
    return {
      sql: `EXISTS(SELECT 1 FROM r04_head h JOIN r04_revision r ON r.id=h.id AND r.revision=h.revision
        WHERE h.id=? AND h.revision=? AND h.epoch=? AND ${visible}) AND ${scope.sql}`,
      args: [id, revision, epoch, now, now, now, at, ...scope.args],
    };
  }

  /** Draft/review intent only. The current revision and channel authorization gate every lookup. */
  async delivery(id: string, channel: Extract<Channel, 'x' | 'telegram'>) {
    const current = await this.editorial(id, channel);
    if (current.state === 'withdrawn' && 'id' in current)
      return {
        fixture: true,
        id: current.id,
        revision: current.revision,
        channel,
        purpose: 'review-withdrawal',
      };
    if (current.state !== 'ready') return null;
    const v = current.content;
    return {
      fixture: true,
      id,
      revision: v.revision.number,
      channel,
      purpose:
        v.revision.change === 'correction'
          ? 'review-correction'
          : 'review-draft',
      titleJa: v.titleJa,
      summaryJa: v.summaryJa,
      explanationJa: current.extra.explanationJa,
      claims: v.claims,
      media: current.media.map((m) => m.original),
      credits: current.credits,
      sourceUrl: current.sourceUrl,
    };
  }
}

export type CatalogFilter = {
  kinds: ContentKind[];
  source: string | null;
  from: string | null;
  to: string | null;
  term: string | null;
  objectId: string | null;
  cursor: { at: string; id: string } | null;
  limit: number;
};
