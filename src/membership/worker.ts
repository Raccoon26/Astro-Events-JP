import { appeals } from './appeals';
import {
  type CommunityEnv,
  db,
  HttpError,
  integer,
  json,
  operationOpen,
  rate,
  reject,
} from './http';
import { identity, member, signedIn, syntheticEmail } from './identity';
import { photo, sweepPhotos, upload, writeBudget } from './media';
import { createPost, detail, listPosts, postAction } from './posts';
import {
  inbox,
  members,
  person,
  readingSaves,
  relation,
  relations,
  report,
  staff,
} from './social';

const maxId = Number.MAX_SAFE_INTEGER;
const publicHosts = new Set([
  '127.0.0.1',
  'localhost',
  '10.0.2.2',
  '[::1]',
  'r06.localhost',
]);

async function handle(
  request: Request,
  env: CommunityEnv,
  url: URL,
): Promise<Response> {
  const { pathname: path } = url;
  if (request.headers.has('origin') || request.headers.has('cookie'))
    return reject(403, 'browser_credentials_disallowed');
  if (url.pathname.length > 200 || url.search.length > 900)
    return reject(414, 'uri_too_long');

  if (path === '/v1/ready' && request.method === 'GET') {
    await db(env, 'SELECT id FROM members LIMIT 1').first();
    return json({ status: 'ready', scope: 'isolated-community' });
  }
  if (path.startsWith('/auth/')) {
    if (request.method !== 'POST') return reject(404, 'not_found');
    if (path.endsWith(':signUp') && !(await operationOpen(env, 'signup')))
      return reject(503, 'signup_stopped');
    await rate(env, 'identity-provider', 90);
    const reply = await env.IDENTITY.fetch(
      new Request('https://isolated-auth.invalid' + path, {
        method: 'POST',
        body: request.body,
        headers: { 'content-type': request.headers.get('content-type') ?? '' },
      }),
    );
    const reset = reply.headers.get('x-r06-reset-subject');
    if (reply.ok && reset && syntheticEmail.test(reset)) {
      await env.DB.batch([
        db(
          env,
          "UPDATE members SET auth_floor=? WHERE email=? AND status='active'",
          Date.now(),
          reset,
        ),
        db(
          env,
          "DELETE FROM sessions WHERE member IN (SELECT id FROM members WHERE email=? AND status='active')",
          reset,
        ),
      ]);
    }
    return new Response(reply.body, {
      status: reply.status,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  }
  if (path.startsWith('/staff/')) return staff(request, env, url);
  if (path === '/v1/me/appeals' && env.APPEALS_MODE === 'isolated')
    return appeals(request, env);
  if (
    path === '/v1/me' ||
    path === '/v1/me/terms' ||
    path.startsWith('/v1/session')
  )
    return identity(request, env, path);

  const reading = request.method === 'GET';
  const actor = signedIn(await member(request, env));
  const viewer = actor.id;
  if (!reading) {
    await rate(env, 'community:' + actor.id, 30);
    const essentialReversal =
      request.method === 'DELETE' ||
      (request.method === 'PUT' && /^\/v1\/members\/[^/]+\/block$/.test(path));
    if (!essentialReversal && path !== '/v1/reports') {
      const lane = path.startsWith('/v1/uploads/')
        ? 'photo-upload'
        : 'community-write';
      if (!(await operationOpen(env, lane)))
        return reject(503, 'community_lane_stopped');
    }
    if (!essentialReversal) await writeBudget(env);
  }

  if (path === '/v1/posts') {
    if (reading) return listPosts(env, url, viewer);
    if (request.method === 'POST')
      return createPost(request, env, signedIn(actor));
  }
  const post =
    /^\/v1\/posts\/([1-9]\d*)(?:\/(comments|like|save)(?:\/([1-9]\d*))?)?$/.exec(
      path,
    );
  if (post) {
    const id = integer(post[1], 0, maxId);
    if (post[3] && post[2] !== 'comments') return reject(404, 'not_found');
    if (post[2])
      return postAction(
        request,
        env,
        actor,
        id,
        post[2],
        url,
        post[3] ? integer(post[3], 0, maxId) : undefined,
      );
    return detail(request, env, actor, id);
  }
  if (path === '/v1/members' && reading) return members(env, url, viewer);
  const people =
    /^\/v1\/members\/([^/]+)(?:\/(follow|block|followers|following|blocks))?$/.exec(
      path,
    );
  if (people?.[1]) {
    const target = people[1];
    if (reading && !people[2]) return json(await person(env, viewer, target));
    if (reading && people[2])
      return relations(env, viewer, target, people[2], url);
    if (people[2])
      return relation(request, env, signedIn(actor), people[2], target);
  }
  if (path === '/v1/reports' && request.method === 'POST')
    return report(request, env, signedIn(actor));
  if (path.startsWith('/v1/inbox'))
    return inbox(request, env, actor, path, url);
  const uploads = /^\/v1\/uploads\/(post|gallery|avatar)$/.exec(path);
  if (uploads?.[1] && request.method === 'POST')
    return upload(request, env, signedIn(actor), uploads[1]);
  const media = /^\/v1\/photos\/([^/]+)\/(full|thumb)$/.exec(path);
  if (media?.[1] && media[2] && reading)
    return photo(env, viewer, media[1], media[2]);
  const readingSave = /^\/v1\/saves(?:\/([^/]+)\/([^/]+))?$/.exec(path);
  if (readingSave)
    return readingSaves(
      request,
      env,
      actor,
      url,
      readingSave[1],
      readingSave[2],
    );
  return reject(404, 'not_found');
}

export default {
  async fetch(request: Request, env: CommunityEnv) {
    const url = new URL(request.url);
    // This module is bundled only by the local runner and isolated tests.
    if (
      env.COMMUNITY_MODE !== 'isolated' ||
      !publicHosts.has(url.hostname) ||
      url.protocol !== 'http:' ||
      !env.DB ||
      !env.MEDIA ||
      !env.IDENTITY ||
      !env.IMAGE_DECODER
    )
      return json({ error: { code: 'not_found' } }, 404);
    try {
      return await handle(request, env, url);
    } catch (error) {
      if (error instanceof HttpError) {
        return json(
          { error: { code: error.code } },
          error.status,
          error.status === 429 ? { 'retry-after': '60' } : undefined,
        );
      }
      return json({ error: { code: 'unavailable' } }, 503);
    }
  },
  async scheduled(_event: ScheduledController, env: CommunityEnv) {
    if (env.COMMUNITY_MODE === 'isolated' && env.DB && env.MEDIA)
      await sweepPhotos(env);
  },
};
