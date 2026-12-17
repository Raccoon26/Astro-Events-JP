import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { expect, it } from 'vitest';

it('keeps the named staging RPC dormant with the checked-in flags and no outbound requests', async () => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `import staging from './src/staging';
        export { FirstStagingOperations, FirstStagingMeter } from './src/staging';
        export default { async fetch(request,env,ctx) {
          if (new URL(request.url).pathname !== '/local-rpc-test') return staging.fetch(request, env, ctx);
          const collector = ctx.exports.FirstStagingOperations({props:{role:'collector',actor:'operator'}});
          const telegram = ctx.exports.FirstStagingOperations({props:{role:'telegram',actor:'operator'}});
          return Response.json([await collector.collect(),await telegram.sendCopy('0'.repeat(64)),await collector.preflight()]);
        } };`,
    },
    bundle: true,
    write: false,
    format: 'esm',
    external: ['cloudflare:workers'],
  });
  const outbound = [];
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: '2026-11-11',
      script: bundle.outputFiles[0].text,
      bindings: JSON.parse(readFileSync('wrangler.first-staging.json', 'utf8'))
        .vars,
      d1Databases: ['DB'],
      host: '127.0.0.1',
      port: 0,
      outboundService: (request) => {
        outbound.push(request.url);
        return new Response(null, { status: 403 });
      },
    }),
  );
  try {
    const db = await mf.getD1Database('DB');
    await db.batch([
      db.prepare(
        'CREATE TABLE deployment_identity(singleton INTEGER PRIMARY KEY, environment TEXT, database_name TEXT, schema_version INTEGER)',
      ),
      db.prepare(
        "INSERT INTO deployment_identity VALUES(1,'staging','astro-events-jp-staging',2)",
      ),
    ]);
    const health = await mf.dispatchFetch('https://test.invalid/health');
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({
      mode: 'diagnostic-only',
      collectionEnabled: false,
    });
    const response = await mf.dispatchFetch(
      'https://test.invalid/local-rpc-test',
    );
    expect(await response.json()).toEqual([
      { state: 'held', code: 'nasa-disabled' },
      { state: 'held', code: 'telegram-disabled' },
      { state: 'held', code: 'staging-meter-unverified' },
    ]);
    expect(outbound).toEqual([]);
  } finally {
    await mf.dispose();
  }
}, 30_000);
