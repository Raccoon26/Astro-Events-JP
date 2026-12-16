export const trialMinuteMs = 60_000;
export const trialStartDelayMs = 120_000;
export const trialCollectionMs = 30_000;
export const controlTickMs = 3 * trialMinuteMs;
export const usageOffsets = {
  traffic: 4 * controlTickMs,
  queue: 3 * controlTickMs,
  d1: 2 * controlTickMs,
  storage: controlTickMs,
} as const;
export const splitProfileOffset = 5 * controlTickMs;
export const structuralOffsets = {
  roster: 10 * controlTickMs,
  'cron-a': 9 * controlTickMs,
  'cron-b': 8 * controlTickMs,
  'roster-check': 7 * controlTickMs,
  plan: 6 * controlTickMs,
  traffic: 5 * controlTickMs,
  queue: 4 * controlTickMs,
  d1: 3 * controlTickMs,
  storage: 2 * controlTickMs,
} as const;

/** Resolve the declared UTC tick even when the provider crosses a minute. */
export function resolveTrialTick(
  cron: string,
  reportedTime: number,
  cronFor: Readonly<Record<string, string>>,
) {
  if (!cron || !Number.isSafeInteger(reportedTime) || reportedTime <= 0)
    return null;
  const minute = Math.floor(reportedTime / trialMinuteMs) * trialMinuteMs;
  let matched: number | null = null;
  for (
    let slot = minute;
    reportedTime - slot <= trialStartDelayMs;
    slot -= trialMinuteMs
  ) {
    if (slot <= 0 || cronFor[slot] !== cron) continue;
    if (matched !== null) return null;
    matched = slot;
  }
  return matched;
}
