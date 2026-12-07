import { afterAll, beforeAll, expect, it } from 'vitest';
import { runtime } from '../app/r06-local/runtime.mjs';
import { listPosts } from '../src/membership/posts';

let fixture;
const request = (query = '') =>
  new URL('https://test.invalid/v1/posts?limit=3' + query);
const list = async (query, viewer = 'reader') =>
  (await listPosts({ DB: fixture.db }, request(query), viewer)).json();

beforeAll(async () => {
  fixture = await runtime();
  const { db } = fixture;
  await db.batch([
    ...['reader', 'blocked', 'visible'].map((member) =>
      db
        .prepare(
          'INSERT INTO members(id,provider_uid,email,name,name_search) VALUES (?,?,?,?,?)',
        )
        .bind(member, member, 'test@example.invalid', member, member),
    ),
    db.prepare("INSERT INTO blocks(member,target) VALUES ('blocked','reader')"),
    ...Array.from({ length: 124 }, (_, index) =>
      db
        .prepare(`INSERT INTO posts
      (member,kind,board,title,body,search,shooting,requested_key,request_hash,created,score)
      VALUES (?,'board','observation','合成記録','合成','合成','{}',?,'fixture',?,?)`)
        .bind(index < 4 ? 'visible' : 'blocked', 'post-' + index, index, index),
    ),
  ]);
}, 15_000);
afterAll(async () => fixture?.emulator.dispose());

it('preserves the bounded sparse-filter cursor even when every first-page candidate is blocked', async () => {
  const page = await list('');
  expect(page.items).toEqual([]);
  expect(page.next).toEqual('4.5');
  const next = await list('&cursor=' + page.next);
  expect(next.items.map((item) => Number(item.id))).toEqual([4, 3, 2]);
  expect(next.next).toEqual('1.2');
  await fixture.db
    .prepare("DELETE FROM blocks WHERE member='blocked' AND target='reader'")
    .run();
  const unblocked = await list('');
  expect(unblocked.items.map((item) => Number(item.id))).toEqual([
    124, 123, 122,
  ]);
});

it('keeps the popular tie-breaking and does not repeat the prior page', async () => {
  await fixture.db.prepare('UPDATE posts SET score=1').run();
  const first = await list('&order=popular');
  const next = await list('&order=popular&cursor=' + first.next);
  expect(first.items.map((item) => Number(item.id))).toEqual([124, 123, 122]);
  expect(next.items.map((item) => Number(item.id))).toEqual([121, 120, 119]);
});
