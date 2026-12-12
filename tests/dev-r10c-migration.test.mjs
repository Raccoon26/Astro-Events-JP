import { readdirSync, readFileSync } from 'node:fs';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { expect, it } from 'vitest';

const NOW = Date.parse('2026-12-10T00:00:00.000Z');
const hop = 3 * 60 * 60 * 1000;
const iso = (timestamp) => new Date(timestamp).toISOString();
it('preserves 0004 event, facility and outbox reads through a staged upgrade and atomic DDL rollback', async () => {
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: '2026-11-11',
      host: '127.0.0.1',
      port: 0,
      script:
        'export default {fetch(){return new Response(null,{status:404})}}',
      d1Databases: ['MIGRATION_FIXTURE'],
    }),
  );
  try {
    const db = await runtime.getD1Database('MIGRATION_FIXTURE');
    const sql = (command, ...params) => db.prepare(command).bind(...params);
    const migrate = async (through, after = 0) => {
      const root = new URL('../migrations/', import.meta.url);
      for (const name of readdirSync(root).sort()) {
        const version = Number(name.slice(0, 4));
        if (!name.endsWith('.sql') || version <= after || version > through)
          continue;
        const statements = readFileSync(new URL(name, root), 'utf8')
          .split(';')
          .map((part) => part.trim())
          .filter(Boolean);
        await db.batch(statements.map((statement) => db.prepare(statement)));
      }
    };
    await migrate(4);
    const url = 'https://example.jp/r10c';
    await db.batch([
      sql(
        `INSERT INTO sources(source_id,name,official_url,allowed_hosts_json,category,format,next_crawl_at)
        VALUES('source','合成情報源',?,'["example.jp"]','astronomy','rss',?)`,
        url,
        iso(NOW),
      ),
      sql(
        "INSERT INTO facilities(facility_id,facility_name,prefecture,official_url) VALUES('facility','合成天文台',1,?)",
        url + '/facility',
      ),
      sql(
        `INSERT INTO events(stable_event_id,source_id,facility_id,title,category,official_url,first_seen_at)
        VALUES('event','source','facility','合成観望会','astronomy',?,?)`,
        url + '/event',
        iso(NOW),
      ),
      sql(
        `INSERT INTO notification_deliveries(delivery_id,idempotency_key,event_id,channel,revision,message_part,state,expires_at)
        VALUES('delivery','dedup','event','telegram',1,'post','uncertain',?)`,
        iso(NOW + hop),
      ),
    ]);
    const legacyRead = () =>
      sql(`SELECT e.stable_event_id,e.title,e.verification_status,f.facility_name,s.state,d.state AS delivery
        FROM events e JOIN facilities f USING(facility_id) JOIN sources s USING(source_id)
        JOIN notification_deliveries d ON d.event_id=e.stable_event_id`).first();
    const before = await legacyRead();
    expect(before).toMatchObject({
      stable_event_id: 'event',
      title: '合成観望会',
      verification_status: 'Review Required',
      facility_name: '合成天文台',
      state: 'review',
      delivery: 'uncertain',
    });
    await expect(
      db.batch([
        sql('ALTER TABLE events ADD COLUMN rollback_probe TEXT'),
        sql("INSERT INTO events(stable_event_id) VALUES('invalid')"),
      ]),
    ).rejects.toThrow();
    const { results } = await sql('PRAGMA table_info(events)').all();
    expect(results.some(({ name }) => name === 'rollback_probe')).toBe(false);
    expect(await legacyRead()).toEqual(before);
    await migrate(12, 4);
    expect(await legacyRead()).toEqual(before);
    expect(await sql('PRAGMA quick_check').first('quick_check')).toBe('ok');
    expect((await sql('PRAGMA foreign_key_check').all()).results).toEqual([]);
    expect(
      await sql('SELECT count(*) AS total FROM release_isolation').first(
        'total',
      ),
    ).toBe(0);
  } finally {
    await runtime.dispose();
  }
}, 60000);
