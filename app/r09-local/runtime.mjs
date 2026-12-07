import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { meterD1 } from '../../scripts/d1-meter.mjs';
import { preflight } from '../../scripts/path-policy.mjs';
import { isolatedAdmin } from '../r08-local/runtime.mjs';
import { eventDatabase } from './events.mjs';
import { openStorageFence } from './fence.mjs';
import {
  asResponse,
  routeAccount,
  runWork,
  workBarrier,
  workCosts,
} from './work.mjs';

let bundle;

async function modules() {
  bundle ??= build({
    stdin: {
      contents: `export { IntegrationBudget, budgetSchema } from './src/integration/budget';
        export { astronomyRead } from './src/astronomy/catalog/api';
        export { ScienceQuarantine, scienceQuarantineCost } from './src/astronomy/ingestion/quarantine';
        export { syntheticReferenceProfile } from './src/astronomy/ingestion/sources';
        export { openCapture } from './src/unattended/envelope';
        export { IsolatedCollectionStore } from './src/unattended/store';
        export { VerificationStore } from './src/verification/store';
        export { NotificationStore, PostStore } from './src/notification-management-api';
        export { limits } from './src/admin/policy';`,
      resolveDir: process.cwd(),
    },
    format: 'esm',
    platform: 'node',
    bundle: true,
    write: false,
  }).then(
    ({ outputFiles }) =>
      import(
        'data:text/javascript;base64,' +
          Buffer.from(outputFiles[0].text).toString('base64')
      ),
  );
  return bundle;
}

/** A standalone demo owns its own isolated data and its persistent fence. */
export async function standaloneIntegration(options = {}) {
  const { root, localDriveVerified } = preflight();
  const folder = mkdtempSync(
    join(localDriveVerified ? join(root, 'temp') : tmpdir(), 'r09-authority-'),
  );
  const barrier = openStorageFence(join(folder, 'fence.sqlite'));
  try {
    const runtime = await isolatedIntegration({ ...options, barrier });
    return {
      ...runtime,
      async close() {
        await runtime.close();
        barrier.close();
      },
    };
  } catch (error) {
    barrier.close();
    throw error;
  }
}

/** Intentionally has no listener, provider credentials, or production bindings. */
export async function isolatedIntegration(options = {}) {
  const m = await modules();
  const barrier = options.barrier ?? workBarrier();
  const guard = () => barrier.guard?.();
  const observed = new AsyncLocalStorage();
  const bindDatabase = (db) => {
    const target = () => {
      const current = observed.getStore();
      if (!current) return db;
      if (!current.databases.has(db))
        current.databases.set(db, meterD1(db, guard));
      return current.databases.get(db).db;
    };
    return {
      prepare: (sql) => target().prepare(sql),
      batch: (statements) => target().batch(statements),
    };
  };
  const bindImageBucket = (bucket) => ({
    async put(key, data, options) {
      guard();
      const current = observed.getStore();
      if (current) current.r2 ??= { r2A: 0, r2Bytes: 0 };
      if (current) current.r2.r2A++;
      const result = await bucket.put(key, data, options);
      if (current && result) current.r2.r2Bytes += data.byteLength;
      return result;
    },
    delete(key) {
      guard();
      return bucket.delete(key);
    },
  });
  const admin = await isolatedAdmin({
    ...options,
    all: options.all ?? false,
    bindDatabase,
    bindImageBucket,
    allowAppeals: true,
    allowCreative: true,
    accountMeter: true,
    ...(barrier.emergency ? { globalEmergency: barrier } : {}),
    ...(barrier.accepts
      ? {
          meterEffectGate: (request) =>
            new Response(null, {
              status: barrier.accepts(
                request.headers.get('x-astro-local-fence'),
              )
                ? 204
                : 409,
            }),
        }
      : {}),
  });
  if (barrier.guard) {
    const wire = admin.studio.simulator;
    const deliver = wire.request.bind(wire);
    wire.request = async (request) => {
      guard();
      const response = await deliver(request);
      guard();
      return response;
    };
  }
  const { db, clock, catalog } = admin.studio;
  let events;
  try {
    if (options.events) events = await eventDatabase();
    await db.batch(m.budgetSchema.map((query) => db.prepare(query)));
    await db
      .prepare(`CREATE TABLE r09_suppressed_effect(
      lane TEXT NOT NULL CHECK(lane IN ('event','science','weekend')),
      id TEXT NOT NULL, PRIMARY KEY(lane,id))`)
      .run();
    const suppressed = (lane, id) =>
      bindDatabase(db)
        .prepare('SELECT 1 FROM r09_suppressed_effect WHERE lane=? AND id=?')
        .bind(lane, id)
        .first();
    const delivery = admin.studio.delivery;
    const dispatchScience = delivery.dispatch.bind(delivery);
    delivery.dispatch = async (id, wire) =>
      (await suppressed('science', id))
        ? { state: 'uncertain' }
        : dispatchScience(id, wire);
    const zero = Object.fromEntries(
      Object.keys(m.limits).map((key) => [key, 0]),
    );
    const budget = new m.IntegrationBudget(
      db,
      options.usage ??
        (() => ({
          source: 'synthetic',
          checkedAt: clock(),
          account: zero,
          reserved: zero,
        })),
      clock,
    );
    const intake = new m.IsolatedCollectionStore(bindDatabase(db));
    const quarantine = new m.ScienceQuarantine(bindDatabase(db), clock);
    const account = (
      lane,
      cost,
      op,
      id = lane + '.' + randomUUID(),
      measure = true,
      includedCatalogRead = false,
    ) => {
      const scope = { databases: new Map(), r2: undefined };
      const actual = measure
        ? () => {
            let d1Reads = 0,
              d1Writes = 0;
            for (const { usage } of scope.databases.values()) {
              d1Reads += usage.rowsRead;
              d1Writes += usage.rowsWritten;
            }
            return {
              workerRequests: cost.workerRequests ?? 0,
              d1Reads,
              d1Writes,
              ...scope.r2,
            };
          }
        : undefined;
      return runWork(budget, lane, cost, () => observed.run(scope, op), {
        id,
        actual,
        includedCatalogRead,
      });
    };
    const run = (...work) =>
      barrier.run(() => account(...work), {
        protective: ['protection', 'protection-check'].includes(work[0]),
      });
    const read = async (request) =>
      asResponse(
        await run(
          'science',
          workCosts.read,
          () => m.astronomyRead(request, catalog),
          undefined,
          true,
          request.method === 'GET',
        ),
      );
    const fetch = async (input) => {
      const { request, authorize, error, recoveryControl } =
        await admin.protection(input);
      if (error) return error;
      if (authorize) {
        const checked = asResponse(
          await run(
            'protection-check',
            { workerRequests: 1, d1Reads: 8 },
            authorize,
          ),
        );
        if (!checked.ok) return checked;
        return asResponse(
          await run(
            'protection',
            { ...workCosts.admin, workerRequests: 0 },
            () => admin.fetch(request),
          ),
        );
      }
      const [lane, cost] = routeAccount(request, 'admin');
      const pathname = new URL(request.url).pathname;
      const recoveryRead =
        request.method === 'GET' &&
        ['/v1/admin/emergency', '/v1/admin/session'].includes(pathname);
      const recoveryAuth =
        request.method === 'POST' &&
        /^\/v1\/admin\/auth\/(?:login-start|reauth-start|login-finish|logout)$/u.test(
          pathname,
        );
      if (
        barrier.emergency &&
        (recoveryControl || recoveryRead || recoveryAuth)
      ) {
        return asResponse(
          await barrier.run(
            () => account(lane, cost, () => admin.fetch(request)),
            { protective: true },
          ),
        );
      }
      return asResponse(
        await run(
          lane,
          cost,
          () => admin.fetch(request),
          undefined,
          true,
          lane === 'science' && request.method === 'GET',
        ),
      );
    };
    const host = admin.membership.emulator;
    const memberFetch = async (input, init) => {
      const request = new Request(input, init);
      if (new URL(request.url).pathname.startsWith('/__r09/'))
        return new Response(null, { status: 404 });
      const [lane, cost] = routeAccount(request, 'member');
      return memberRequest(request, lane, cost);
    };
    async function memberRequest(request, lane, cost) {
      let actual;
      return asResponse(
        await barrier.run(
          () =>
            runWork(
              budget,
              lane,
              cost,
              async () => {
                guard();
                const reply = await host.dispatchFetch(request.url, {
                  method: request.method,
                  headers: {
                    ...Object.fromEntries(request.headers),
                    'x-astro-local-meter': admin.membership.meterKey,
                    ...(barrier.ticket
                      ? { 'x-astro-local-fence': barrier.ticket() }
                      : {}),
                  },
                  ...(request.body
                    ? { body: request.body, duplex: 'half' }
                    : {}),
                });
                const headers = new Headers(reply.headers);
                const receipt = headers.get('x-astro-isolated-usage');
                if (receipt) actual = JSON.parse(receipt);
                headers.delete('x-astro-isolated-usage');
                // The isolated worker bounds list and media responses. Read the
                // bytes while the original Miniflare reply owns its stream.
                const body =
                  reply.body === null ? null : await reply.arrayBuffer();
                guard();
                return new Response(body, {
                  status: reply.status,
                  headers,
                });
              },
              { id: lane + '.' + randomUUID(), actual: () => actual },
            ),
          { protective: lane === 'protection' },
        ),
      );
    }
    const eventDelivery = (id, usage, operation) => {
      if (!events) return Promise.resolve({ state: 'unavailable' });
      return run(
        'events',
        workCosts.eventDelivery,
        async () => {
          const db = bindDatabase(events.db);
          const local = { enabled: true, localOnly: true, clock };
          const store = new m.NotificationStore(db, {
            ...local,
            mode: 'simulation',
            chatId: '10001',
            userIds: ['20001'],
          });
          return operation(db, local, store, usage);
        },
        id,
      );
    };
    return {
      ...admin,
      ...(events ? { events } : {}),
      budget,
      read,
      fetch,
      memberFetch,
      memberSweep: () =>
        memberRequest(
          new Request('http://localhost/__r09/media-sweep', { method: 'POST' }),
          'member',
          workCosts.mediaSweep,
        ),
      placements: {
        flush: () =>
          admin.placements.pending.size
            ? run('ads', workCosts.adFlush, () => admin.placements.flush())
            : Promise.resolve({ state: 'idle' }),
      },
      membership: {
        db: admin.membership.db,
        bucket: admin.membership.bucket,
        emulator: { dispatchFetch: memberFetch },
      },
      runEvents: (id, op) =>
        run(
          'events',
          workCosts.events,
          async () => {
            if (await admin.stopped('event-collection'))
              return { state: 'stopped' };
            return op(events && bindDatabase(events.db));
          },
          id,
          Boolean(events),
        ),
      async eventRead() {
        if (!events) return new Response(null, { status: 404 });
        return asResponse(
          await run('events', workCosts.eventRead, async () => {
            const db = bindDatabase(events.db);
            const verification = new m.VerificationStore(db, {
              enabled: true,
              localOnly: true,
              clock,
            });
            const rows = await db
              .prepare(
                `SELECT e.stable_event_id AS id
               FROM events e JOIN sources s ON s.source_id=e.source_id
               WHERE s.state='active' AND e.verification_status='Verified'
                 AND e.status='scheduled' AND e.start_datetime>=?
               ORDER BY e.start_datetime,e.stable_event_id LIMIT 12`,
              )
              .bind(new Date(clock()).toISOString())
              .all();
            const items = [];
            for (const { id } of rows.results) {
              const verified = await verification.verified(id);
              if (verified)
                items.push({
                  id,
                  title: verified.title,
                  starts: verified.startDatetime,
                });
            }
            return Response.json(
              { items },
              { headers: { 'cache-control': 'private, no-store' } },
            );
          }),
        );
      },
      runDelivery: (id, op) => run('delivery', workCosts.delivery, op, id),
      prepareEventDelivery: (id, eventId, usage, cursor = 0) =>
        eventDelivery(id, usage, async (db, local, store) => {
          if (await admin.stopped('telegram')) return { state: 'stopped' };
          const posts = new m.PostStore(db, local);
          const saved = await posts.save(eventId, 'observation', usage);
          const postId = saved.delivery.metadata.post.id;
          const { sourceId, fingerprint, eventRevision, decisionId } = (
            await store.preview(postId)
          ).delivery.metadata;
          return store.enqueue(
            postId,
            usage,
            { sourceId, fingerprint, revision: eventRevision, decisionId },
            cursor,
          );
        }),
      dispatchEvent: (id, deliveryId, usage) =>
        eventDelivery(id, usage, async (_db, _local, store) => {
          if (await suppressed('event', deliveryId))
            return { state: 'uncertain' };
          if (await admin.stopped('telegram')) return { state: 'stopped' };
          const claim = await store.claim(deliveryId, usage);
          return claim
            ? store.dispatch(
                deliveryId,
                claim.owner,
                admin.studio.simulator,
                usage,
              )
            : { state: 'held' };
        }),
      reconcileEventIssue: (id, deliveryId, usage) =>
        eventDelivery(id, usage, (_db, _local, store) =>
          store.reconcileIssue(deliveryId, admin.studio.simulator, usage),
        ),
      checkpoint: (op) =>
        barrier.exclusive(async (seal) => {
          let actual;
          const result = await runWork(
            budget,
            'backup',
            workCosts.backup,
            () =>
              op((record) => {
                actual = record;
              }, seal),
            { actual: () => actual },
          );
          if (result.state !== 'completed')
            throw Error('Fixture backup budget ' + result.state);
          return result.value;
        }),
      recoveryAdmission: async (cost, op) => {
        let actual, staged;
        try {
          const result = await barrier.run(
            () =>
              runWork(
                budget,
                'protection',
                cost,
                async () => {
                  staged = await op((record) => {
                    actual = record;
                  }, guard);
                  return staged;
                },
                { id: 'restore.' + randomUUID(), actual: () => actual },
              ),
            { protective: true },
          );
          if (result.state !== 'completed')
            throw Error('Fixture restore budget ' + result.state);
          return result.value;
        } catch (error) {
          await staged?.close();
          throw error;
        }
      },
      async close() {
        await Promise.all([admin.close(), events?.close()]);
      },
      receiveScience: async (input) => {
        const cost = m.scienceQuarantineCost;
        // Charge each physical attempt. The verified capture ID remains the
        // idempotency key for the intake and quarantine writes.
        const accounted = await run(
          'science',
          {
            workerRequests: cost.requests,
            d1Reads: cost.reads + 50,
            d1Writes: cost.writes + 10,
            d1Bytes: cost.databaseBytes + 320 * 1024,
          },
          async () => {
            if (await admin.stopped('science-collection'))
              return { state: 'stopped' };
            const { wire, keys, target, observation, signal } = input;
            const opened = await m.openCapture(wire, keys, clock());
            if (opened?.capture.lane !== 'astronomy')
              return { state: 'intake-held' };
            const received = await intake.receive(wire, keys, clock());
            if (received !== 'accepted' && received !== 'duplicate')
              return { state: 'intake-held', received };
            if (await admin.stopped('science-collection'))
              return { state: 'stopped' };
            return quarantine.consume(
              opened.capture.id,
              { ...target, profile: m.syntheticReferenceProfile },
              observation,
              signal,
            );
          },
        );
        return accounted.state === 'completed' ? accounted.value : accounted;
      },
    };
  } catch (error) {
    await Promise.allSettled([admin.close(), events?.close()]);
    throw error;
  }
}
