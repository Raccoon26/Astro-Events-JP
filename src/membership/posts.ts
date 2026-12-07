import {
  type CommunityEnv,
  db,
  hash,
  integer,
  json,
  normalizeSearch,
  object,
  reject,
  requestKey,
  text,
  validUuid,
} from './http';
import type { Member } from './identity';

const maxId = Number.MAX_SAFE_INTEGER;
const boards = ['question', 'observation', 'equipment', 'chat'];
const topics = ['board', 'gallery'];
export const postVisibility = `p.state='visible' AND m.status='active'
 AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.member=?1 AND b.target=p.member) OR (b.target=?1 AND b.member=p.member))`;
const from = 'posts p JOIN members m ON m.id=p.member';
const projection = `p.id,p.member,p.kind,p.board,p.title,p.body,p.shooting,p.revision,p.created,p.score,m.name AS author,
 EXISTS(SELECT 1 FROM likes l WHERE l.member=?1 AND l.post=p.id) AS liked,
 EXISTS(SELECT 1 FROM saved s WHERE s.member=?1 AND s.kind='post' AND s.target=CAST(p.id AS TEXT)) AS saved,
 (SELECT json_group_array(label) FROM tags t WHERE t.post=p.id) AS tags,
 (SELECT json_group_array(json_object('id',x.id,'width',x.width,'height',x.height)) FROM photos x WHERE x.post=p.id AND x.state='ready') AS photos`;
interface RawPost {
  id: number;
  member: string;
  kind: string;
  board: string;
  title: string;
  body: string;
  shooting: string;
  revision: number;
  created: number;
  score: number;
  author: string;
  liked: number;
  saved: number;
  tags: string;
  photos: string;
}
const post = (row: RawPost) => ({
  ...row,
  liked: row.liked === 1,
  saved: row.saved === 1,
  shooting: JSON.parse(row.shooting),
  tags: JSON.parse(row.tags),
  photos: JSON.parse(row.photos),
});

function dateOnly(raw: unknown) {
  const value = text(raw, 10, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return reject(400, 'invalid_date');
  const parse = new Date(value + 'T00:00:00Z');
  if (
    !Number.isFinite(parse.getTime()) ||
    parse.toISOString().slice(0, 10) !== value
  )
    return reject(400, 'invalid_date');
  return value;
}

function shootingInfo(input: unknown) {
  if (input === undefined) return {};
  if (!input || typeof input !== 'object' || Array.isArray(input))
    return reject(400, 'invalid_shooting');
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(input)) {
    if (
      ['object', 'catalog', 'telescope', 'camera', 'processing'].includes(key)
    ) {
      const val = text(value, 0, 140);
      if (val)
        out[key] =
          key === 'catalog' ? val.normalize('NFKC').toUpperCase() : val;
    } else if (['totalSeconds', 'exposureSeconds', 'frames'].includes(key)) {
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        value <= 0 ||
        value > 1_000_000 ||
        (key === 'frames' && !Number.isInteger(value))
      )
        return reject(400, 'invalid_shooting');
      out[key] = value;
    } else if (key === 'date') out[key] = dateOnly(value);
    else return reject(400, 'unsupported_shooting_field');
  }
  if (
    typeof out.catalog === 'string' &&
    !/^(?:M(?:ESSIER)?|NGC|IC)\s*\d{1,6}[A-Z]?$/i.test(out.catalog)
  )
    return reject(400, 'invalid_catalog');
  return out;
}

function fields(input: Record<string, unknown>, kind: string) {
  const title = text(input.title, 1, 100),
    body = text(input.body ?? '', kind === 'board' ? 1 : 0, 3000);
  const board = text(input.board ?? 'observation', 1, 20);
  if (!boards.includes(board)) return reject(400, 'invalid_board');
  const values = input.tags ?? [];
  if (!Array.isArray(values) || values.length > 8)
    return reject(400, 'invalid_tags');
  const tags = [
    ...new Map(
      values.map((value) => {
        const label = text(value, 1, 24);
        return [normalizeSearch(label), label];
      }),
    ).values(),
  ];
  const shooting = kind === 'gallery' ? shootingInfo(input.shooting) : {};
  const searchable = normalizeSearch(
    [title, body, ...tags, ...Object.values(shooting)].join(' '),
  );
  return { title, body, board, tags, shooting, searchable };
}

function photoList(value: unknown, kind: string): string[] {
  if (
    !Array.isArray(value) ||
    value.length > 4 ||
    value.some((id) => typeof id !== 'string' || !validUuid.test(id)) ||
    new Set(value).size !== value.length
  )
    return reject(400, 'invalid_photos');
  if (kind === 'gallery' && !value.length)
    return reject(422, 'gallery_photo_required');
  return value as string[];
}

export async function getPost(
  env: CommunityEnv,
  viewer: string | null,
  id: number,
) {
  const row = await db(
    env,
    `SELECT ${projection} FROM ${from} WHERE p.id=?2 AND ${postVisibility}`,
    viewer,
    id,
  ).first<RawPost>();
  if (!row) return reject(404, 'not_found');
  return row;
}

export async function listPosts(
  env: CommunityEnv,
  url: URL,
  viewer: string | null,
) {
  const kind = url.searchParams.get('kind') ?? 'board';
  const board = url.searchParams.get('board') ?? '';
  if (!topics.includes(kind) || (board && !boards.includes(board)))
    return reject(400, 'invalid_board');
  const owner = url.searchParams.get('member') ?? '';
  if (owner && !validUuid.test(owner)) return reject(400, 'invalid_member');
  const saved = url.searchParams.get('saved') === '1';
  if (saved && !viewer) return reject(401, 'sign_in');
  const q = normalizeSearch(text(url.searchParams.get('q') ?? '', 0, 100));
  const tag = normalizeSearch(text(url.searchParams.get('tag') ?? '', 0, 24));
  const order = url.searchParams.get('order') ?? 'recent';
  if (!['recent', 'popular'].includes(order))
    return reject(400, 'invalid_order');
  const limit = integer(url.searchParams.get('limit'), 12, 20);
  if (limit === 0) return reject(400, 'invalid_number');
  const pieces = (
    url.searchParams.get('cursor') ?? String(maxId) + '.' + String(maxId)
  ).split('.');
  if (pieces.length !== 2) return reject(400, 'invalid_cursor');
  const score = integer(pieces[0], maxId, maxId),
    before = integer(pieces[1], maxId, maxId);
  const byPopularity = order === 'popular';
  // Select the usual page at index speed. If visibility removes a candidate,
  // use the original bounded search window so sparse and blocked feeds advance.
  const candidates = byPopularity ? 'score DESC,id DESC' : 'id DESC';
  const seek = byPopularity ? '(score,id)<(?3,?4)' : 'id<?4';
  const qualifier = board ? 'AND board=?5' : "AND (?5='')";
  const author = owner ? 'AND member=?6' : "AND (?6='')";
  const readKeys = (windowSize: number) =>
    db(
      env,
      `SELECT id,score FROM posts WHERE kind=?2 AND state='visible' AND ${seek} ${qualifier} ${author}
      AND (?1 IS NULL OR ?1 IS NOT NULL) ORDER BY ${candidates} LIMIT ?7`,
      viewer,
      kind,
      score,
      before,
      board,
      owner,
      windowSize,
    ).all<{ id: number; score: number }>();
  const projectKeys = (keys: { id: number }[]) =>
    db(
      env,
      `SELECT ${projection} FROM ${from} WHERE ${postVisibility}
      AND p.id IN (SELECT k.value FROM json_each(?2) k
        WHERE (?4='' OR EXISTS(SELECT 1 FROM tags WHERE post=k.value AND normalized=?4))
        AND (?5=0 OR EXISTS(SELECT 1 FROM saved s WHERE s.member=?1 AND s.kind='post' AND s.target=CAST(k.value AS TEXT))))
      AND (?3='' OR instr(p.search,?3)>0)
      ORDER BY ${byPopularity ? 'p.score DESC,p.id DESC' : 'p.id DESC'} LIMIT ?6`,
      viewer,
      JSON.stringify(keys.map((item) => item.id)),
      q,
      tag,
      Number(saved),
      limit + 1,
    ).all<RawPost>();

  if (!q && !tag && !saved) {
    const { results: keys } = await readKeys(limit + 1);
    if (!keys.length) return json({ items: [], next: null });
    const { results: rows } = await projectKeys(keys);
    if (rows.length === keys.length) {
      const items = rows.slice(0, limit);
      const last = items.at(-1);
      return json({
        items: items.map(post),
        next: rows.length > limit && last ? last.score + '.' + last.id : null,
      });
    }
  }
  const windowSize = 120;
  const { results: keys } = await readKeys(windowSize);
  if (!keys.length) return json({ items: [], next: null });
  const { results } = await projectKeys(keys);
  const items = results.slice(0, limit);
  const last = results.length > limit ? items.at(-1) : keys.at(-1);
  const next =
    last && (keys.length === windowSize || results.length > limit)
      ? String(last.score) + '.' + String(last.id)
      : null;
  return json({ items: items.map(post), next });
}

export async function createPost(
  request: Request,
  env: CommunityEnv,
  current: Member,
) {
  const input = await object(request),
    key = requestKey(request);
  const kind = text(input.kind, 1, 10);
  if (!topics.includes(kind)) return reject(400, 'invalid_kind');
  const values = fields(input, kind);
  const imageIds = photoList(input.photos ?? [], kind);
  const photos = JSON.stringify(imageIds),
    digest = await hash(JSON.stringify({ kind, values, imageIds }));
  const args = [current.id, key, digest] as const;
  const imageType = kind === 'gallery' ? 'gallery' : 'post';
  const found = () =>
    db(
      env,
      'SELECT id,request_hash,state FROM posts WHERE member=? AND requested_key=?',
      current.id,
      key,
    ).first<{ id: number; request_hash: string; state: string }>();
  const before = await found();
  if (!before)
    await env.DB.batch([
      db(
        env,
        `INSERT OR IGNORE INTO posts(member,kind,board,title,body,search,shooting,requested_key,request_hash,created)
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE (SELECT status FROM members WHERE id=?)='active' AND
      (SELECT count(*) FROM photos WHERE id IN (SELECT value FROM json_each(?)) AND member=? AND purpose=? AND post IS NULL AND state='ready')=?`,
        current.id,
        kind,
        values.board,
        values.title,
        values.body,
        values.searchable,
        JSON.stringify(values.shooting),
        key,
        digest,
        Date.now(),
        current.id,
        photos,
        current.id,
        imageType,
        imageIds.length,
      ),
      db(
        env,
        `UPDATE photos SET post=(SELECT id FROM posts WHERE member=?1 AND requested_key=?2 AND request_hash=?3 AND state='visible')
      WHERE id IN (SELECT value FROM json_each(?4)) AND post IS NULL AND state='ready' AND member=?1
      AND EXISTS(SELECT 1 FROM posts WHERE member=?1 AND requested_key=?2 AND request_hash=?3 AND state='visible')`,
        ...args,
        photos,
      ),
      ...values.tags.map((label) =>
        db(
          env,
          `INSERT OR IGNORE INTO tags SELECT id,?,? FROM posts WHERE member=? AND requested_key=? AND request_hash=?`,
          label,
          normalizeSearch(label),
          ...args,
        ),
      ),
    ]);
  const after = before ?? (await found());
  if (!after) return reject(422, 'photo_not_ready');
  if (after.request_hash !== digest) return reject(409, 'idempotency_conflict');
  if (after.state !== 'visible') return reject(410, 'post_unavailable');
  return json({ id: after.id, reused: !!before }, 201);
}

function revision(request: Request, row: { revision: number }) {
  const value = request.headers.get('if-match');
  if (!value) return reject(428, 'revision_required');
  if (value !== '"' + row.revision + '"') return reject(412, 'stale_revision');
}

export async function detail(
  request: Request,
  env: CommunityEnv,
  viewer: Member | null,
  id: number,
) {
  const row = await getPost(env, viewer?.id ?? null, id);
  if (request.method === 'GET')
    return json(post(row), 200, { etag: '"' + row.revision + '"' });
  if (viewer?.id !== row.member) return reject(403, 'forbidden');
  if (!['DELETE', 'PATCH'].includes(request.method))
    return reject(405, 'method_not_allowed');
  revision(request, row);
  if (request.method === 'DELETE') {
    const [changed] = await env.DB.batch([
      db(
        env,
        "UPDATE posts SET state='deleted',revision=revision+1 WHERE id=? AND member=? AND state='visible' AND revision=?",
        id,
        viewer.id,
        row.revision,
      ),
      db(
        env,
        "UPDATE photos SET state='discard' WHERE post=? AND EXISTS(SELECT 1 FROM posts WHERE id=? AND state='deleted')",
        id,
        id,
      ),
    ]);
    if (!changed?.meta.changes) return reject(412, 'stale_revision');
    return json({ deleted: true });
  }
  const input = await object(request);
  const values = fields(input, row.kind);
  const oldPhotos = JSON.parse(row.photos) as { id: string }[];
  const ids = photoList(
    input.photos ?? oldPhotos.map((photo) => photo.id),
    row.kind,
  );
  const imageIds = JSON.stringify(ids);
  const imageType = row.kind === 'gallery' ? 'gallery' : 'post';
  // Keep tag updates in the same CAS. The random marker prevents a losing
  // concurrent update from touching the winning revision's tags.
  const marker = crypto.randomUUID();
  const args = [id, marker] as const;
  const [changed] = await env.DB.batch([
    db(
      env,
      `UPDATE posts SET title=?,body=?,board=?,shooting=?,search=?,revision=revision+1,change_marker=?
      WHERE id=? AND member=? AND state='visible' AND revision=? AND (SELECT status FROM members WHERE id=posts.member)='active'
      AND (SELECT count(*) FROM photos WHERE id IN (SELECT value FROM json_each(?)) AND member=? AND purpose=? AND (post IS NULL OR post=posts.id) AND state='ready')=?`,
      values.title,
      values.body,
      values.board,
      JSON.stringify(values.shooting),
      values.searchable,
      marker,
      id,
      viewer.id,
      row.revision,
      imageIds,
      viewer.id,
      imageType,
      ids.length,
    ),
    db(
      env,
      `UPDATE photos SET post=?1 WHERE post IS NULL AND id IN (SELECT value FROM json_each(?3))
      AND EXISTS(SELECT 1 FROM posts WHERE id=?1 AND change_marker=?2)`,
      ...args,
      imageIds,
    ),
    db(
      env,
      `UPDATE photos SET state='discard' WHERE post=?1 AND id NOT IN (SELECT value FROM json_each(?3))
      AND EXISTS(SELECT 1 FROM posts WHERE id=?1 AND change_marker=?2)`,
      ...args,
      imageIds,
    ),
    db(
      env,
      'DELETE FROM tags WHERE post=?1 AND EXISTS(SELECT 1 FROM posts WHERE id=?1 AND change_marker=?2)',
      ...args,
    ),
    ...values.tags.map((label) =>
      db(
        env,
        'INSERT INTO tags SELECT id,?3,?4 FROM posts WHERE id=?1 AND change_marker=?2',
        ...args,
        label,
        normalizeSearch(label),
      ),
    ),
  ]);
  if (!changed?.meta.changes) return reject(412, 'stale_revision');
  return json({ id, revision: row.revision + 1 });
}

export async function commentItems(
  env: CommunityEnv,
  viewer: string | null,
  postId: number,
  url: URL,
) {
  const after = integer(url.searchParams.get('after'), 0, maxId);
  const rows = await db(
    env,
    `SELECT c.id,c.body,c.member,m.name AS author,c.parent,c.created,c.revision
    FROM comments c JOIN members m ON c.member=m.id WHERE c.post=?2 AND c.id>?3 AND c.state='visible' AND m.status='active'
    AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.member=?1 AND b.target=m.id) OR (b.target=?1 AND b.member=m.id))
    AND (c.parent IS NULL OR EXISTS(SELECT 1 FROM comments a JOIN members t ON t.id=a.member WHERE a.id=c.parent AND a.state='visible' AND t.status='active'
      AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.member=?1 AND b.target=t.id) OR (b.target=?1 AND b.member=t.id))))
    ORDER BY c.id LIMIT 21`,
    viewer,
    postId,
    after,
  ).all<{ id: number }>();
  return json({
    items: rows.results.slice(0, 20),
    next: rows.results.length > 20 ? rows.results[19]?.id : null,
  });
}

export async function commentWrite(
  request: Request,
  env: CommunityEnv,
  who: Member,
  row: RawPost,
  commentId?: number,
) {
  if (commentId) {
    if (!['PATCH', 'DELETE'].includes(request.method))
      return reject(405, 'method_not_allowed');
    const current = await db(
      env,
      "SELECT revision FROM comments WHERE id=? AND post=? AND member=? AND state='visible'",
      commentId,
      row.id,
      who.id,
    ).first<{ revision: number }>();
    if (!current) return reject(404, 'not_found');
    revision(request, current);
    const body =
      request.method === 'PATCH'
        ? text((await object(request)).body, 1, 1400)
        : '';
    const changed = await db(
      env,
      "UPDATE comments SET body=?,state=?,revision=revision+1 WHERE id=? AND member=? AND revision=? AND state='visible' RETURNING revision",
      body,
      request.method === 'PATCH' ? 'visible' : 'deleted',
      commentId,
      who.id,
      current.revision,
    ).first();
    if (!changed) return reject(412, 'stale_revision');
    return json({ id: commentId, ...changed });
  }
  if (request.method !== 'POST') return reject(405, 'method_not_allowed');
  const input = await object(request),
    body = text(input.body, 1, 1400),
    key = requestKey(request);
  const parent = input.parent == null ? null : integer(input.parent, 0, maxId);
  if (
    parent !== null &&
    !(await db(
      env,
      `SELECT c.id FROM comments c JOIN members m ON m.id=c.member WHERE c.id=?2 AND c.post=?3 AND c.state='visible'
      AND c.parent IS NULL AND m.status='active' AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.member=?1 AND b.target=c.member) OR (b.target=?1 AND b.member=c.member))`,
      who.id,
      parent,
      row.id,
    ).first())
  )
    return reject(404, 'not_found');
  const [inserted] = await env.DB.batch([
    db(
      env,
      `INSERT OR IGNORE INTO comments(post,member,parent,body,request_key,created)
     SELECT p.id,?1,?3,?4,?5,?6 FROM ${from} WHERE p.id=?2 AND ${postVisibility} AND (SELECT status FROM members WHERE id=?1)='active'`,
      who.id,
      row.id,
      parent,
      body,
      key,
      Date.now(),
    ),
    db(
      env,
      `INSERT OR IGNORE INTO notifications(member,comment)
      SELECT ?,id FROM comments WHERE member=? AND request_key=? AND changes()=1 AND member<>?
      AND COALESCE((SELECT enabled FROM notification_settings WHERE member=?),1)=1`,
      row.member,
      who.id,
      key,
      row.member,
      row.member,
    ),
  ]);
  const saved = await db(
    env,
    'SELECT id,post,parent,body,state FROM comments WHERE member=? AND request_key=?',
    who.id,
    key,
  ).first<{
    id: number;
    post: number;
    parent: number | null;
    body: string;
    state: string;
  }>();
  if (
    !saved ||
    saved.post !== row.id ||
    saved.parent !== parent ||
    saved.body !== body ||
    saved.state !== 'visible'
  )
    return reject(409, 'idempotency_conflict');
  return json({ id: saved.id, reused: inserted?.meta.changes === 0 }, 201);
}

export async function postAction(
  request: Request,
  env: CommunityEnv,
  viewer: Member | null,
  id: number,
  action: string,
  url: URL,
  commentId?: number,
) {
  const row = await getPost(env, viewer?.id ?? null, id);
  if (action === 'comments') {
    return request.method === 'GET' && !commentId
      ? commentItems(env, viewer?.id ?? null, id, url)
      : commentWrite(
          request,
          env,
          viewer ?? reject(401, 'sign_in'),
          row,
          commentId,
        );
  }
  const who = viewer ?? reject(401, 'sign_in');
  const enabled = request.method === 'PUT';
  if (!enabled && request.method !== 'DELETE')
    return reject(405, 'method_not_allowed');
  if (action === 'like')
    await db(
      env,
      enabled
        ? 'INSERT OR IGNORE INTO likes VALUES (?,?)'
        : 'DELETE FROM likes WHERE post=? AND member=?',
      id,
      who.id,
    ).run();
  else if (action === 'save')
    await db(
      env,
      enabled
        ? "INSERT OR IGNORE INTO saved VALUES (?,'post',?)"
        : "DELETE FROM saved WHERE member=? AND kind='post' AND target=?",
      who.id,
      String(id),
    ).run();
  else return reject(404, 'not_found');
  return json({ enabled });
}
