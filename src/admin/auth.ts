import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import {
  hash,
  json,
  object,
  reject,
  text,
  token,
  validUuid,
} from '../membership/http';
import {
  type Actor,
  audit,
  type Role,
  requireRecent,
  requireRole,
  roles,
  sql,
} from './access';

const cookie = 'astro_r08_staff';
const sessionLife = 15 * 60_000;
const challengeLife = 120_000;
const toBase64 = (value: Uint8Array) => btoa(String.fromCharCode(...value));
const fromBase64 = (value: string) =>
  Uint8Array.from(atob(value), (byte) => byte.charCodeAt(0));
const keyPattern = /^[a-f0-9]{64}$/;

export type StaffConfig = {
  origin: string;
  rpId: 'localhost';
  bootstrapDigest: string;
};

type Challenge = {
  challenge: string;
  kind: 'bootstrap' | 'invite' | 'login' | 'reauth';
  subject: string | null;
};

function sessionHeader(value: string, age: number) {
  return {
    'set-cookie': `${cookie}=${value}; Path=/v1/admin; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}`,
  };
}

function sessionKey(request: Request) {
  const values = (request.headers.get('cookie') ?? '')
    .split(';')
    .map((entry) => entry.trim())
    .filter((entry) => entry.startsWith(cookie + '='));
  const value = values[0]?.slice(cookie.length + 1);
  return values.length === 1 && value && keyPattern.test(value) ? value : null;
}

export class StaffAuth {
  constructor(
    readonly db: D1Database,
    readonly config: StaffConfig,
    readonly clock: () => number,
  ) {}

  async actor(request: Request): Promise<Actor> {
    const key = sessionKey(request);
    if (!key) return reject(401, 'staff_sign_in');
    const digest = await hash(key);
    const actor = await sql(
      this.db,
      `SELECT a.id,a.name,a.role,s.authenticated
      FROM r08_session s JOIN r08_staff a ON a.id=s.actor
      WHERE s.digest=? AND s.expires>? AND a.active=1`,
      digest,
      this.clock(),
    ).first<Omit<Actor, 'digest'>>();
    if (!actor || !roles.includes(actor.role))
      return reject(401, 'staff_sign_in');
    return { ...actor, digest };
  }

  async challenge(
    challenge: string,
    kind: Challenge['kind'],
    subject: string | null,
  ) {
    const now = this.clock(),
      id = crypto.randomUUID();
    const [, , result] = await this.db.batch([
      sql(this.db, 'DELETE FROM r08_challenge WHERE expires<=?', now),
      sql(this.db, 'DELETE FROM r08_session WHERE expires<=?', now),
      sql(
        this.db,
        `INSERT INTO r08_challenge SELECT ?,?,?,?,?
        WHERE (SELECT count(*) FROM r08_challenge)<40`,
        id,
        challenge,
        kind,
        subject,
        now + challengeLife,
      ),
    ]);
    if (result?.meta.changes !== 1) return reject(429, 'challenge_limit');
    return id;
  }

  async consume(value: unknown, flow: 'enroll' | 'auth') {
    const id = text(value, 36, 36);
    if (!validUuid.test(id)) return reject(400, 'invalid_identifier');
    const allowed: readonly [string, string] =
      flow === 'enroll' ? ['bootstrap', 'invite'] : ['login', 'reauth'];
    const saved = await sql(
      this.db,
      `DELETE FROM r08_challenge
      WHERE id=? AND expires>? AND kind IN (?,?) RETURNING challenge,kind,subject`,
      id,
      this.clock(),
      ...allowed,
    ).first<Challenge>();
    return saved ?? reject(401, 'challenge_expired');
  }

  async enrollStart(input: Record<string, unknown>) {
    const code = text(input.code, 64, 64);
    if (!keyPattern.test(code)) return reject(403, 'enrollment_required');
    const digest = await hash(code);
    const now = this.clock();
    const invite = await sql(
      this.db,
      `SELECT i.name FROM r08_invite i
      JOIN r08_staff s ON s.id=i.issuer AND s.active=1 AND s.role='system'
      WHERE i.digest=? AND i.expires>?`,
      digest,
      now,
    ).first<{ name: string }>();
    // The bootstrap secret has 256 bits of entropy. Only its hash is retained.
    let mismatch = this.config.bootstrapDigest.length ^ digest.length;
    for (let index = 0; index < digest.length; index++)
      mismatch |=
        digest.charCodeAt(index) ^
        this.config.bootstrapDigest.charCodeAt(index);
    const bootstrap = mismatch === 0;
    if (
      !invite &&
      (!bootstrap ||
        (await sql(this.db, 'SELECT 1 FROM r08_staff LIMIT 1').first()))
    )
      return reject(403, 'enrollment_required');
    const name = invite?.name ?? 'システム管理者';
    const userId = crypto.randomUUID();
    const options = await generateRegistrationOptions({
      rpName: '星空ひろば 管理コンソール',
      rpID: this.config.rpId,
      userName: userId,
      userDisplayName: name,
      userID: Uint8Array.from(new TextEncoder().encode(userId)),
      attestationType: 'none',
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
      },
    });
    const id = await this.challenge(
      options.challenge,
      invite ? 'invite' : 'bootstrap',
      invite ? digest : null,
    );
    return json({ id, options });
  }

  async enrollFinish(input: Record<string, unknown>) {
    const saved = await this.consume(input.id, 'enroll');
    const response = input.response as RegistrationResponseJSON;
    const verified = await verifyRegistrationResponse({
      response,
      expectedChallenge: saved.challenge,
      expectedOrigin: this.config.origin,
      expectedRPID: this.config.rpId,
      requireUserVerification: true,
    }).catch(() => null);
    if (!verified?.verified || !verified.registrationInfo)
      return reject(401, 'passkey_failed');
    const {
      id: credential,
      publicKey,
      counter,
    } = verified.registrationInfo.credential;
    const id = crypto.randomUUID(),
      now = this.clock();
    const insert =
      saved.kind === 'invite'
        ? sql(
            this.db,
            `INSERT INTO r08_staff(id,name,role,credential,public_key,counter)
        SELECT ?,i.name,i.role,?,?,? FROM r08_invite i JOIN r08_staff s ON s.id=i.issuer
        WHERE i.digest=? AND i.expires>? AND s.active=1 AND s.role='system'`,
            id,
            credential,
            toBase64(publicKey),
            counter,
            saved.subject,
            now,
          )
        : sql(
            this.db,
            `INSERT INTO r08_staff(id,name,role,credential,public_key,counter)
        SELECT ?,'システム管理者','system',?,?,? WHERE NOT EXISTS(SELECT 1 FROM r08_staff)`,
            id,
            credential,
            toBase64(publicKey),
            counter,
          );
    const [result] = await this.db.batch([
      insert,
      audit(this.db, id, 'staff.enrolled', id, '', now, true),
      ...(saved.subject
        ? [
            sql(
              this.db,
              'DELETE FROM r08_invite WHERE digest=? AND changes()=1',
              saved.subject,
            ),
          ]
        : []),
    ]);
    if (result?.meta.changes !== 1) return reject(409, 'enrollment_closed');
    return json({ enrolled: true }, 201);
  }

  async loginStart(request: Request, reauth: boolean) {
    const actor = reauth ? await this.actor(request) : null;
    const options = await generateAuthenticationOptions({
      rpID: this.config.rpId,
      userVerification: 'required',
    });
    const id = await this.challenge(
      options.challenge,
      reauth ? 'reauth' : 'login',
      actor?.digest ?? null,
    );
    return json({ id, options });
  }

  async loginFinish(request: Request, input: Record<string, unknown>) {
    const saved = await this.consume(input.id, 'auth');
    const actor = saved.kind === 'reauth' ? await this.actor(request) : null;
    if (actor && actor.digest !== saved.subject)
      return reject(401, 'passkey_failed');
    const response = input.response as AuthenticationResponseJSON;
    if (
      !response ||
      typeof response.id !== 'string' ||
      response.id.length > 2048
    )
      return reject(400, 'invalid_passkey');
    const key = await sql(
      this.db,
      `SELECT id,public_key,counter FROM r08_staff
      WHERE credential=? AND active=1`,
      response.id,
    ).first<{ id: string; public_key: string; counter: number }>();
    if (!key || (actor && actor.id !== key.id))
      return reject(401, 'passkey_failed');
    const verified = await verifyAuthenticationResponse({
      response,
      expectedChallenge: saved.challenge,
      expectedOrigin: this.config.origin,
      expectedRPID: this.config.rpId,
      requireUserVerification: true,
      credential: {
        id: response.id,
        publicKey: fromBase64(key.public_key),
        counter: key.counter,
      },
    }).catch(() => null);
    if (!verified?.verified) return reject(401, 'passkey_failed');
    const value = token(),
      digest = await hash(value),
      now = this.clock();
    const old = actor?.digest ?? sessionKey(request);
    const oldDigest = actor ? actor.digest : old && (await hash(old));
    const [updated, issued] = await this.db.batch([
      sql(
        this.db,
        `UPDATE r08_staff SET counter=? WHERE id=? AND counter=? AND active=1
        AND (? IS NULL OR EXISTS(SELECT 1 FROM r08_session WHERE digest=? AND expires>?))`,
        verified.authenticationInfo.newCounter,
        key.id,
        key.counter,
        actor?.digest ?? null,
        actor?.digest ?? null,
        now,
      ),
      sql(
        this.db,
        'INSERT INTO r08_session SELECT ?,?,?,? WHERE changes()=1',
        digest,
        key.id,
        now,
        now + sessionLife,
      ),
      audit(
        this.db,
        key.id,
        actor ? 'staff.reauthenticated' : 'staff.signed_in',
        key.id,
        '',
        now,
        true,
      ),
      ...(oldDigest
        ? [
            sql(
              this.db,
              'DELETE FROM r08_session WHERE digest=? AND changes()=1',
              oldDigest,
            ),
          ]
        : []),
    ]);
    if (updated?.meta.changes !== 1 || issued?.meta.changes !== 1)
      return reject(409, 'passkey_conflict');
    return json(
      { signedIn: true },
      200,
      sessionHeader(value, sessionLife / 1000),
    );
  }

  async endpoint(request: Request, action: string) {
    if (request.method !== 'POST') return reject(405, 'method_not_allowed');
    const input = await object(request);
    switch (action) {
      case 'enroll-start':
        return this.enrollStart(input);
      case 'enroll-finish':
        return this.enrollFinish(input);
      case 'login-start':
        return this.loginStart(request, false);
      case 'reauth-start':
        return this.loginStart(request, true);
      case 'login-finish':
        return this.loginFinish(request, input);
      case 'logout': {
        const actor = await this.actor(request),
          now = this.clock();
        await this.db.batch([
          sql(this.db, 'DELETE FROM r08_session WHERE digest=?', actor.digest),
          audit(this.db, actor.id, 'staff.signed_out', actor.id, '', now, true),
        ]);
        return json({ signedOut: true }, 200, sessionHeader('', 0));
      }
      default:
        return reject(404, 'not_found');
    }
  }

  async manage(request: Request, actor: Actor) {
    requireRole(actor, 'system');
    if (request.method === 'GET') {
      const { results } = await sql(
        this.db,
        'SELECT id,name,role,active FROM r08_staff ORDER BY id LIMIT 50',
      ).all();
      return json({ items: results });
    }
    requireRecent(actor, this.clock());
    const input = await object(request),
      now = this.clock();
    if (input.action === 'invite') {
      const role = input.role as Role;
      if (!roles.includes(role)) return reject(400, 'invalid_role');
      const name = text(input.name, 1, 60),
        code = token(),
        expires = now + 600_000;
      await this.db.batch([
        sql(this.db, 'DELETE FROM r08_invite WHERE expires<=?', now),
        sql(
          this.db,
          'INSERT INTO r08_invite VALUES (?,?,?,?,?)',
          await hash(code),
          name,
          role,
          expires,
          actor.id,
        ),
        audit(this.db, actor.id, 'staff.invited', role, name, now),
      ]);
      return json({ code, expires }, 201);
    }
    if (input.action !== 'revoke') return reject(400, 'invalid_action');
    const id = text(input.id, 36, 36),
      reason = text(input.reason, 3, 500);
    if (actor.id === id) return reject(409, 'cannot_revoke_current_actor');
    const [result] = await this.db.batch([
      sql(this.db, 'UPDATE r08_staff SET active=0 WHERE id=? AND active=1', id),
      audit(this.db, actor.id, 'staff.revoked', id, reason, now, true),
      sql(this.db, 'DELETE FROM r08_session WHERE actor=?', id),
      sql(this.db, 'DELETE FROM r08_invite WHERE issuer=?', id),
    ]);
    if (result?.meta.changes !== 1) return reject(404, 'staff_unavailable');
    return json({ revoked: true });
  }
}
