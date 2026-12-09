import { type AccountObservation, CRON } from '../operations/policy';
import type { ScheduledCollector, ScheduledSource } from './runner';

export type DailyLimit = 'workers' | 'd1-reads' | 'd1-writes' | 'queues';
export type PersistentHold =
  | 'storage'
  | 'cpu'
  | 'memory'
  | 'authentication'
  | 'emergency-stop';

export interface RehearsalControls {
  account: AccountObservation | null;
  // Durable evidence from a trusted controller, never from an inbound request.
  dailyLimit?: { resource: DailyLimit; observedAt: number };
  hold?: PersistentHold;
}

const dayMs = 86_400_000;
const slotMs = dayMs / 8;

/** A scheduled event can run one synthetic lane in the current slot only. */
export async function rehearseCloudflareSlot(
  scheduled: { cron: string; scheduledTime: number },
  target: ScheduledSource,
  controls: RehearsalControls,
  collector: ScheduledCollector,
  now: number,
  signal: AbortSignal,
) {
  const { cron, scheduledTime } = scheduled;
  if (
    cron !== CRON ||
    !Number.isSafeInteger(now) ||
    !Number.isSafeInteger(scheduledTime) ||
    scheduledTime <= 0 ||
    Math.floor(now / slotMs) * slotMs !== scheduledTime
  )
    return { state: 'blocked', code: 'missed-slot' } as const;
  if (controls.hold) return { state: 'blocked', code: controls.hold } as const;
  const limit = controls.dailyLimit;
  if (limit) {
    if (
      !Number.isSafeInteger(limit.observedAt) ||
      limit.observedAt <= 0 ||
      limit.observedAt > now
    )
      return { state: 'blocked', code: 'metrics-unavailable' } as const;
    const nextDay = (Math.floor(limit.observedAt / dayMs) + 1) * dayMs;
    if (scheduledTime < nextDay)
      return {
        state: 'blocked',
        code: 'daily-limit',
        resource: limit.resource,
        nextSlot: new Date(nextDay).toISOString(),
      } as const;
  }
  const evidence = controls.account;
  if (
    evidence?.provenance !== 'fixture' ||
    !(Date.parse(evidence.checkedAt) >= scheduledTime)
  )
    return { state: 'blocked', code: 'metrics-unavailable' } as const;
  // The existing collector enforces fresh budgets, approval, lease and HTTP bounds.
  return collector.tick(target, scheduledTime, evidence, signal);
}
