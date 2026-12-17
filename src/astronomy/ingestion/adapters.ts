import { selectAll, selectOne } from 'css-select';
import type { AnyNode, Element } from 'domhandler';
import { parseBoundedHtml } from '../../collection/html';
import { decodeDocument } from '../../collection/text';
import { CollectionError } from '../../collection/types';
import { scanXmlEntries } from '../../collection/xml';
import type { ContentKind } from '../contracts';
import {
  dateEvidence,
  documentUrl,
  limits,
  nextPage,
  normalizeItem,
  object,
  pageLimit,
  type RawItem,
} from './normalize';
import type { ParseProfile } from './sources';

type Batch = { items: RawItem[]; next: string | null };
const ATOM = 'http://www.w3.org/2005/Atom';
const ARXIV = 'http://arxiv.org/schemas/atom';
const DC = 'http://purl.org/dc/elements/1.1/';
const MEDIA = 'http://search.yahoo.com/mrss/';
function invalid(): never {
  throw new CollectionError('parse-error');
}
function array(value: unknown, max = pageLimit): unknown[] {
  if (!Array.isArray(value) || value.length > max) invalid();
  return value;
}
const revisionSuffix = /v[1-9]\d*$/;

function rssOrAtom(body: string, profile: ParseProfile, base: URL): Batch {
  const scan = scanXmlEntries(body, { limits }, true);
  const rss = profile.adapter === 'rss';
  if (
    (rss && (scan.root !== 'rss' || scan.rootUri !== '')) ||
    (!rss && (scan.root !== 'feed' || scan.rootUri !== ATOM)) ||
    scan.truncated
  )
    invalid();
  const items = scan.entries.map((entry): RawItem => {
    if (
      entry.name !== (rss ? 'item' : 'entry') ||
      entry.uri !== (rss ? '' : ATOM)
    )
      invalid();
    function field(name: string, uri = rss ? '' : ATOM) {
      return entry.children
        .find((c) => c.name === name && c.uri === uri)
        ?.text.trim();
    }
    const link = rss
      ? field('link')
      : entry.children.find(
          (c) =>
            c.name === 'link' &&
            c.uri === ATOM &&
            (!c.attributes.rel || c.attributes.rel === 'alternate'),
        )?.attributes.href;
    const uri = field('id');
    const arxiv =
      profile.adapter === 'arxiv'
        ? uri?.match(
            /^https?:\/\/(?:export\.)?arxiv\.org\/abs\/((?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v[1-9]\d*)?)$/i,
          )?.[1]
        : undefined;
    if (profile.adapter === 'arxiv' && !arxiv) invalid();
    const media = entry.children.find(
      (c) => c.name === 'thumbnail' && c.uri === MEDIA,
    );
    return {
      key: arxiv?.replace(revisionSuffix, '') ?? (rss ? field('guid') : uri),
      url: arxiv ? 'https://arxiv.org/abs/' + arxiv : link,
      title: field('title'),
      original: rss
        ? field('description')
        : (field('summary') ?? field('content')),
      publisher: field('publisher', DC),
      creators: rss
        ? [field('creator', DC)]
        : entry.children
            .filter((c) => c.name === 'author' && c.uri === ATOM)
            .map(
              (c) =>
                c.children.find((n) => n.name === 'name' && n.uri === ATOM)
                  ?.text,
            ),
      published: field(rss ? 'pubDate' : 'published'),
      modified: rss ? field('modified', DC) : field('updated'),
      documentVersion: arxiv?.match(revisionSuffix)?.[0],
      correction: field('correction', DC),
      image: media ? { url: media.attributes.url } : undefined,
      detail: arxiv
        ? {
            identifiers: { doi: field('doi', ARXIV) ?? null, arxiv },
            review: 'preprint',
            publishedVersion: arxiv.match(revisionSuffix)?.[0] ?? null,
          }
        : undefined,
    };
  });
  if (scan.next !== null) return { items, next: scan.next };
  if (profile.adapter === 'arxiv' && Object.keys(scan.openSearch).length) {
    const o = scan.openSearch;
    if (
      ![o.startIndex, o.itemsPerPage, o.totalResults].every(
        (x) => typeof x === 'string' && /^\d{1,7}$/.test(x.trim()),
      )
    )
      invalid();
    const offset = Number(o.startIndex),
      size = Number(o.itemsPerPage),
      total = Number(o.totalResults);
    if (
      offset !== Number(base.searchParams.get('start') ?? 0) ||
      size > pageLimit ||
      items.length > size ||
      offset + items.length > total
    )
      invalid();
    if (offset + items.length < total) {
      if (items.length === 0) invalid();
      const next = new URL(base);
      next.searchParams.set('start', String(offset + items.length));
      return { items, next: next.href };
    }
  }
  return { items, next: null };
}

function linkFrom(value: unknown) {
  if (value === undefined) return null;
  const links = array(value, 10)
    .map(object)
    .filter((x) => x?.rel === 'next');
  if (
    links.length > 1 ||
    (links.length === 1 && typeof links[0]?.href !== 'string')
  )
    invalid();
  return (links[0]?.href as string | undefined) ?? null;
}
function apod(v: unknown): Batch {
  const row = object(v);
  if (
    !row ||
    typeof row.date !== 'string' ||
    dateEvidence(row.date)?.precision !== 'day' ||
    !['image', 'video'].includes(String(row.media_type))
  )
    invalid();
  const date = row.date;
  const url =
    'https://apod.nasa.gov/apod/ap' +
    date.slice(2).replaceAll('-', '') +
    '.html';
  return {
    next: null,
    items: [
      {
        key: date,
        url,
        title: row.title,
        original: row.explanation,
        published: date,
        image:
          row.media_type === 'image'
            ? {
                url: row.url,
                originalUrl: row.hdurl,
                pageUrl: url,
                credit: row.copyright,
                licenseHint: row.copyright ? 'copyrighted' : null,
              }
            : undefined,
      },
    ],
  };
}
function nasaLibrary(v: unknown): Batch {
  const collection = object(object(v)?.collection);
  if (!collection || collection.version !== '1.0') invalid();
  const items = array(collection.items).map((value): RawItem => {
    const item = object(value),
      entries = array(item?.data, 1),
      data = object(entries[0]);
    if (
      !data ||
      data.media_type !== 'image' ||
      typeof data.nasa_id !== 'string' ||
      !/^[-\w]{1,128}$/.test(data.nasa_id)
    )
      invalid();
    const links = array(item?.links ?? [], 10).map(object);
    const preview = links.find(
      (link) => link?.rel === 'preview' && link.render === 'image',
    );
    return {
      key: data.nasa_id,
      url: 'https://images.nasa.gov/details/' + data.nasa_id,
      title: data.title,
      original: data.description,
      published: data.date_created,
      publisher: data.center,
      creators: [data.photographer],
      image: preview
        ? {
            url: preview.href,
            pageUrl: 'https://images.nasa.gov/details/' + data.nasa_id,
            credit: data.secondary_creator ?? data.photographer,
            observatory: data.center,
          }
        : undefined,
    };
  });
  return { items, next: linkFrom(collection.links) };
}
function swpc(v: unknown, base: URL): Batch {
  const [header, ...rows] = array(v, 1025);
  if (
    JSON.stringify(header) !==
    JSON.stringify(['time_tag', 'Kp', 'a_running', 'station_count'])
  )
    invalid();
  const items = rows.slice(-pageLimit).map((value): RawItem => {
    const row = array(value, 4);
    if (
      row.length !== 4 ||
      typeof row[0] !== 'string' ||
      !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d{1,3})?$/.test(row[0]) ||
      typeof row[1] !== 'string' ||
      !/^\d(?:\.\d{1,2})?$/.test(row[1]) ||
      Number(row[1]) > 9
    )
      invalid();
    const timestamp = dateEvidence(row[0].replace(' ', 'T') + 'Z')?.value;
    if (!timestamp) invalid();
    return {
      key: timestamp,
      url: base.href,
      title: 'Planetary K-index',
      modified: timestamp,
      measurements: [
        { label: 'Kp', quantity: { value: Number(row[1]), unit: 'Kp' } },
      ],
      // Each point is an observation. The source provides no issue time or validity window.
    };
  });
  return { items, next: null };
}
function reference(v: unknown): Batch {
  const root = object(v);
  if (root?.schemaVersion !== 1) invalid();
  if (
    root.next !== undefined &&
    root.next !== null &&
    typeof root.next !== 'string'
  )
    invalid();
  return {
    items: array(root.entries).map((entry) => {
      const r = object(entry);
      if (
        !r ||
        typeof r.key !== 'string' ||
        r.detail === null ||
        r.detail === undefined
      )
        invalid();
      const image = object(r.image);
      return {
        key: r.key,
        url: r.url,
        title: r.title,
        original: r.original,
        language: r.language,
        publisher: r.publisher,
        creators: r.creators,
        published: r.published,
        modified: r.modified,
        documentVersion: r.documentVersion,
        correction: r.correction,
        measurements: r.measurements,
        detail: r.detail,
        image: image ?? undefined,
      };
    }),
    next: root.next ?? null,
  };
}
function html(body: string): Batch {
  const dom = parseBoundedHtml(body, { limits });
  const all = (tag: string) => selectAll<AnyNode, Element>(tag, dom);
  const meta = new Map<string, string>();
  for (const { attribs: a } of all('head meta')) {
    const key = (a.name ?? a.property)?.toLowerCase();
    if (key && a.content && !meta.has(key)) meta.set(key, a.content);
  }
  const first = (selector: string) =>
    selectOne<AnyNode, Element>(selector, dom);
  const canonical = all('head link').filter(
    (node) => node.attribs.rel?.toLowerCase() === 'canonical',
  );
  if (canonical.length !== 1 || !canonical[0]?.attribs.href) invalid();
  const page = canonical[0].attribs.href;
  function articleTime(property: 'datePublished' | 'dateModified') {
    const times = all(`article time[itemprop~="${property}"][datetime]`);
    if (times.length === 1) return times[0]?.attribs.datetime;
    return undefined;
  }
  const title = meta.get('og:title') ?? meta.get('citation_title');
  const summary = meta.get('description') ?? meta.get('og:description');
  return {
    next: null,
    items: [
      {
        url: page,
        key: meta.get('citation_doi'),
        title,
        original: summary,
        published:
          meta.get('article:published_time') ??
          meta.get('citation_publication_date') ??
          articleTime('datePublished'),
        modified:
          meta.get('article:modified_time') ?? articleTime('dateModified'),
        publisher: meta.get('citation_publisher') ?? meta.get('og:site_name'),
        language: first('html')?.attribs.lang,
        creators: [meta.get('author')],
        correction: meta.get('astro:correction'),
        image: {
          url: meta.get('og:image:secure_url') ?? meta.get('og:image'),
          pageUrl: page,
          credit: meta.get('image:credit'),
          licenseHint: meta.get('dc.rights'),
          instrument: meta.get('image:instrument'),
          observatory: meta.get('image:observatory'),
          captured: meta.get('image:captured'),
        },
      },
    ],
  };
}

function matchedMime(adapter: ParseProfile['adapter'], mime: string) {
  if (adapter === 'html-meta')
    return mime === 'text/html' || mime === 'application/xhtml+xml';
  if (['rss', 'atom', 'arxiv'].includes(adapter))
    return [
      'application/xml',
      'text/xml',
      'application/rss+xml',
      'application/atom+xml',
    ].includes(mime);
  return mime === 'application/json';
}

export function parseScienceDocument(
  input: string | Uint8Array,
  contentType: string,
  url: string,
  profile: ParseProfile,
  kind: ContentKind,
  signal?: AbortSignal,
) {
  const check = () => {
    if (signal?.aborted) throw new CollectionError('aborted');
  };
  check();
  if (
    !profile.kinds.includes(kind) ||
    !matchedMime(
      profile.adapter,
      contentType.split(';', 1)[0]?.trim().toLowerCase() ?? '',
    )
  )
    throw new CollectionError('unsupported-format');
  if (input.length > limits.maxBytes)
    throw new CollectionError('body-too-large');
  const base = documentUrl(url, profile);
  const body =
    typeof input === 'string' ? input : decodeDocument(input, contentType);
  if (new TextEncoder().encode(body).length > limits.maxBytes)
    throw new CollectionError('body-too-large');
  let batch: Batch;
  if (profile.adapter === 'html-meta') batch = html(body);
  else if (
    profile.adapter === 'rss' ||
    profile.adapter === 'atom' ||
    profile.adapter === 'arxiv'
  )
    batch = rssOrAtom(body, profile, base);
  else {
    let value: unknown;
    try {
      value = JSON.parse(body);
    } catch {
      invalid();
    }
    switch (profile.adapter) {
      case 'apod':
        batch = apod(value);
        break;
      case 'nasa-media':
        batch = nasaLibrary(value);
        break;
      case 'swpc-kp':
        batch = swpc(value, base);
        break;
      case 'reference-json':
        batch = reference(value);
        break;
    }
  }
  check();
  const items = batch.items.map((item) => {
    check();
    return normalizeItem(item, base, profile, kind);
  });
  check();
  return { items, nextUrl: nextPage(batch.next, base, profile) };
}
