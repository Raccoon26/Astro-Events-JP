import { readdirSync, readFileSync } from 'node:fs';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';

export async function eventDatabase() {
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: '2026-11-11',
      host: '127.0.0.1',
      port: 0,
      script:
        'export default {fetch(){return new Response(null,{status:404})}}',
      d1Databases: ['EVENT_FIXTURE'],
    }),
  );
  try {
    const db = await runtime.getD1Database('EVENT_FIXTURE');
    const root = new URL('../../migrations/', import.meta.url);
    const files = readdirSync(root)
      .filter((name) => /^00(?:0[1-9]|1[0-2])_[a-z_]+\.sql$/.test(name))
      .sort();
    if (files.length !== 12) throw Error('Unexpected local event schema');
    for (const file of files) {
      const statements = readFileSync(new URL(file, root), 'utf8')
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      await db.batch(statements.map((sql) => db.prepare(sql)));
    }
    await db
      .prepare(`INSERT INTO deployment_identity VALUES
      (1,'staging','astro-events-jp-staging',2,'2026-12-06T12:00:00.000Z')`)
      .run();
    const rows = await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_*' ORDER BY name",
      )
      .all();
    // SQLite's GLOB '_' is a literal underscore, so internal provider tables stay out.
    const tables = rows.results
      .map(({ name }) => name)
      .filter(
        (name) => !['deployment_identity', 'release_isolation'].includes(name),
      );
    if (
      !tables.includes('sources') ||
      !tables.includes('notification_deliveries') ||
      !tables.every((name) => /^[a-z][a-z0-9_]+$/.test(name))
    )
      throw Error('Unexpected fixture event table');
    return { db, tables, close: () => runtime.dispose() };
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
}
