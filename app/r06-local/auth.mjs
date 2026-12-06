import { createHash } from 'node:crypto';

export const project = 'demo-hoshizora-r06';
const issuer = 'https://securetoken.google.com/' + project;
const emulator = 'http://127.0.0.1:9099';
const emailPattern = /^[a-z0-9][a-z0-9._+-]{0,62}@example\.invalid$/;
const name = 'identitytoolkit.googleapis.com/v1/accounts:';
const refreshPath = 'securetoken.googleapis.com/v1/token';
const maxProofs = 512;
const operations = new Set([
  'signUp',
  'signInWithPassword',
  'sendOobCode',
  'update',
  'resetPassword',
]);

const response = (status, code) =>
  Response.json({ error: { message: code } }, { status });
const digest = (secret) => createHash('sha256').update(secret).digest('hex');
const upstream = (path, values, form = false) =>
  fetch(emulator + '/' + path + '?key=r06-emulator', {
    method: 'POST',
    body: form ? values : JSON.stringify(values),
    redirect: 'error',
    headers: {
      'content-type': form
        ? 'application/x-www-form-urlencoded'
        : 'application/json',
    },
    signal: AbortSignal.timeout(3000),
  });
function claims(raw) {
  if (typeof raw !== 'string' || raw.length > 8192) return null;
  try {
    const parts = raw.split('.');
    if (
      parts.length !== 3 ||
      parts[2] !== '' ||
      JSON.parse(Buffer.from(parts[0], 'base64url')).alg !== 'none'
    )
      return null;
    const value = JSON.parse(Buffer.from(parts[1], 'base64url'));
    const now = Math.floor(Date.now() / 1000);
    if (
      value.aud !== project ||
      value.iss !== issuer ||
      typeof value.sub !== 'string' ||
      !value.sub ||
      !emailPattern.test(value.email) ||
      !Number.isInteger(value.exp) ||
      value.exp <= now ||
      !Number.isInteger(value.auth_time) ||
      value.auth_time <= 0 ||
      value.auth_time > now
    )
      return null;
    return value;
  } catch {
    return null;
  }
}

export function localIdentity() {
  // Auth Emulator JWTs are unsigned. Accept only tokens observed in successful
  // password or refresh exchanges through this private proxy during this run.
  const accepted = new Map(),
    refreshes = new Map();
  function issued(map, token, value) {
    if (typeof token !== 'string' || !token || token.length > 8192) return;
    if (map.size >= maxProofs) map.delete(map.keys().next().value);
    map.set(digest(token), value);
  }
  function remember(data) {
    const id = data.idToken ?? data.id_token,
      refresh = data.refreshToken ?? data.refresh_token,
      value = claims(id);
    if (value) {
      issued(accepted, id, value);
      issued(refreshes, refresh, value.email);
    }
  }
  function forget(email) {
    for (const [key, value] of accepted)
      if (value.email === email) accepted.delete(key);
    for (const [key, value] of refreshes)
      if (value === email) refreshes.delete(key);
  }

  return async (request) => {
    try {
      const url = new URL(request.url);
      if (
        url.origin !== 'https://isolated-auth.invalid' ||
        request.method !== 'POST'
      )
        return response(404, 'NOT_FOUND');
      const reader = request.body?.getReader(),
        chunks = [];
      if (!reader) return response(400, 'INVALID_INPUT');
      let bytes = 0;
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.byteLength;
          if (bytes > 16_384) {
            await reader.cancel();
            return response(413, 'TOO_LARGE');
          }
          chunks.push(chunk.value);
        }
      } finally {
        reader.releaseLock();
      }
      const body = new TextDecoder('utf-8', { fatal: true }).decode(
        Buffer.concat(chunks),
      );
      if (url.pathname === '/remove') {
        const { idToken } = JSON.parse(body);
        const value = claims(idToken);
        if (!value || !accepted.has(digest(idToken)))
          return response(401, 'INVALID_ID_TOKEN');
        const removed = await upstream(name + 'delete', { idToken });
        if (removed.ok) forget(value.email);
        return removed.ok
          ? Response.json({ deleted: true })
          : response(503, 'DELETE_UNAVAILABLE');
      }
      if (url.pathname === '/verify') {
        const { idToken } = JSON.parse(body);
        const value = claims(idToken);
        if (!value || !accepted.has(digest(idToken)))
          return response(401, 'INVALID_ID_TOKEN');
        const source = await upstream(name + 'lookup', { idToken });
        if (!source.ok) return response(401, 'INVALID_ID_TOKEN');
        const account = (await source.json()).users?.[0];
        if (
          !account?.emailVerified ||
          account.disabled ||
          account.email !== value.email ||
          account.localId !== value.sub ||
          Number(account.validSince ?? 0) > value.auth_time
        )
          return response(403, 'VERIFIED_SYNTHETIC_EMAIL_REQUIRED');
        return Response.json({
          uid: value.sub,
          email: value.email,
          issuer,
          audience: project,
          verified: true,
          authenticatedAt: value.auth_time * 1000,
        });
      }
      const endpoint = url.pathname.slice('/auth/'.length);
      if (endpoint === refreshPath) {
        const form = new URLSearchParams(body);
        const old = form.get('refresh_token');
        if (
          form.get('grant_type') !== 'refresh_token' ||
          !old ||
          !refreshes.has(digest(old))
        )
          return response(401, 'INVALID_REFRESH_TOKEN');
        const result = await upstream(
          endpoint,
          new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: old,
          }),
          true,
        );
        const data = await result.json();
        if (result.ok) remember(data);
        return Response.json(data, { status: result.status });
      }
      const action = endpoint.startsWith(name)
        ? endpoint.slice(name.length)
        : '';
      if (!operations.has(action)) return response(404, 'NOT_FOUND');
      const raw = JSON.parse(body),
        input = {};
      if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return response(400, 'INVALID_INPUT');
      if (action === 'signUp' || action === 'signInWithPassword') {
        if (
          !emailPattern.test(raw.email) ||
          typeof raw.password !== 'string' ||
          raw.password.length < 8 ||
          raw.password.length > 128
        )
          return response(400, 'SYNTHETIC_CREDENTIALS_REQUIRED');
        Object.assign(input, {
          email: raw.email,
          password: raw.password,
          returnSecureToken: true,
        });
      } else if (action === 'sendOobCode') {
        if (
          raw.requestType === 'VERIFY_EMAIL' &&
          typeof raw.idToken === 'string' &&
          accepted.has(digest(raw.idToken))
        )
          Object.assign(input, {
            requestType: raw.requestType,
            idToken: raw.idToken,
          });
        else if (
          raw.requestType === 'PASSWORD_RESET' &&
          emailPattern.test(raw.email)
        )
          Object.assign(input, {
            requestType: raw.requestType,
            email: raw.email,
          });
        else return response(400, 'INVALID_INPUT');
      } else {
        if (
          typeof raw.oobCode !== 'string' ||
          !/^[A-Za-z0-9_.~-]{8,256}$/.test(raw.oobCode)
        )
          return response(400, 'INVALID_OOB_CODE');
        input.oobCode = raw.oobCode;
        if (action === 'resetPassword') {
          if (
            typeof raw.newPassword !== 'string' ||
            raw.newPassword.length < 8 ||
            raw.newPassword.length > 128
          )
            return response(400, 'WEAK_PASSWORD');
          input.newPassword = raw.newPassword;
        }
      }
      const result = await upstream(endpoint, input);
      const data = await result.json();
      if (action === 'sendOobCode') {
        if (input.requestType === 'PASSWORD_RESET' && result.status < 500)
          return Response.json({ accepted: true });
        return result.ok
          ? Response.json({ accepted: true })
          : response(result.status, 'PROVIDER_REJECTED');
      }
      if (result.ok && (action === 'signUp' || action === 'signInWithPassword'))
        remember(data);
      if (
        result.ok &&
        action === 'resetPassword' &&
        emailPattern.test(data.email)
      ) {
        forget(data.email);
        return Response.json(
          { accepted: true },
          { headers: { 'x-r06-reset-subject': data.email } },
        );
      }
      if (result.ok && action === 'update')
        return Response.json({ accepted: true });
      return Response.json(data, { status: result.status });
    } catch {
      return response(503, 'AUTH_EMULATOR_UNAVAILABLE');
    }
  };
}
