import planEvidence from '../../data/cloudflare-plan-evidence.json';

const workers = [
  'astro-r10br2-trial',
  'astro-r10br5-processor',
  'astro-r10br2-fixture',
] as const;
const processor = workers[1];
const signingKey = 'TRIAL_SIGNING_KEY';
const endpoint = `https://api.cloudflare.com/client/v4/accounts/${planEvidence.accountId}/workers/scripts`;

type RequestMethod = 'GET' | 'PUT' | 'POST' | 'DELETE';
type Envelope<T> = {
  success?: boolean;
  result?: T;
  result_info?: { total_pages?: number };
};

async function editorCall<T>(
  get: typeof fetch,
  token: string,
  path: string,
  method: RequestMethod = 'GET',
  body?: string,
) {
  try {
    const response = await get(endpoint + path, {
      method,
      // Workers need manual redirect handling. The status check below rejects 3xx.
      redirect: 'manual',
      signal: AbortSignal.timeout(4_000),
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body }),
    });
    if (!response.ok) return null;
    const envelope: Envelope<T> = await response.json();
    return envelope?.success === true ? envelope : null;
  } catch {
    return null;
  }
}

/**
 * Reassert shutdown only after a terminal D1 latch. Two attempts are shared
 * across all invocations and consume reserved campaign overhead.
 */
export async function shutdownStoppedTrial(
  db: D1Database,
  token: string,
  clock = Date.now,
  fetcher = fetch,
): Promise<'verified' | 'unverified' | 'ineligible'> {
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) return 'ineligible';
  const now = clock();
  if (!Number.isSafeInteger(now) || now < 0) return 'ineligible';
  const reservation = await db
    .prepare(`UPDATE r10c_campaign_control SET shutdown_attempts=shutdown_attempts+1
      WHERE id=1 AND stopped=1 AND stopped_at IS NOT NULL AND stopped_at<=?
      AND shutdown_verified_at IS NULL AND shutdown_attempts<2 RETURNING id`)
    .bind(now)
    .first();
  if (!reservation) return 'ineligible';

  const inventory = await editorCall<{ id?: string }[]>(
    fetcher,
    token,
    '?per_page=100',
  );
  if (
    !Array.isArray(inventory?.result) ||
    inventory.result.length !== workers.length ||
    (inventory.result_info?.total_pages ?? 1) !== 1 ||
    workers.some((name) => !inventory.result?.some(({ id }) => id === name))
  )
    return 'unverified';

  const disables = await Promise.all(
    workers.flatMap((name) => [
      editorCall(fetcher, token, `/${name}/schedules`, 'PUT', '[]'),
      editorCall(
        fetcher,
        token,
        `/${name}/subdomain`,
        'POST',
        '{"enabled":false,"previews_enabled":false}',
      ),
    ]),
  );
  const keyPath = `/${processor}/secrets`;
  const keys = await editorCall<{ name?: string }[]>(fetcher, token, keyPath);
  if (!Array.isArray(keys?.result)) return 'unverified';
  const hadKey = keys.result.some(({ name }) => name === signingKey);
  const removed = hadKey
    ? await editorCall(fetcher, token, `${keyPath}/${signingKey}`, 'DELETE')
    : true;

  const finalStates = await Promise.all(
    workers.map(async (name) => {
      const [schedules, urls, secrets] = await Promise.all([
        editorCall<{ schedules?: unknown[] }>(
          fetcher,
          token,
          `/${name}/schedules`,
        ),
        editorCall<{ enabled?: boolean; previews_enabled?: boolean }>(
          fetcher,
          token,
          `/${name}/subdomain`,
        ),
        editorCall<{ name?: string }[]>(fetcher, token, `/${name}/secrets`),
      ]);
      return (
        Array.isArray(schedules?.result?.schedules) &&
        schedules.result.schedules.length === 0 &&
        urls?.result?.enabled === false &&
        urls.result.previews_enabled === false &&
        Array.isArray(secrets?.result) &&
        !secrets.result.some(({ name }) => name === signingKey)
      );
    }),
  );
  if (
    disables.some((response) => !response) ||
    !removed ||
    finalStates.some((state) => !state)
  )
    return 'unverified';

  await db
    .prepare(`UPDATE r10c_campaign_control SET shutdown_verified_at=?
    WHERE id=1 AND stopped=1 AND stopped_at IS NOT NULL AND shutdown_verified_at IS NULL`)
    .bind(clock())
    .run();
  return 'verified';
}

type StageShutdown = 'prepared' | 'verified' | 'unverified' | 'ineligible';

/** Disable external effects first. Keep the scheduled trigger for independent finalization. */
export async function shutdownStagedTrial(
  db: D1Database,
  token: string,
  clock = Date.now,
  fetcher = fetch,
  closeoutProbe = false,
): Promise<StageShutdown> {
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) return 'ineligible';
  const now = clock();
  if (!Number.isSafeInteger(now) || now < 0) return 'ineligible';
  const call = <T>(path: string, method?: RequestMethod, body?: string) =>
    editorCall<T>(fetcher, token, path, method, body);
  const control = closeoutProbe
    ? 'r10c_closeout_probe_control'
    : 'r10c_campaign_control';
  const reservation = await db
    .prepare(`UPDATE ${control}
    SET shutdown_prepare_attempts=shutdown_prepare_attempts+CASE WHEN shutdown_prepared_at IS NULL THEN 1 ELSE 0 END,
        shutdown_attempts=shutdown_attempts+CASE WHEN shutdown_prepared_at IS NOT NULL THEN 1 ELSE 0 END
    WHERE id=1 AND stopped=1 AND stopped_at IS NOT NULL AND stopped_at<=?
      AND shutdown_verified_at IS NULL AND
      ((shutdown_prepared_at IS NULL AND shutdown_prepare_attempts<2)
        OR (shutdown_prepared_at IS NOT NULL AND shutdown_attempts<2))
    RETURNING shutdown_prepared_at`)
    .bind(now)
    .first<{ shutdown_prepared_at: number | null }>();
  if (!reservation) return 'ineligible';
  const inventory = await call<{ id?: string }[]>('?per_page=100');
  if (
    !Array.isArray(inventory?.result) ||
    inventory.result.length !== workers.length ||
    (inventory.result_info?.total_pages ?? 1) !== 1 ||
    workers.some((name) => !inventory.result?.some(({ id }) => id === name))
  )
    return 'unverified';

  if (reservation.shutdown_prepared_at === null) {
    const confirmed = await Promise.all(
      workers.map(async (name) => {
        const domain = `/${name}/subdomain`;
        const keys = `/${name}/secrets`;
        type Address = { enabled?: boolean; previews_enabled?: boolean };
        const disabled = (state: Envelope<Address> | null) =>
          state?.result?.enabled === false &&
          state.result.previews_enabled === false;
        const disableAddress = async () => {
          // The fixture is the one approved public endpoint. Reassert its desired state
          // directly on shutdown, then verify both flags independently.
          if (
            name !== 'astro-r10br2-fixture' &&
            disabled(await call<Address>(domain))
          )
            return true;
          const write = await call(
            domain,
            'POST',
            '{"enabled":false,"previews_enabled":false}',
          );
          return write !== null && disabled(await call<Address>(domain));
        };
        const clearTrialKey = async () => {
          type Key = { name?: string };
          const current = await call<Key[]>(keys);
          if (!Array.isArray(current?.result)) return false;
          if (!current.result.some(({ name }) => name === signingKey))
            return true;
          if (
            name !== processor ||
            !(await call(`${keys}/${signingKey}`, 'DELETE'))
          )
            return false;
          const final = await call<Key[]>(keys);
          return (
            Array.isArray(final?.result) &&
            final.result.every(({ name }) => name !== signingKey)
          );
        };
        const [addressOff, keyOff] = await Promise.all([
          disableAddress(),
          clearTrialKey(),
        ]);
        return addressOff && keyOff;
      }),
    );
    if (confirmed.some((ok) => !ok)) return 'unverified';
    await db
      .prepare(`UPDATE ${control} SET shutdown_prepared_at=?
      WHERE id=1 AND stopped=1 AND stopped_at IS NOT NULL AND shutdown_prepared_at IS NULL`)
      .bind(clock())
      .run();
    return 'prepared';
  }

  const schedulesOff = await Promise.all(
    workers.map(async (name) => {
      const path = `/${name}/schedules`;
      type Schedules = { schedules?: unknown[] };
      // Only the dedicated scheduler is armed. Reassert the empty set on that
      // script after the durable stop, then require an independent readback.
      // Avoid writes on the two normally unscheduled scripts.
      if (name !== 'astro-r10br2-trial') {
        const current = await call<Schedules>(path);
        if (!Array.isArray(current?.result?.schedules)) return false;
        if (current.result.schedules.length === 0) return true;
      }
      const write = await call(path, 'PUT', '[]');
      if (!write) return false;
      const final = await call<Schedules>(path);
      return (
        Array.isArray(final?.result?.schedules) &&
        final.result.schedules.length === 0
      );
    }),
  );
  if (schedulesOff.some((ok) => !ok)) return 'unverified';
  await db
    .prepare(`UPDATE ${control} SET shutdown_verified_at=?
    WHERE id=1 AND stopped=1 AND stopped_at IS NOT NULL
      AND shutdown_prepared_at IS NOT NULL AND shutdown_verified_at IS NULL`)
    .bind(clock())
    .run();
  return 'verified';
}
