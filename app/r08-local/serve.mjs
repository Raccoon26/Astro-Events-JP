import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { build } from 'esbuild';
import { preflight } from '../../scripts/path-policy.mjs';
import { standaloneIntegration } from '../r09-local/runtime.mjs';
import { seedAdmin } from './runtime.mjs';

const { root, localDriveVerified } = preflight();
if (
  !localDriveVerified ||
  !process.env.TEMP ||
  path.resolve(process.env.TEMP) !== path.resolve(root, 'temp')
)
  throw Error(
    'Source scripts/environment.ps1 from the external-drive checkout',
  );

const fixtureAds = process.argv.includes('--show-synthetic-ads');
const fixture = await standaloneIntegration({ fixtureAds, all: true });
await seedAdmin(fixture);
const codeFolder = mkdtempSync(path.join(root, 'temp', 'r08-bootstrap-'));
const codeFile = path.join(codeFolder, 'bootstrap-code.txt');
writeFileSync(codeFile, fixture.bootstrap + '\n', { flag: 'wx', mode: 0o600 });

const assets = new Map([
  ['/style.css', ['text/css; charset=utf-8', './web/style.css']],
  [
    '/creative/sample.png',
    [
      'image/png',
      '../hoshizora_hiroba/android/app/src/main/res/mipmap-hdpi/ic_launcher.png',
    ],
  ],
]);
const shell = readFileSync(new URL('./web/index.html', import.meta.url));
const client = await build({
  entryPoints: ['app/r08-local/web/app.js'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
});
const headers = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'permissions-policy':
    'geolocation=(), camera=(), microphone=(), publickey-credentials-get=(self), publickey-credentials-create=(self)',
};
const server = createServer(async (incoming, response) => {
  try {
    if (
      incoming.headers.host !== new URL(fixture.origin).host ||
      !/^\/(?!\/)/.test(incoming.url ?? '') ||
      incoming.url.includes('\\')
    ) {
      response.writeHead(404, headers).end();
      return;
    }
    const url = new URL(incoming.url, fixture.origin);
    if (!url.pathname.startsWith('/v1/')) {
      if (incoming.method !== 'GET') {
        response.writeHead(405, headers).end();
        return;
      }
      const asset = assets.get(url.pathname);
      if (url.pathname === '/app.js') {
        response
          .writeHead(200, {
            ...headers,
            'content-type': 'text/javascript; charset=utf-8',
          })
          .end(client.outputFiles[0].contents);
      } else if (asset) {
        response.writeHead(200, { ...headers, 'content-type': asset[0] });
        response.end(readFileSync(new URL(asset[1], import.meta.url)));
      } else if (
        url.pathname === '/' ||
        /^\/admin\/[a-z-]+$/.test(url.pathname)
      ) {
        response
          .writeHead(200, {
            ...headers,
            'content-type': 'text/html; charset=utf-8',
          })
          .end(shell);
      } else response.writeHead(404, headers).end();
      return;
    }
    const request = new Request(url, {
      method: incoming.method,
      headers: incoming.headers,
      ...(incoming.method !== 'GET' && incoming.method !== 'HEAD'
        ? { body: Readable.toWeb(incoming), duplex: 'half' }
        : {}),
    });
    const result = await fixture.fetch(request);
    response.writeHead(result.status, {
      ...headers,
      ...Object.fromEntries(result.headers),
    });
    if (result.body) Readable.fromWeb(result.body).pipe(response);
    else response.end();
  } catch {
    if (!response.headersSent) response.writeHead(503, headers);
    response.end();
  }
});
server.requestTimeout = 10_000;
let flushing = false;
const queue = setInterval(async () => {
  if (flushing) return;
  flushing = true;
  try {
    await fixture.placements.flush();
  } catch {
    console.error('R08 local metrics batch will retry');
  } finally {
    flushing = false;
  }
}, 10_000);
function stop() {
  clearInterval(queue);
  server.close(() => void fixture.close());
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
server.once('error', stop);
server.listen(Number(new URL(fixture.origin).port), '127.0.0.1', () => {
  console.log('星空ひろば 管理コンソール ' + fixture.origin);
  console.log('この実行だけで使える合成パスキー登録コードの保存先 ' + codeFile);
});
