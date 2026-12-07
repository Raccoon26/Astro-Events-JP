import {
  type AccountObservation,
  assess,
  COSTS,
  STRUCTURAL,
} from '../../operations/policy';

export type Observation = () => AccountObservation | null;
export const caps = { writes: 16, reads: 160 };
const write = {
  ...STRUCTURAL,
  reads: 800,
  writes: 300,
  databaseBytes: 200_000,
};
export const catalogReadCost = {
  ...STRUCTURAL,
  reads: 600,
  writes: 3,
  databaseBytes: 2048,
};
const read = catalogReadCost;

export function catalogAllowance(
  evidence: AccountObservation | null,
  used: { writes: number; reads: number },
  operation: 'writes' | 'reads',
  now: number,
) {
  if (evidence?.provenance !== 'fixture' || used[operation] >= caps[operation])
    return false;
  const c = COSTS.collect;
  // Reserve the full separate R02 (16 per lane) and R03 parsing allowances.
  const baseline = {
    requests: 32 * 3 + 24,
    reads: 32 * c.reads + 24 * 1500,
    writes: 32 * c.writes + 24 * 100,
    databaseBytes: 32 * 2_000_000 + 24 * 512 * 1024,
    telemetry: 56 * c.telemetry,
  };
  const prior = {
    requests:
      baseline.requests +
      used.writes * write.requests +
      used.reads * read.requests,
    reads: baseline.reads + used.writes * write.reads + used.reads * read.reads,
    writes:
      baseline.writes + used.writes * write.writes + used.reads * read.writes,
    databaseBytes:
      baseline.databaseBytes +
      used.writes * write.databaseBytes +
      used.reads * read.databaseBytes,
    telemetry:
      baseline.telemetry +
      used.writes * write.telemetry +
      used.reads * read.telemetry,
  };
  return assess(evidence, prior, operation === 'writes' ? write : read, now)
    .allowed;
}
