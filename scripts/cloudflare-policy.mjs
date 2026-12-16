import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { assertCloudflareAccount } from './cloudflare-account.mjs';
export const ENVIRONMENTS = ['staging', 'production'];
export const ORIGINAL_MIGRATION_SHA256 =
  '0394154cccc3b55d93cee6ddc649ac7d98e257b6f81874ccac19b6e33a389e21';
export function readConfig() {
  return JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
}
export function validateEnvironment(target) {
  if (!ENVIRONMENTS.includes(target))
    throw new Error('Explicit staging or production target required');
  return target;
}
export function validateBindings(config, resources, remote = false) {
  if (remote) {
    assertCloudflareAccount(config.account_id);
    assertCloudflareAccount(resources.accountId);
    for (const env of Object.values(config.env ?? {})) {
      if (env.account_id !== undefined) assertCloudflareAccount(env.account_id);
    }
  }
  const ids = [];
  for (const target of ENVIRONMENTS) {
    const env = config.env?.[target];
    const vars = env?.vars;
    const db = env?.d1_databases;
    const resource = resources[target];
    if (
      env?.name !== `astro-events-jp-${target}` ||
      vars?.APP_ENV !== target ||
      vars.DEPLOYMENT_ENV !== target ||
      vars.DATABASE_ENVIRONMENT !== target ||
      vars.DATABASE_NAME !== env.name ||
      vars.COLLECTION_ENABLED !== 'false' ||
      vars.NOTIFICATIONS_ENABLED !== 'false' ||
      vars.REPORTS_REPOSITORY !== 'Raccoon26/Astro-Events-JP-Reports'
    )
      throw new Error('Environment configuration mismatch');
    if (
      db?.length !== 1 ||
      db[0].binding !== 'DB' ||
      db[0].database_name !== env.name ||
      db[0].migrations_dir !== 'migrations'
    )
      throw new Error('D1 binding mismatch');
    if (resource?.workerName !== env.name || resource.databaseName !== env.name)
      throw new Error('Resource manifest mismatch');
    if (
      !Array.isArray(env.triggers?.crons) ||
      env.triggers.crons.join('|') !==
        (resource.crons ?? ['0 */3 * * *', '17 0 * * *']).join('|')
    )
      throw new Error('Cron configuration mismatch');
    if (
      remote &&
      (!/^[a-f0-9]{32}$/.test(resources.accountId ?? '') ||
        !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(
          resource.databaseId ?? '',
        ) ||
        resource.databaseId.startsWith('00000000-') ||
        db[0].database_id !== resource.databaseId)
    )
      throw new Error('Remote resources are unprovisioned or mismatched');
    ids.push(db[0].database_id);
  }
  if (ids[0] === ids[1])
    throw new Error('Environments must not share a database');
  if (remote && config.account_id !== resources.accountId)
    throw new Error('Account mismatch');
  return true;
}
export function assertMigrationIntegrity() {
  if (
    createHash('sha256')
      .update(
        readFileSync('migrations/0005_verification.sql', 'utf8').replace(
          /\r\n/g,
          '\n',
        ),
      )
      .digest('hex') !==
    '141dbf35da832d76000331dc84117f60b0e168c1f3fc3e2d9994304cf2a6470f'
  )
    throw new Error('DEV-04 migration changed');
  if (
    createHash('sha256')
      .update(
        readFileSync('migrations/0004_collection.sql', 'utf8').replace(
          /\r\n/g,
          '\n',
        ),
      )
      .digest('hex') !==
    '28807743b481db9f79631f162abf34e70e297618316e40664ef3d8bf3d1ce70d'
  )
    throw new Error('DEV-03 migration changed');
  const registryHash = createHash('sha256')
    .update(
      readFileSync('migrations/0003_registry.sql', 'utf8').replace(
        /\r\n/g,
        '\n',
      ),
    )
    .digest('hex');
  if (
    registryHash !==
    '103390b5cfc677a974a6cd5b074376f389297dc63b5aa0b0f9605726037a994c'
  )
    throw new Error('DEV-02 migration changed');
  const deploymentHash = createHash('sha256')
    .update(
      readFileSync('migrations/0002_deployment_identity.sql', 'utf8').replace(
        /\r\n/g,
        '\n',
      ),
    )
    .digest('hex');
  if (
    deploymentHash !==
    '505c06c492442885135478b6d1e5cc5b8015b286f7edf6fe36410e516b5dce7b'
  )
    throw new Error('DEV-01 migration changed');
  if (
    createHash('sha256')
      .update(
        readFileSync('migrations/0001_foundation.sql', 'utf8').replace(
          /\r\n/g,
          '\n',
        ),
      )
      .digest('hex') !== ORIGINAL_MIGRATION_SHA256
  )
    throw new Error('DEV-00 migration changed');
}
export function guardStagingWrite(target) {
  if (validateEnvironment(target) !== 'staging')
    throw new Error('Test writes/restores are staging-only');
}
export function checkFreeAccount(
  snapshot,
  target,
  now = Date.now(),
  desiredCrons = 2,
) {
  validateEnvironment(target);
  assertCloudflareAccount(snapshot?.accountId);
  if (
    !/^[a-f0-9]{32}$/.test(snapshot?.accountId ?? '') ||
    snapshot.plan !== 'free' ||
    !Number.isFinite(Date.parse(snapshot.checkedAt)) ||
    now - Date.parse(snapshot.checkedAt) > 15 * 60 * 1000 ||
    Date.parse(snapshot.checkedAt) > now
  )
    throw new Error('Fresh authenticated Free account evidence required');
  for (const [key, ceiling] of Object.entries({
    requests: 80000,
    reads: 4000000,
    writes: 80000,
    databaseBytes: 4000000000,
    cronTriggers: 5,
  })) {
    if (
      !Number.isFinite(snapshot[key]) ||
      snapshot[key] < 0 ||
      (key === 'cronTriggers'
        ? snapshot[key] > ceiling
        : snapshot[key] >= ceiling)
    )
      throw new Error('Account usage unknown or budget exhausted');
  }
  const existing = snapshot.projectCronTriggers?.[target] ?? 0;
  if (
    !Number.isInteger(existing) ||
    existing < 0 ||
    existing > 2 ||
    !Number.isInteger(desiredCrons) ||
    desiredCrons < 0 ||
    desiredCrons > 2 ||
    snapshot.cronTriggers - existing + desiredCrons > 5
  )
    throw new Error('Insufficient account Cron slots');
}
export function parseAccountEvidence(value) {
  try {
    return JSON.parse(value || 'null');
  } catch {
    throw new Error('ACCOUNT_EVIDENCE_INVALID');
  }
}
export function isAdditiveMigration(sql) {
  return sql
    .replace(/--[^\n]*/g, '')
    .split(';')
    .every(
      (statement) =>
        !/^\s*(?:DROP|DELETE|UPDATE|ALTER|REPLACE|INSERT)\b/i.test(statement),
    );
}
export function validateWranglerOperation(args, authorizedRemote = false) {
  if (args.includes('--help') || args.includes('-h')) return;
  if (args[0] === 'auth') throw new Error('Credential printing is disabled');
  const remoteFlag = args.some((arg) => /^--remote(?:=|$)/.test(arg));
  const localFlag =
    args.includes('--local') &&
    !['false', '0'].includes(args[args.indexOf('--local') + 1]);
  const dryRun =
    args.includes('--dry-run') &&
    !['false', '0'].includes(args[args.indexOf('--dry-run') + 1]);
  if (args[0] === 'dev' && (remoteFlag || args.includes('--local=false')))
    throw new Error('Remote dev is disabled');
  if (remoteFlag && !authorizedRemote)
    throw new Error('Guarded remote command required');
  if (
    !authorizedRemote &&
    !(
      args[0] === 'dev' ||
      localFlag ||
      dryRun ||
      ['whoami', 'login', 'logout', 'types'].includes(args[0])
    )
  )
    throw new Error('Guarded remote command required');
}
