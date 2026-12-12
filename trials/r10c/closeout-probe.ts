import { trialMinuteMs, trialStartDelayMs } from './timing';

/** Install a single stopped clock-only probe beside the preserved collection ledger. */
export async function prepareCloseoutProbe(
  db: D1Database,
  opensAt: number,
  now = Date.now(),
) {
  const offset = 3 * trialMinuteMs;
  const ticks = [0, 1, 2, 3].map((i) => opensAt + i * offset);
  const opening = new Date(opensAt);
  const last = ticks.at(-1) ?? 0;
  if (
    !Number.isSafeInteger(opensAt) ||
    !Number.isSafeInteger(now) ||
    now < 0 ||
    opensAt % trialMinuteMs !== 0 ||
    opensAt - now < 20 * trialMinuteMs ||
    opensAt - now > 120 * trialMinuteMs ||
    Math.floor(last / (60 * trialMinuteMs)) !==
      Math.floor(opensAt / (60 * trialMinuteMs))
  )
    throw Error('INVALID_CLOSEOUT_PROBE_WINDOW');
  const minutes = ticks.map((at) => new Date(at).getUTCMinutes()).join(',');
  const cron = `${minutes} ${opening.getUTCHours()} ${opening.getUTCDate()} ${opening.getUTCMonth() + 1} *`;
  await db.batch([
    db.prepare(`CREATE TABLE r10c_closeout_probe_control (
      id INTEGER PRIMARY KEY CHECK(id=1),
      opens_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      closeout_at INTEGER NOT NULL,
      stopped INTEGER NOT NULL CHECK(stopped=1),
      stopped_at INTEGER NOT NULL,
      shutdown_prepare_attempts INTEGER NOT NULL DEFAULT 0,
      shutdown_attempts INTEGER NOT NULL DEFAULT 0,
      shutdown_prepared_at INTEGER,
      shutdown_verified_at INTEGER
    )`),
    db.prepare(`CREATE TABLE r10c_closeout_probe_ticks (
      at INTEGER PRIMARY KEY, slot INTEGER NOT NULL CHECK(slot=0),
      phase TEXT NOT NULL CHECK(phase='stop'), cron TEXT NOT NULL
    )`),
    db
      .prepare(`INSERT INTO r10c_closeout_probe_control
        (id, opens_at, expires_at, closeout_at, stopped, stopped_at)
        VALUES (1,?1,?2,?1,1,(
          SELECT stopped_at FROM r10c_campaign_control
          WHERE id=1 AND stopped=1 AND shutdown_verified_at IS NOT NULL
            AND expires_at<=?3
            AND EXISTS (SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=1)
        ))`)
      .bind(opensAt, last + trialStartDelayMs + 1, now),
    ...ticks.map((at) =>
      db
        .prepare("INSERT INTO r10c_closeout_probe_ticks VALUES (?,0,'stop',?)")
        .bind(at, cron),
    ),
  ]);
  return { opensAt, ticks, cron };
}
