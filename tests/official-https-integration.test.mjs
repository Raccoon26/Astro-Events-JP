import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { expect, it } from 'vitest';
import {
  ScienceQuarantine,
  scienceFixtureSchema,
} from '../src/astronomy/ingestion/quarantine';
import { CRON, ZERO } from '../src/operations/policy';
import { rehearseCloudflareSlot } from '../src/unattended/cloudflare-rehearsal';
import { sealCapture } from '../src/unattended/envelope';
import {
  officialHttpsRehearsal,
  officialRssScope,
} from '../src/unattended/official-https-rehearsal';
import {
  approvalFingerprint,
  ScheduledCollector,
} from '../src/unattended/runner';
import {
  fixtureSchema,
  IsolatedCollectionStore,
} from '../src/unattended/store';
import { NOW } from './collection-fixtures';
import {
  feedResponse,
  fixtureApproval,
  fixtureProfile,
  fixtureSource,
  sameDns,
} from './official-https-fixtures';

it('captures one fixed RSS document in native D1 and enforces its exact scope at signed quarantine intake', async () => {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: '2026-11-11',
      script: 'export default {}',
      host: '127.0.0.1',
      port: 0,
      d1Databases: ['COLLECTION', 'INTAKE'],
    }),
  );
  try {
    const collection = await mf.getD1Database('COLLECTION');
    const intake = await mf.getD1Database('INTAKE');
    const fixture = { source: fixtureSource, approval: fixtureApproval };
    const fingerprint = await approvalFingerprint(fixture);
    const { sourceId, lane, kind, url } = officialRssScope;
    for (const db of [collection, intake]) {
      await db.batch(fixtureSchema.map((sql) => db.prepare(sql)));
      await db
        .prepare(
          'INSERT INTO r02_grants (source_id,lane,fingerprint,deadline,origin,paths,kind) VALUES(?,?,?,?,?,?,?)',
        )
        .bind(
          sourceId,
          lane,
          fingerprint,
          Date.parse(fixtureApproval.expiresAt),
          'https://example.org',
          JSON.stringify(fixtureApproval.scopePaths),
          kind,
        )
        .run();
    }
    await intake.batch(scienceFixtureSchema.map((sql) => intake.prepare(sql)));
    const slot = Date.parse(NOW);
    let now = slot;
    const requests = [];
    const captureStore = new IsolatedCollectionStore(collection);
    const transport = officialHttpsRehearsal(sourceId, {
      mode: 'isolated-fixture',
      resolve: async () => sameDns,
      async fetch(request) {
        requests.push(request.url);
        now += 1050;
        return request.url === 'https://example.org/robots.txt'
          ? new Response(null, { status: 404 })
          : feedResponse();
      },
    });
    const collector = new ScheduledCollector(
      captureStore,
      async (id) => (id === sourceId ? fixture : null),
      transport,
      () => now,
    );
    const account = {
      ...ZERO,
      checkedAt: NOW,
      plan: 'free',
      provenance: 'fixture',
      cronTriggers: 1,
      cpuP99Ms: 2,
      projectDatabaseBytes: 0,
      telemetryUnit: 'records',
    };
    const tick = () =>
      rehearseCloudflareSlot(
        { cron: CRON, scheduledTime: slot },
        { sourceId, lane, kind },
        { account },
        collector,
        now,
        new AbortController().signal,
      );
    const results = await Promise.all([tick(), tick()]);
    expect(results.map(({ state }) => state).sort()).toEqual([
      'blocked',
      'captured',
    ]);
    expect(requests).toEqual(['https://example.org/robots.txt', url]);
    const capture = await captureStore.capture(
      results.find((entry) => entry.state === 'captured').captureId,
      now,
    );
    expect(capture).toMatchObject({ sourceId, kind, url });
    const receiver = new IsolatedCollectionStore(intake);
    const keys = await crypto.subtle.generateKey('Ed25519', false, [
      'sign',
      'verify',
    ]);
    const keyId = 'isolated-profile-b';
    const verification = new Map([
      [
        keyId,
        {
          key: keys.publicKey,
          lane,
          notBefore: slot - 1000,
          notAfter: slot + 30_000,
        },
      ],
    ]);
    const wire = await sealCapture(capture, keyId, keys.privateKey, now);
    const wrongUrl = await sealCapture(
      { ...capture, url: `${url}/wrong` },
      keyId,
      keys.privateKey,
      now,
    );
    expect(
      await receiver.receive(wrongUrl, verification, now, officialRssScope),
    ).toBe('scope-held');
    expect(
      await receiver.receive(wire, verification, now, officialRssScope),
    ).toBe('accepted');
    expect(
      await receiver.receive(wire, verification, now, officialRssScope),
    ).toBe('duplicate');
    const outcome = await new ScienceQuarantine(intake, () => now).consume(
      capture.id,
      {
        sourceId,
        kind,
        initialUrl: url,
        profile: fixtureProfile,
      },
      account,
      new AbortController().signal,
    );
    expect(outcome.state).toBe('quarantined');
    const rows = await intake
      .prepare('SELECT COUNT(*) AS n FROM r03_item')
      .first('n');
    expect(rows).toBe(1);
  } finally {
    await mf.dispose();
  }
}, 20_000);

it('observes a manual redirect in the project workerd compatibility date without a second subrequest', async () => {
  const seen = [];
  const compiled = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `import { officialHttpsRehearsal, officialRssScope } from './src/unattended/official-https-rehearsal.ts';
        export default { async fetch() {
          const transport = officialHttpsRehearsal(officialRssScope.sourceId, {
            mode: 'isolated-fixture',
            resolve: async () => ({ a: ['93.184.216.34'], aaaa: [] }),
            fetch: (request) => fetch(request),
          });
          try {
            const { response } = await transport.request(new URL(officialRssScope.url),
              new Headers(), new AbortController().signal, async () => {});
            return Response.json({ status: response.status });
          } catch (error) {
            return Response.json({ code: error.code });
          }
        } };`,
    },
    bundle: true,
    format: 'esm',
    write: false,
  });
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: '2026-11-11',
      host: '127.0.0.1',
      port: 0,
      outboundService: async (request) => {
        seen.push(request.url);
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://elsewhere.example.org/redirect' },
        });
      },
      script: compiled.outputFiles[0].text,
    }),
  );
  try {
    const response = await mf.dispatchFetch('http://localhost/');
    expect(response.status, await response.clone().text()).toBe(200);
    expect(await response.json()).toEqual({ code: 'unsafe-redirect' });
    expect(seen).toEqual(['https://example.org/astronomy.rss']);
  } finally {
    await mf.dispose();
  }
}, 15_000);
