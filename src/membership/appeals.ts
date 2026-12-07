import {
  type CommunityEnv,
  db,
  integer,
  json,
  object,
  rate,
  reject,
  text,
} from './http';
import { member, signedIn } from './identity';

const eligible = `EXISTS (SELECT 1 FROM r08_moderation_log m WHERE m.report=r.id AND m.action='hide')
  AND ((r.kind IN ('post','gallery') AND EXISTS
    (SELECT 1 FROM posts p WHERE p.id=r.target AND p.member=?1 AND p.state IN ('hidden','deleted')))
  OR (r.kind='comment' AND EXISTS
    (SELECT 1 FROM comments c WHERE c.id=r.target AND c.member=?1 AND c.state IN ('hidden','deleted'))))`;

export async function appeals(request: Request, env: CommunityEnv) {
  const actor = signedIn(await member(request, env));
  if (request.method === 'GET') {
    const id = integer(
      new URL(request.url).searchParams.get('report'),
      0,
      Number.MAX_SAFE_INTEGER,
    );
    const result = await db(
      env,
      `SELECT r.id AS report,r.kind,r.target,
      (SELECT state FROM r08_appeal a WHERE a.report=r.id AND a.actor=?1 ORDER BY a.id DESC LIMIT 1) AS appeal
      FROM reports r WHERE r.id=?2 AND ${eligible}`,
      actor.id,
      id,
    ).first();
    if (!result) return reject(404, 'appeal_unavailable');
    return json(result);
  }
  if (request.method !== 'POST') return reject(405, 'method_not_allowed');
  await rate(env, 'appeal:' + actor.id, 6);
  const input = await object(request);
  const id = integer(input.report, 0, Number.MAX_SAFE_INTEGER);
  const body = text(input.body, 3, 2000);
  const result = await db(
    env,
    `INSERT INTO r08_appeal(report,body,state,actor,changed)
    SELECT r.id,?3,'open',?1,?4 FROM reports r
    WHERE r.id=?2 AND ${eligible}
    AND NOT EXISTS(SELECT 1 FROM r08_appeal a WHERE a.report=r.id AND a.actor=?1)`,
    actor.id,
    id,
    body,
    Date.now(),
  ).run();
  if (!result.meta.changes) return reject(404, 'appeal_unavailable');
  return json({ submitted: true }, 201);
}
