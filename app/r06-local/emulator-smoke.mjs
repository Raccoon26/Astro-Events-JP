import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { project } from './auth.mjs';
import { runtime } from './runtime.mjs';

const sandbox = await runtime();
const origin = await sandbox.emulator.ready;
const email = 'r06-' + randomBytes(9).toString('hex') + '@example.invalid';
const password = randomBytes(18).toString('hex'),
  resetPassword = randomBytes(18).toString('hex');
const authPrefix = '/auth/identitytoolkit.googleapis.com/v1/accounts:';
async function send(path, method = 'GET', body, access, headers = {}) {
  const response = await fetch(new URL(path, origin), {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(access ? { authorization: 'Bearer ' + access } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json() };
}
async function codeFor(type) {
  const listing = await fetch(
    'http://127.0.0.1:9099/emulator/v1/projects/' + project + '/oobCodes',
    { redirect: 'error', signal: AbortSignal.timeout(3000) },
  );
  assert.equal(listing.status, 200);
  const values = (await listing.json()).oobCodes;
  assert.ok(Array.isArray(values));
  const mail = values
    .filter((x) => x.email === email && x.requestType === type)
    .at(-1);
  assert.ok(mail, 'Expected the isolated emulator mailbox to contain ' + type);
  return mail.oobCode;
}
async function step(path, method, body, access, status) {
  const reply = await send(path, method, body, access);
  assert.equal(
    reply.status,
    status,
    reply.data?.error?.code ?? reply.data?.error?.message,
  );
  return reply.data;
}
try {
  const pending = await step(
    authPrefix + 'signUp',
    'POST',
    { email, password },
    null,
    200,
  );
  await step(
    '/v1/session/firebase',
    'POST',
    { idToken: pending.idToken },
    null,
    403,
  );
  await step(
    authPrefix + 'sendOobCode',
    'POST',
    { requestType: 'VERIFY_EMAIL', idToken: pending.idToken },
    null,
    200,
  );
  await step(
    authPrefix + 'update',
    'POST',
    { oobCode: await codeFor('VERIFY_EMAIL') },
    null,
    200,
  );
  const verified = await step(
    authPrefix + 'signInWithPassword',
    'POST',
    { email, password },
    null,
    200,
  );
  const [h, p] = verified.idToken.split('.');
  const fake = JSON.parse(Buffer.from(p, 'base64url'));
  fake.exp++;
  const forged =
    h + '.' + Buffer.from(JSON.stringify(fake)).toString('base64url') + '.';
  await step('/v1/session/firebase', 'POST', { idToken: forged }, null, 401);
  const session = await step(
    '/v1/session/firebase',
    'POST',
    { idToken: verified.idToken },
    null,
    201,
  );
  const current = await step('/v1/me', 'GET', null, session.access, 200);
  assert.equal(current.email, email);
  await step(
    '/v1/me/terms',
    'PUT',
    { version: current.version, terms: true, privacy: true },
    session.access,
    200,
  );
  await step(
    authPrefix + 'sendOobCode',
    'POST',
    { requestType: 'PASSWORD_RESET', email },
    null,
    200,
  );
  await step(
    authPrefix + 'resetPassword',
    'POST',
    { oobCode: await codeFor('PASSWORD_RESET'), newPassword: resetPassword },
    null,
    200,
  );
  await step('/v1/me', 'GET', null, session.access, 401);
  // The emulator's authentication time has one-second granularity.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const signedIn = await step(
    authPrefix + 'signInWithPassword',
    'POST',
    { email, password: resetPassword },
    null,
    200,
  );
  const after = await step(
    '/v1/session/firebase',
    'POST',
    { idToken: signedIn.idToken },
    null,
    201,
  );
  const removed = await step(
    '/v1/me',
    'DELETE',
    { idToken: signedIn.idToken },
    after.access,
    200,
  );
  assert.equal(removed.providerDeleted, true);
  await step('/v1/me', 'GET', null, after.access, 401);
  await step(
    '/v1/session/firebase',
    'POST',
    { idToken: signedIn.idToken },
    null,
    401,
  );
  console.log(
    'Auth Emulator and isolated workerd passed: signup, verified email, rejected forgery, consent, reset revocation, reauthentication, and deletion.',
  );
} finally {
  await sandbox.emulator.dispose();
}
