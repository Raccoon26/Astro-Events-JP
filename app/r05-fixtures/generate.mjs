import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';

const bundle = await build({
  entryPoints: ['app/r05-fixtures/fixture.ts'],
  write: false,
  bundle: true,
  platform: 'node',
  format: 'esm',
});
const url =
  'data:text/javascript;base64,' +
  Buffer.from(bundle.outputFiles[0].text).toString('base64');
const { buildFixture } = await import(url);
const runtime = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    script:
      'export default {fetch(){return new Response("R05 isolated data binding")}}',
    host: '127.0.0.1',
    port: 0,
    d1Databases: ['R05_FIXTURE'],
  }),
);
try {
  const db = await runtime.getD1Database('R05_FIXTURE');
  const payload = JSON.stringify(await buildFixture(db), null, 2) + '\n';
  const path = 'app/hoshizora_hiroba/assets/catalog.json';
  if (process.argv.includes('--check')) {
    const current = (await readFile(path, 'utf8')).replaceAll('\r\n', '\n');
    if (
      JSON.stringify(JSON.parse(current)) !==
      JSON.stringify(JSON.parse(payload))
    )
      throw Error('Flutter/R04 contract fixture drift');
  } else {
    await writeFile(path, payload, { encoding: 'utf8' });
  }
} finally {
  await runtime.dispose();
}
