import { expect, it, vi } from 'vitest';
import {
  conservativeD1,
  readTrialAccount,
  readTrialCronShard,
  readTrialProfile,
  readTrialRoster,
  readTrialUsage,
  readTrialUsagePart,
} from '../trials/r10c/account-meter';

const now = Date.parse('2026-12-11T14:00:00Z');
const scope = {
  db: '10000000-0000-4000-8000-000000000001',
  dbCount: 1,
  queue: 'd'.repeat(32),
};

function services({
  redirect = false,
  queueMissing = false,
  sampled = false,
  foreignWorker = false,
  scheduleDenied = false,
  pagination = false,
  invalidScript = false,
  wrongDay = false,
  storageTimestamp = '2026-12-11 13:59:59',
} = {}) {
  const fetcher = vi.fn(async (url, request) => {
    expect(request.redirect).toBe('manual');
    const { pathname } = new URL(url);
    let result;
    if (pathname.endsWith('/graphql')) {
      const body = JSON.parse(request.body);
      expect(body.variables.account).toBe('1514f5aa90cda572796a699965567bee');
      return Response.json({
        data: {
          viewer: {
            accounts: [
              {
                d1AnalyticsAdaptiveGroups: [
                  {
                    dimensions: {
                      date: wrongDay ? '2026-12-10' : '2026-12-11',
                    },
                    sum: { rowsRead: 90, rowsWritten: 25 },
                  },
                ],
              },
            ],
          },
        },
      });
    }
    if (pathname.endsWith('/usage/limit')) {
      if (redirect) return Response.redirect('https://redirect.invalid/', 302);
      result = {
        plan: 'free',
        status: 'normal',
        sample_rate: 1,
        limit: { unit: 'bytes', daily: 500_000_000 },
      };
    } else if (pathname.endsWith('/observability/usage')) {
      result = {
        events: 2,
        breakdown: [{ bin: '2026-12-11', eventSize: 230, count: 2 }],
      };
    } else if (pathname.endsWith('/subscriptions')) {
      result = [
        { rate_plan: { id: 'workers-free', public_name: 'Workers Free' } },
      ];
    } else if (pathname.endsWith('/scripts')) {
      result = [
        { id: 'astro-r10br2-trial' },
        ...(foreignWorker ? [{ id: 'other-project' }] : []),
        ...(invalidScript ? [{ id: 'outside/other' }] : []),
      ];
      if (pagination)
        return Response.json({
          success: true,
          result,
          result_info: { total_pages: 2 },
        });
    } else if (pathname.endsWith('/schedules')) {
      if (scheduleDenied && pathname.includes('other-project'))
        return new Response(null, { status: 403 });
      result = { schedules: [{ cron: 'test-cron' }] };
    } else if (pathname.endsWith('/metrics')) {
      result = { backlog_count: 0 };
    } else {
      throw Error('unexpected URL');
    }
    return Response.json({ success: true, result });
  });
  const query = vi.fn(async ({ query }) => {
    let row;
    if (query.includes('events.workersInvocations')) row = { requests: 80 };
    else if (query.includes('events.d1Queries'))
      row = { reads: 100, writes: 20 };
    else if (query.includes('events.queuesMessages'))
      row = { events: 0, operations: queueMissing ? null : 0 };
    else if (query.includes('states.d1Storage'))
      row = {
        databaseId: scope.db,
        databaseSizeBytes: 100_000,
        timestamp: storageTimestamp,
        sampleInterval: sampled ? 2 : 1,
      };
    else throw Error('unexpected query');
    return { rows: 1, data: [row] };
  });
  const env = {
    ANALYTICS_SQL: { query },
    R10C_OBS: 'test-read',
    R10C_READ: 'test-read',
  };
  return { fetcher, env };
}

it('composes current REST and SQL account evidence without replacing known zero use', async () => {
  const { fetcher, env } = services();
  expect(await readTrialAccount(scope, env, () => now, fetcher)).toEqual({
    plan: 'free',
    measuredAt: now,
    requests: 80,
    reads: 100,
    writes: 20,
    queueOps: 0,
    queueBacklog: 0,
    telemetryBytes: 230,
    cron: 1,
    accountDbBytes: 100_000,
    projectDbBytes: 100_000,
    trialDbBytes: 100_000,
  });
});

it.each([
  [{ redirect: true }, 'control-http'],
  [{ queueMissing: true }, 'usage-missing'],
  [{ sampled: true }, 'storage-sample'],
])(
  'fails closed when account evidence is unusable (%j)',
  async (mode, reason) => {
    const { fetcher, env } = services(mode);
    await expect(
      readTrialAccount(scope, env, () => now, fetcher),
    ).rejects.toThrow(reason);
  },
);

it('splits configuration and live usage, selecting the conservative daily D1 measures', async () => {
  const { fetcher, env } = services();
  expect(await readTrialProfile(scope, env, () => now, fetcher)).toEqual({
    plan: 'free',
    cron: 1,
    measuredAt: now,
  });
  expect(env.ANALYTICS_SQL.query).not.toHaveBeenCalled();
  fetcher.mockClear();
  expect(await readTrialUsage(scope, env, () => now, fetcher)).toMatchObject({
    reads: 100,
    writes: 25,
  });
  expect(
    fetcher.mock.calls.every(
      ([url]) => !url.includes('/scripts') && !url.includes('/subscriptions'),
    ),
  ).toBe(true);
  expect(
    conservativeD1(
      { reads: 32914, writes: 5495 },
      { reads: 9707, writes: 1573 },
    ),
  ).toEqual({ reads: 32914, writes: 5495 });
});

it('includes other projects in the account total using only schedule reads', async () => {
  const { fetcher, env } = services({ foreignWorker: true });
  expect(await readTrialProfile(scope, env, () => now, fetcher)).toMatchObject({
    cron: 2,
  });
  const remote = fetcher.mock.calls.filter(([url]) =>
    url.includes('other-project'),
  );
  expect(remote).toHaveLength(1);
  expect(remote[0][0]).toMatch(/\/scripts\/other-project\/schedules$/);
  expect(remote[0][1].method).toBeUndefined();
});

it('covers a canonical roster with two disjoint bounded schedule reads', async () => {
  const { fetcher, env } = services({ foreignWorker: true });
  const roster = (await readTrialRoster(scope, env, () => now, fetcher)).roster;
  expect(roster).toEqual(['astro-r10br2-trial', 'other-project']);
  fetcher.mockClear();
  for (const [shard, name] of [
    ['cron-a', roster[0]],
    ['cron-b', roster[1]],
  ]) {
    expect(
      await readTrialCronShard(scope, env, roster, shard, () => now, fetcher),
    ).toEqual({ measuredAt: now, cron: 1, rosterKey: roster.join(',') });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toMatch(
      new RegExp(`/scripts/${name}/schedules$`),
    );
    fetcher.mockClear();
  }
  await expect(
    readTrialCronShard(
      scope,
      env,
      [...roster].reverse(),
      'cron-a',
      () => now,
      fetcher,
    ),
  ).rejects.toThrow('worker-list');
  expect(fetcher).not.toHaveBeenCalled();
});

it.each([
  [{ foreignWorker: true, scheduleDenied: true }, 'control-http'],
  [{ pagination: true }, 'control-envelope'],
  [{ invalidScript: true }, 'worker-list'],
])(
  'never treats incomplete account schedule coverage as free capacity (%j)',
  async (mode, reason) => {
    const { fetcher, env } = services(mode);
    await expect(
      readTrialProfile(scope, env, () => now, fetcher),
    ).rejects.toThrow(reason);
  },
);

it('rejects a dashboard total for a different UTC day', async () => {
  const { fetcher, env } = services({ wrongDay: true });
  await expect(readTrialUsage(scope, env, () => now, fetcher)).rejects.toThrow(
    'd1-dashboard-scope',
  );
});

it('accepts the observed storage lag within the established 15-minute freshness limit', async () => {
  const { fetcher, env } = services({
    storageTimestamp: '2026-12-11 13:46:29',
  });
  await expect(
    readTrialUsagePart('storage', scope, env, () => now, fetcher),
  ).resolves.toMatchObject({ trialDbBytes: 100_000 });
});

it('rejects a storage sample outside the established freshness limit', async () => {
  const { fetcher, env } = services({
    storageTimestamp: '2026-12-11 13:44:59',
  });
  await expect(
    readTrialUsagePart('storage', scope, env, () => now, fetcher),
  ).rejects.toThrow('storage-sample');
  expect(fetcher).not.toHaveBeenCalled();
});

it.each([
  ['traffic', 1, 1, { requests: 80, telemetryBytes: 230 }],
  ['queue', 1, 1, { queueOps: 0, queueBacklog: 0 }],
  ['d1', 1, 1, { reads: 100, writes: 25 }],
  [
    'storage',
    0,
    1,
    { accountDbBytes: 100_000, projectDbBytes: 100_000, trialDbBytes: 100_000 },
  ],
])(
  'reads only the provider inputs for the %s invocation',
  async (phase, rest, queries, expected) => {
    const { env, fetcher } = services();
    expect(
      await readTrialUsagePart(phase, scope, env, () => now, fetcher),
    ).toEqual({
      measuredAt: now,
      ...expected,
    });
    expect(fetcher).toHaveBeenCalledTimes(rest);
    expect(env.ANALYTICS_SQL.query).toHaveBeenCalledTimes(queries);
  },
);
