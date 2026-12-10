import { CollectionError } from '../collection/types';
import { importTrialKey, sealTrialCapture } from './trial-capture';
import { trialRssPath } from './trial-endpoint';
import { verifyTrialCapture } from './trial-quarantine';
import {
  acquireTrialResponse,
  type TrialIo,
  trialFailure,
  verifyTrialRobots,
} from './trial-transport';
import {
  createTrialWorker,
  type TrialRun,
  trialSchemaFor,
} from './trial-worker';

export {
  approvedRrsets,
  publicTrialIPv6,
  trialDnsResolver,
  trialHostname,
} from './trial-transport';

const dayMs = 86_400_000;
const maxArmAgeMs = 30 * 60_000;

const captureSchema = [
  "CREATE TABLE r10br4_arm (slot INTEGER PRIMARY KEY REFERENCES r10br2_slots(scheduled_at), armed_at INTEGER NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('https','pc-off')))",
  'CREATE TABLE r10br4_result (slot INTEGER PRIMARY KEY REFERENCES r10br2_slots(scheduled_at), result TEXT NOT NULL, completed_at INTEGER NOT NULL, v4 INTEGER, v6 INTEGER, capture_id TEXT)',
  'CREATE TABLE r10br4_quarantine (capture_id TEXT PRIMARY KEY, signed_body TEXT NOT NULL, parsed_items INTEGER NOT NULL)',
] as const;

export function workersDevTrialSchemaFor(slotLimit?: number) {
  return [...trialSchemaFor(true, slotLimit), ...captureSchema];
}

export const workersDevTrialSchema = workersDevTrialSchemaFor();

export function exactTrialCron(slot: number) {
  if (!Number.isSafeInteger(slot) || slot <= 0 || slot % 60_000) return null;
  const utc = new Date(slot);
  if (!Number.isFinite(utc.getTime())) return null;
  return [
    utc.getUTCMinutes(),
    utc.getUTCHours(),
    utc.getUTCDate(),
    utc.getUTCMonth() + 1,
    '*',
  ].join(' ');
}

export type TrialEnv = {
  TRIAL_DB?: D1Database;
  TRIAL_SIGNING_KEY?: string;
  TRIAL_VERIFY_KEY?: string;
};

const activeSlot =
  'SELECT 1 FROM r10br2_slots s JOIN r10br4_arm a ON a.slot=s.scheduled_at WHERE s.scheduled_at=? AND s.started_at IS NOT NULL AND s.finished=0 AND a.mode=? AND a.armed_at=? AND EXISTS(SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=0)';

async function runTrial(
  run: TrialRun,
  env: TrialEnv,
  io: TrialIo,
  now: () => number,
) {
  const { db, slot, signal, reserveRequest } = run;
  const arm = await db
    .prepare('SELECT armed_at,mode FROM r10br4_arm WHERE slot=?')
    .bind(slot)
    .first<{ armed_at: number; mode: string }>();
  if (
    !arm ||
    arm.armed_at > slot ||
    slot - arm.armed_at >= maxArmAgeMs ||
    Math.floor(arm.armed_at / dayMs) !== Math.floor(slot / dayMs)
  )
    return;
  const check = async () => {
    signal.throwIfAborted();
    if (
      !(await db.prepare(activeSlot).bind(slot, arm.mode, arm.armed_at).first())
    )
      throw new CollectionError('policy-changed');
    signal.throwIfAborted();
  };
  const record = (status: string, v4 = 0, v6 = 0, id: string | null = null) =>
    db
      .prepare(
        'INSERT INTO r10br4_result SELECT ?,?,?,?,?,? WHERE EXISTS(' +
          activeSlot +
          ')',
      )
      .bind(slot, status, now(), v4, v6, id, slot, arm.mode, arm.armed_at);
  await check();
  if (arm.mode === 'pc-off') {
    await record('cron-only').run();
    return;
  }
  if (arm.mode !== 'https' || !env.TRIAL_SIGNING_KEY || !env.TRIAL_VERIFY_KEY)
    return;
  let previous: string | undefined;
  let v4 = 0;
  let v6 = 0;
  const acquire = (path: '/robots.txt' | typeof trialRssPath) =>
    acquireTrialResponse(path, {
      io,
      signal,
      check,
      async reserveRequest() {
        await check();
        return reserveRequest();
      },
      recordDns(snapshot, a, aaaa) {
        if (previous !== undefined && previous !== snapshot)
          throw new CollectionError('dns-protection-unavailable');
        previous = snapshot;
        v4 = a;
        v6 = aaaa;
      },
    });
  try {
    const [privateKey, publicKey] = await Promise.all([
      importTrialKey(env.TRIAL_SIGNING_KEY, true),
      importTrialKey(env.TRIAL_VERIFY_KEY, false),
    ]);
    const robots = await acquire('/robots.txt');
    verifyTrialRobots(robots.text);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const raw = await acquire(trialRssPath);
    const wire = await sealTrialCapture(
      raw,
      now(),
      slot,
      arm.armed_at,
      privateKey,
      now,
    );
    const { id, parsedItems } = await verifyTrialCapture(
      wire,
      slot,
      arm.armed_at,
      publicKey,
      now(),
    );
    await check();
    await db.batch([
      db
        .prepare(
          'INSERT OR IGNORE INTO r10br4_quarantine SELECT ?,?,? WHERE EXISTS(' +
            activeSlot +
            ')',
        )
        .bind(id, wire, parsedItems, slot, arm.mode, arm.armed_at),
      record('signed-quarantine', v4, v6, id),
    ]);
  } catch (error) {
    await record(trialFailure(error, signal), v4, v6).run();
  }
}

export function workersDevTrial(
  io: TrialIo,
  now = Date.now,
): ExportedHandler<TrialEnv> {
  return {
    fetch: () => new Response(null, { status: 404 }),
    async scheduled(event, env, ctx) {
      // Cloudflare can attach sub-minute precision or rewrite the trigger
      // expression. The non-public scheduled handler and the exact pre-armed
      // UTC minute in D1 are the authorization boundary.
      const scheduledTime = Math.floor(event.scheduledTime / 60_000) * 60_000;
      await createTrialWorker(
        (run) => runTrial(run, env, io, now),
        now,
        ({ scheduledTime }) => exactTrialCron(scheduledTime) !== null,
      ).scheduled?.(
        {
          cron: event.cron,
          scheduledTime,
          noRetry: () => event.noRetry(),
        },
        env,
        ctx,
      );
    },
  };
}
