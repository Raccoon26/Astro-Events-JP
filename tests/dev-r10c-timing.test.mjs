import { expect, it } from 'vitest';
import { resolveTrialTick } from '../trials/r10c/timing';

const slot = Date.parse('2026-12-11T12:35:00Z');
const cron = '35,50 12 11 12 *';

it('identifies the original UTC slot through the inclusive 120-second start limit', () => {
  const manifest = { [slot]: cron, [slot + 900_000]: cron };
  for (const delay of [0, 48_000, 60_000, 119_999, 120_000]) {
    expect(resolveTrialTick(cron, slot + delay, manifest)).toBe(slot);
  }
  for (const delay of [-1, 120_001, 899_999, 86_400_000]) {
    expect(resolveTrialTick(cron, slot + delay, manifest)).toBeNull();
  }
  expect(resolveTrialTick('* * * * *', slot + 1, manifest)).toBeNull();
  expect(
    resolveTrialTick(cron, slot + 75_000, {
      ...manifest,
      [slot + 60_000]: cron,
    }),
  ).toBeNull();
});
