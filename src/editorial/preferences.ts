import {
  type ContentKind,
  contentKinds,
  type NotificationPreferences,
} from '../astronomy/contracts';

export type Cadence = NotificationPreferences['categories'][ContentKind];
export type SciencePreferences = NotificationPreferences & {
  dailyAt: string;
  weeklyAt: string;
  weeklyDay: number;
  minimumImportance: number;
};
export type MemberSciencePreferences = SciencePreferences & {
  correctionNotices: boolean;
  version: 1;
  channel: 'app-inbox';
};
const modes = ['off', 'immediate', 'daily', 'weekly'] as const;
const minute = 60000,
  day = 24 * 60 * minute,
  offset = 9 * 60 * minute;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
function isTime(value: unknown): value is string {
  return typeof value === 'string' && timePattern.test(value);
}
function minutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}
export function readPreferences(input: unknown): SciencePreferences | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const value = input as Record<string, unknown>;
  if (
    typeof value.enabled !== 'boolean' ||
    value.timeZone !== 'Asia/Tokyo' ||
    typeof value.revision !== 'number' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    value.revision > 1_000_000 ||
    !isTime(value.dailyAt) ||
    !isTime(value.weeklyAt) ||
    typeof value.weeklyDay !== 'number' ||
    !Number.isInteger(value.weeklyDay) ||
    value.weeklyDay < 1 ||
    value.weeklyDay > 7 ||
    typeof value.minimumImportance !== 'number' ||
    !Number.isInteger(value.minimumImportance) ||
    value.minimumImportance < 0 ||
    value.minimumImportance > 100 ||
    !value.categories ||
    typeof value.categories !== 'object' ||
    Array.isArray(value.categories)
  )
    return null;
  const categories = value.categories as Record<string, unknown>;
  if (
    Object.keys(categories).length !== contentKinds.length ||
    !contentKinds.every((k) => modes.includes(categories[k] as Cadence))
  )
    return null;
  let quietHours: SciencePreferences['quietHours'] = null;
  if (value.quietHours !== null) {
    if (
      !value.quietHours ||
      typeof value.quietHours !== 'object' ||
      Array.isArray(value.quietHours)
    )
      return null;
    const q = value.quietHours as Record<string, unknown>;
    if (
      !isTime(q.startLocal) ||
      !isTime(q.endLocal) ||
      q.startLocal === q.endLocal
    )
      return null;
    quietHours = { startLocal: q.startLocal, endLocal: q.endLocal };
  }
  return {
    enabled: value.enabled,
    timeZone: 'Asia/Tokyo',
    revision: value.revision,
    quietHours,
    categories: Object.fromEntries(
      contentKinds.map((k) => [k, categories[k]]),
    ) as SciencePreferences['categories'],
    dailyAt: value.dailyAt,
    weeklyAt: value.weeklyAt,
    weeklyDay: value.weeklyDay,
    minimumImportance: value.minimumImportance,
  };
}

export function readMemberPreferences(
  input: unknown,
): MemberSciencePreferences | null {
  if (
    !input ||
    typeof input !== 'object' ||
    !('channel' in input) ||
    input.channel !== 'app-inbox' ||
    !('version' in input) ||
    input.version !== 1 ||
    !('correctionNotices' in input) ||
    typeof input.correctionNotices !== 'boolean'
  )
    return null;
  const value = readPreferences(input);
  return value
    ? {
        ...value,
        correctionNotices: input.correctionNotices,
        version: 1,
        channel: 'app-inbox',
      }
    : null;
}

export function endOfQuiet(at: number, prefs: SciencePreferences) {
  if (!prefs.quietHours) return at;
  const local = at + offset;
  const midnight = Math.floor(local / day) * day;
  const min = Math.floor((local - midnight) / minute);
  const { startLocal, endLocal } = prefs.quietHours;
  const start = minutes(startLocal),
    end = minutes(endLocal);
  if (start < end)
    return min >= start && min < end ? midnight + end * minute - offset : at;
  if (min >= start) return midnight + day + end * minute - offset;
  return min < end ? midnight + end * minute - offset : at;
}

export function deliveryWindow(
  prefs: SciencePreferences,
  kind: ContentKind,
  importance: number,
  at: number,
) {
  const cadence = prefs.categories[kind];
  if (
    !prefs.enabled ||
    cadence === 'off' ||
    importance < prefs.minimumImportance
  )
    return null;
  if (cadence === 'immediate')
    return { cadence, due: endOfQuiet(at, prefs), key: 'immediate' };
  const local = at + offset,
    midnight = Math.floor(local / day) * day;
  let deadline =
    midnight +
    minutes(cadence === 'daily' ? prefs.dailyAt : prefs.weeklyAt) * minute;
  if (cadence === 'weekly') {
    const weekday = new Date(midnight).getUTCDay() || 7;
    deadline += ((prefs.weeklyDay - weekday + 7) % 7) * day;
  }
  if (deadline < local) deadline += (cadence === 'daily' ? 1 : 7) * day;
  const key = new Date(deadline).toISOString().slice(0, 10);
  return { cadence, key, due: endOfQuiet(deadline - offset, prefs) };
}
