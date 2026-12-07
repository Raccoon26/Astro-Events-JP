import { reject } from '../membership/http';

export const roles = [
  'system',
  'source',
  'science',
  'editor',
  'rights',
  'community',
  'promotion',
] as const;
export type Role = (typeof roles)[number];
export type Actor = {
  id: string;
  name: string;
  role: Role;
  authenticated: number;
  digest: string;
};

export const areas = {
  dashboard: roles,
  sources: ['source', 'system'],
  content: ['editor', 'science', 'rights', 'system'],
  'science-review': ['science', 'editor'],
  rights: ['rights', 'editor'],
  corrections: ['editor', 'science', 'rights'],
  'object-lookup': ['editor', 'science'],
  community: ['community'],
  moderation: ['community'],
  telegram: ['editor', 'system'],
  'x-drafts': ['editor'],
  ads: ['promotion', 'system'],
  announcements: ['promotion', 'system'],
  budget: ['system'],
  staff: ['system'],
  audit: ['system'],
  emergency: ['system'],
} as const satisfies Record<string, readonly Role[]>;

export type Area = keyof typeof areas;

export function permits(actor: Actor, area: Area) {
  return (areas[area] as readonly Role[]).includes(actor.role);
}

export function requireArea(actor: Actor, area: Area) {
  if (!permits(actor, area)) reject(403, 'staff_forbidden');
}

export function requireRole(actor: Actor, ...allowed: Role[]) {
  if (!allowed.includes(actor.role)) reject(403, 'staff_forbidden');
}

export function requireRecent(actor: Actor, now: number) {
  if (now < actor.authenticated || now - actor.authenticated > 300_000)
    reject(403, 'recent_passkey_required');
}

export function sql(
  db: D1Database,
  query: string,
  ...args: (string | number | null)[]
) {
  return db.prepare(query).bind(...args);
}

export function audit(
  db: D1Database,
  actor: string,
  event: string,
  target: string,
  reason: string,
  now: number,
  changed = false,
) {
  return sql(
    db,
    `INSERT INTO r08_audit(actor,event,target,reason,at)
    SELECT ?,?,?,?,? ${changed ? 'WHERE changes()=1' : ''}`,
    actor,
    event,
    target,
    reason,
    now,
  );
}
