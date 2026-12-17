import { deepStrictEqual } from 'node:assert';
import { readFileSync } from 'node:fs';
import { assertCloudflareAccount } from './cloudflare-account.mjs';
import { ENVIRONMENTS, readConfig } from './cloudflare-policy.mjs';
import { runWrangler } from './wrangler-runner.mjs';

for (const target of ENVIRONMENTS)
  runWrangler([
    'deploy',
    '--dry-run',
    '--env',
    target,
    '--outdir',
    `dist/${target}`,
  ]);

const firstStagingConfig = 'wrangler.first-staging.json';
const baseline = readConfig();
const staging = baseline.env.staging;
assertCloudflareAccount(baseline.account_id);
deepStrictEqual(JSON.parse(readFileSync(firstStagingConfig, 'utf8')), {
  ...staging,
  $schema: baseline.$schema,
  account_id: baseline.account_id,
  compatibility_date: baseline.compatibility_date,
  send_metrics: baseline.send_metrics,
  main: 'src/staging.ts',
  analytics: { binding: 'ANALYTICS_SQL' },
  version_metadata: { binding: 'FIRST_STAGING_VERSION' },
  vars: {
    ...staging.vars,
    FIRST_STAGING_MODE: 'off',
    FIRST_STAGING_ACCOUNT: baseline.account_id,
    FIRST_STAGING_DATABASE_ID: staging.d1_databases[0].database_id,
    FIRST_NASA_ENABLED: 'false',
    FIRST_TELEGRAM_ENABLED: 'false',
  },
});
runWrangler([
  'deploy',
  '--dry-run',
  '--config',
  firstStagingConfig,
  '--outdir',
  'dist/first-staging',
]);
