import { createHash, randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { isolatedAdmin } from '../r08-local/runtime.mjs';

let bundle;

async function modules() {
  bundle ??= build({
    stdin: {
      contents: `export { IntegrationBudget, budgetSchema } from './src/integration/budget';
        export { astronomyRead } from './src/astronomy/catalog/api';
        export { ScienceQuarantine, scienceQuarantineCost } from './src/astronomy/ingestion/quarantine';
        export { communityWriteRows } from './src/membership/media';
        export { syntheticReferenceProfile } from './src/astronomy/ingestion/sources';
        export { openCapture } from './src/unattended/envelope';
        export { IsolatedCollectionStore } from './src/unattended/store';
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

/** Intentionally has no listener, provider credentials, or production bindings. */
export async function isolatedIntegration(options = {}) {
  const m = await modules();
  let budget;
  const admin = await isolatedAdmin({
    ...options,
    all: options.all ?? false,
    admitMemberOperation: async (lane) => {
      const cost =
        lane === 'photo-upload'
          ? {
              workerRequests: 1,
              d1Reads: 1500,
              d1Writes: 120,
              r2A: 4,
              r2Bytes: 900000,
            }
          : { workerRequests: 1, d1Reads: 600, d1Writes: m.communityWriteRows };
      const result =
        budget &&
        (await budget.reserve('member.' + randomUUID(), 'member', cost));
      return result?.state === 'reserved';
    },
  });
  const { db, clock, catalog } = admin.studio;
  try {
    await db.batch(m.budgetSchema.map((query) => db.prepare(query)));
    const zero = Object.fromEntries(
      Object.keys(m.limits).map((key) => [key, 0]),
    );
    budget = new m.IntegrationBudget(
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
    const intake = new m.IsolatedCollectionStore(db);
    const quarantine = new m.ScienceQuarantine(db, clock);
    const read = (request) => m.astronomyRead(request, catalog);
    return {
      ...admin,
      budget,
      read,
      async receiveScience({ wire, keys, target, observation, signal }) {
        if (await admin.stopped('science-collection'))
          return { state: 'stopped' };
        const opened = await m.openCapture(wire, keys, clock());
        if (opened?.capture.lane !== 'astronomy')
          return { state: 'intake-held' };
        const id = opened.capture.id;
        const key = createHash('sha256')
          .update(id + ':' + opened.bodyHash)
          .digest('hex');
        const cost = m.scienceQuarantineCost;
        const admission = await budget.reserve('capture.' + key, 'science', {
          workerRequests: cost.requests,
          d1Reads: cost.reads + 50,
          d1Writes: cost.writes + 10,
          d1Bytes: cost.databaseBytes + 320 * 1024,
        });
        if (!['reserved', 'duplicate'].includes(admission.state))
          return admission;
        const received = await intake.receive(wire, keys, clock());
        if (received !== 'accepted' && received !== 'duplicate')
          return { state: 'intake-held', received };
        if (await admin.stopped('science-collection'))
          return { state: 'stopped' };
        return quarantine.consume(
          id,
          { ...target, profile: m.syntheticReferenceProfile },
          observation,
          signal,
        );
      },
    };
  } catch (error) {
    await admin.close();
    throw error;
  }
}
