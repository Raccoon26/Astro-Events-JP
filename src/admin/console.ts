import { astronomyRead } from '../astronomy/catalog/api';
import type { AstronomyCatalog } from '../astronomy/catalog/store';
import type { EditorialStudio } from '../editorial/studio';
import type { ScienceTelegram } from '../editorial/telegram';
import {
  bytes,
  HttpError,
  json,
  object,
  reject,
  text,
} from '../membership/http';
import type { FakeNotificationWire } from '../notifications/fake';
import {
  type Actor,
  type Area,
  areas,
  audit,
  permits,
  type Role,
  requireArea,
  requireRecent,
  requireRole,
  sql,
} from './access';
import { StaffAuth, type StaffConfig } from './auth';
import { AdminCatalog } from './catalog';
import { AdminCommunity } from './community';
import {
  type CreativeOptions,
  creativeStatus,
  quarantineCreative,
} from './creative';
import { Placements } from './placements';
import {
  budgetStatus,
  lanes,
  type StopLane,
  type UsageObservation,
} from './policy';
import { adminSchema } from './schema';

type Options = {
  db: D1Database;
  membership: D1Database;
  catalog: AstronomyCatalog;
  studio: EditorialStudio;
  delivery: ScienceTelegram;
  simulator: FakeNotificationWire;
  auth: StaffConfig;
  clock: () => number;
  sources: ConstructorParameters<typeof AdminCatalog>[3];
  eventOverview: unknown;
  fixtureAds: boolean;
  usage: () => UsageObservation | undefined;
  creative?: CreativeOptions;
  finance?: FinancialObservation;
  globalEmergency?: {
    emergencyStatus(): { item: unknown; approvals: unknown[] };
    emergency(
      action: 'stop' | 'request-resume' | 'resume',
      actor: string,
      input: { reason?: string; recovery?: string; approval?: string },
    ): boolean | string;
  };
};

type FinancialObservation = {
  provenance: 'manual' | 'synthetic';
  plan: 'free' | 'paid';
  forecastCostYen?: number;
  billedCostYen?: number;
  forecastAdYen?: number;
  finalizedAdYen?: number;
  paidAdYen?: number;
  nextMonthCostYen?: number;
  storageGrowthBytes?: number;
};

function financeView(input?: FinancialObservation) {
  const integer = (value: number | undefined) =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
      ? value
      : null;
  const billed = integer(input?.billedCostYen);
  const paid = integer(input?.paidAdYen);
  return {
    provenance: input?.provenance ?? 'unavailable',
    plan: input?.plan ?? null,
    forecastCostYen: integer(input?.forecastCostYen),
    billedCostYen: billed,
    forecastAdYen: integer(input?.forecastAdYen),
    finalizedAdYen: integer(input?.finalizedAdYen),
    paidAdYen: paid,
    cashNetYen: paid === null || billed === null ? null : paid - billed,
    coveragePercent:
      paid === null || billed === null || billed === 0
        ? null
        : Math.round((paid / billed) * 100),
    nextMonthCostYen: integer(input?.nextMonthCostYen),
    storageGrowthBytes: integer(input?.storageGrowthBytes),
    planChangeRequiresApproval: true,
  };
}

const fingerprint = /^[a-f0-9]{64}$/;
const boundedId = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

const protectiveActions = {
  sources: { revoke: 'source' },
  staff: { revoke: 'system' },
  emergency: { stop: 'system' },
  moderation: {
    hide: 'community',
    suspend: 'community',
    'request-delete': 'community',
    delete: 'community',
  },
  telegram: { cancel: 'editor' },
  content: {
    'rights-hold': 'rights',
    withdrawal: 'science',
    revision: 'editor',
  },
  'science-review': { withdrawal: 'science' },
  rights: { 'rights-hold': 'rights' },
  corrections: {
    'rights-hold': 'rights',
    withdrawal: 'science',
    revision: 'editor',
  },
} satisfies Partial<Record<Area, Record<string, Role>>>;

export async function consoleFixture(options: Options) {
  const { db, membership, auth, clock, delivery, simulator } = options;
  if (
    !/^http:\/\/localhost:[1-9]\d{1,4}$/.test(auth.origin) ||
    auth.rpId !== 'localhost'
  )
    throw Error('R08 requires the isolated localhost origin');
  await db.batch(adminSchema.map((statement) => db.prepare(statement)));
  await db.batch(
    Object.keys(lanes).map((lane) =>
      sql(db, 'INSERT INTO r08_stop(lane) VALUES (?)', lane),
    ),
  );

  const staff = new StaffAuth(db, auth, clock);
  const community = new AdminCommunity(membership, clock);
  const stopped = async (lane: StopLane) => {
    const row = await sql(
      db,
      'SELECT stopped FROM r08_stop WHERE lane=?',
      lane,
    ).first<{ stopped: number }>();
    return row?.stopped !== 0;
  };
  const budget = () => budgetStatus(clock(), options.usage());
  const catalog = new AdminCatalog(
    db,
    options.catalog,
    clock,
    options.sources,
    stopped,
  );
  const signingKey = await crypto.subtle.importKey(
    'raw',
    crypto.getRandomValues(new Uint8Array(32)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const editKey = await crypto.subtle.importKey(
    'raw',
    crypto.getRandomValues(new Uint8Array(32)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
  const studio = options.studio.withXEdits(editKey);
  const placements = new Placements(
    db,
    clock,
    options.catalog,
    signingKey,
    async () =>
      options.fixtureAds && budget().discretionary && !(await stopped('ads')),
  );

  async function emergency(request: Request, actor: Actor) {
    if (request.method === 'GET') {
      const [items, approvals] = await db.batch([
        sql(db, 'SELECT * FROM r08_stop ORDER BY lane'),
        sql(
          db,
          `SELECT id,target,requester,expires,outcome FROM r08_approval
          WHERE kind='resume' ORDER BY expires DESC LIMIT 24`,
        ),
      ]);
      const global = options.globalEmergency?.emergencyStatus();
      return json({
        items: [...(items?.results ?? []), ...(global ? [global.item] : [])],
        approvals: [
          ...(approvals?.results ?? []),
          ...(global?.approvals ?? []),
        ],
      });
    }
    const input = await object(request),
      now = clock();
    const lane = text(input.lane, 1, 32) as StopLane;
    if (input.lane === 'all' && options.globalEmergency) {
      requireRole(actor, 'system');
      const { globalEmergency } = options;
      if (input.action === 'stop') {
        const reason = text(input.reason, 3, 500),
          recovery = text(input.recovery, 3, 500);
        return globalEmergency.emergency('stop', actor.id, { reason, recovery })
          ? json({ stopped: true })
          : reject(409, 'stop_conflict');
      }
      if (input.action === 'request-resume') {
        const reason = text(input.reason, 3, 500);
        const approval = globalEmergency.emergency('request-resume', actor.id, {
          reason,
        });
        return typeof approval === 'string'
          ? json({ approval }, 202)
          : reject(409, 'resume_conflict');
      }
      if (input.action === 'resume') {
        const approval = text(input.approval, 36, 36);
        return globalEmergency.emergency('resume', actor.id, { approval })
          ? json({ resumed: true })
          : reject(409, 'independent_approval_required');
      }
      return reject(400, 'invalid_action');
    }
    if (!Object.hasOwn(lanes, lane)) return reject(400, 'invalid_lane');
    if (input.action === 'stop') {
      const reason = text(input.reason, 3, 500),
        recovery = text(input.recovery, 3, 500);
      const [result] = await db.batch([
        sql(
          db,
          `UPDATE r08_stop SET stopped=1,revision=revision+1,actor=?,reason=?,recovery=?,at=?
          WHERE lane=? AND stopped=0`,
          actor.id,
          reason,
          recovery,
          now,
          lane,
        ),
        audit(db, actor.id, 'emergency.stopped', lane, reason, now, true),
      ]);
      if (result?.meta.changes !== 1) return reject(409, 'stop_conflict');
      return json({ stopped: true });
    }
    if (input.action === 'request-resume') {
      const id = crypto.randomUUID();
      const reason = text(input.reason, 3, 500);
      const [result] = await db.batch([
        sql(
          db,
          `INSERT INTO r08_approval(id,kind,target,payload,requester,expires,outcome)
          SELECT ?,'resume',lane,json_object('revision',revision,'reason',?),?,?,'pending' FROM r08_stop
          WHERE lane=? AND stopped=1 AND NOT EXISTS(SELECT 1 FROM r08_approval
            WHERE kind='resume' AND target=? AND expires>? AND outcome='pending')`,
          id,
          reason,
          actor.id,
          now + 900_000,
          lane,
          lane,
          now,
        ),
        audit(
          db,
          actor.id,
          'emergency.resume-requested',
          lane,
          reason,
          now,
          true,
        ),
      ]);
      if (result?.meta.changes !== 1) return reject(409, 'resume_conflict');
      return json({ approval: id }, 202);
    }
    if (input.action !== 'resume') return reject(400, 'invalid_action');
    const id = text(input.approval, 36, 36);
    const [result] = await db.batch([
      sql(
        db,
        `UPDATE r08_approval SET approver=?,decided=?,outcome='applied'
        WHERE id=? AND kind='resume' AND target=? AND requester<>? AND outcome='pending' AND expires>?
        AND EXISTS(SELECT 1 FROM r08_stop WHERE lane=? AND stopped=1 AND revision=json_extract(payload,'$.revision'))`,
        actor.id,
        now,
        id,
        lane,
        actor.id,
        now,
        lane,
      ),
      sql(
        db,
        `UPDATE r08_stop SET stopped=0,revision=revision+1,actor=?,at=? WHERE lane=? AND changes()=1`,
        actor.id,
        now,
        lane,
      ),
      audit(db, actor.id, 'emergency.resumed', lane, id, now, true),
    ]);
    if (result?.meta.changes !== 1)
      return reject(409, 'independent_approval_required');
    return json({ resumed: true });
  }

  async function dashboard() {
    const populations = await db.batch<{ count?: number }>([
      sql(
        db,
        'SELECT kind,state,count(*) AS count FROM r04_head GROUP BY kind,state',
      ),
      sql(db, 'SELECT state,count(*) AS count FROM r07_outbox GROUP BY state'),
      sql(
        db,
        'SELECT lane,state,count(*) AS count FROM r02_attempts GROUP BY lane,state',
      ),
      sql(db, 'SELECT lane,stopped,at FROM r08_stop ORDER BY lane'),
      sql(
        db,
        'SELECT state,count(*) AS count FROM r08_campaign GROUP BY state',
      ),
      sql(
        db,
        'SELECT state,count(*) AS count FROM r08_announcement GROUP BY state',
      ),
      sql(
        db,
        "SELECT state,count(*) AS count FROM r07_draft WHERE channel='x' GROUP BY state",
      ),
    ]);
    const [members, reports, photos] = await membership.batch([
      sql(
        membership,
        'SELECT status,count(*) AS count FROM members GROUP BY status',
      ),
      sql(
        membership,
        'SELECT state,count(*) AS count FROM reports GROUP BY state',
      ),
      sql(membership, "SELECT bytes FROM storage_usage WHERE scope='all'"),
    ]);
    return json({
      environment: {
        stage: 'staging',
        provenance: 'synthetic',
        production: 'unknown',
        remoteActions: false,
      },
      items: [
        {
          name: '情報源',
          status: '登録情報・外部収集 OFF',
          count: options.sources.length,
        },
        {
          name: '天文コンテンツ',
          status: '合成',
          count: populations[0]?.results.reduce(
            (n, row) => n + Number(row.count),
            0,
          ),
        },
        {
          name: 'Telegram 配信',
          status: '模擬のみ',
          count: populations[1]?.results.reduce(
            (n, row) => n + Number(row.count),
            0,
          ),
        },
        {
          name: '広告',
          status:
            options.fixtureAds &&
            budget().discretionary &&
            !(await stopped('ads'))
              ? '合成プレビュー'
              : 'OFF',
          count: populations[4]?.results.reduce(
            (n, row) => n + Number(row.count),
            0,
          ),
        },
      ],
      astronomy: populations[0]?.results,
      events: Array.isArray(options.eventOverview)
        ? {
            nationwide: options.eventOverview.filter(
              (item) => item?.category !== 'vtuber',
            ).length,
            vtuber: options.eventOverview.filter(
              (item) => item?.category === 'vtuber',
            ).length,
          }
        : null,
      telegram: populations[1]?.results,
      collection: populations[2]?.results,
      stops: populations[3]?.results,
      campaigns: populations[4]?.results,
      notices: populations[5]?.results,
      x: populations[6]?.results,
      members: members?.results,
      reports: reports?.results,
      photos: photos?.results,
      budget: budget().metrics,
    });
  }

  async function editorial(
    request: Request,
    url: URL,
    area: 'telegram' | 'x-drafts',
    actor: Actor,
  ) {
    if (request.method === 'GET') {
      if (area === 'x-drafts') {
        const id = url.searchParams.get('id');
        if (id) {
          if (!fingerprint.test(id)) return reject(400, 'invalid_identifier');
          const row = await studio.row(id);
          if (row?.channel !== 'x') return reject(404, 'not_found');
          return json(await studio.preview(id));
        }
        const { results } = await sql(
          db,
          `SELECT d.id,d.item,d.revision,d.state,d.purpose,d.created,
          p.url,p.posted_at,h.kind,json_extract(d.body,'$.importance') AS importance
          FROM r07_draft d LEFT JOIN r07_publication p ON p.draft=d.id
          LEFT JOIN r04_head h ON h.id=d.item WHERE d.channel='x' AND (?='' OR h.kind=?)
          AND (?=0 OR json_extract(d.body,'$.importance')>=?)
          ORDER BY d.created DESC,d.id LIMIT 40`,
          url.searchParams.get('kind') ?? '',
          url.searchParams.get('kind') ?? '',
          Number(url.searchParams.get('importance') ?? 0) || 0,
          Number(url.searchParams.get('importance') ?? 0) || 0,
        ).all();
        return json({ items: results });
      }
      const [outbox, intents, preferences] = await db.batch([
        sql(
          db,
          `SELECT o.id,o.batch,o.part,o.state,o.attempts,o.next_attempt,o.reason,o.receipt,
          g.cadence,g.period FROM r07_outbox o JOIN r07_group g ON g.id=o.batch ORDER BY g.made DESC,o.id LIMIT 40`,
        ),
        sql(
          db,
          'SELECT recipient,draft,cadence,period,due,queue_id,retired FROM r07_intent ORDER BY due DESC LIMIT 40',
        ),
        sql(
          db,
          `SELECT recipient,rev,json_extract(settings,'$.enabled') AS enabled
          FROM r07_preference ORDER BY recipient LIMIT 40`,
        ),
      ]);
      return json({
        items: outbox?.results,
        intents: intents?.results,
        preferences: preferences?.results,
      });
    }
    const input = await object(request);
    const id = text(input.id ?? '', 0, 80);
    const reason = text(input.reason, 3, 500);
    if (area === 'telegram' && input.action === 'cancel') {
      requireRole(actor, 'editor');
      if (!fingerprint.test(id)) return reject(400, 'invalid_identifier');
      const [changed] = await db.batch([
        sql(
          db,
          "UPDATE r07_outbox SET state='held',reason='cancelled',owner=NULL,lease=NULL,next_attempt=NULL WHERE id=? AND state IN ('pending','failed')",
          id,
        ),
        audit(db, actor.id, 'workshop.cancel', id, reason, clock(), true),
      ]);
      if (changed?.meta.changes !== 1)
        return reject(409, 'delivery_not_cancellable');
      return json({ cancelled: true });
    }
    if (!budget().discretionary)
      return reject(503, 'discretionary_budget_unavailable');
    let result: unknown;
    if (input.action === 'draft') {
      if (!boundedId.test(id)) return reject(400, 'invalid_identifier');
      result = await studio.prepare(
        id,
        area === 'telegram' ? 'telegram' : 'x',
        area === 'x-drafts' && input.personal === true,
        input.withdrawal === true,
      );
    } else if (area === 'x-drafts') {
      if (!fingerprint.test(id) || !fingerprint.test(String(input.fingerprint)))
        return reject(400, 'invalid_identifier');
      if ((await studio.row(id))?.channel !== 'x')
        return reject(404, 'not_found');
      const revision = String(input.fingerprint);
      if (input.action === 'edit') {
        const note = text(input.note, 1, 120);
        if (
          typeof input.part !== 'number' ||
          !Number.isSafeInteger(input.part) ||
          input.part < 1
        )
          return reject(400, 'invalid_thread_part');
        result = await studio.editX(id, revision, note, input.part - 1);
        if (!result) return reject(409, 'draft_not_current');
      } else if (input.action === 'approve') {
        if (
          !(await studio.approve(id, revision, actor.id, input.thread === true))
        )
          return reject(409, 'draft_not_current');
        result = { approved: true };
      } else if (input.action === 'record') {
        result = await studio.recordPosted(
          id,
          revision,
          actor.id,
          input.url === null ? null : text(input.url, 12, 250),
        );
        if (!result) return reject(409, 'draft_not_current');
      } else return reject(400, 'invalid_action');
    } else {
      if (actor.role !== 'editor') return reject(403, 'staff_forbidden');
      if (input.action === 'assemble') {
        if (!boundedId.test(id)) return reject(400, 'invalid_identifier');
        result = await delivery.assemble(id);
      } else {
        if (!fingerprint.test(id)) return reject(400, 'invalid_identifier');
        if (input.action === 'simulate') {
          if (await stopped('telegram')) return reject(409, 'lane_stopped');
          result = await delivery.dispatch(id, simulator);
        } else if (
          input.action === 'reconcile' &&
          Number.isSafeInteger(input.receipt)
        ) {
          result = {
            reconciled: await delivery.reconcile(
              id,
              Number(input.receipt),
              simulator,
            ),
          };
        } else if (input.action === 'recover') {
          result = await delivery.recover(id);
        } else if (input.action === 'schedule') {
          const recipient = text(input.recipient, 1, 80);
          if (!boundedId.test(recipient))
            return reject(400, 'invalid_identifier');
          result = await delivery.schedule(recipient, id);
        } else return reject(400, 'invalid_action');
      }
    }
    await audit(
      db,
      actor.id,
      `workshop.${input.action}`,
      id,
      reason,
      clock(),
    ).run();
    return json(result);
  }

  async function handle(request: Request) {
    const url = new URL(request.url),
      path = url.pathname;
    if (
      url.origin !== auth.origin ||
      path.length > 200 ||
      url.search.length > 800 ||
      request.headers.has('authorization')
    )
      return reject(404, 'not_found');
    if (path === '/v1/placements' && request.method === 'GET')
      return placements.read(url);
    if (/^\/v1\/(?:content|objects|search)(?:\/|$)/.test(path))
      return astronomyRead(request, options.catalog);
    if (path === '/v1/placements/events' && request.method === 'POST') {
      if (
        request.headers.has('origin') &&
        request.headers.get('origin') !== auth.origin
      )
        return reject(403, 'invalid_origin');
      return placements.track(request);
    }
    if (!path.startsWith('/v1/admin/')) return reject(404, 'not_found');
    if (
      request.headers.get('sec-fetch-site') === 'cross-site' ||
      (request.method !== 'GET' &&
        request.headers.get('origin') !== auth.origin)
    )
      return reject(403, 'invalid_origin');
    if (!['GET', 'POST'].includes(request.method))
      return reject(405, 'method_not_allowed');
    if (path.startsWith('/v1/admin/auth/'))
      return staff.endpoint(request, path.slice('/v1/admin/auth/'.length));
    const actor = await staff.actor(request);
    if (path === '/v1/admin/ads/creative' && options.creative) {
      requireArea(actor, 'ads');
      if (request.method === 'GET') return creativeStatus(request, db);
      if (request.method !== 'POST') return reject(405, 'method_not_allowed');
      requireRecent(actor, clock());
      if (await stopped('ads')) return reject(503, 'ads_stopped');
      return quarantineCreative(request, db, actor, clock, options.creative);
    }
    if (path === '/v1/admin/session' && request.method === 'GET')
      return json({
        id: actor.id,
        name: actor.name,
        role: actor.role,
        areas: (Object.keys(areas) as Area[]).filter((area) =>
          permits(actor, area),
        ),
      });
    const area = path.slice('/v1/admin/'.length) as Area;
    if (!Object.hasOwn(areas, area)) return reject(404, 'not_found');
    requireArea(actor, area);
    const reading = request.method === 'GET';
    if (!reading) requireRecent(actor, clock());
    switch (area) {
      case 'dashboard':
        if (reading) return dashboard();
        break;
      case 'budget':
        if (reading)
          return json({
            items: budget().metrics,
            yenGoal: 0,
            finance: financeView(options.finance),
          });
        break;
      case 'audit':
        if (reading) {
          const [auditRows, moderation] = await Promise.all([
            sql(db, 'SELECT * FROM r08_audit ORDER BY id DESC LIMIT 60').all(),
            sql(
              membership,
              'SELECT actor,action,at FROM r08_moderation_log ORDER BY id DESC LIMIT 30',
            ).all(),
          ]);
          return json({
            items: auditRows.results,
            moderation: moderation.results,
          });
        }
        break;
      case 'staff':
        return staff.manage(request, actor);
      case 'emergency':
        return emergency(request, actor);
      case 'community':
        if (reading) return community.members(url);
        break;
      case 'moderation':
        return reading
          ? community.reports(url)
          : community.change(request, actor);
      case 'announcements':
      case 'ads':
        return placements.manage(request, actor, area);
      case 'x-drafts':
      case 'telegram':
        return editorial(request, url, area, actor);
      case 'sources':
        return reading
          ? catalog.sources(url)
          : catalog.sourceChange(await object(request), actor);
      case 'object-lookup':
        if (reading) return catalog.read(url, area);
        break;
      case 'content':
      case 'science-review':
      case 'rights':
      case 'corrections':
        return reading
          ? catalog.read(url, area)
          : catalog.change(request, actor);
    }
    return reject(405, 'method_not_allowed');
  }

  return {
    stopped,
    placements,
    async protection(request: Request) {
      const url = new URL(request.url);
      const area = url.pathname.slice('/v1/admin/'.length);
      if (
        request.method !== 'POST' ||
        !url.pathname.startsWith('/v1/admin/') ||
        !Object.hasOwn(protectiveActions, area) ||
        url.origin !== auth.origin ||
        url.search.length > 800 ||
        request.headers.get('origin') !== auth.origin ||
        request.headers.get('sec-fetch-site') === 'cross-site' ||
        request.headers.has('authorization')
      )
        return { request };
      try {
        const payload = await bytes(request, 16_384);
        const init = {
          method: 'POST',
          headers: request.headers,
          body: payload,
        };
        request = new Request(request.url, init);
        const { action, content, revision, lane } = await object(
          new Request(request.url, init),
        );
        if (
          options.globalEmergency &&
          area === 'emergency' &&
          lane === 'all' &&
          (action === 'request-resume' || action === 'resume')
        )
          return { request, recoveryControl: true };
        const actions = protectiveActions[
          area as keyof typeof protectiveActions
        ] as Record<string, Role>;
        if (typeof action !== 'string' || !Object.hasOwn(actions, action))
          return { request };
        if (
          action === 'revision' &&
          (typeof revision !== 'number' ||
            !Number.isSafeInteger(revision) ||
            revision < 1 ||
            (content as { revision?: { change?: unknown } } | null)?.revision
              ?.change !== 'correction')
        )
          return { request };
        const authorize = async () => {
          try {
            const actor = await staff.actor(request);
            requireArea(actor, area as Area);
            requireRecent(actor, clock());
            requireRole(actor, actions[action]!);
            return json({ authorized: true });
          } catch (error) {
            if (error instanceof HttpError)
              return json({ error: { code: error.code } }, error.status);
            throw error;
          }
        };
        return { request, authorize };
      } catch (error) {
        if (error instanceof HttpError)
          return {
            request,
            error: json({ error: { code: error.code } }, error.status),
          };
        throw error;
      }
    },
    async fetch(request: Request) {
      try {
        return await handle(request);
      } catch (error) {
        if (error instanceof HttpError)
          return json({ error: { code: error.code } }, error.status);
        return json({ error: { code: 'isolated_unavailable' } }, 503);
      }
    },
  };
}
