export const trialRssPath = '/r10br2/rss.xml';
export const trialRss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>天文情報収集・合成試験</title>
<item><guid isPermaLink="false">r10br2-synthetic-01</guid>
<link>/r10br2/fixture-only</link><title>合成天文記録</title>
<description>管理された接続試験のための合成データです。</description></item>
</channel></rss>`;
export const trialRobots = `User-agent: *\nAllow: ${trialRssPath}\nDisallow: /\n`;

/** The route-less build serves only immutable synthetic documents. */
export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (
      !env.ENDPOINT_HOST ||
      url.host !== env.ENDPOINT_HOST ||
      request.method !== 'GET' ||
      url.protocol !== 'https:' ||
      url.search ||
      url.hash
    )
      return new Response(null, { status: 404 });
    const feed = url.pathname === trialRssPath;
    if (!feed && url.pathname !== '/robots.txt')
      return new Response(null, { status: 404 });
    return new Response(feed ? trialRss : trialRobots, {
      headers: {
        'Content-Type': feed
          ? 'application/rss+xml; charset=utf-8'
          : 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
} satisfies ExportedHandler<{ ENDPOINT_HOST?: string }>;
