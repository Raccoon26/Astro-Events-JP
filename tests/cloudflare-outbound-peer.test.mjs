import { once } from 'node:events';
import { createServer } from 'node:net';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { expect, it } from 'vitest';
import { CRON } from '../src/operations/policy';
import { approvalFingerprint } from '../src/unattended/runner';
import { fixtureSchema } from '../src/unattended/store';
import { NOW } from './collection-fixtures';
import { fixtureApproval, fixtureSource } from './r10b-collection-worker';

it('compares workerd outbound address metadata with a controlled local TCP connection', async () => {
  const localAddresses = [];
  let bytes = 0;
  const server = createServer((socket) => {
    localAddresses.push(socket.localAddress);
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      bytes += chunk.length;
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      host: '127.0.0.1',
      port: 0,
      compatibilityDate: '2026-11-11',
      bindings: { PORT: port },
      script: `
      import { connect } from 'cloudflare:sockets';
      import { Socket } from 'node:net';
      export default { async fetch(_request, { PORT }) {
        const native = connect({ hostname: 'localhost', port: PORT });
        native.closed.catch(() => {});
        let opened;
        try { opened = await native.opened; }
        finally { await native.close(); }
        const node = new Socket();
        let address;
        try {
          await new Promise((resolve, reject) => {
            node.once('error', reject);
            node.connect({ host: 'localhost', port: PORT }, resolve);
          });
          address = node.remoteAddress;
        } finally { node.destroy(); }
        return Response.json({ native: opened.remoteAddress ?? null, node: address ?? null });
      } };
    `,
    }),
  );
  try {
    const response = await mf.dispatchFetch('http://localhost/');
    expect(response.status, await response.clone().text()).toBe(200);
    expect(await response.json()).toEqual({
      native: `localhost:${port}`,
      node: 'localhost',
    });
    expect(localAddresses).toEqual(['127.0.0.1', '127.0.0.1']);
    expect(bytes).toBe(0);
  } finally {
    await mf.dispose();
    await new Promise((resolve) => server.close(resolve));
  }
}, 15_000);

it('dispatches one scheduled capture through workerd and fences duplicate slots in native D1', async () => {
  const compiled = await build({
    entryPoints: ['tests/r10b-collection-worker.ts'],
    bundle: true,
    format: 'esm',
    write: false,
  });
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      host: '127.0.0.1',
      port: 0,
      compatibilityDate: '2026-11-11',
      script: compiled.outputFiles[0].text,
      d1Databases: ['DB'],
    }),
  );
  try {
    const db = await mf.getD1Database('DB');
    await db.batch(fixtureSchema.map((sql) => db.prepare(sql)));
    const fingerprint = await approvalFingerprint({
      source: fixtureSource,
      approval: fixtureApproval,
    });
    await db
      .prepare(
        'INSERT INTO r02_grants (source_id,lane,fingerprint,deadline,origin,paths,kind) VALUES(?,?,?,?,?,?,?)',
      )
      .bind(
        fixtureSource.id,
        'events',
        fingerprint,
        Date.parse(fixtureApproval.expiresAt),
        'https://example.jp',
        '["/"]',
        'event',
      )
      .run();
    const worker = await mf.getWorker();
    const event = { cron: CRON, scheduledTime: new Date(NOW) };
    await Promise.all([worker.scheduled(event), worker.scheduled(event)]);
    expect(
      await db
        .prepare('SELECT COUNT(*) AS n FROM r02_attempts WHERE state=?')
        .bind('done')
        .first('n'),
    ).toBe(1);
    expect(
      await db.prepare('SELECT COUNT(*) AS n FROM r02_outbox').first('n'),
    ).toBe(1);
  } finally {
    await mf.dispose();
  }
}, 15_000);
