import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { standaloneIntegration } from '../r09-local/runtime.mjs';
import { localIdentity } from './auth.mjs';

const fixture = await standaloneIntegration({ identity: localIdentity() });
const server = createServer(async (incoming, outgoing) => {
  try {
    if (
      !/^(localhost|127[.]0[.]0[.]1|10[.]0[.]2[.]2):8788$/.test(
        incoming.headers.host ?? '',
      ) ||
      !/^\/(?!\/)/.test(incoming.url ?? '') ||
      incoming.url.includes('\\')
    ) {
      outgoing.writeHead(404).end();
      return;
    }
    const target = new URL(incoming.url, 'http://localhost');
    const response = await fixture.memberFetch(target, {
      method: incoming.method,
      headers: incoming.headers,
      ...(!['GET', 'HEAD'].includes(incoming.method)
        ? { body: Readable.toWeb(incoming), duplex: 'half' }
        : {}),
    });
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch {
    if (!outgoing.headersSent) outgoing.writeHead(503);
    outgoing.end();
  }
});
server.requestTimeout = 10000;
let sweeping = false;
const janitor = setInterval(async () => {
  if (sweeping) return;
  sweeping = true;
  try {
    await fixture.memberSweep();
  } catch {
    console.error('Isolated media cleanup will retry');
  } finally {
    sweeping = false;
  }
}, 60_000);
function stop() {
  clearInterval(janitor);
  server.close(() => void fixture.close());
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
server.once('error', stop);
server.listen(8788, '127.0.0.1', () => {
  console.log('星空ひろば isolated API: http://127.0.0.1:8788');
  console.log(
    'Ephemeral D1/R2 and Firebase Auth Emulator are local to this machine.',
  );
});
