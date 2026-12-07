import { digest } from '../../collection/text';
import { type ContentKind, contentKinds } from '../contracts';
import { isInstant } from '../decode';
import { contentId, plain, queryTerm } from './science';
import type { AstronomyCatalog, CatalogFilter } from './store';

const paramNames = new Set([
  'kind',
  'source',
  'from',
  'to',
  'verification',
  'q',
  'scope',
  'cursor',
  'limit',
]);
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
    },
  });

async function revalidated(request: Request, response: Response) {
  const candidate = request.headers.get('If-None-Match');
  const body = await response.text();
  const tag = '"' + (await digest(body)) + '"';
  const headers = new Headers(response.headers);
  headers.set('ETag', tag);
  if (candidate === tag) {
    headers.delete('Content-Type');
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { headers });
}

function cursor(value: string | null): CatalogFilter['cursor'] {
  if (!value) return null;
  const [at, id, ...rest] = value.split('~');
  if (!isInstant(at) || !contentId(id) || rest.length) throw new Error('query');
  return { at, id };
}
function filter(
  search: URLSearchParams,
  override?: ContentKind,
): CatalogFilter {
  const seen = new Set<string>();
  for (const [key, value] of search) {
    if (!paramNames.has(key) || seen.has(key) || !plain(value, 240))
      throw new Error('query');
    seen.add(key);
  }
  const kind = search.get('kind'),
    source = search.get('source'),
    from = search.get('from'),
    to = search.get('to');
  const kinds = kind ? kind.split(',') : override ? [override] : [];
  const verification = search.get('verification'),
    scope = search.get('scope'),
    rawLimit = search.get('limit') ?? '12';
  if (
    kinds.length > 12 ||
    !kinds.every((k) => contentKinds.some((c) => c === k)) ||
    new Set(kinds).size !== kinds.length ||
    (source !== null && !contentId(source)) ||
    (from !== null && !isInstant(from)) ||
    (to !== null && !isInstant(to)) ||
    (from !== null && to !== null && from >= to) ||
    (scope !== null && scope !== 'information') ||
    (verification !== null && verification !== 'verified') ||
    !/^(?:[1-9]|1[0-2])$/u.test(rawLimit)
  )
    throw new Error('query');
  const text = search.get('q');
  const term = text ? queryTerm(text) : null;
  if (term !== null && !plain(term, 240)) throw new Error('query');
  return {
    kinds: kinds as ContentKind[],
    source,
    from,
    to,
    term,
    objectId: null,
    cursor: cursor(search.get('cursor')),
    limit: Number(rawLimit),
  };
}
function encodeNext(
  page: NonNullable<Awaited<ReturnType<AstronomyCatalog['list']>>>,
) {
  return {
    ...page,
    next: page.next ? page.next.at + '~' + page.next.id : null,
  };
}

/** Isolated handler for contract tests. No exported Worker or public route is installed. */
export async function astronomyRead(
  request: Request,
  catalog: AstronomyCatalog,
): Promise<Response> {
  if (request.method !== 'GET') return reply({ error: 'method' }, 405);
  if (request.url.length > 2048) return reply({ error: 'query' }, 400);
  const u = new URL(request.url),
    p = u.pathname;
  const match =
    /^\/v1\/(content|objects)\/([A-Za-z0-9][A-Za-z0-9._-]{0,79})(\/related)?$/u.exec(
      p,
    );
  let query: CatalogFilter;
  const objectList = p === '/v1/objects',
    isSearch = p === '/v1/search';
  try {
    if (!match && p !== '/v1/content' && !objectList && !isSearch)
      return reply({ error: 'not-found' }, 404);
    if (match?.[3] && match[1] !== 'objects')
      return reply({ error: 'not-found' }, 404);
    if (match && !match[3] && u.searchParams.size) {
      const states = u.searchParams.getAll('state');
      if (
        states.length !== 1 ||
        u.searchParams.size !== 1 ||
        !['restricted', 'corrected', 'withdrawn', 'stale'].some(
          (s) => s === states[0],
        )
      )
        return reply({ error: 'query' }, 400);
      // A design preview hint never overrides current rights, expiry or the head.
      u.searchParams.delete('state');
    }
    query = filter(u.searchParams, objectList ? 'celestial-object' : undefined);
    if (
      (isSearch && !query.term) ||
      (objectList && query.kinds.some((k) => k !== 'celestial-object'))
    )
      return reply({ error: 'query' }, 400);
  } catch {
    return reply({ error: 'query' }, 400);
  }
  try {
    if (match?.[2]) {
      const id = match[2];
      const result = await catalog.detailResult(id);
      const detail = result.content;
      if (result.state === 'unavailable') {
        const failure = reply({ error: 'unavailable' }, 503);
        failure.headers.set('X-Astro-Catalog-Reason', result.reason);
        return failure;
      }
      if (
        !detail ||
        (match[1] === 'objects' && detail.kind !== 'celestial-object')
      ) {
        const marker =
          match[1] === 'content' && !match[3] ? await catalog.marker(id) : null;
        return marker
          ? reply({ fixture: true, ...marker }, 410)
          : reply({ error: 'not-found' }, 404);
      }
      if (!match[3]) return revalidated(request, reply(detail));
      query.objectId = id;
      if (query.term) return reply({ error: 'query' }, 400);
    }
    const listed = await catalog.list(query);
    return listed
      ? revalidated(request, reply(encodeNext(listed)))
      : reply({ error: 'unavailable' }, 503);
  } catch {
    return reply({ error: 'unavailable' }, 503);
  }
}
