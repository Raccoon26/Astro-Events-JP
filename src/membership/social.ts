import {
  bearer,
  type CommunityEnv,
  db,
  hash,
  integer,
  json,
  normalizeSearch,
  object,
  rate,
  reject,
  text,
  validUuid,
} from './http';
import { type Member } from './identity';
import { getPost, postVisibility } from './posts';

const maxId = Number.MAX_SAFE_INTEGER;
const reportedKinds = ['post', 'gallery', 'comment', 'member'];
const reasons = ['spam', 'harassment', 'copyright', 'privacy', 'other'];
const personVisible = `m.status='active' AND NOT EXISTS(SELECT 1 FROM blocks b WHERE
  (b.member=?1 AND b.target=m.id) OR (b.target=?1 AND b.member=m.id))`;
const personProjection = `m.id,m.name,m.bio,m.avatar,
  EXISTS(SELECT 1 FROM follows f WHERE f.member=?1 AND f.target=m.id) AS followed`;

export async function person(
  env: CommunityEnv,
  who: string | null,
  target: string,
) {
  if (!validUuid.test(target)) return reject(404, 'not_found');
  const result = await db(
    env,
    `SELECT ${personProjection} FROM members m WHERE id=?2 AND ${personVisible}`,
    who,
    target,
  ).first();
  if (!result) return reject(404, 'not_found');
  return result;
}

export async function members(env: CommunityEnv, url: URL, who: string | null) {
  const q = normalizeSearch(text(url.searchParams.get('q') ?? '', 0, 60));
  const after = text(url.searchParams.get('after') ?? '', 0, 100);
  if (after && !validUuid.test(after)) return reject(400, 'invalid_cursor');
  if (!q) return json({ items: [], next: null });
  const candidates = await db(
    env,
    "SELECT id FROM members WHERE status='active' AND id>? ORDER BY id LIMIT 100",
    after,
  ).all<{ id: string }>();
  const { results } = await db(
    env,
    `SELECT ${personProjection} FROM members m WHERE ${personVisible}
    AND m.id IN (SELECT value FROM json_each(?2)) AND instr(m.name_search,?3)>0 ORDER BY m.id LIMIT 21`,
    who,
    JSON.stringify(candidates.results.map((x) => x.id)),
    q,
  ).all<{ id: string }>();
  const next =
    results.length > 20
      ? results[19]?.id
      : candidates.results.length === 100
        ? candidates.results.at(-1)?.id
        : null;
  return json({ items: results.slice(0, 20), next: next ?? null });
}

export async function relation(
  request: Request,
  env: CommunityEnv,
  who: Member,
  kind: string,
  target: string,
) {
  if (
    !['follow', 'block'].includes(kind) ||
    !validUuid.test(target) ||
    target === who.id
  )
    return reject(400, 'invalid_target');
  const add = request.method === 'PUT';
  if (!add && request.method !== 'DELETE')
    return reject(405, 'method_not_allowed');
  if (add) await person(env, who.id, target);
  if (kind === 'block' && add)
    await env.DB.batch([
      db(env, 'INSERT OR IGNORE INTO blocks VALUES (?,?)', who.id, target),
      db(
        env,
        'DELETE FROM follows WHERE (member=?1 AND target=?2) OR (member=?2 AND target=?1)',
        who.id,
        target,
      ),
    ]);
  else {
    const table = kind === 'block' ? 'blocks' : 'follows';
    if (add)
      await db(
        env,
        `INSERT OR IGNORE INTO follows SELECT ?1,?2
      WHERE NOT EXISTS (SELECT 1 FROM blocks WHERE (member=?1 AND target=?2) OR (member=?2 AND target=?1))
      AND (SELECT status FROM members WHERE id=?2)='active'`,
        who.id,
        target,
      ).run();
    else
      await db(
        env,
        'DELETE FROM ' + table + ' WHERE member=? AND target=?',
        who.id,
        target,
      ).run();
  }
  return json({ enabled: add });
}

export async function relations(
  env: CommunityEnv,
  viewer: string | null,
  subject: string,
  kind: string,
  url: URL,
) {
  if (!['followers', 'following', 'blocks'].includes(kind))
    return reject(404, 'not_found');
  if (kind === 'blocks' && viewer !== subject) return reject(404, 'not_found');
  if (kind !== 'blocks') await person(env, viewer, subject);
  const table = kind === 'blocks' ? 'blocks' : 'follows';
  const inverse = kind === 'followers';
  const after = text(url.searchParams.get('after') ?? '', 0, 100);
  if (after && !validUuid.test(after)) return reject(400, 'invalid_cursor');
  const guard = kind === 'blocks' ? "m.status='active'" : personVisible;
  const { results } = await db(
    env,
    `SELECT ${personProjection} FROM ${table} f
    JOIN members m ON m.id=f.${inverse ? 'member' : 'target'} WHERE f.${inverse ? 'target' : 'member'}=?2
    AND m.id>?3 AND ${guard} ORDER BY m.id LIMIT 21`,
    viewer,
    subject,
    after,
  ).all<{ id: string }>();
  return json({
    items: results.slice(0, 20),
    next: results.length > 20 ? results[19]?.id : null,
  });
}

export async function readingSaves(
  request: Request,
  env: CommunityEnv,
  who: Member,
  url: URL,
  kind?: string,
  id?: string,
) {
  if (request.method === 'GET' && !kind) {
    const category = url.searchParams.get('kind');
    if (!category || !['event', 'content', 'attendance'].includes(category))
      return reject(400, 'invalid_kind');
    const cursor = text(url.searchParams.get('after') ?? '', 0, 100);
    const { results } = await db(
      env,
      'SELECT kind,target FROM saved WHERE member=? AND kind=? AND target>? ORDER BY target LIMIT 51',
      who.id,
      category,
      cursor,
    ).all<{ target: string }>();
    return json({
      items: results.slice(0, 50),
      next: results.length > 50 ? results[49]?.target : null,
    });
  }
  if (
    !kind ||
    !['event', 'content', 'attendance'].includes(kind) ||
    !id ||
    !/^[A-Za-z0-9_-]{1,96}$/.test(id)
  )
    return reject(400, 'invalid_target');
  const add = request.method === 'PUT';
  if (!add && request.method !== 'DELETE')
    return reject(405, 'method_not_allowed');
  if (add)
    await db(
      env,
      'INSERT OR IGNORE INTO saved VALUES (?,?,?)',
      who.id,
      kind,
      id,
    ).run();
  else
    await db(
      env,
      'DELETE FROM saved WHERE member=? AND kind=? AND target=?',
      who.id,
      kind,
      id,
    ).run();
  return json({ enabled: add });
}

export async function inbox(
  request: Request,
  env: CommunityEnv,
  who: Member,
  path: string,
  url: URL,
) {
  if (path === '/v1/inbox/settings') {
    if (request.method === 'GET') {
      const value = await db(
        env,
        'SELECT enabled FROM notification_settings WHERE member=?',
        who.id,
      ).first<{ enabled: number }>();
      return json({ enabled: value?.enabled !== 0 });
    }
    if (request.method !== 'PUT') return reject(405, 'method_not_allowed');
    const value = (await object(request)).enabled;
    if (typeof value !== 'boolean') return reject(400, 'invalid_setting');
    await db(
      env,
      'INSERT INTO notification_settings VALUES (?,?) ON CONFLICT(member) DO UPDATE SET enabled=excluded.enabled',
      who.id,
      Number(value),
    ).run();
    return json({ enabled: value });
  }
  if (path === '/v1/inbox/seen' && request.method === 'PUT') {
    const id = integer((await object(request)).id, 0, maxId);
    await db(
      env,
      'UPDATE notifications SET seen=1 WHERE member=? AND id=?',
      who.id,
      id,
    ).run();
    return json({ seen: true });
  }
  if (path !== '/v1/inbox' || request.method !== 'GET')
    return reject(404, 'not_found');
  const before = integer(url.searchParams.get('before'), maxId, maxId);
  const { results } = await db(
    env,
    `SELECT n.id,n.seen,p.id AS post,p.title,c.created,m2.name AS author
    FROM notifications n JOIN comments c ON n.comment=c.id JOIN posts p ON p.id=c.post
    JOIN members m ON p.member=m.id JOIN members m2 ON m2.id=c.member
    WHERE n.member=?1 AND n.id<?2 AND ${postVisibility} AND c.state='visible' AND m2.status='active'
    AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.member=?1 AND b.target=c.member) OR (b.target=?1 AND b.member=c.member))
    AND (c.parent IS NULL OR EXISTS(SELECT 1 FROM comments t JOIN members a ON a.id=t.member WHERE t.id=c.parent AND t.state='visible'
      AND a.status='active' AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.member=?1 AND b.target=t.member) OR (b.target=?1 AND b.member=t.member))))
    ORDER BY n.id DESC LIMIT 21`,
    who.id,
    before,
  ).all<{ id: number }>();
  return json({
    items: results.slice(0, 20),
    next: results.length > 20 ? results[19]?.id : null,
  });
}

export async function report(request: Request, env: CommunityEnv, who: Member) {
  const values = await object(request);
  const kind = text(values.kind, 1, 12),
    target = text(values.target, 1, 64),
    reason = text(values.reason, 1, 16);
  const description = text(values.description ?? '', 0, 500);
  if (!reportedKinds.includes(kind) || !reasons.includes(reason))
    return reject(400, 'invalid_report');
  if (kind === 'member') await person(env, who.id, target);
  else if (kind === 'comment') {
    const id = integer(target, 0, maxId);
    const row = await db(
      env,
      `SELECT c.post FROM comments c JOIN members m ON m.id=c.member WHERE c.id=?2 AND c.state='visible' AND ${personVisible}`,
      who.id,
      id,
    ).first<{ post: number }>();
    if (!row) return reject(404, 'not_found');
    await getPost(env, who.id, row.post);
  } else {
    const row = await getPost(env, who.id, integer(target, 0, maxId));
    if ((kind === 'gallery') !== (row.kind === 'gallery'))
      return reject(404, 'not_found');
  }
  await db(
    env,
    'INSERT OR IGNORE INTO reports(member,kind,target,reason,description,created) VALUES (?,?,?,?,?,?)',
    who.id,
    kind,
    target,
    reason,
    description,
    Date.now(),
  ).run();
  return json({ reported: true }, 201);
}

async function staffAccess(request: Request, env: CommunityEnv) {
  const key = bearer(request);
  if (!key || !env.STAFF_DIGEST) return reject(404, 'not_found');
  const a = await hash(key),
    b = env.STAFF_DIGEST;
  if (a.length !== b.length) return reject(404, 'not_found');
  let delta = 0;
  for (let i = 0; i < a.length; i++) delta |= a.charCodeAt(i) ^ b.charCodeAt(i);
  if (delta !== 0) return reject(404, 'not_found');
}

export async function staff(request: Request, env: CommunityEnv, url: URL) {
  await staffAccess(request, env);
  if (url.pathname === '/staff/reports' && request.method === 'GET') {
    const after = integer(url.searchParams.get('after'), 0, maxId);
    const state = url.searchParams.get('state') ?? 'open';
    if (state !== 'open' && state !== 'resolved')
      return reject(400, 'invalid_state');
    const { results } = await db(
      env,
      'SELECT id,kind,target,reason,description,created,state FROM reports WHERE state=? AND id>? ORDER BY id LIMIT 21',
      state,
      after,
    ).all<{ id: number }>();
    return json({
      items: results.slice(0, 20),
      next: results.length > 20 ? results[19]?.id : null,
    });
  }
  const id = /^\/staff\/reports\/(\d+)$/.exec(url.pathname)?.[1];
  if (!id || request.method !== 'PUT') return reject(404, 'not_found');
  await rate(env, 'moderation', 20);
  const action = text((await object(request)).action, 1, 12);
  if (!['hide', 'restore', 'delete', 'dismiss'].includes(action))
    return reject(400, 'invalid_action');
  const row = await db(
    env,
    'SELECT kind,target FROM reports WHERE id=?',
    id,
  ).first<{ kind: string; target: string }>();
  if (!row) return reject(404, 'not_found');
  const pickup = action === 'restore' ? 'hidden' : 'visible';
  const destination =
    action === 'delete' ? 'deleted' : action === 'hide' ? 'hidden' : 'visible';
  if (action !== 'dismiss' && row.kind === 'member')
    return reject(409, 'review_member_report');
  const table = row.kind === 'comment' ? 'comments' : 'posts';
  if (action !== 'dismiss' && action === 'restore' && table === 'posts') {
    const canRestore = await db(
      env,
      `SELECT 1 FROM posts p JOIN members m ON m.id=p.member WHERE p.id=? AND m.status='active'
      AND (p.kind='board' OR EXISTS(SELECT 1 FROM photos WHERE post=p.id AND state='ready'))`,
      row.target,
    ).first();
    if (!canRestore) return reject(409, 'restore_blocked');
  }
  await env.DB.batch([
    ...(action === 'dismiss'
      ? []
      : [
          db(
            env,
            'UPDATE ' +
              table +
              " SET state=?,revision=revision+1 WHERE id=? AND (state=? OR (?='deleted' AND state='hidden')) AND (SELECT status FROM members WHERE id=" +
              table +
              ".member)='active'",
            destination,
            row.target,
            pickup,
            destination,
          ),
        ]),
    ...(action === 'delete' && table === 'posts'
      ? [
          db(
            env,
            "UPDATE photos SET state='discard' WHERE post=? AND EXISTS(SELECT 1 FROM posts WHERE id=? AND state='deleted')",
            row.target,
            row.target,
          ),
        ]
      : []),
    db(env, "UPDATE reports SET state='resolved' WHERE id=?", id),
    db(
      env,
      "INSERT INTO moderation_log(report,action,actor,at) VALUES (?,?,'isolated-staff',?)",
      id,
      action,
      Date.now(),
    ),
  ]);
  return json({ resolved: true });
}
