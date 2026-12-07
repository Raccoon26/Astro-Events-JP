import {
  bearer,
  type CommunityEnv,
  db,
  hash,
  json,
  normalizeSearch,
  object,
  operationOpen,
  rate,
  reject,
  text,
  token,
  validUuid,
} from './http';

export const consentVersion = 'r06-isolated-v1';
const hour = 3_600_000;
const issuer = 'https://securetoken.google.com/demo-hoshizora-r06';
const audience = 'demo-hoshizora-r06';
export const syntheticEmail = /^[a-z0-9][a-z0-9._+-]{0,62}@example\.invalid$/;
export interface Member {
  id: string;
  email: string;
  name: string;
  bio: string;
  avatar: string | null;
  terms: string | null;
  provider_uid: string;
  session_hash: string;
}
interface ProviderIdentity {
  uid: string;
  email: string;
  authenticatedAt: number;
}

async function providerIdentity(
  env: CommunityEnv,
  value: unknown,
): Promise<ProviderIdentity> {
  const idToken = text(value, 20, 8192);
  const response = await env.IDENTITY.fetch(
    'https://isolated-auth.invalid/verify',
    {
      method: 'POST',
      body: JSON.stringify({ idToken }),
      headers: { 'content-type': 'application/json' },
    },
  );
  if (!response.ok)
    return reject(
      response.status === 403 ? 403 : response.status >= 500 ? 503 : 401,
      'provider_rejected',
    );
  const identity: unknown = await response.json();
  if (!identity || typeof identity !== 'object')
    return reject(401, 'provider_rejected');
  const row = identity as Record<string, unknown>;
  if (
    row.issuer !== issuer ||
    row.audience !== audience ||
    row.verified !== true ||
    typeof row.uid !== 'string' ||
    !/^[\w-]{1,128}$/.test(row.uid) ||
    typeof row.email !== 'string' ||
    !syntheticEmail.test(row.email) ||
    typeof row.authenticatedAt !== 'number' ||
    !Number.isSafeInteger(row.authenticatedAt) ||
    row.authenticatedAt > Date.now() ||
    row.authenticatedAt < Date.now() - 7 * 24 * hour
  )
    return reject(401, 'provider_rejected');
  return {
    uid: row.uid,
    email: row.email,
    authenticatedAt: row.authenticatedAt,
  };
}

export async function member(
  request: Request,
  env: CommunityEnv,
  opts: { optional?: boolean; consent?: boolean } = {},
): Promise<Member | null> {
  const key = bearer(request);
  if (!key && opts.optional && !request.headers.has('authorization'))
    return null;
  if (!key) return reject(401, 'sign_in');
  const digest = await hash(key);
  const now = Date.now();
  const value = await db(
    env,
    "SELECT m.id,m.email,m.name,m.bio,m.avatar,m.terms,m.provider_uid,s.hash session_hash FROM sessions s JOIN members m ON m.id=s.member WHERE s.hash=? AND s.expires>? AND s.absolute_expires>? AND m.status='active'",
    digest,
    now,
    now,
  ).first<Member>();
  if (!value) return reject(401, 'sign_in');
  if (opts.consent !== false && value.terms !== consentVersion)
    return reject(403, 'terms_required');
  return value;
}

export function signedIn(value: Member | null): Member {
  return value ?? reject(401, 'sign_in');
}

function profile(current: Member) {
  return {
    id: current.id,
    email: current.email,
    name: current.name,
    bio: current.bio,
    avatar: current.avatar,
    accepted: current.terms === consentVersion,
    version: consentVersion,
  };
}

async function exchange(request: Request, env: CommunityEnv) {
  await rate(env, 'provider-exchange', 90);
  const account = await providerIdentity(env, (await object(request)).idToken);
  const signupOpen = await operationOpen(env, 'signup');
  if (
    !signupOpen &&
    !(await db(
      env,
      'SELECT 1 FROM members WHERE provider_uid=?',
      account.uid,
    ).first())
  )
    return reject(503, 'signup_stopped');
  const id = crypto.randomUUID();
  const access = token(),
    digest = await hash(access),
    sessionId = crypto.randomUUID();
  const now = Date.now(),
    expires = now + hour;
  const [, issued] = await env.DB.batch([
    db(
      env,
      'INSERT OR IGNORE INTO members(id,provider_uid,email,name,name_search) SELECT ?,?,?,?,? WHERE ?=1',
      id,
      account.uid,
      account.email,
      '新しいメンバー',
      normalizeSearch('新しいメンバー'),
      Number(signupOpen),
    ),
    db(
      env,
      "INSERT INTO sessions SELECT ?,?,id,?,? FROM members WHERE provider_uid=? AND status='active' AND auth_floor<?",
      digest,
      sessionId,
      expires,
      now + 24 * hour,
      account.uid,
      account.authenticatedAt,
    ),
  ]);
  if (issued?.meta.changes !== 1) return reject(401, 'reauthenticate');
  const session = await db(
    env,
    'SELECT member FROM sessions WHERE hash=?',
    digest,
  ).first<{ member: string }>();
  if (!session) return reject(401, 'reauthenticate');
  return json({ access, expires, id: session.member, sessionId }, 201);
}

export async function identity(
  request: Request,
  env: CommunityEnv,
  path: string,
) {
  const method = request.method;
  if (path === '/v1/session/firebase' && method === 'POST')
    return exchange(request, env);
  const current = signedIn(await member(request, env, { consent: false }));
  const now = Date.now();
  if (method !== 'GET') await rate(env, 'profile:' + current.id, 20);
  if (path === '/v1/session/refresh' && method === 'POST') {
    const access = token(),
      digest = await hash(access);
    const fresh = await db(
      env,
      'UPDATE sessions SET hash=?,expires=MIN(?,absolute_expires) WHERE hash=? AND expires>? AND absolute_expires>? RETURNING expires,id',
      digest,
      now + hour,
      current.session_hash,
      now,
      now,
    ).first<{ id: string; expires: number }>();
    if (!fresh) return reject(401, 'sign_in');
    return json({
      access,
      expires: fresh.expires,
      id: current.id,
      sessionId: fresh.id,
    });
  }
  if (path === '/v1/session' && method === 'DELETE') {
    await db(
      env,
      'DELETE FROM sessions WHERE hash=?',
      current.session_hash,
    ).run();
    return json({ revoked: true });
  }
  if (path === '/v1/session/all' && method === 'DELETE') {
    await env.DB.batch([
      db(env, 'UPDATE members SET auth_floor=? WHERE id=?', now, current.id),
      db(env, 'DELETE FROM sessions WHERE member=?', current.id),
    ]);
    return json({ revoked: true });
  }
  if (path === '/v1/me/terms' && method === 'GET')
    return json({
      version: consentVersion,
      accepted: current.terms === consentVersion,
    });
  if (path === '/v1/me/terms' && method === 'PUT') {
    const values = await object(request);
    if (
      values.version !== consentVersion ||
      values.terms !== true ||
      values.privacy !== true
    )
      return reject(409, 'consent_required');
    await db(
      env,
      "UPDATE members SET terms=?,consent_at=? WHERE id=? AND status='active'",
      consentVersion,
      now,
      current.id,
    ).run();
    return json({ accepted: true, version: consentVersion });
  }
  if (path !== '/v1/me') return reject(404, 'not_found');
  if (method === 'GET') return json(profile(current));
  if (method === 'PATCH') {
    if (current.terms !== consentVersion) return reject(403, 'terms_required');
    const values = await object(request);
    const name = text(values.name, 1, 36),
      bio = text(values.bio ?? '', 0, 400);
    const avatar = Object.hasOwn(values, 'avatar')
      ? values.avatar
      : current.avatar;
    if (
      avatar !== null &&
      (typeof avatar !== 'string' || !validUuid.test(avatar))
    )
      return reject(400, 'invalid_avatar');
    const [changed] = await env.DB.batch([
      db(
        env,
        "UPDATE members SET name=?,name_search=?,bio=?,avatar=? WHERE id=? AND status='active' AND (? IS NULL OR EXISTS(SELECT 1 FROM photos WHERE id=? AND member=? AND purpose='avatar' AND state='ready'))",
        name,
        normalizeSearch(name),
        bio,
        avatar,
        current.id,
        avatar,
        avatar,
        current.id,
      ),
      db(
        env,
        "UPDATE photos SET state='discard' WHERE id=? AND member=? AND id IS NOT (SELECT avatar FROM members WHERE id=?)",
        current.avatar,
        current.id,
        current.id,
      ),
    ]);
    if (!changed?.meta.changes) return reject(409, 'avatar_not_ready');
    return json(profile({ ...current, name, bio, avatar }));
  }
  if (method === 'DELETE') {
    const idToken = text((await object(request)).idToken, 20, 8192);
    const fresh = await providerIdentity(env, idToken);
    if (
      fresh.uid !== current.provider_uid ||
      now - fresh.authenticatedAt > 300_000
    )
      return reject(403, 'recent_auth_required');
    await env.DB.batch([
      db(
        env,
        "UPDATE members SET status='deleted',email='',name='',name_search='',bio='',avatar=NULL,terms=NULL,consent_at=NULL,auth_floor=? WHERE id=?",
        now,
        current.id,
      ),
      db(env, 'DELETE FROM sessions WHERE member=?', current.id),
      db(
        env,
        "UPDATE posts SET title='',body='',search='',shooting='{}',state='deleted',revision=revision+1 WHERE member=?",
        current.id,
      ),
      db(
        env,
        "UPDATE comments SET body='',state='deleted',revision=revision+1 WHERE member=?",
        current.id,
      ),
      db(env, "UPDATE photos SET state='discard' WHERE member=?", current.id),
      db(
        env,
        'DELETE FROM tags WHERE post IN (SELECT id FROM posts WHERE member=?)',
        current.id,
      ),
      db(env, 'DELETE FROM saved WHERE member=?', current.id),
      db(
        env,
        'DELETE FROM follows WHERE member=? OR target=?',
        current.id,
        current.id,
      ),
      db(
        env,
        'DELETE FROM blocks WHERE member=? OR target=?',
        current.id,
        current.id,
      ),
      db(env, 'DELETE FROM likes WHERE member=?', current.id),
      db(
        env,
        'DELETE FROM notifications WHERE member=? OR comment IN (SELECT id FROM comments WHERE member=?)',
        current.id,
        current.id,
      ),
      db(env, 'DELETE FROM notification_settings WHERE member=?', current.id),
      db(env, "UPDATE reports SET description='' WHERE member=?", current.id),
    ]);
    // Local access is revoked before the identity provider is contacted.
    // A provider failure cannot restore the member, and no token is persisted.
    const providerDeleted = await env.IDENTITY.fetch(
      'https://isolated-auth.invalid/remove',
      {
        method: 'POST',
        body: JSON.stringify({ idToken }),
        headers: { 'content-type': 'application/json' },
      },
    ).then(
      (result) => result.ok,
      () => false,
    );
    return json({ deleted: true, providerDeleted });
  }
  return reject(404, 'not_found');
}
