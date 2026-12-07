import { randomUUID } from 'node:crypto';

export const workCosts = {
  events: {
    workerRequests: 1,
    d1Reads: 12_000,
    d1Writes: 500,
    d1Bytes: 2_000_000,
  },
  read: { workerRequests: 1, d1Reads: 600, d1Writes: 3, d1Bytes: 2048 },
  eventRead: { workerRequests: 1, d1Reads: 3000 },
  eventDelivery: {
    workerRequests: 1,
    d1Reads: 4_000,
    d1Writes: 100,
    d1Bytes: 65_536,
  },
  member: { workerRequests: 1, d1Reads: 1500, d1Writes: 120 },
  media: {
    workerRequests: 1,
    d1Reads: 1500,
    d1Writes: 120,
    r2Bytes: 900000,
    r2A: 4,
    r2B: 2,
  },
  mediaSweep: { workerRequests: 1, d1Reads: 2000, d1Writes: 500 },
  delivery: { workerRequests: 1, d1Reads: 2000, d1Writes: 40, d1Bytes: 24576 },
  admin: { workerRequests: 1, d1Reads: 2000, d1Writes: 150, d1Bytes: 65536 },
  ads: { workerRequests: 1, d1Reads: 400, d1Writes: 80 },
  adFlush: {
    workerRequests: 1,
    d1Reads: 1000,
    d1Writes: 400,
    d1Bytes: 32768,
  },
  backup: {
    workerRequests: 1,
    d1Reads: 125_000,
    d1Writes: 12,
    r2A: 1,
    r2B: 256,
  },
};

export function workBarrier() {
  let inFlight = 0,
    paused = false,
    drained;
  return {
    async run(action) {
      if (paused) return { state: 'stopped' };
      inFlight++;
      try {
        return await action();
      } finally {
        inFlight--;
        if (inFlight === 0) drained?.();
      }
    },
    async exclusive(action) {
      if (paused) throw Error('Checkpoint already in progress');
      paused = true;
      try {
        if (inFlight > 0)
          await new Promise((resolve) => {
            drained = resolve;
          });
        return await action();
      } finally {
        drained = undefined;
        paused = false;
      }
    },
  };
}

export function routeAccount(request, surface) {
  const path = new URL(request.url).pathname;
  const read = request.method === 'GET';
  if (surface === 'member') {
    const protection =
      request.method === 'DELETE' ||
      (request.method === 'PUT' &&
        /^\/v1\/members\/[^/]+\/block$/.test(path)) ||
      (request.method === 'POST' &&
        ['/v1/reports', '/v1/me/appeals'].includes(path));
    if (protection) return ['protection', workCosts.member];
    if (path.startsWith('/v1/photos/') && read)
      return ['member', { ...workCosts.read, r2B: 1 }];
    if (path.startsWith('/v1/uploads/')) return ['member', workCosts.media];
    return ['member', read ? workCosts.read : workCosts.member];
  }
  if (path === '/v1/admin/ads/creative')
    return [
      'ads',
      read ? workCosts.read : { ...workCosts.ads, r2A: 2, r2Bytes: 90_000 },
    ];
  if (
    path.startsWith('/v1/placements') ||
    path === '/v1/admin/ads' ||
    path === '/v1/admin/announcements'
  )
    return ['ads', read ? workCosts.read : workCosts.ads];
  if (path === '/v1/admin/telegram' || path === '/v1/admin/x-drafts')
    return ['delivery', workCosts.delivery];
  if (path.startsWith('/v1/admin/')) return ['admin', workCosts.admin];
  return ['science', workCosts.read];
}

export async function runWork(
  budget,
  lane,
  cost,
  action,
  { id = randomUUID(), actual, includedCatalogRead = false } = {},
) {
  const admitted = await budget.reserve(id, lane, cost, includedCatalogRead);
  if (admitted.state !== 'reserved') return admitted;
  try {
    const value = await action();
    const outcome =
      value?.state === 'uncertain'
        ? 'uncertain'
        : value?.state === 'failed' ||
            (value instanceof Response && !value.ok && value.status !== 304)
          ? 'failed'
          : 'completed';
    const receipt = await budget.settle(id, outcome, actual?.());
    if (receipt === 'overrun')
      return { state: 'limited', metric: 'account-overrun' };
    return { state: 'completed', value };
  } catch (error) {
    await budget.settle(id, 'uncertain');
    throw error;
  }
}

export const asResponse = (result) =>
  result.state === 'completed'
    ? result.value
    : Response.json(
        { error: { code: 'integration_' + result.state } },
        {
          status: 503,
          headers: { 'cache-control': 'private, no-store' },
        },
      );
