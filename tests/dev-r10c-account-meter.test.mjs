import { expect, it, vi } from 'vitest';
import {
  conservativeD1,
  readTrialAccount,
  readTrialProfile,
  readTrialUsage,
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
  wrongDay = false,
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
      ];
    } else if (pathname.endsWith('/schedules')) {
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
        timestamp: '2026-12-11 13:59:59',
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

it('rejects topology covering another project before querying its schedules', async () => {
  const { fetcher, env } = services({ foreignWorker: true });
  await expect(
    readTrialProfile(scope, env, () => now, fetcher),
  ).rejects.toThrow('worker-list');
  expect(fetcher.mock.calls.some(([url]) => url.endsWith('/schedules'))).toBe(
    false,
  );
});

it('rejects a dashboard total for a different UTC day', async () => {
  const { fetcher, env } = services({ wrongDay: true });
  await expect(readTrialUsage(scope, env, () => now, fetcher)).rejects.toThrow(
    'd1-dashboard-scope',
  );
});
