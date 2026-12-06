import { astronomyRead } from '../astronomy/catalog/api';
import { contentId } from '../astronomy/catalog/science';
import { digest } from '../collection/text';
import type { PostKind } from '../domain';
import { bearer, HttpError, json, object } from '../membership/http';
import { FakeNotificationWire } from '../notifications/fake';
import type { PostStore } from '../posts/store';
import type { Lane } from './compose';
import type { EditorialStudio } from './studio';
import type { ScienceTelegram } from './telegram';

export type WorkshopPorts = {
  studio: EditorialStudio;
  delivery: ScienceTelegram;
  operatorHash: string;
  simulator: FakeNotificationWire;
  events?: Pick<PostStore, 'preview'>;
};

const existingKinds = [
  'observation',
  'open-day',
  'space',
  'lecture',
  'exhibition',
  'vtuber',
  'merchandise',
  'closure',
  'reopening',
  'cancellation',
  'postponement',
  'applications-open',
  'deadline',
] as const satisfies readonly PostKind[];

function lane(value: unknown): Lane {
  if (value !== 'x' && value !== 'telegram') throw Error('INVALID_CHANNEL');
  return value;
}
function id(value: unknown) {
  if (!contentId(value)) throw Error('INVALID_IDENTIFIER');
  return value;
}
function hex(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))
    throw Error('INVALID_FINGERPRINT');
  return value;
}
function revision(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw Error('INVALID_REVISION');
  return value;
}
async function operator(request: Request, expected: string) {
  const key = bearer(request);
  if (!key || !/^[a-f0-9]{64}$/.test(expected)) return false;
  const actual = await digest(key);
  let delta = 0;
  for (let i = 0; i < actual.length; i++)
    delta |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return delta === 0;
}

export async function workshop(request: Request, ports: WorkshopPorts) {
  const url = new URL(request.url);
  if (
    url.origin !== 'https://editorial.fixture.local' ||
    request.headers.has('cookie') ||
    request.headers.has('origin') ||
    url.search.length > 512 ||
    url.pathname.length > 210 ||
    !(await operator(request, ports.operatorHash))
  )
    return json({ error: { code: 'not_found' } }, 404);
  const { studio, delivery } = ports;
  try {
    if (request.method === 'GET') {
      if (
        url.pathname === '/v1/admin/x-drafts' ||
        url.pathname === '/v1/admin/notification-intents'
      )
        return json(await studio.overview());
      if (url.pathname === '/v1/admin/object-lookup') {
        const search = url.searchParams.get('q')?.trim();
        if (!search || search.length > 100)
          return json({ error: { code: 'invalid_query' } }, 400);
        if (!(await studio.budget()))
          return json({ error: { code: 'studio_budget' } }, 503);
        const read = new URL('https://editorial.fixture.local/v1/objects');
        read.searchParams.set('q', search);
        read.searchParams.set('limit', '8');
        const sample = await astronomyRead(new Request(read), studio.catalog);
        const data = (await sample.json()) as { items?: unknown[] };
        return json(
          { ...data, selectionRequired: (data.items?.length ?? 0) > 1 },
          sample.status,
        );
      }
      const related = /^\/v1\/admin\/object-lookup\/([^/]+)(\/related)?$/.exec(
        url.pathname,
      );
      if (related) {
        if (!(await studio.budget()))
          return json({ error: { code: 'studio_budget' } }, 503);
        return astronomyRead(
          new Request(
            'https://editorial.fixture.local/v1/objects/' +
              id(related[1]) +
              (related[2] ?? ''),
          ),
          studio.catalog,
        );
      }
      const draft = /^\/v1\/admin\/x-drafts\/([a-f0-9]{64})(\/similar)?$/.exec(
        url.pathname,
      );
      if (draft)
        return json(
          draft[2]
            ? await studio.relatedDrafts(hex(draft[1]))
            : await studio.preview(hex(draft[1])),
        );
      const event = /^\/v1\/admin\/event-drafts\/([^/]+)$/.exec(url.pathname);
      if (event && ports.events) {
        const kind = url.searchParams.get('kind');
        if (!existingKinds.some((value) => value === kind))
          return json({ error: { code: 'invalid_kind' } }, 400);
        return json(await ports.events.preview(id(event[1]), kind as PostKind));
      }
      return json({ error: { code: 'not_found' } }, 404);
    }
    if (request.method !== 'POST' && request.method !== 'PUT')
      return json({ error: { code: 'not_found' } }, 404);
    if (!url.pathname.startsWith('/v1/admin/'))
      return json({ error: { code: 'not_found' } }, 404);
    const input = await object(request);
    switch (url.pathname) {
      case '/v1/admin/x-drafts':
        return json(
          await studio.prepare(
            id(input.item),
            'x',
            input.personal === true,
            input.withdrawal === true,
          ),
        );
      case '/v1/admin/science-drafts':
        return json(
          await studio.prepare(
            id(input.item),
            lane(input.channel),
            false,
            input.withdrawal === true,
          ),
        );
      case '/v1/admin/draft-approval':
        return json({
          approved: await studio.approve(
            hex(input.draft),
            hex(input.fingerprint),
            'fixture-operator',
            input.thread === true,
          ),
        });
      case '/v1/admin/manual-publications':
        if (input.url !== null && typeof input.url !== 'string')
          return json({ error: { code: 'invalid_url' } }, 400);
        return json(
          await studio.recordPosted(
            hex(input.draft),
            hex(input.fingerprint),
            'fixture-operator',
            input.url,
          ),
        );
      case '/v1/admin/telegram-preferences':
        return json({
          changed: await delivery.preferences(
            id(input.recipient),
            id(input.chat),
            input.preferences,
            revision(input.expected),
          ),
        });
      case '/v1/admin/notification-intents':
        return json(
          await delivery.schedule(id(input.recipient), hex(input.draft)),
        );
      case '/v1/admin/notification-assembly':
        return json(await delivery.assemble(id(input.recipient)));
      case '/v1/admin/notification-simulation':
        return json(await delivery.dispatch(hex(input.part), ports.simulator));
      case '/v1/admin/notification-expiry':
        return json(await delivery.retireExpired());
      case '/v1/admin/notification-recovery':
        return json(await delivery.recover(hex(input.part)));
      case '/v1/admin/notification-reconcile':
        return json({
          reconciled: await delivery.reconcile(
            hex(input.part),
            revision(input.receipt),
            ports.simulator,
          ),
        });
      default:
        return json({ error: { code: 'not_found' } }, 404);
    }
  } catch (error) {
    if (error instanceof HttpError)
      return json({ error: { code: error.code } }, error.status);
    const message = error instanceof Error ? error.message : '';
    return json(
      {
        error: {
          code: message.includes('BUDGET')
            ? 'studio_budget'
            : 'workshop_rejected',
        },
      },
      message.includes('BUDGET') ? 503 : 400,
    );
  }
}
