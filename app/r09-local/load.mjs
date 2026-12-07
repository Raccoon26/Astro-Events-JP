import { mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { preflight } from '../../scripts/path-policy.mjs';
import { isolatedIntegration } from './runtime.mjs';

const { root, localDriveVerified } = preflight();
if (!localDriveVerified)
  throw Error('Run the local load exercise from the E checkout');

const populations = [
  { name: 'small', mau: 100, count: 96, concurrent: 1 },
  { name: 'planned', mau: 5000, count: 384, concurrent: 4 },
  { name: 'peak', mau: 10000, count: 768, concurrent: 8 },
];
const paths = [
  '/v1/content?limit=6',
  '/v1/content/r07-news',
  '/v1/objects?limit=4',
];
const percentiles = (samples) => {
  const sorted = [...samples].sort((a, b) => a - b);
  return [0.5, 0.95, 0.99, 1].map((p) =>
    Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(3)),
  );
};
const results = [];
for (const population of populations) {
  const fixture = await isolatedIntegration({ all: true });
  try {
    const base = 'https://r09-load.invalid';
    const tags = new Map();
    for (const pathname of paths) {
      const response = await fixture.read(new Request(base + pathname));
      if (response.status !== 200) throw Error('Fixture warmup failed');
      const tag = response.headers.get('etag');
      if (!tag) throw Error('Expected ETag for the load exercise');
      tags.set(pathname, tag);
      await response.arrayBuffer();
    }
    const samples = [],
      status = {};
    let bytes = 0,
      work = 0,
      rss = process.memoryUsage.rss();
    const start = performance.now(),
      cpu = process.cpuUsage();
    await Promise.all(
      Array.from({ length: population.concurrent }, async () => {
        while (work < population.count) {
          const index = work++,
            pathname = paths[index % paths.length];
          const revalidate = (index & 1) === 1;
          const request = new Request(base + pathname, {
            ...(revalidate
              ? { headers: { 'If-None-Match': tags.get(pathname) } }
              : {}),
          });
          const first = performance.now();
          try {
            const response = await fixture.read(request);
            bytes += (await response.arrayBuffer()).byteLength;
            status[response.status] = (status[response.status] ?? 0) + 1;
          } catch {
            status.error = (status.error ?? 0) + 1;
          }
          samples.push(performance.now() - first);
          rss = Math.max(rss, process.memoryUsage.rss());
        }
      }),
    );
    const durationMs = performance.now() - start;
    const hostCpu = process.cpuUsage(cpu);
    results.push({
      ...population,
      status,
      bytes,
      rssPeakSampled: rss,
      durationMs,
      rate: (population.count * 1000) / durationMs,
      nodeProcessCpuUs: hostCpu.user + hostCpu.system,
      latencyMs: percentiles(samples),
    });
    const known = (status[200] ?? 0) + (status[304] ?? 0) + (status[503] ?? 0);
    if (known !== population.count)
      throw Error('Unexpected local workload status');
  } finally {
    await fixture.close();
  }
}

const report = {
  mode: 'local-synthetic',
  elapsedAndCpuDoNotIncludeCloudflareMetrics: true,
  cpuProcess: 'Node harness, excludes workerd child',
  percentileOrder: ['p50', 'p95', 'p99', 'max'],
  results,
};
const file = path.join(
  mkdtempSync(path.join(root, 'reports/dev-r09-load-')),
  'load.json',
);
writeFileSync(file, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(file);
console.log(JSON.stringify(report));
