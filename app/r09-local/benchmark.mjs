import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { meterD1 } from '../../scripts/d1-meter.mjs';
import { preflight } from '../../scripts/path-policy.mjs';
import { runtime } from '../r06-local/runtime.mjs';

const baseline = process.argv.includes('--r09-baseline')
  ? '1d78646867938f7846531a3208ce2e5d49a3e211'
  : '3175337ff18dd3fa140df11925c2af1488b9c6e9';
const source = 'src/membership/posts.ts';
const owner = '10000000-0000-4000-8000-000000000001';
const viewer = '10000000-0000-4000-8000-000000000002';
const cases = [
  ['recent', '?kind=board'],
  ['popular', '?kind=board&order=popular'],
  ['deep-popular', '?kind=board&order=popular&cursor=30.2500'],
  ['filtered-search', '?kind=board&q=nebula&tag=sky'],
  ['gallery', '?kind=gallery'],
  ['saved-sparse', '?kind=board&saved=1'],
];
const root = preflight();
const samples = 24;

async function load(previous) {
  const contents = previous
    ? execFileSync('git', ['show', baseline + ':' + source], {
        encoding: 'utf8',
      })
    : null;
  const result = await build({
    entryPoints: [source],
    platform: 'node',
    bundle: true,
    format: 'esm',
    write: false,
    plugins: contents
      ? [
          {
            name: 'pinned-baseline',
            setup(plugin) {
              plugin.onLoad(
                { filter: /membership[\\/]posts\.ts$/ },
                (args) => ({
                  contents,
                  loader: 'ts',
                  resolveDir: path.dirname(args.path),
                }),
              );
            },
          },
        ]
      : [],
  });
  return import(
    'data:text/javascript;base64,' +
      Buffer.from(result.outputFiles[0].text).toString('base64')
  );
}

async function seed(db) {
  await db.batch([
    ...[owner, viewer].map((id, i) =>
      db
        .prepare(
          'INSERT INTO members(id,provider_uid,email,name,name_search) VALUES(?,?,?,?,?)',
        )
        .bind(
          id,
          'benchmark-' + i,
          'benchmark-' + i + '@example.invalid',
          '検証',
          '検証',
        ),
    ),
    db
      .prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<6000)
      INSERT INTO posts (id,member,kind,board,title,body,search,shooting,score,requested_key,request_hash,created)
      SELECT i,?1,CASE WHEN i%4=0 THEN 'gallery' ELSE 'board' END,'observation','Trial '||i,
      'Synthetic astronomy fixture '||i,CASE WHEN i%5=0 THEN 'nebula' ELSE 'cluster' END,'{}',i%101,'key-'||i,'fixture',i FROM n`)
      .bind(owner),
    db.prepare(
      "INSERT INTO tags(post,normalized,label) SELECT id,'sky','Sky' FROM posts WHERE id%5=0",
    ),
    db
      .prepare(
        "INSERT INTO photos(id,member,purpose,post,state,digest,width,height,bytes,created,lease_until) SELECT 'fixture-'||id,?1,'gallery',id,'ready','sha-'||id,640,480,4096,id,id FROM posts WHERE kind='gallery'",
      )
      .bind(owner),
    db
      .prepare(
        "INSERT INTO saved(member,kind,target) SELECT ?1,'post',CAST(id AS TEXT) FROM posts WHERE id%139=0",
      )
      .bind(viewer),
  ]);
}

function stats(all) {
  const percentile = (key, p) => {
    const sorted = all.map((m) => m[key]).sort((a, b) => a - b);
    return Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(3));
  };
  return {
    samples: all.length,
    wallMs: [0.5, 0.95, 0.99].map((p) => percentile('wallMs', p)),
    cpuUs: [0.5, 0.95, 0.99].map((p) => percentile('cpuUs', p)),
    rowsRead: percentile('rowsRead', 0.5),
    rowsWritten: percentile('rowsWritten', 0.5),
    statements: percentile('queries', 0.5),
    bytes: percentile('bytes', 0.5),
  };
}

const [oldModule, newModule] = await Promise.all([load(true), load(false)]);
const fixture = await runtime({
  identity: () => new Response(null, { status: 404 }),
});
try {
  await seed(fixture.db);
  const table = [];
  for (const [scenario, search] of cases) {
    const byVariant = [[], []];
    const plans = [[], []];
    const url = new URL('http://localhost/v1/posts' + search);
    for (let i = -2; i < samples; i++) {
      let baselineResponse;
      for (const variant of i % 2 === 0 ? [0, 1] : [1, 0]) {
        const meter = meterD1(fixture.db);
        const explain = [];
        const wrapped = {
          prepare(sql) {
            const statement = meter.db.prepare(sql);
            if (i < 0) {
              const bind = statement.bind;
              statement.bind = (...args) => {
                explain.push([sql, args]);
                return bind(...args);
              };
            }
            return statement;
          },
        };
        const start = performance.now();
        const cpu = process.cpuUsage();
        const response = await [oldModule, newModule][variant].listPosts(
          { DB: wrapped },
          url,
          viewer,
        );
        const body = await response.text();
        const used = process.cpuUsage(cpu);
        if (baselineResponse === undefined) baselineResponse = body;
        else assert.equal(body, baselineResponse);
        if (i === -2)
          for (const [sql, args] of explain) {
            const plan = await fixture.db
              .prepare('EXPLAIN QUERY PLAN ' + sql)
              .bind(...args)
              .all();
            plans[variant].push(plan.results.map((step) => step.detail));
          }
        if (i >= 0)
          byVariant[variant].push({
            ...meter.usage,
            bytes: Buffer.byteLength(body),
            wallMs: performance.now() - start,
            cpuUs: used.user + used.system,
          });
      }
    }
    table.push({
      scenario,
      baseline: stats(byVariant[0]),
      optimized: stats(byVariant[1]),
      plans,
    });
  }
  const outcome = {
    baseline,
    fixtureOnly: true,
    remoteCpuMeasured: false,
    cpuProcess: 'Node harness; workerd child excluded',
    fixtureHash: createHash('sha256')
      .update(JSON.stringify(cases))
      .digest('hex'),
    posts: 6000,
    concurrency: 1,
    percentileOrder: ['p50', 'p95', 'p99'],
    table,
  };
  if (root.localDriveVerified) {
    const folder = mkdtempSync(path.join(root.root, 'reports/dev-r09-query-'));
    writeFileSync(
      path.join(folder, 'benchmark.json'),
      JSON.stringify(outcome, null, 2) + '\n',
      { flag: 'wx' },
    );
    console.log(folder);
  }
  console.log(JSON.stringify(outcome));
} finally {
  await fixture.emulator.dispose();
}
