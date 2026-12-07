import { bytes, hash, json, reject } from '../membership/http';
import { jpegDimensions } from '../membership/photo-format';
import { type Actor, audit, sql } from './access';

export type CreativeOptions = {
  bucket: R2Bucket;
  decode: (request: Request) => Promise<Response>;
};

export async function creativeStatus(request: Request, db: D1Database) {
  const campaign = new URL(request.url).searchParams.get('campaign');
  if (!campaign || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(campaign))
    return reject(400, 'creative_campaign');
  const { results } = await sql(
    db,
    "SELECT id,width,height,bytes,created,'quarantine' AS state FROM r08_creative WHERE campaign=? ORDER BY created DESC,id LIMIT 12",
    campaign,
  ).all();
  return json({ items: results });
}

export async function quarantineCreative(
  request: Request,
  db: D1Database,
  actor: Actor,
  clock: () => number,
  options: CreativeOptions,
) {
  if (request.headers.get('content-type') !== 'image/jpeg')
    return reject(415, 'creative_media_type');
  const campaign = new URL(request.url).searchParams.get('campaign');
  if (!campaign || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(campaign))
    return reject(400, 'creative_campaign');
  if (
    !(await db
      .prepare("SELECT id FROM r08_campaign WHERE id=? AND state='draft'")
      .bind(campaign)
      .first())
  )
    return reject(409, 'creative_campaign_state');
  const body = await bytes(request, 90_000);
  const shape = jpegDimensions(body, 'thumbnail');
  if (!shape) return reject(422, 'creative_quarantine');
  const decoded = await options.decode(
    new Request('https://jpeg-decoder.invalid/verify', {
      method: 'POST',
      body,
    }),
  );
  if (!decoded.ok)
    return reject(decoded.status === 422 ? 422 : 503, 'creative_validation');
  const verified = (await decoded.json()) as { width: number; height: number };
  if (verified.width !== shape.width || verified.height !== shape.height)
    return reject(422, 'creative_quarantine');
  const digest = await hash(body);
  const id = crypto.randomUUID(),
    key = 'creative/' + id;
  if (
    !(await options.bucket.put(key, body, {
      httpMetadata: {
        contentType: 'image/jpeg',
        cacheControl: 'private, no-store',
      },
    }))
  )
    return reject(503, 'creative_storage');
  let previous: unknown;
  try {
    const now = clock();
    const [saved] = await db.batch([
      db
        .prepare(`INSERT OR IGNORE INTO r08_creative
      (id,campaign,digest,width,height,bytes,actor,created)
      SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM r08_campaign WHERE id=? AND state='draft')
      AND NOT EXISTS(SELECT 1 FROM r08_stop WHERE lane='ads' AND stopped=1)
      AND EXISTS(SELECT 1 FROM r08_session s JOIN r08_staff a ON a.id=s.actor
        WHERE s.digest=? AND a.id=? AND a.active=1 AND a.role IN ('promotion','system')
        AND s.expires>? AND s.authenticated BETWEEN ? AND ?)`)
        .bind(
          id,
          campaign,
          digest,
          shape.width,
          shape.height,
          body.byteLength,
          actor.id,
          now,
          campaign,
          actor.digest,
          actor.id,
          now,
          now - 300_000,
          now,
        ),
      audit(
        db,
        actor.id,
        'creative-quarantined',
        id,
        'staff upload',
        now,
        true,
      ),
    ]);
    if (saved?.meta.changes === 1)
      return json({ id, state: 'quarantine' }, 201);
    previous = await db
      .prepare(`SELECT c.id FROM r08_creative c JOIN r08_session s ON s.digest=?
        JOIN r08_staff a ON a.id=s.actor WHERE c.campaign=? AND c.digest=? AND s.expires>?
          AND a.active=1 AND a.id=? AND a.role IN ('promotion','system')
          AND NOT EXISTS(SELECT 1 FROM r08_stop WHERE lane='ads' AND stopped=1)`)
      .bind(actor.digest, campaign, digest, now, actor.id)
      .first('id');
    await options.bucket.delete(key);
  } catch {
    // Keep the object private if D1's outcome is uncertain. A detached
    // reconciliation will require the archived key and its matching metadata.
    return reject(503, 'creative_reconciliation_required');
  }
  if (previous) return json({ id: previous, state: 'quarantine' });
  return reject(409, 'creative_campaign_state');
}
