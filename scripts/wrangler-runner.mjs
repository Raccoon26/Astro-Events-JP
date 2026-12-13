import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  assertCloudflareAccount,
  cloudflareAccountId,
} from './cloudflare-account.mjs';
import { readConfig, validateWranglerOperation } from './cloudflare-policy.mjs';
import { assertNoLinks, preflight } from './path-policy.mjs';
import { wranglerFailure } from './wrangler-failure.mjs';
export function runWrangler(
  args,
  { capture = false, authorizedRemote = false, input } = {},
) {
  const state = preflight();
  validateWranglerOperation(args, authorizedRemote);
  if (authorizedRemote) {
    if (
      args.some((arg) =>
        /^(?:--(?:cwd|account-id)(?:=|$)|-c|--config=)/.test(arg),
      )
    )
      throw Error('CLOUDFLARE_CONFIG_OVERRIDE_FORBIDDEN');
    const overrides = args.flatMap((arg, i) =>
      arg === '--config' ? [args[i + 1]] : [],
    );
    if (overrides.length > 1)
      throw Error('CLOUDFLARE_CONFIG_OVERRIDE_FORBIDDEN');
    const file = overrides[0];
    if (
      overrides.length &&
      (typeof file !== 'string' || !file.endsWith('.json'))
    )
      throw Error('CLOUDFLARE_CONFIG_OVERRIDE_FORBIDDEN');
    if (file) assertNoLinks(file);
    const config = file ? JSON.parse(readFileSync(file, 'utf8')) : readConfig();
    assertCloudflareAccount(config.account_id);
    for (const env of Object.values(config.env ?? {})) {
      if (env.account_id !== undefined) assertCloudflareAccount(env.account_id);
    }
  }
  const env = {
    ...process.env,
    WRANGLER_SEND_METRICS: 'false',
    BROWSER: 'none',
    CI: 'true',
    ...(authorizedRemote ? { CLOUDFLARE_ACCOUNT_ID: cloudflareAccountId } : {}),
  };
  if (state.localDriveVerified)
    Object.assign(env, {
      TEMP: `${state.root}/temp`,
      TMP: `${state.root}/temp`,
      XDG_CACHE_HOME: `${state.root}/cache`,
      XDG_CONFIG_HOME: `${state.root}/tools/config`,
      WRANGLER_LOG_PATH: `${state.root}/logs/wrangler.log`,
    });
  const result = spawnSync(
    process.execPath,
    ['node_modules/wrangler/bin/wrangler.js', ...args],
    {
      env,
      encoding: 'utf8',
      timeout: 180000,
      ...(capture
        ? { input, maxBuffer: 8 * 1024 * 1024 }
        : { stdio: 'inherit' }),
    },
  );
  if (result.status !== 0) {
    const failure = wranglerFailure(result);
    const error = new Error(`WRANGLER_FAILED_${failure.category}`);
    error.safeDetails = failure;
    throw error;
  }
  return result.stdout;
}
