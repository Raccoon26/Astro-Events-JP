import {
  bytes,
  type CommunityEnv,
  db,
  hash,
  json,
  meter,
  reject,
  validUuid,
} from './http';
import { type Member } from './identity';
import { jpegDimensions, type PhotoPurpose } from './photo-format';

type UploadPurpose = Exclude<PhotoPurpose, 'thumbnail'>;
const purposes: readonly UploadPurpose[] = ['post', 'gallery', 'avatar'];
const maxRequest = 890_004;
const day = 86_400_000;

interface Budget {
  validUntil: number;
  accountBytes: number;
  reservedBytes: number;
  classA: number;
  writes: number;
  memberBytes: number;
}

function budget(env: CommunityEnv): Budget {
  const keys = [
    'validUntil',
    'accountBytes',
    'reservedBytes',
    'classA',
    'writes',
    'memberBytes',
  ] as const;
  let value: Budget;
  try {
    value = JSON.parse(env.BUDGET ?? 'null') as Budget;
  } catch {
    return reject(503, 'budget_unknown');
  }
  if (
    !value ||
    typeof value !== 'object' ||
    keys.some((key) => !Number.isSafeInteger(value[key]) || value[key] < 0) ||
    value.validUntil <= Date.now() ||
    value.validUntil > Date.now() + day ||
    value.accountBytes + value.reservedBytes >= 8_000_000_000 ||
    value.classA >= 800_000 ||
    value.writes >= 80_000 ||
    value.memberBytes === 0 ||
    value.memberBytes > 100_000_000
  )
    return reject(503, 'budget_unknown');
  return value;
}

export const communityWriteRows = 60;

export async function writeBudget(env: CommunityEnv) {
  const available = budget(env);
  // Keep the 33,280 R02–R04 written-row allocation and reserve 20% of the account limit.
  // Charge a conservative upper bound for each community write attempt.
  const cap = Math.min(
    500,
    Math.floor((80_000 - 33_280 - available.writes) / communityWriteRows),
  );
  if (cap < 1) return reject(503, 'budget_exhausted');
  await meter(env, 'community_daily', Math.floor(Date.now() / day), cap, 503);
}

function objects(id: string, avatar: boolean) {
  return avatar
    ? ['media/' + id + '/full']
    : ['media/' + id + '/full', 'media/' + id + '/thumb'];
}

async function inspectPhoto(
  env: CommunityEnv,
  data: ArrayBuffer,
  purpose: PhotoPurpose,
) {
  const shape = jpegDimensions(data, purpose);
  if (!shape) return null;
  const decoded = await env.IMAGE_DECODER.fetch(
    'https://jpeg-decoder.invalid/verify',
    {
      method: 'POST',
      body: data,
      headers: { 'content-type': 'image/jpeg' },
    },
  );
  if (decoded.status === 422) return null;
  if (!decoded.ok) return reject(503, 'photo_validation_unavailable');
  const result = (await decoded.json()) as { width?: number; height?: number };
  return result.width === shape.width && result.height === shape.height
    ? shape
    : null;
}

export async function upload(
  request: Request,
  env: CommunityEnv,
  current: Member,
  purpose: string,
) {
  if (
    !purposes.includes(purpose as UploadPurpose) ||
    request.headers.get('content-type') !== 'application/octet-stream'
  )
    return reject(415, 'photo_type');
  const room = budget(env);
  const payload = await bytes(request, maxRequest);
  if (payload.byteLength < 28) return reject(422, 'photo_quarantined');
  const length = new DataView(payload).getUint32(0);
  const avatar = purpose === 'avatar';
  if (
    length < 24 ||
    length > payload.byteLength - 4 ||
    avatar !== (length === payload.byteLength - 4)
  )
    return reject(422, 'photo_quarantined');
  const full = payload.slice(4, 4 + length),
    preview = payload.slice(4 + length);
  const shape = await inspectPhoto(env, full, purpose as UploadPurpose);
  const thumb = avatar ? null : await inspectPhoto(env, preview, 'thumbnail');
  if (
    !shape ||
    (!avatar &&
      (!thumb ||
        Math.abs(thumb.width * shape.height - thumb.height * shape.width) >
          Math.max(shape.width, shape.height)))
  )
    return reject(422, 'photo_quarantined');
  const digest = await hash(payload),
    id = crypto.randomUUID(),
    now = Date.now();
  const state = await db(
    env,
    'SELECT id,state FROM photos WHERE member=? AND purpose=? AND digest=?',
    current.id,
    purpose,
    digest,
  ).first<{ id: string; state: string }>();
  if (state?.state === 'ready') return json({ id: state.id, reused: true });
  if (state) return reject(409, 'upload_pending');
  // At most four R2 writes/deletes are reserved per upload attempt. Reconciliation
  // and account snapshots are required before a production budget can be supplied.
  const operations = Math.min(120, Math.floor((800_000 - room.classA) / 4));
  if (operations < 1) return reject(503, 'budget_exhausted');
  await meter(env, 'photos_daily', Math.floor(now / day), operations, 503);
  const combined = full.byteLength + preview.byteLength;
  const projectCap = Math.min(
    250_000_000,
    8_000_000_000 - room.accountBytes - room.reservedBytes,
  );
  const reserved = await db(
    env,
    "INSERT OR IGNORE INTO photos(id,member,purpose,digest,bytes,width,height,created,lease_until,state) SELECT ?,?,?,?,?,?,?,?,?,'quarantine' WHERE (SELECT status FROM members WHERE id=?)='active' AND COALESCE((SELECT bytes FROM storage_usage WHERE scope='all'),0)+?<=? AND COALESCE((SELECT bytes FROM storage_usage WHERE scope=?),0)+?<=? RETURNING id",
    id,
    current.id,
    purpose,
    digest,
    combined,
    shape.width,
    shape.height,
    now,
    now + 120_000,
    current.id,
    combined,
    projectCap,
    current.id,
    combined,
    room.memberBytes,
  ).first();
  if (!reserved) {
    const raced = await db(
      env,
      'SELECT id,state FROM photos WHERE member=? AND purpose=? AND digest=?',
      current.id,
      purpose,
      digest,
    ).first<{ id: string; state: string }>();
    if (raced?.state === 'ready') return json({ id: raced.id, reused: true });
    return reject(
      raced ? 409 : 503,
      raced ? 'upload_pending' : 'storage_limited',
    );
  }
  const keys = objects(id, avatar);
  try {
    const metadata = {
      httpMetadata: {
        contentType: 'image/jpeg',
        cacheControl: 'private, no-store',
      },
    };
    if (!(await env.MEDIA.put(keys[0]!, full, metadata)))
      return reject(503, 'storage_unavailable');
    if (!avatar && !(await env.MEDIA.put(keys[1]!, preview, metadata)))
      return reject(503, 'storage_unavailable');
    const ready = await db(
      env,
      "UPDATE photos SET state='ready' WHERE id=? AND state='quarantine' AND lease_until>? AND (SELECT status FROM members WHERE id=?)='active' RETURNING id",
      id,
      Date.now(),
      current.id,
    ).first();
    if (!ready) return reject(409, 'reservation_lost');
  } catch (error) {
    await db(
      env,
      "UPDATE photos SET state='discard' WHERE id=? AND state='quarantine'",
      id,
    ).run();
    throw error;
  }
  return json({ id, width: shape.width, height: shape.height }, 201);
}

// A quarantined object is never returned. Full images and thumbnails use
// the same visibility predicate, also checked after the R2 read.
export async function photo(
  env: CommunityEnv,
  viewer: string | null,
  id: string,
  variant: string,
) {
  if (!validUuid.test(id) || !['full', 'thumb'].includes(variant))
    return reject(404, 'not_found');
  const visible = () =>
    db(
      env,
      `SELECT x.id FROM photos x JOIN members a ON a.id=x.member
    LEFT JOIN posts p ON p.id=x.post
    WHERE x.id=?2 AND x.state='ready' AND a.status='active' AND
    ((x.purpose='avatar' AND a.avatar=x.id AND ?3='full') OR (p.state='visible' AND p.member=x.member))
    AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.member=?1 AND b.target=x.member) OR (b.target=?1 AND b.member=x.member))`,
      viewer,
      id,
      variant,
    ).first();
  if (!(await visible())) return reject(404, 'not_found');
  const file = await env.MEDIA.get('media/' + id + '/' + variant);
  if (!file || !(await visible())) {
    await file?.body.cancel();
    return reject(404, 'not_found');
  }
  return new Response(file.body, {
    headers: {
      'content-type': 'image/jpeg',
      'content-length': String(file.size),
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
    },
  });
}

export async function sweepPhotos(env: CommunityEnv, now = Date.now()) {
  // Ignore live uploads and keep every image attached to a member's content.
  await db(
    env,
    `UPDATE photos SET state='discard' WHERE id IN (SELECT x.id FROM photos x WHERE
    (x.state='quarantine' AND x.lease_until<?) OR
    (x.state='ready' AND x.post IS NULL AND x.created<? AND NOT EXISTS(SELECT 1 FROM members a WHERE a.avatar=x.id))
    ORDER BY x.created LIMIT 12)`,
    now,
    now - day,
  ).run();
  const rows = await db(
    env,
    "SELECT id,purpose FROM photos WHERE state='discard' ORDER BY id LIMIT 12",
  ).all<{ id: string; purpose: string }>();
  for (const row of rows.results) {
    await env.MEDIA.delete(objects(row.id, row.purpose === 'avatar'));
    await db(
      env,
      "DELETE FROM photos WHERE id=? AND state='discard'",
      row.id,
    ).run();
  }
  return rows.results.length;
}
