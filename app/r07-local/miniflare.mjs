import { randomBytes } from 'node:crypto';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { preflight } from '../../scripts/path-policy.mjs';

let bundle;
export async function isolatedStudio(all = true, bind = (db) => db) {
  preflight();
  bundle ??= build({
    entryPoints: ['app/r07-local/runtime.ts'],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  }).then(
    ({ outputFiles }) =>
      import(
        'data:text/javascript;base64,' +
          Buffer.from(outputFiles[0].text).toString('base64')
      ),
  );
  const exports = await bundle;
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script:
        'export default {fetch(){return new Response(null,{status:404})}}',
      host: '127.0.0.1',
      port: 0,
      d1Databases: ['EDITORIAL_FIXTURE'],
    }),
  );
  try {
    const db = await runtime.getD1Database('EDITORIAL_FIXTURE');
    const operator = randomBytes(32).toString('hex');
    const studio = await exports.openFixture(bind(db), operator, all);
    return {
      ...studio,
      ...exports,
      db,
      runtime,
      call: (
        path,
        { method = 'GET', body, authorize = true, headers = {} } = {},
      ) =>
        studio.request(
          new Request('https://editorial.fixture.local' + path, {
            method,
            headers: {
              ...(authorize ? { authorization: 'Bearer ' + operator } : {}),
              ...(body ? { 'content-type': 'application/json' } : {}),
              ...headers,
            },
            ...(body ? { body: JSON.stringify(body) } : {}),
          }),
        ),
    };
  } catch (error) {
    await runtime.dispose();
    throw new Error(
      error instanceof Error
        ? error.message
        : 'R07 fixture initialization failed',
    );
  }
}
