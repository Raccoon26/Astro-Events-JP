import { maxTrialRequests, maxTrialRuns } from './trial-limits';

export const defaultTrialSlotMs = 3 * 60 * 60_000;

/** Dedicated trial D1 schema. Kept outside the application's migrations. */
export function trialSchemaFor(exactMinute: boolean, slotLimit = maxTrialRuns) {
  return [
    `CREATE TABLE r10br2_control (id INTEGER PRIMARY KEY CHECK(id=1),
    stopped INTEGER NOT NULL CHECK(stopped IN (0,1)))`,
    `CREATE TABLE r10br2_slots (
    ordinal INTEGER PRIMARY KEY CHECK(ordinal BETWEEN 1 AND ${slotLimit}),
    scheduled_at INTEGER NOT NULL UNIQUE CHECK(scheduled_at>0 AND scheduled_at%${exactMinute ? 60_000 : defaultTrialSlotMs}=0),
    started_at INTEGER,
    finished INTEGER NOT NULL DEFAULT 0 CHECK(finished IN (0,1)),
    requests INTEGER NOT NULL DEFAULT 0 CHECK(requests BETWEEN 0 AND ${maxTrialRequests}))`,
  ] as const;
}

const captureSchema = [
  "CREATE TABLE r10br4_arm (slot INTEGER PRIMARY KEY REFERENCES r10br2_slots(scheduled_at), armed_at INTEGER NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('https','pc-off')))",
  'CREATE TABLE r10br4_result (slot INTEGER PRIMARY KEY REFERENCES r10br2_slots(scheduled_at), result TEXT NOT NULL, completed_at INTEGER NOT NULL, v4 INTEGER, v6 INTEGER, capture_id TEXT)',
  'CREATE TABLE r10br4_quarantine (capture_id TEXT PRIMARY KEY, signed_body TEXT NOT NULL, parsed_items INTEGER NOT NULL)',
] as const;

export function workersDevTrialSchemaFor(slotLimit?: number) {
  return [...trialSchemaFor(true, slotLimit), ...captureSchema];
}
