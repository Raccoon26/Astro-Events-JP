import { readFileSync } from 'node:fs';
import { assertCloudflareAccount } from './cloudflare-account.mjs';
import {
  assertMigrationIntegrity,
  readConfig,
  validateBindings,
} from './cloudflare-policy.mjs';
import { preflight } from './path-policy.mjs';

preflight();
assertCloudflareAccount(
  JSON.parse(readFileSync('data/cloudflare-plan-evidence.json', 'utf8'))
    .accountId,
);
assertMigrationIntegrity();
validateBindings(
  readConfig(),
  JSON.parse(readFileSync('cloudflare-resources.json', 'utf8')),
  true,
);
console.log(
  'Cloudflare environment separation, collection/notification lock, cron config and DEV-00 migration integrity passed. Remote account/resources are not certified by this local check.',
);
