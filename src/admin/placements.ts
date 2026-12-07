import type { AstronomyCatalog } from '../astronomy/catalog/store';
import { contentKinds } from '../astronomy/contracts';
import { hash, json, object, reject, text } from '../membership/http';
import { type Actor, audit, requireRecent, sql } from './access';

const regions = [
  'hokkaido',
  'tohoku',
  'kanto',
  'chubu',
  'kinki',
  'chugoku',
  'shikoku',
  'kyushu-okinawa',
];
const noticeKinds = [
  'important',
  'maintenance',
  'incident',
  'feature',
  'terms',
  'event',
];
const states = ['draft', 'scheduled', 'paused', 'ended'];
const week = 7 * 86_400_000;
const hex = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9-]{36}$/;
const maxDailyReceipts = 1200;

type Placement = {
  id: string;
  kind: string;
  title: string;
  body: string;
  ends: number;
  revision: number;
};
type Ad = Placement & {
  slot: 'top' | 'bottom';
  image: string | null;
  destination: string | null;
};
type Receipt = {
  id: string;
  revision: number;
  expires: number;
  nonce: string;
  content: string | null;
};

function number(value: unknown, minimum: number, maximum: number) {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  )
    return reject(400, 'invalid_number');
  return value;
}

function destination(value: unknown) {
  if (value == null || value === '') return null;
  try {
    const url = new URL(text(value, 8, 500));
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      url.port === ''
    )
      return url.href;
  } catch {
    // Invalid and unsupported link formats return the same validation error.
  }
  return reject(400, 'invalid_destination');
}

function scope(input: unknown) {
  if (input == null) return [];
  if (!Array.isArray(input) || input.length > 20)
    return reject(400, 'invalid_scope');
  return input
    .map((entry: unknown) => {
      const parts = text(entry, 3, 40).split(':');
      const [dimension, value] = parts;
      if (
        parts.length === 2 &&
        value &&
        ((dimension === 'category' &&
          [...contentKinds, 'event', 'vtuber', 'home'].includes(value)) ||
          (dimension === 'prefecture' &&
            /^(0[1-9]|[1-3]\d|4[0-7])$/.test(value)) ||
          (dimension === 'region' && regions.includes(value)))
      )
        return { dimension, value };
      return reject(400, 'invalid_scope');
    })
    .filter(
      (entry, index, all) =>
        all.findIndex(
          (other) =>
            other.dimension === entry.dimension && other.value === entry.value,
        ) === index,
    );
}

export class Placements {
  readonly pending = new Map<
    string,
    Receipt & { digest: string; kind: 'impression' | 'click' }
  >();
  private flushing = false;
  private minute = -1;
  private accepted = 0;

  constructor(
    readonly db: D1Database,
    readonly clock: () => number,
    readonly catalog: Pick<AstronomyCatalog, 'detail'>,
    readonly signingKey: CryptoKey,
    readonly adsAvailable: () => Promise<boolean>,
  ) {}

  private async sign(value: string) {
    const bytes = await crypto.subtle.sign(
      'HMAC',
      this.signingKey,
      new TextEncoder().encode(value),
    );
    return Array.from(new Uint8Array(bytes), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
  }

  private async adAllowed(content: string | null) {
    if (!(await this.adsAvailable())) return false;
    if (!content) return true;
    const allowed = await this.catalog.detail(content, 'ad-app');
    if (!allowed) return false;
    const ordinary = await this.catalog.detail(content, 'app');
    if (!ordinary || ordinary.revision !== allowed.revision) return false;
    const eligible = (id: string) =>
      allowed.media.some(
        (asset) =>
          asset.id === id &&
          asset.metadata !== null &&
          asset.presentation.type === 'image',
      );
    if (
      ordinary.kind === 'official-photo' &&
      !ordinary.media.some((asset) => eligible(asset.id))
    )
      return false;
    return ordinary.media.every(
      (asset) => asset.presentation.type !== 'image' || eligible(asset.id),
    );
  }

  async read(url: URL) {
    const now = this.clock();
    const { results: notices } = await sql(
      this.db,
      `SELECT id,kind,title,body,ends,revision FROM r08_announcement
      WHERE state='scheduled' AND starts<=? AND ends>? ORDER BY pinned DESC,priority DESC,starts DESC,id LIMIT 1`,
      now,
      now,
    ).all<Placement>();
    const content = url.searchParams.get('content');
    const surface = url.searchParams.get('surface') ?? 'unknown';
    const adContext =
      surface === 'home' ||
      surface === 'events' ||
      (surface === 'detail' && !!content);
    const choices =
      adContext && (await this.adAllowed(content))
        ? await this.choose(url, now)
        : [];
    const eligibleUntil = now + 60_000;
    return json({
      fixture: true,
      asOf: now,
      eligibleUntil,
      notice: notices[0] ?? null,
      ads: await Promise.all(
        choices.map(async (choice) => {
          const expires = Math.min(choice.ends, eligibleUntil);
          const nonce = crypto.randomUUID();
          const value = JSON.stringify({
            id: choice.id,
            revision: choice.revision,
            expires,
            nonce,
            content,
          });
          return {
            ...choice,
            label: choice.kind === 'house' ? '自社アプリのお知らせ' : '広告',
            receipt: btoa(value) + '.' + (await this.sign(value)),
          };
        }),
      ),
    });
  }

  private async choose(url: URL, now: number) {
    const category = url.searchParams.get('category');
    const prefecture = url.searchParams.get('prefecture');
    const region = url.searchParams.get('region');
    const { results } = await sql(
      this.db,
      `SELECT id,kind,title,body,ends,revision,slot,image,destination
      FROM r08_campaign c WHERE slot=? AND state='scheduled' AND starts<=? AND ends>?
      AND NOT EXISTS (SELECT 1 FROM r08_campaign_scope s WHERE s.campaign=c.id
        GROUP BY dimension HAVING SUM(s.value=COALESCE(CASE s.dimension
          WHEN 'category' THEN ? WHEN 'prefecture' THEN ? ELSE ? END,''))=0)
      ORDER BY kind='house' ASC,pinned DESC,priority DESC,starts DESC,id LIMIT 1`,
      'top',
      now,
      now,
      category,
      prefecture,
      region,
    ).all<Ad>();
    const bottom = await sql(
      this.db,
      `SELECT id,kind,title,body,ends,revision,slot,image,destination
      FROM r08_campaign c WHERE slot='bottom' AND state='scheduled' AND starts<=? AND ends>?
      AND NOT EXISTS (SELECT 1 FROM r08_campaign_scope s WHERE s.campaign=c.id
        GROUP BY dimension HAVING SUM(s.value=COALESCE(CASE s.dimension
          WHEN 'category' THEN ? WHEN 'prefecture' THEN ? ELSE ? END,''))=0)
      ORDER BY pinned DESC,priority DESC,starts DESC,id LIMIT 1`,
      now,
      now,
      category,
      prefecture,
      region,
    ).first<Ad>();
    return bottom ? [...results, bottom] : results;
  }

  async track(request: Request) {
    const input = await object(request),
      now = this.clock();
    const kind = input.kind;
    if (kind !== 'impression' && kind !== 'click')
      return reject(400, 'invalid_event');
    const [encoded, signature, extra] = text(input.receipt, 65, 600).split('.');
    if (!encoded || !signature || !hex.test(signature) || extra !== undefined)
      return reject(400, 'invalid_receipt');
    let value: string;
    try {
      value = atob(encoded);
    } catch {
      return reject(400, 'invalid_receipt');
    }
    const computed = await this.sign(value);
    let delta = 0;
    for (let i = 0; i < computed.length; i++)
      delta |= computed.charCodeAt(i) ^ signature.charCodeAt(i);
    if (delta) return reject(400, 'invalid_receipt');
    const receipt = JSON.parse(value) as Receipt;
    if (receipt.expires <= now) return reject(409, 'receipt_expired');
    const digest = await hash(receipt.nonce + ':' + kind);
    if (this.pending.has(digest)) return json({ accepted: true }, 202);
    const minute = Math.floor(now / 60_000);
    if (this.minute !== minute) {
      this.minute = minute;
      this.accepted = 0;
    }
    if (this.accepted >= 30 || this.pending.size >= 150)
      return reject(429, 'ad_meter_limit');
    this.accepted++;
    if (!(await this.adAllowed(receipt.content)))
      return reject(409, 'ad_unavailable');
    const campaign = await sql(
      this.db,
      `SELECT destination FROM r08_campaign
      WHERE id=? AND revision=? AND state='scheduled' AND starts<=? AND ends>?`,
      receipt.id,
      receipt.revision,
      now,
      now,
    ).first<{ destination: string | null }>();
    if (!campaign || (kind === 'click' && !campaign.destination))
      return reject(409, 'ad_unavailable');
    this.pending.set(digest, { ...receipt, digest, kind });
    return json({ accepted: true }, 202);
  }

  async flush() {
    if (this.flushing || !this.pending.size) return;
    this.flushing = true;
    try {
      if (!(await this.adsAvailable())) return;
      const now = this.clock(),
        today = new Date(now).toISOString().slice(0, 10);
      const queued = Array.from(this.pending.values()).slice(0, 20);
      const dayBefore = new Date(now - 86_400_000).toISOString().slice(0, 10);
      const batch = [
        sql(
          this.db,
          `DELETE FROM r08_ad_receipt WHERE digest IN
        (SELECT digest FROM r08_ad_receipt WHERE day<? LIMIT 100)`,
          dayBefore,
        ),
      ];
      for (const entry of queued) {
        if (entry.expires + 60_000 <= now) continue;
        batch.push(
          sql(
            this.db,
            `INSERT OR IGNORE INTO r08_ad_receipt SELECT ?,?,?,?
            WHERE COALESCE((SELECT total FROM r08_receipt_budget WHERE day=?),0)<?`,
            entry.digest,
            entry.id,
            today,
            entry.kind,
            today,
            maxDailyReceipts,
          ),
          sql(
            this.db,
            `INSERT INTO r08_ad_daily SELECT ?,?,?,? WHERE changes()=1
            ON CONFLICT(campaign,day) DO UPDATE SET impressions=impressions+excluded.impressions,
              clicks=clicks+excluded.clicks`,
            entry.id,
            today,
            Number(entry.kind === 'impression'),
            Number(entry.kind === 'click'),
          ),
          sql(
            this.db,
            `INSERT INTO r08_receipt_budget SELECT ?,1 WHERE changes()=1
            ON CONFLICT(day) DO UPDATE SET total=total+1`,
            today,
          ),
        );
      }
      await this.db.batch(batch);
      for (const entry of queued) this.pending.delete(entry.digest);
    } finally {
      this.flushing = false;
    }
  }

  async manage(request: Request, actor: Actor, area: 'ads' | 'announcements') {
    const table = area === 'ads' ? 'r08_campaign' : 'r08_announcement';
    const now = this.clock();
    if (request.method === 'GET') {
      const url = new URL(request.url);
      const start =
        url.searchParams.get('start') ??
        new Date(now - week).toISOString().slice(0, 10);
      const end =
        url.searchParams.get('end') ?? new Date(now).toISOString().slice(0, 10);
      if (
        ![start, end].every((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)) ||
        start > end
      )
        return reject(400, 'invalid_period');
      const result = await this.db.batch([
        sql(
          this.db,
          `SELECT * FROM ${table} ORDER BY changed DESC,id LIMIT 50`,
        ),
        ...(area === 'ads'
          ? [
              sql(
                this.db,
                'SELECT id,name FROM r08_advertiser ORDER BY name LIMIT 50',
              ),
              sql(
                this.db,
                `SELECT campaign,sum(impressions) AS impressions,sum(clicks) AS clicks,
            ROUND(sum(clicks)*100.0/NULLIF(sum(impressions),0),2) AS ctr
            FROM r08_ad_daily WHERE day BETWEEN ? AND ? GROUP BY campaign LIMIT 50`,
                start,
                end,
              ),
              sql(
                this.db,
                'SELECT campaign,dimension,value FROM r08_campaign_scope ORDER BY campaign LIMIT 1000',
              ),
            ]
          : []),
      ]);
      return json({
        items: result[0]?.results,
        advertisers: result[1]?.results,
        stats: result[2]?.results,
        scope: result[3]?.results,
        asOf: now,
      });
    }
    requireRecent(actor, now);
    const input = await object(request);
    if (area === 'ads' && input.action === 'advertiser') {
      const id = crypto.randomUUID(),
        name = text(input.name, 1, 100);
      await this.db.batch([
        sql(
          this.db,
          'INSERT INTO r08_advertiser VALUES (?,?,?)',
          id,
          name,
          now,
        ),
        audit(this.db, actor.id, 'advertiser.created', id, '', now),
      ]);
      return json({ id }, 201);
    }
    const kind = text(input.kind, 1, 24),
      state = text(input.state, 1, 12);
    const starts = number(input.starts, 0, now + 366 * 86_400_000);
    const ends = number(input.ends, starts + 1, starts + 366 * 86_400_000);
    if (!states.includes(state) || typeof input.pinned !== 'boolean')
      return reject(400, 'invalid_state');
    const title = text(input.title, 1, 120),
      body = text(input.body, 1, area === 'ads' ? 240 : 2000);
    const priority = number(input.priority, 0, 1000),
      pinned = Number(input.pinned);
    const update = input.id != null;
    const id = update ? text(input.id, 36, 36) : crypto.randomUUID();
    const revision = update ? number(input.revision, 0, 1_000_000) : 0;
    if (!uuid.test(id)) return reject(400, 'invalid_identifier');
    const args: (string | number | null)[] = [
      kind,
      title,
      body,
      starts,
      ends,
      priority,
      pinned,
      state,
      now,
    ];
    let fields = 'kind,title,body,starts,ends,priority,pinned,state,changed';
    let scopes: ReturnType<typeof scope> = [];
    const changeToken = crypto.randomUUID();
    if (area === 'ads') {
      const slot = text(input.slot, 3, 6);
      if (
        (slot !== 'top' || !['direct', 'house'].includes(kind)) &&
        (slot !== 'bottom' || kind !== 'banner')
      )
        return reject(400, 'invalid_slot');
      const advertiser =
        kind === 'house' ? null : text(input.advertiser, 36, 36);
      if (
        advertiser &&
        !(await sql(
          this.db,
          'SELECT 1 FROM r08_advertiser WHERE id=?',
          advertiser,
        ).first())
      )
        return reject(400, 'invalid_advertiser');
      const link = destination(input.destination);
      const image = input.image ? text(input.image, 1, 80) : null;
      if (image && image !== '/creative/sample.png')
        return reject(400, 'invalid_creative');
      if (kind !== 'house' && !link) return reject(400, 'destination_required');
      scopes = scope(input.scope);
      fields += ',slot,advertiser,destination,image,change_token';
      args.push(slot, advertiser, link, image, changeToken);
    } else if (
      !noticeKinds.includes(kind) ||
      input.destination != null ||
      input.image != null
    ) {
      return reject(400, 'invalid_announcement');
    }
    const mutation = update
      ? sql(
          this.db,
          `UPDATE ${table} SET ${fields
            .split(',')
            .map((field) => field + '=?')
            .join(',')},
          revision=revision+1 WHERE id=? AND revision=? AND state<>'ended'`,
          ...args,
          id,
          revision,
        )
      : sql(
          this.db,
          `INSERT INTO ${table}(id,revision,${fields}) VALUES (?,0,${args.map(() => '?').join(',')})`,
          id,
          ...args,
        );
    const [result] = await this.db.batch([
      mutation,
      audit(this.db, actor.id, `${area}.${state}`, id, '', now, true),
      ...(area === 'ads'
        ? [
            sql(
              this.db,
              `DELETE FROM r08_campaign_scope WHERE campaign=? AND EXISTS(
              SELECT 1 FROM r08_campaign WHERE id=? AND change_token=?)`,
              id,
              id,
              changeToken,
            ),
            ...scopes.map((entry) =>
              sql(
                this.db,
                `INSERT OR IGNORE INTO r08_campaign_scope
          SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM r08_campaign WHERE id=? AND change_token=?)`,
                id,
                entry.dimension,
                entry.value,
                id,
                changeToken,
              ),
            ),
          ]
        : []),
    ]);
    if (result?.meta.changes !== 1) return reject(409, 'placement_conflict');
    return json(
      { id, revision: revision + Number(update) },
      update ? 200 : 201,
    );
  }
}
