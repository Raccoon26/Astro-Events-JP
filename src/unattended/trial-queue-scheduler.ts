export const trialStageSchema = `CREATE TABLE r10br5_stage (
  slot INTEGER PRIMARY KEY REFERENCES r10br2_slots(scheduled_at),
  generation INTEGER NOT NULL, armed_at INTEGER NOT NULL, deadline INTEGER NOT NULL,
  phase INTEGER NOT NULL DEFAULT 0 CHECK(phase BETWEEN 0 AND 7),
  rrset TEXT, v4 INTEGER NOT NULL DEFAULT 0, v6 INTEGER NOT NULL DEFAULT 0,
  robots_at INTEGER, fetched_at INTEGER, raw_type TEXT, raw_text TEXT, wire TEXT
)`;

type Phase = 0 | 2 | 4 | 6;
export type TrialQueueWork = { slot: number; generation: number; phase: Phase };
export type TrialQueueEnv = {
  TRIAL_DB?: D1Database;
  TRIAL_QUEUE?: {
    send(message: TrialQueueWork, options?: QueueSendOptions): Promise<unknown>;
  };
};
export function trialQueueScheduler(
  now = Date.now,
): ExportedHandler<TrialQueueEnv> {
  return {
    fetch: () => new Response(null, { status: 404 }),
    async scheduled(event, { TRIAL_DB: db, TRIAL_QUEUE: queue }) {
      const slot = Math.floor(event.scheduledTime / 60_000) * 60_000;
      const generation = now();
      if (
        !db ||
        !queue ||
        !Number.isSafeInteger(slot) ||
        slot <= 0 ||
        generation < slot ||
        generation - slot >= 5 * 60_000
      )
        return;
      const [, stage] = await db.batch([
        db
          .prepare(`UPDATE r10br2_slots SET started_at=?1
          WHERE scheduled_at=?2 AND started_at IS NULL AND finished=0
          AND EXISTS (SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=0)
          AND EXISTS (SELECT 1 FROM r10br4_arm WHERE slot=?2 AND mode='https'
            AND armed_at<=?2 AND armed_at>?2-1800000
            AND CAST(armed_at/86400000 AS INTEGER)=CAST(?2/86400000 AS INTEGER))`)
          .bind(generation, slot),
        db
          .prepare(`INSERT OR IGNORE INTO r10br5_stage(slot,generation,armed_at,deadline)
          SELECT s.scheduled_at,s.started_at,a.armed_at,s.started_at+30000
          FROM r10br2_slots s JOIN r10br4_arm a ON a.slot=s.scheduled_at
          WHERE s.scheduled_at=? AND s.started_at=? AND s.finished=0`)
          .bind(slot, generation),
      ]);
      // Once reserved, a failed or uncertain send leaves the slot incomplete.
      if (stage?.meta.changes === 1 && now() < generation + 30_000)
        await queue.send({ slot, generation, phase: 0 });
    },
  };
}
