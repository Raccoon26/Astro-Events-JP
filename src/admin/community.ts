import { integer, json, object, reject, text } from '../membership/http';
import { type Actor, sql } from './access';

export const moderationSchema = [
  `CREATE TABLE r08_moderation_log (
    id INTEGER PRIMARY KEY, report INTEGER REFERENCES reports(id), target TEXT NOT NULL,
    actor TEXT NOT NULL, action TEXT NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL
  )`,
  `CREATE TABLE r08_appeal (
    id INTEGER PRIMARY KEY, report INTEGER NOT NULL REFERENCES reports(id),
    body TEXT NOT NULL, state TEXT NOT NULL, actor TEXT NOT NULL, changed INTEGER NOT NULL
  )`,
  'CREATE INDEX r08_appeal_actor ON r08_appeal(report,actor,id DESC)',
  `CREATE TABLE r08_delete_review (
    report INTEGER PRIMARY KEY REFERENCES reports(id), requester TEXT NOT NULL,
    expected INTEGER NOT NULL, expires INTEGER NOT NULL
  )`,
] as const;

export class AdminCommunity {
  constructor(
    readonly db: D1Database,
    readonly clock: () => number,
  ) {}

  async members(url: URL) {
    const q = text(url.searchParams.get('q') ?? '', 0, 60)
      .normalize('NFKC')
      .toLowerCase();
    const kind = url.searchParams.get('kind') ?? 'members';
    if (kind === 'posts' || kind === 'gallery') {
      const { results } = await sql(
        this.db,
        `SELECT id,kind,title,state,created,revision FROM posts
        WHERE kind=? AND instr(search,?)>0 ORDER BY id DESC LIMIT 30`,
        kind === 'gallery' ? 'gallery' : 'board',
        q,
      ).all();
      return json({ items: results });
    }
    if (kind === 'comments') {
      const { results } = await sql(
        this.db,
        `SELECT id,post,parent,body,state,revision,created FROM comments
        WHERE instr(body,?)>0 ORDER BY id DESC LIMIT 30`,
        q,
      ).all();
      return json({ items: results });
    }
    if (kind !== 'members') return reject(400, 'invalid_kind');
    const { results } = await sql(
      this.db,
      `SELECT id,name,status FROM members
      WHERE (instr(name_search,?)>0 OR id=?) ORDER BY name_search,id LIMIT 30`,
      q,
      q,
    ).all();
    return json({ items: results });
  }

  async reports(url: URL) {
    const state = url.searchParams.get('state') ?? 'open';
    if (!['open', 'resolved', 'all'].includes(state))
      return reject(400, 'invalid_state');
    const after = integer(
      url.searchParams.get('after'),
      0,
      Number.MAX_SAFE_INTEGER,
    );
    const id = integer(url.searchParams.get('id'), 0, Number.MAX_SAFE_INTEGER);
    if (id) {
      const row = await sql(
        this.db,
        `SELECT id,kind,target,reason,description,state,created
        FROM reports WHERE id=?`,
        id,
      ).first<{ id: number; kind: string; target: string }>();
      if (!row) return reject(404, 'not_found');
      const target =
        row.kind === 'member'
          ? await sql(
              this.db,
              'SELECT id,name,status FROM members WHERE id=?',
              row.target,
            ).first()
          : row.kind === 'comment'
            ? await sql(
                this.db,
                'SELECT id,post,parent,body,state,revision FROM comments WHERE id=?',
                row.target,
              ).first()
            : await sql(
                this.db,
                'SELECT id,title,body,kind,state,revision FROM posts WHERE id=?',
                row.target,
              ).first();
      const [history, appeals, approval] = await this.db.batch([
        sql(
          this.db,
          'SELECT actor,action,reason,at FROM r08_moderation_log WHERE report=? ORDER BY id DESC LIMIT 30',
          id,
        ),
        sql(
          this.db,
          'SELECT id,body,state,changed FROM r08_appeal WHERE report=? ORDER BY id DESC LIMIT 20',
          id,
        ),
        sql(
          this.db,
          'SELECT requester,expected,expires FROM r08_delete_review WHERE report=? AND expires>?',
          id,
          this.clock(),
        ),
      ]);
      return json({
        report: row,
        target,
        history: history?.results,
        appeals: appeals?.results,
        approval: approval?.results[0],
      });
    }
    const { results } = await sql(
      this.db,
      `SELECT id,kind,target,reason,state,created FROM reports WHERE
      id>? AND (?='all' OR state=?) ORDER BY id LIMIT 30`,
      after,
      state,
      state,
    ).all();
    return json({
      items: results,
      next: results.length === 30 ? results[29]?.id : null,
    });
  }

  async change(request: Request, actor: Actor) {
    const input = await object(request),
      now = this.clock();
    const id = integer(input.report, 0, Number.MAX_SAFE_INTEGER);
    const reason = text(input.reason, 3, 500);
    const row = await sql(
      this.db,
      'SELECT kind,target FROM reports WHERE id=?',
      id,
    ).first<{ kind: string; target: string }>();
    if (!row) return reject(404, 'not_found');
    const log = (action: string, changed = false) =>
      sql(
        this.db,
        `INSERT INTO r08_moderation_log
      (report,target,actor,action,reason,at) SELECT ?,?,?,?,?,? ${changed ? 'WHERE changes()=1' : ''}`,
        id,
        row.target,
        actor.id,
        action,
        reason,
        now,
      );
    const action = text(input.action, 1, 30);
    if (action === 'intake-appeal' || action === 'decide-appeal') {
      const body = text(input.body, action === 'intake-appeal' ? 3 : 0, 2000);
      const change =
        action === 'intake-appeal'
          ? sql(
              this.db,
              `INSERT INTO r08_appeal(report,body,state,actor,changed) VALUES (?,?,'open',?,?)`,
              id,
              body,
              actor.id,
              now,
            )
          : sql(
              this.db,
              `UPDATE r08_appeal SET state=?,changed=? WHERE id=? AND report=? AND state='open'`,
              input.accepted === true ? 'accepted' : 'denied',
              now,
              integer(input.appeal, 0, Number.MAX_SAFE_INTEGER),
              id,
            );
      const [result] = await this.db.batch([change, log(action, true)]);
      if (result?.meta.changes !== 1) return reject(409, 'appeal_conflict');
      return json({ saved: true });
    }
    if (action === 'dismiss') {
      const [result] = await this.db.batch([
        sql(
          this.db,
          "UPDATE reports SET state='resolved' WHERE id=? AND state='open'",
          id,
        ),
        log(action, true),
      ]);
      if (result?.meta.changes !== 1) return reject(409, 'report_conflict');
      return json({ resolved: true });
    }
    if (row.kind === 'member') {
      if (!['suspend', 'reinstate'].includes(action))
        return reject(400, 'invalid_action');
      const from = action === 'suspend' ? 'active' : 'suspended';
      const to = action === 'suspend' ? 'suspended' : 'active';
      const [result] = await this.db.batch([
        sql(
          this.db,
          'UPDATE members SET status=?,auth_floor=? WHERE id=? AND status=?',
          to,
          now,
          row.target,
          from,
        ),
        log(action, true),
        sql(
          this.db,
          "UPDATE reports SET state='resolved' WHERE id=? AND changes()=1",
          id,
        ),
        sql(this.db, 'DELETE FROM sessions WHERE member=?', row.target),
      ]);
      if (result?.meta.changes !== 1) return reject(409, 'member_conflict');
      return json({ resolved: true });
    }
    const table = row.kind === 'comment' ? 'comments' : 'posts';
    const expected = integer(input.revision, 0, Number.MAX_SAFE_INTEGER);
    if (action === 'request-delete') {
      if (input.confirm !== row.target)
        return reject(400, 'confirmation_required');
      const [result] = await this.db.batch([
        sql(
          this.db,
          `INSERT INTO r08_delete_review SELECT ?,?,?,? WHERE EXISTS(
          SELECT 1 FROM ${table} WHERE id=? AND revision=? AND state='hidden')
          ON CONFLICT(report) DO UPDATE SET requester=excluded.requester,expected=excluded.expected,
            expires=excluded.expires WHERE r08_delete_review.expires<=?`,
          id,
          actor.id,
          expected,
          now + 900_000,
          row.target,
          expected,
          now,
        ),
        log(action, true),
      ]);
      if (result?.meta.changes !== 1) return reject(409, 'deletion_conflict');
      return json({ pending: true }, 202);
    }
    if (!['hide', 'restore', 'delete'].includes(action))
      return reject(400, 'invalid_action');
    if (action === 'delete' && input.confirm !== row.target)
      return reject(400, 'confirmation_required');
    const from = action === 'hide' ? 'visible' : 'hidden';
    const to =
      action === 'hide'
        ? 'hidden'
        : action === 'restore'
          ? 'visible'
          : 'deleted';
    const [result] = await this.db.batch([
      sql(
        this.db,
        `UPDATE ${table} SET state=?,revision=revision+1 WHERE id=? AND revision=? AND state=?
        AND (?<>'restore' OR (EXISTS(SELECT 1 FROM members m WHERE m.id=${table}.member AND m.status='active')
         ${table === 'posts' ? "AND (kind='board' OR EXISTS(SELECT 1 FROM photos WHERE post=posts.id AND state='ready'))" : ''}))
        AND (?<>'delete' OR EXISTS(SELECT 1 FROM r08_delete_review
          WHERE report=? AND requester<>? AND expected=? AND expires>?))`,
        to,
        row.target,
        expected,
        from,
        action,
        action,
        id,
        actor.id,
        expected,
        now,
      ),
      log(action, true),
      sql(
        this.db,
        "UPDATE reports SET state='resolved' WHERE id=? AND changes()=1",
        id,
      ),
      ...(action === 'delete' && table === 'posts'
        ? [
            sql(
              this.db,
              `UPDATE photos SET state='discard' WHERE post=? AND EXISTS(
          SELECT 1 FROM posts WHERE id=? AND revision=? AND state='deleted')`,
              row.target,
              row.target,
              expected + 1,
            ),
          ]
        : []),
    ]);
    if (result?.meta.changes !== 1) return reject(409, 'moderation_conflict');
    return json({ resolved: true });
  }
}
