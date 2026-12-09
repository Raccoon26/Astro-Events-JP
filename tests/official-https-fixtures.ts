import type { ParseProfile } from '../src/astronomy/ingestion/sources';
import { officialRssScope } from '../src/unattended/official-https-rehearsal';
import { approvalFixture, sourceFixture } from './collection-fixtures';

export const fixtureSource = {
  ...sourceFixture('rss'),
  id: officialRssScope.sourceId,
  officialUrl: officialRssScope.url,
  allowedHosts: ['example.org'],
  evidenceUrl: 'https://example.org/',
};
export const fixtureApproval = {
  ...approvalFixture(fixtureSource),
  operatorEvidenceUrl: 'https://example.org/about',
  termsEvidenceUrl: 'https://example.org/terms',
  scopePaths: ['/astronomy.rss'],
};
export const fixtureProfile: ParseProfile = {
  adapter: 'rss',
  kinds: ['news'],
  documentOrigin: 'https://example.org',
  documentPaths: ['/astronomy.rss'],
  referenceHosts: ['example.org'],
  imageHosts: [],
  pageParameters: {},
  sourceClass: 'institutional-release',
};
export const feed = `<rss version="2.0"><channel><title>合成資料</title>
  <item><guid>fixture-1</guid><link>https://example.org/news/1</link>
  <title>合成天文記録</title><description>合成試験の記録です。</description></item>
</channel></rss>`;
export const sameDns: { a: string[]; aaaa: string[] } = {
  a: ['93.184.216.34'],
  aaaa: [],
};
export const feedResponse = (body = feed, headers: HeadersInit = {}) => {
  const fields = new Headers(headers);
  if (!fields.has('Content-Type'))
    fields.set('Content-Type', 'application/rss+xml; charset=utf-8');
  return new Response(body, { headers: fields });
};
