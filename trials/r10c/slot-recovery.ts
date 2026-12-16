import planEvidence from '../../data/cloudflare-plan-evidence.json';

export type Deferral = 'metrics' | 'storage' | 'cpu' | 'network' | 'auth';

export class DeferredSlot extends Error {
  constructor(
    readonly reason: Deferral,
    message: string,
  ) {
    super(message);
  }
}

export const transientCollectionResult = (result: string) =>
  [
    'timeout',
    'aborted',
    'network-error',
    'rate-limited',
    'temporary-server-error',
    'http-408',
    'http-429',
    'http-500',
    'http-502',
    'http-503',
    'http-504',
  ].includes(result);

// Structural schedules do not use the legacy profile fields. A deferral keeps
// the permit, quarantine and metering evidence intact in their existing rows.
export async function recordDeferral(
  db: D1Database,
  generation: number,
  slot: number,
  now: number,
  reason: Deferral,
) {
  const row = await db
    .prepare(`INSERT INTO r10c_supervisor_meter(slot,generation,account,started_at,profile_payload)
    SELECT s.at,c.opens_at,?4,?2,?5 FROM r10c_campaign_control c JOIN r10c_campaign_slots s ON s.at=?3
    WHERE c.id=1 AND c.opens_at=?1 AND c.stopped=0 AND c.stopped_at IS NULL AND c.expires_at>?2
    ON CONFLICT(slot) DO UPDATE SET profile_payload=excluded.profile_payload
    WHERE r10c_supervisor_meter.generation=excluded.generation AND r10c_supervisor_meter.account=excluded.account
      AND r10c_supervisor_meter.profile_started_at IS NULL AND r10c_supervisor_meter.profile_payload IS NULL
    RETURNING (SELECT p.profile_payload FROM r10c_supervisor_meter p JOIN r10c_campaign_slots prev ON prev.at=p.slot
      WHERE prev.ordinal=(SELECT ordinal-1 FROM r10c_campaign_slots WHERE at=?3)
        AND p.generation=?1 AND p.account=?4) AS previous`)
    .bind(generation, now, slot, planEvidence.accountId, `deferred:${reason}`)
    .first<{ previous: string | null }>();
  return reason === 'auth' && row?.previous === 'deferred:auth';
}
