import { readFile } from 'node:fs/promises';
import { assertCloudflareAccount } from './cloudflare-account.mjs';

const endpoint = 'https://api.cloudflare.com/client/v4';

export function observabilityBytes(result, utcStart) {
  const { events, breakdown } = result ?? {};
  if (!Number.isFinite(events) || events < 0 || !Array.isArray(breakdown))
    throw Error('R10C_OBSERVABILITY_BAD_RESULT');
  let observedEvents = 0;
  let bytes = 0;
  for (const row of breakdown) {
    // The API can omit the offset in its SQL timestamp when tz=UTC.
    const bin = row?.bin;
    const utcBin =
      typeof bin === 'string' &&
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(bin)
        ? `${bin.replace(' ', 'T')}Z`
        : bin;
    if (typeof utcBin !== 'string' || Date.parse(utcBin) !== utcStart)
      throw Error('R10C_OBSERVABILITY_BAD_BIN_TIME');
    if (!Number.isFinite(row.eventSize) || row.eventSize < 0)
      throw Error('R10C_OBSERVABILITY_BAD_BIN_SIZE');
    if (!Number.isFinite(row.count) || row.count < 0)
      throw Error('R10C_OBSERVABILITY_BAD_BIN_COUNT');
    observedEvents += row.count;
    bytes += row.eventSize;
  }
  if (
    !Number.isSafeInteger(Math.ceil(bytes)) ||
    Math.abs(events - observedEvents) > 0.001
  )
    throw Error('R10C_OBSERVABILITY_INCONSISTENT_TOTAL');
  return { events, bytes: Math.ceil(bytes), series: breakdown.length };
}

async function main() {
  const evidence = JSON.parse(
    await readFile(
      new URL('../data/cloudflare-plan-evidence.json', import.meta.url),
      'utf8',
    ),
  );
  assertCloudflareAccount(evidence.accountId);
  if (process.stdin.isTTY) throw Error('R10C_OBSERVABILITY_USE_DPAPI_HELPER');
  let token = '';
  for await (const bytes of process.stdin) {
    token += bytes.toString('utf8');
    if (token.length > 200) throw Error('R10C_OBSERVABILITY_BAD_CREDENTIAL');
  }
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token))
    throw Error('R10C_OBSERVABILITY_BAD_CREDENTIAL');
  const end = Date.now(),
    utcStart = Math.floor(end / 86_400_000) * 86_400_000;
  const query = new URLSearchParams({
    from: String(utcStart),
    to: String(end),
    tz: 'UTC',
  });
  const response = await fetch(
    `${endpoint}/accounts/${evidence.accountId}/workers/observability/usage?${query}`,
    {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    },
  );
  token = '';
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const codes = Array.isArray(body?.errors)
      ? body.errors
          .filter((error) => Number.isSafeInteger(error?.code))
          .map(({ code }) => code)
      : [];
    console.log(
      JSON.stringify({ connected: false, status: response.status, codes }),
    );
    process.exitCode = 1;
    return;
  }
  const body = await response.json();
  if (body.success !== true) throw Error('R10C_OBSERVABILITY_UNSUCCESSFUL');
  console.log(
    JSON.stringify({
      connected: true,
      status: response.status,
      observedAt: new Date(end).toISOString(),
      utcDay: new Date(utcStart).toISOString().slice(0, 10),
      ...observabilityBytes(body.result, utcStart),
    }),
  );
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    const code = /^R10C_OBSERVABILITY_[A-Z_]+$/.test(error?.message)
      ? error.message
      : 'R10C_OBSERVABILITY_READ_FAILED';
    console.error(code);
    process.exitCode = 1;
  }
}
