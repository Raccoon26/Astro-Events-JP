import { randomBytes } from 'node:crypto';
import jpeg from 'jpeg-js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  fixtureBudget,
  jpegVerifier,
  runtime,
} from '../app/r06-local/runtime.mjs';

const store = new Map();
const sessions = new Map();
const staff = randomBytes(32).toString('hex');
let instance,
  host,
  counter = 0;
const token = (owner, extra = {}) => {
  const id = randomBytes(24).toString('hex');
  store.set(id, {
    issuer: 'https://securetoken.google.com/demo-hoshizora-r06',
    audience: 'demo-hoshizora-r06',
    uid: owner,
    email: owner + '@example.invalid',
    verified: true,
    authenticatedAt: Date.now() - 10,
    ...extra,
  });
  return id;
};
const identity = async (request) => {
  if (new URL(request.url).pathname !== '/verify')
    return new Response(null, { status: 404 });
  const body = await request.json(),
    data = store.get(body.idToken);
  return data ? Response.json(data) : new Response(null, { status: 401 });
};

beforeAll(async () => {
  instance = await runtime({ identity, staffKey: staff });
  host = await instance.emulator.ready;
}, 30000);
afterAll(async () => {
  await instance?.emulator.dispose();
});

function request(
  path,
  { actor, method = 'GET', body, upload, headers = {}, base = host } = {},
) {
  return fetch(new URL(path, base), {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(actor ? { authorization: 'Bearer ' + actor } : {}),
      ...(upload ? { 'content-type': 'application/octet-stream' } : {}),
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : upload ? { body: upload } : {}),
  });
}
async function expectHttp(path, status, options) {
  const res = await request(path, options);
  const data = await res.json();
  expect(res.status, JSON.stringify(data)).toBe(status);
  expect(res.headers.get('cache-control')).toContain('no-store');
  return data;
}
async function account(label = 'member') {
  const provider = label + '-' + ++counter,
    idToken = token(provider);
  const session = await expectHttp('/v1/session/firebase', 201, {
    method: 'POST',
    body: { idToken },
  });
  const actor = session.access;
  sessions.set(actor, provider);
  await expectHttp('/v1/me/terms', 200, {
    method: 'PUT',
    actor,
    body: { version: 'r06-isolated-v1', terms: true, privacy: true },
  });
  return { id: session.id, actor };
}
const key = () => randomBytes(18).toString('hex');
const postInput = (options = {}) => ({
  kind: 'board',
  board: 'observation',
  title: '星空の報告',
  body: '合成観察メモ',
  tags: ['星雲', 'Ｍ３１'],
  ...options,
});
async function publish(actor, body = postInput()) {
  return (
    await expectHttp('/v1/posts', 201, {
      actor,
      method: 'POST',
      headers: { 'idempotency-key': key() },
      body,
    })
  ).id;
}
const comments = (id) => '/v1/posts/' + id + '/comments';
function fixture(variant = 1, width = 64, height = 32) {
  const rgba = Buffer.alloc(width * height * 4);
  for (let index = 0; index < width * height; index++) {
    const p = index * 4,
      level = index % (23 + variant) === 0 ? 230 : 10;
    rgba[p] = level;
    rgba[p + 1] = level;
    rgba[p + 2] = level + 5;
    rgba[p + 3] = 255;
  }
  return jpeg.encode({ data: rgba, width, height }, 85).data;
}
function pixels(a, b) {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(a.byteLength);
  return Buffer.concat([size, a, b ?? Buffer.alloc(0)]);
}
async function upload(actor, variant = 1, purpose = 'gallery') {
  return expectHttp('/v1/uploads/' + purpose, 201, {
    method: 'POST',
    actor,
    upload: pixels(fixture(variant), fixture(variant, 16, 8)),
  });
}
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

it('closes every membership and image path to a guest and rejects browser credentials', async () => {
  const result = await expectHttp('/v1/ready', 200);
  expect(result.scope).toBe('isolated-community');
  for (const path of [
    '/v1/posts',
    '/v1/posts/1',
    '/v1/members?q=foo',
    '/v1/photos/11111111-1111-1111-1111-111111111111/full',
    '/v1/inbox',
  ])
    await expectHttp(path, 401);
  await expectHttp('/v1/ready', 403, {
    headers: { origin: 'http://localhost:8888' },
  });
  await expectHttp('/v1/ready', 403, { headers: { cookie: 'injected=1' } });
});

it('requires attested issuer and audience, confirmed email, separate consent and current sessions', async () => {
  await expectHttp('/v1/session/firebase', 401, {
    method: 'POST',
    body: { idToken: 'forged-local-token-123456' },
  });
  for (const extra of [
    { issuer: 'https://wrong.invalid' },
    { audience: 'soramaru' },
    { verified: false },
    { email: 'real@example.com' },
  ]) {
    await expectHttp('/v1/session/firebase', 401, {
      method: 'POST',
      body: { idToken: token('invalid-' + counter++, extra) },
    });
  }
  const session = await expectHttp('/v1/session/firebase', 201, {
    method: 'POST',
    body: { idToken: token('consent') },
  });
  await expectHttp('/v1/posts', 403, { actor: session.access });
  await expectHttp('/v1/me/terms', 409, {
    actor: session.access,
    method: 'PUT',
    body: { version: 'r06-isolated-v1', terms: true, privacy: false },
  });
  const next = await expectHttp('/v1/session/refresh', 200, {
    actor: session.access,
    method: 'POST',
  });
  expect(next.sessionId).toBe(session.sessionId);
  expect(next.access).not.toBe(session.access);
  await expectHttp('/v1/me', 401, { actor: session.access });
  await instance.db
    .prepare('UPDATE sessions SET expires=0 WHERE id=?')
    .bind(next.sessionId)
    .run();
  await expectHttp('/v1/me', 401, { actor: next.access });
});

it('keeps profile email private and keeps a member out of a separate staff authentication area', async () => {
  const a = await account(),
    b = await account();
  await expectHttp('/v1/me', 200, {
    actor: a.actor,
    method: 'PATCH',
    body: { name: '星 の 写真', bio: '<script>文字のまま</script>' },
  });
  const profile = await expectHttp('/v1/members/' + a.id, 200, {
    actor: b.actor,
  });
  expect(profile).toMatchObject({
    name: '星 の 写真',
    bio: '<script>文字のまま</script>',
  });
  expect(profile).not.toHaveProperty('email');
  await expectHttp('/staff/reports', 404, { actor: a.actor });
  await expectHttp('/staff/reports', 200, { actor: staff });
});

it('creates text-only board posts once and rejects missing preconditions and competing revision changes', async () => {
  const a = await account(),
    b = await account(),
    idempotency = key(),
    body = postInput();
  const opts = {
    actor: a.actor,
    method: 'POST',
    headers: { 'idempotency-key': idempotency },
    body,
  };
  const contenders = await Promise.all([
    expectHttp('/v1/posts', 201, opts),
    expectHttp('/v1/posts', 201, opts),
  ]);
  expect(contenders[0].id).toBe(contenders[1].id);
  const path = '/v1/posts/' + contenders[0].id;
  await expectHttp('/v1/posts', 409, {
    ...opts,
    body: postInput({ title: 'different' }),
  });
  await expectHttp(path, 403, {
    actor: b.actor,
    method: 'PATCH',
    body,
    headers: { 'if-match': '"1"' },
  });
  await expectHttp(path, 428, { actor: a.actor, method: 'PATCH', body });
  const race = await Promise.all(
    ['版1', '版2'].map((title) =>
      request(path, {
        actor: a.actor,
        method: 'PATCH',
        body: postInput({ title, tags: [title] }),
        headers: { 'if-match': '"1"' },
      }),
    ),
  );
  expect(race.map((x) => x.status).sort()).toEqual([200, 412]);
  const actual = await expectHttp(path, 200, { actor: a.actor });
  expect(actual.revision).toBe(2);
  expect(actual.tags).toEqual([actual.title]);
  await expectHttp(path, 200, {
    actor: a.actor,
    method: 'DELETE',
    headers: { 'if-match': '"2"' },
  });
  await expectHttp(path, 404, { actor: b.actor });
});

it('normalizes Japanese, checks tag filters and preserves keyset identity', async () => {
  const a = await account();
  const first = await publish(a.actor, postInput({ title: '対象 Ｍ３１' }));
  const second = await publish(a.actor, postInput({ title: '対象 M31' }));
  const path =
    '/v1/posts?kind=board&board=observation&limit=1&tag=m31&q=' +
    encodeURIComponent('対象 m31');
  const one = await expectHttp(path, 200, { actor: a.actor });
  expect(one.items.map((x) => x.id)).toEqual([second]);
  const two = await expectHttp(path + '&cursor=' + one.next, 200, {
    actor: a.actor,
  });
  expect(two.items.map((x) => x.id)).toEqual([first]);
  const injected = await expectHttp(
    '/v1/posts?q=' + encodeURIComponent("' OR 1=1--"),
    200,
    { actor: a.actor },
  );
  expect(injected.items).toEqual([]);
});

it('links comments, one-level replies, likes, saves and idempotent app inbox entries', async () => {
  const a = await account(),
    b = await account(),
    id = await publish(a.actor),
    k = key();
  const opts = {
    actor: b.actor,
    method: 'POST',
    headers: { 'idempotency-key': k },
    body: { body: 'はじめまして' },
  };
  const one = await expectHttp(comments(id), 201, opts);
  const replay = await expectHttp(comments(id), 201, opts);
  expect(replay.id).toBe(one.id);
  const second = await expectHttp(comments(id), 201, {
    actor: a.actor,
    method: 'POST',
    headers: { 'idempotency-key': key() },
    body: { body: 'ようこそ', parent: one.id },
  });
  await expectHttp(comments(id), 404, {
    ...opts,
    headers: { 'idempotency-key': key() },
    body: { body: '深い返信', parent: second.id },
  });
  await expectHttp(comments(id) + '/' + one.id, 404, {
    actor: a.actor,
    method: 'DELETE',
    headers: { 'if-match': '"1"' },
  });
  await expectHttp('/v1/posts/' + id + '/like', 200, {
    actor: b.actor,
    method: 'PUT',
  });
  await expectHttp('/v1/posts/' + id + '/like', 200, {
    actor: b.actor,
    method: 'PUT',
  });
  await expectHttp('/v1/posts/' + id + '/save', 200, {
    actor: b.actor,
    method: 'PUT',
  });
  const current = await expectHttp('/v1/posts/' + id, 200, { actor: b.actor });
  expect(current).toMatchObject({ liked: true, saved: true, score: 1 });
  const inbox = await expectHttp('/v1/inbox', 200, { actor: a.actor });
  expect(inbox.items).toHaveLength(1);
  await expectHttp('/v1/inbox/seen', 200, {
    actor: a.actor,
    method: 'PUT',
    body: { id: inbox.items[0].id },
  });
  await expectHttp('/v1/inbox/settings', 200, {
    actor: a.actor,
    method: 'PUT',
    body: { enabled: false },
  });
  const own = await expectHttp('/v1/inbox', 200, { actor: b.actor });
  expect(own.items).toEqual([]);
});

it('tracks follows, isolated saved public references, and two-way block access controls', async () => {
  const a = await account(),
    b = await account(),
    id = await publish(a.actor, postInput({ title: 'ブロック確認' }));
  await expectHttp('/v1/members/' + a.id + '/follow', 200, {
    actor: b.actor,
    method: 'PUT',
  });
  expect(
    (
      await expectHttp('/v1/members/' + a.id + '/followers', 200, {
        actor: a.actor,
      })
    ).items.map((x) => x.id),
  ).toContain(b.id);
  await expectHttp('/v1/members/' + a.id + '/block', 200, {
    actor: b.actor,
    method: 'PUT',
  });
  await expectHttp('/v1/members/' + a.id, 404, { actor: b.actor });
  await expectHttp('/v1/members/' + b.id, 404, { actor: a.actor });
  await expectHttp('/v1/posts/' + id, 404, { actor: b.actor });
  expect(
    (
      await expectHttp(
        '/v1/posts?q=' + encodeURIComponent('ブロック確認'),
        200,
        { actor: b.actor },
      )
    ).items,
  ).toEqual([]);
  expect(
    (
      await expectHttp('/v1/members/' + b.id + '/blocks', 200, {
        actor: b.actor,
      })
    ).items.map((x) => x.id),
  ).toEqual([a.id]);
  await expectHttp('/v1/members/' + a.id + '/block', 200, {
    actor: b.actor,
    method: 'DELETE',
  });
  await expectHttp('/v1/posts/' + id, 200, { actor: b.actor });
  await expectHttp('/v1/saves/event/sample-event', 200, {
    actor: b.actor,
    method: 'PUT',
  });
  expect(
    (await expectHttp('/v1/saves?kind=event', 200, { actor: a.actor })).items,
  ).toEqual([]);
  expect(
    (await expectHttp('/v1/saves?kind=event', 200, { actor: b.actor })).items,
  ).toEqual([{ kind: 'event', target: 'sample-event' }]);
});

it('performs real bounded JPEG decoding, rejects malformed data and requires a ready image for galleries', async () => {
  const a = await account();
  await expectHttp('/v1/posts', 422, {
    actor: a.actor,
    method: 'POST',
    headers: { 'idempotency-key': key() },
    body: postInput({ kind: 'gallery' }),
  });
  for (const bytes of [
    pixels(Buffer.concat([png, Buffer.alloc(100)]), fixture()),
    pixels(fixture().subarray(0, 200), fixture()),
    pixels(fixture(2, 1200, 10), fixture(2, 10, 90)),
    pixels(Buffer.alloc(890004), fixture()),
  ]) {
    const r = await request('/v1/uploads/gallery', {
      actor: a.actor,
      method: 'POST',
      upload: bytes,
    });
    expect([413, 422]).toContain(r.status);
  }
  const photo = await upload(a.actor, 3);
  expect(photo).toMatchObject({ width: 64, height: 32 });
  await expectHttp('/v1/photos/' + photo.id + '/full', 404, { actor: a.actor });
  const r = await expectHttp('/v1/uploads/gallery', 200, {
    actor: a.actor,
    method: 'POST',
    upload: pixels(fixture(3), fixture(3, 16, 8)),
  });
  expect(r.id).toBe(photo.id);
  const id = await publish(
    a.actor,
    postInput({
      kind: 'gallery',
      photos: [photo.id],
      shooting: { object: 'アンドロメダ', catalog: 'M 31' },
    }),
  );
  const current = await expectHttp('/v1/posts/' + id, 200, { actor: a.actor });
  expect(current.photos).toEqual([{ id: photo.id, width: 64, height: 32 }]);
  const file = await request('/v1/photos/' + photo.id + '/thumb', {
    actor: a.actor,
  });
  expect(file.status).toBe(200);
  expect(file.headers.get('content-type')).toBe('image/jpeg');
  expect(Buffer.from(await file.arrayBuffer()).equals(fixture(3, 16, 8))).toBe(
    true,
  );
}, 25000);

it('prevents cross-account attachment, direct photo access after blocking, and leaks from moderated galleries', async () => {
  const a = await account(),
    b = await account();
  const media = await upload(a.actor, 7);
  const input = postInput({
    kind: 'gallery',
    photos: [media.id],
    title: '星の作品',
  });
  await expectHttp('/v1/posts', 422, {
    actor: b.actor,
    method: 'POST',
    headers: { 'idempotency-key': key() },
    body: input,
  });
  const id = await publish(a.actor, input);
  await expectHttp('/v1/photos/' + media.id + '/full', 401);
  await expectHttp('/v1/reports', 201, {
    actor: b.actor,
    method: 'POST',
    body: { kind: 'gallery', target: String(id), reason: 'copyright' },
  });
  await expectHttp('/v1/reports', 201, {
    actor: b.actor,
    method: 'POST',
    body: { kind: 'gallery', target: String(id), reason: 'copyright' },
  });
  const reports = await expectHttp('/staff/reports', 200, { actor: staff });
  const relevant = reports.items.filter(
    (x) => x.kind === 'gallery' && Number(x.target) === id,
  );
  expect(relevant).toHaveLength(1);
  const mod = '/staff/reports/' + relevant[0].id;
  await expectHttp(mod, 200, {
    actor: staff,
    method: 'PUT',
    body: { action: 'hide' },
  });
  await expectHttp('/v1/photos/' + media.id + '/full', 404, { actor: b.actor });
  await expectHttp('/v1/posts/' + id, 404, { actor: b.actor });
  await expectHttp(mod, 200, {
    actor: staff,
    method: 'PUT',
    body: { action: 'restore' },
  });
  const before = await request('/v1/photos/' + media.id + '/full', {
    actor: b.actor,
  });
  expect(before.status).toBe(200);
  await before.arrayBuffer();
  await expectHttp('/v1/members/' + a.id + '/block', 200, {
    actor: b.actor,
    method: 'PUT',
  });
  await expectHttp('/v1/photos/' + media.id + '/thumb', 404, {
    actor: b.actor,
  });
}, 25000);

it('replaces gallery media atomically and forbids a photo-less update', async () => {
  const a = await account(),
    x = await upload(a.actor, 20),
    y = await upload(a.actor, 21);
  const body = postInput({ kind: 'gallery', photos: [x.id] });
  const id = await publish(a.actor, body),
    path = '/v1/posts/' + id;
  const opts = {
    actor: a.actor,
    method: 'PATCH',
    headers: { 'if-match': '"1"' },
  };
  await expectHttp(path, 422, { ...opts, body: { ...body, photos: [] } });
  await expectHttp(path, 200, { ...opts, body: { ...body, photos: [y.id] } });
  expect(
    (await expectHttp(path, 200, { actor: a.actor })).photos.map((p) => p.id),
  ).toEqual([y.id]);
  await expectHttp('/v1/photos/' + x.id + '/full', 404, { actor: a.actor });
}, 25000);

it('revokes a deleted owner, prevents restored gallery disclosure and cleans bounded private R2 objects', async () => {
  const a = await account(),
    b = await account();
  const image = await upload(a.actor, 14),
    id = await publish(
      a.actor,
      postInput({ kind: 'gallery', photos: [image.id] }),
    );
  const access = token(sessions.get(a.actor));
  await expectHttp('/v1/me', 403, {
    method: 'DELETE',
    actor: a.actor,
    body: { idToken: token(sessions.get(b.actor)) },
  });
  await expectHttp('/v1/me', 200, {
    method: 'DELETE',
    actor: a.actor,
    body: { idToken: access },
  });
  await expectHttp('/v1/me', 401, { actor: a.actor });
  await expectHttp('/v1/session/firebase', 401, {
    method: 'POST',
    body: { idToken: access },
  });
  await expectHttp('/v1/posts/' + id, 404, { actor: b.actor });
  await expectHttp('/v1/photos/' + image.id + '/full', 404, { actor: b.actor });
  // The D1 sweeper is triggered in the same isolated workerd runtime.
  const worker = await instance.emulator.getWorker();
  await worker.scheduled();
  expect(await instance.bucket.head('media/' + image.id + '/full')).toBeNull();
  expect(
    (await instance.db.prepare('PRAGMA foreign_key_check').all()).results,
  ).toEqual([]);
}, 25000);

it('fails closed for unconfirmed free budget and rejects byte reservations that would cross the member cap', async () => {
  const memberBytes = Math.max(
    ...[2, 4].map((n) => fixture(n).length + fixture(n, 16, 8).length),
  );
  const tiny = await runtime({
    identity,
    decoder: (r) => jpegVerifier()(r),
    budget: { ...fixtureBudget(), memberBytes },
  });
  const limited = await runtime({ identity, budget: null });
  try {
    async function enroll(base) {
      const access = (
        await expectHttp('/v1/session/firebase', 201, {
          base,
          method: 'POST',
          body: { idToken: token('limited-' + counter++) },
        })
      ).access;
      await expectHttp('/v1/me/terms', 200, {
        base,
        method: 'PUT',
        actor: access,
        body: { version: 'r06-isolated-v1', terms: true, privacy: true },
      });
      return access;
    }
    const small = await tiny.emulator.ready,
      who = await enroll(small);
    const options = { actor: who, base: small, method: 'POST' };
    const results = await Promise.all([
      request('/v1/uploads/gallery', {
        ...options,
        upload: pixels(fixture(2), fixture(2, 16, 8)),
      }),
      request('/v1/uploads/gallery', {
        ...options,
        upload: pixels(fixture(4), fixture(4, 16, 8)),
      }),
    ]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    const rejected = results.find((r) => r.status !== 201);
    expect(rejected.status).toBe(503);
    expect((await rejected.json()).error.code).toBe('storage_limited');
    const totals = await tiny.db
      .prepare("SELECT bytes FROM storage_usage WHERE scope='all'")
      .first();
    expect(totals.bytes).toBeLessThanOrEqual(memberBytes);
    const base = await limited.emulator.ready,
      actor = await enroll(base);
    await expectHttp('/v1/uploads/gallery', 503, {
      base,
      actor,
      method: 'POST',
      upload: pixels(fixture(), fixture(2, 16, 8)),
    });
    await expectHttp('/v1/posts', 200, { base, actor });
  } finally {
    await Promise.all([tiny.emulator.dispose(), limited.emulator.dispose()]);
  }
}, 35000);
