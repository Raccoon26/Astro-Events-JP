import { CRON } from '../operations/policy';

import { maxTrialRequests, maxTrialRuns } from './trial-limits';

const workMs = 30_000;
const maxDelayMs = 5 * 60_000;
const slotMs = 3 * 60 * 60_000;

/** Dedicated trial D1 schema. Kept outside the application's migrations. */
export const trialSchema = trialSchemaFor(false);

export function trialSchemaFor(exactMinute: boolean, slotLimit = maxTrialRuns) {
  return [
    `CREATE TABLE r10br2_control (id INTEGER PRIMARY KEY CHECK(id=1),
    stopped INTEGER NOT NULL CHECK(stopped IN (0,1)))`,
    `CREATE TABLE r10br2_slots (
    ordinal INTEGER PRIMARY KEY CHECK(ordinal BETWEEN 1 AND ${slotLimit}),
    scheduled_at INTEGER NOT NULL UNIQUE CHECK(scheduled_at>0 AND scheduled_at%${exactMinute ? 60_000 : slotMs}=0),
    started_at INTEGER,
    finished INTEGER NOT NULL DEFAULT 0 CHECK(finished IN (0,1)),
    requests INTEGER NOT NULL DEFAULT 0 CHECK(requests BETWEEN 0 AND ${maxTrialRequests}))`,
  ] as const;
}

type TrialBinding = { TRIAL_DB?: D1Database };
export type TrialRun = {
  db: D1Database;
  slot: number;
  signal: AbortSignal;
  reserveRequest(): Promise<boolean>;
};

/** Local composition point. The packaged Worker has no collector or external target. */
export function createTrialWorker(
  collect?: (run: TrialRun) => Promise<void>,
  clock = Date.now,
  matchesSchedule = (event: { cron: string; scheduledTime: number }) =>
    event.cron === CRON && event.scheduledTime % slotMs === 0,
): ExportedHandler<TrialBinding> {
  return {
    fetch: () => new Response(null, { status: 404 }),
    async scheduled(controller, env) {
      const db = env.TRIAL_DB;
      const slot = controller.scheduledTime;
      if (!db || !collect) return;
      const started = clock();
      if (
        !Number.isSafeInteger(slot) ||
        !Number.isSafeInteger(started) ||
        slot <= 0 ||
        started < slot ||
        started - slot >= maxDelayMs ||
        !matchesSchedule(controller)
      )
        return;
      const signal = AbortSignal.timeout(workMs);
      // Claim before invoking any collector. Crashes do not refund capacity.
      const claim = await db
        .prepare(
          `UPDATE r10br2_slots SET started_at=?
           WHERE scheduled_at=? AND started_at IS NULL AND finished=0
           AND EXISTS(SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=0)`,
        )
        .bind(started, slot)
        .run();
      if (claim.meta.changes !== 1) return;
      const deadline = started + workMs;
      const reserveRequest = async () => {
        const now = clock();
        if (signal.aborted || now < started || now >= deadline) return false;
        const permit = await db
          .prepare(
            `UPDATE r10br2_slots SET requests=requests+1
             WHERE scheduled_at=? AND started_at=? AND finished=0 AND requests<?
             AND EXISTS(SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=0)`,
          )
          .bind(slot, started, maxTrialRequests)
          .run();
        return (
          permit.meta.changes === 1 && !signal.aborted && clock() < deadline
        );
      };
      try {
        if (!signal.aborted && clock() < deadline)
          await collect({ db, slot, signal, reserveRequest });
      } finally {
        await db
          .prepare(
            'UPDATE r10br2_slots SET finished=1 WHERE scheduled_at=? AND started_at=?',
          )
          .bind(slot, started)
          .run();
      }
    },
  };
}

export default createTrialWorker();
