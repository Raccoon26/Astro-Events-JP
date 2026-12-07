import { astronomyRead } from '../astronomy/catalog/api';
import {
  contentId,
  type EditorialInput,
  type EvidenceCheck,
  link,
} from '../astronomy/catalog/science';
import type { AstronomyCatalog } from '../astronomy/catalog/store';
import { sourceClasses } from '../astronomy/contracts';
import { decodeAstronomyContent, isInstant } from '../astronomy/decode';
import { scienceSourceCandidates } from '../astronomy/ingestion/sources';
import { json, object, reject, text } from '../membership/http';
import { type Actor, type Area, audit, requireRole, sql } from './access';

type EventSource = {
  id: string;
  name: string;
  url: string;
  prefecture: number | null;
  state: string;
  robotsStatus: string;
  termsStatus: string;
  evidenceUrl: string;
  eventLinks: string[];
  minIntervalSeconds: number;
};

export class AdminCatalog {
  constructor(
    readonly db: D1Database,
    readonly catalog: AstronomyCatalog,
    readonly clock: () => number,
    readonly eventSources: EventSource[],
    readonly blocked: (lane: 'publication') => Promise<boolean>,
  ) {}

  async sources(url: URL) {
    const q = text(url.searchParams.get('q') ?? '', 0, 100).toLowerCase();
    const from = Number(url.searchParams.get('offset') ?? 0);
    if (!Number.isInteger(from) || from < 0 || from > 100_000)
      return reject(400, 'invalid_offset');
    const queries = await this.db.batch<Record<string, unknown>>([
      sql(
        this.db,
        `SELECT id,version,enabled,valid_until,classes FROM r04_source ORDER BY id,version LIMIT 50`,
      ),
      sql(
        this.db,
        `SELECT source_id,kind,generation,last_fetched,pages FROM r03_state ORDER BY source_id,kind LIMIT 50`,
      ),
    ]);
    const combined = [
      ...(queries[0]?.results ?? []).map((item) => ({
        ...item,
        lane: 'fixture',
        collection: 'disabled',
      })),
      ...scienceSourceCandidates.map((candidate) => ({
        id: candidate.id,
        name: candidate.publisher,
        url: candidate.profile.documentOrigin,
        kind: candidate.profile.kinds.join(', '),
        paths: candidate.profile.documentPaths.join(', '),
        parser: candidate.profile.adapter,
        intervalHours: candidate.minimumIntervalHours,
        limit: candidate.providerLimit,
        evidenceUrl: candidate.evidenceUrl,
        terms: candidate.rightsUrl,
        state: 'candidate',
        lane: 'science',
        collection: 'disabled',
      })),
      ...this.eventSources.map((source) => ({
        ...source,
        lane: 'event',
        collection: 'disabled',
      })),
    ].filter((item) => Object.values(item).join(' ').toLowerCase().includes(q));
    return json({
      items: combined.slice(from, from + 30),
      count: combined.length,
      next: from + 30 < combined.length ? from + 30 : null,
      checkpoints: queries[1]?.results,
    });
  }

  async sourceChange(input: Record<string, unknown>, actor: Actor) {
    const id = input.id,
      version = input.version;
    if (!contentId(id) || !contentId(version))
      return reject(400, 'invalid_identifier');
    const reason = text(input.reason, 3, 500);
    if (input.action === 'revoke') {
      requireRole(actor, 'source');
      if (!(await this.catalog.revokeSource(id, version)))
        return reject(409, 'source_conflict');
      await audit(
        this.db,
        actor.id,
        'source.revoked',
        id,
        reason,
        this.clock(),
      ).run();
      return json({ revoked: true });
    }
    if (input.action !== 'approve') return reject(400, 'invalid_action');
    requireRole(actor, 'source');
    const candidate = scienceSourceCandidates.find((value) => value.id === id);
    if (
      (!candidate && id !== 'r07-source') ||
      !isInstant(input.validUntil) ||
      Date.parse(input.validUntil) > this.clock() + 90 * 86_400_000 ||
      !link(input.evidence)
    )
      return reject(400, 'invalid_source_review');
    const classes = candidate
      ? [candidate.profile.sourceClass]
      : [...sourceClasses];
    if (
      !(await this.catalog.allowSource({
        id,
        version,
        validUntil: input.validUntil,
        classes,
      }))
    )
      return reject(409, 'source_conflict');
    await audit(
      this.db,
      actor.id,
      'source.approved',
      id,
      reason + ' ' + input.evidence,
      this.clock(),
    ).run();
    return json({ approved: true, collection: 'disabled' });
  }

  async read(url: URL, area: Area) {
    const id = url.searchParams.get('id');
    if (area === 'object-lookup') {
      const target = new URL('https://r08-fixture.invalid/v1/objects');
      target.searchParams.set(
        'q',
        text(url.searchParams.get('q') ?? '', 1, 100),
      );
      target.searchParams.set('limit', '8');
      return astronomyRead(new Request(target), this.catalog);
    }
    if (id) {
      if (!contentId(id)) return reject(400, 'invalid_identifier');
      const row = await sql(
        this.db,
        `SELECT h.*,r.body,r.input FROM r04_head h
        JOIN r04_revision r ON r.id=h.id AND r.revision=h.revision WHERE h.id=?`,
        id,
      ).first<{ body: string; input: string }>();
      if (!row) return reject(404, 'not_found');
      const { body, input, ...head } = row;
      const { results: history } = await sql(
        this.db,
        `SELECT revision,action,actor,at,reason,evidence
        FROM r04_action WHERE id=? ORDER BY revision DESC,at DESC LIMIT 30`,
        id,
      ).all();
      const rights = await Promise.all(
        (['app', 'ad-app'] as const).map((channel) =>
          this.catalog.detail(id, channel).then((item) => ({
            channel,
            eligible: !!item,
            media: item?.media,
          })),
        ),
      );
      return json({
        fixture: true,
        head,
        content: JSON.parse(body),
        editorial: JSON.parse(input),
        rights,
        history,
      });
    }
    const q = text(url.searchParams.get('q') ?? '', 0, 100).toLowerCase();
    const kind = text(url.searchParams.get('kind') ?? '', 0, 40);
    const { results } = await sql(
      this.db,
      `SELECT h.id,h.kind,h.state,h.revision,h.epoch,h.primary_source,
      h.published,h.expires,json_extract(r.body,'$.titleJa') AS title,
      json_extract(r.body,'$.revision.change') AS change
      FROM r04_head h JOIN r04_revision r ON r.id=h.id AND r.revision=h.revision
      WHERE (?='' OR h.kind=?) AND (?='' OR instr(lower(r.body),?)>0)
      ORDER BY h.published DESC,h.id LIMIT 40`,
      kind,
      kind,
      q,
      q,
    ).all();
    return json({ fixture: true, items: results });
  }

  async change(request: Request, actor: Actor) {
    const input = await object(request),
      id = input.id;
    if (
      !contentId(id) ||
      !Number.isSafeInteger(input.revision) ||
      !Number.isSafeInteger(input.epoch)
    )
      return reject(400, 'invalid_revision');
    const expected = {
      revision: Number(input.revision),
      epoch: Number(input.epoch),
    };
    const reason = text(input.reason, 3, 500);
    let result: { state: string };
    switch (input.action) {
      case 'compare':
        requireRole(actor, 'science');
        if (
          !Array.isArray(input.checks) ||
          input.checks.length > 30 ||
          input.checks.some((value) => !value || typeof value !== 'object')
        )
          return reject(400, 'invalid_evidence');
        result = await this.catalog.compareEvidence(
          id,
          expected,
          actor.id,
          input.checks as EvidenceCheck[],
        );
        break;
      case 'publish':
        requireRole(actor, 'editor');
        if (await this.blocked('publication'))
          return reject(409, 'lane_stopped');
        if (
          await sql(
            this.db,
            `SELECT 1 FROM r04_revision r WHERE id=? AND revision=?
          AND json_array_length(r.body,'$.media')>0 AND NOT EXISTS(SELECT 1 FROM r08_rights_review v
            WHERE v.item=r.id AND v.revision=r.revision AND v.epoch=? AND v.actor<>?)`,
            id,
            expected.revision,
            expected.epoch,
            actor.id,
          ).first()
        )
          return reject(409, 'rights_review_required');
        result = await this.catalog.approve(
          id,
          expected,
          actor.id,
          reason,
          text(input.validUntil, 20, 28),
        );
        break;
      case 'rights-review': {
        requireRole(actor, 'rights');
        const [changed] = await this.db.batch([
          sql(
            this.db,
            `INSERT INTO r08_rights_review SELECT id,revision,epoch,?,?,? FROM r04_head
            WHERE id=? AND revision=? AND epoch=? AND state='pending' ON CONFLICT DO NOTHING`,
            actor.id,
            reason,
            this.clock(),
            id,
            expected.revision,
            expected.epoch,
          ),
          audit(
            this.db,
            actor.id,
            'catalog.rights-reviewed',
            id,
            reason,
            this.clock(),
            true,
          ),
        ]);
        if (changed?.meta.changes !== 1)
          return reject(409, 'revision_conflict');
        return json({ reviewed: true });
      }
      case 'revision': {
        requireRole(actor, 'editor');
        const body = JSON.stringify(input.content),
          decoded = decodeAstronomyContent(body);
        if (
          !decoded.ok ||
          decoded.content.id !== id ||
          !input.editorial ||
          typeof input.editorial !== 'object'
        )
          return reject(400, 'invalid_revision');
        result = await this.catalog.append(
          body,
          input.editorial as EditorialInput,
          expected,
        );
        break;
      }
      case 'withdrawal':
      case 'rights-hold':
        requireRole(
          actor,
          input.action === 'rights-hold' ? 'rights' : 'science',
        );
        if (!input.check || typeof input.check !== 'object')
          return reject(400, 'invalid_evidence');
        result = await this.catalog.hold(
          id,
          expected,
          actor.id,
          reason,
          input.check as EvidenceCheck,
          input.action,
        );
        break;
      default:
        return reject(400, 'invalid_action');
    }
    if (result.state === 'held') return json(result, 409);
    await audit(
      this.db,
      actor.id,
      `catalog.${input.action}`,
      id,
      reason,
      this.clock(),
    ).run();
    return json(result);
  }
}
