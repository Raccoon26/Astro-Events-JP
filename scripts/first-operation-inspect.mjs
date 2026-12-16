import { readFileSync } from 'node:fs';
import { assertCloudflareAccount } from './cloudflare-account.mjs';
import { cloudflareClient, getCloudflareToken } from './cloudflare-client.mjs';
import { readConfig, validateBindings } from './cloudflare-policy.mjs';
import { preflight } from './path-policy.mjs';

preflight();
const resources = JSON.parse(readFileSync('cloudflare-resources.json', 'utf8'));
const account = assertCloudflareAccount(resources.accountId);
validateBindings(readConfig(), resources, true);
const { databaseId, databaseName } = resources.staging;
if (
  databaseId !== '14a756a0-4721-482a-9021-47d237be6f02' ||
  databaseName !== 'astro-events-jp-staging'
)
  throw Error('FIRST_OPERATION_STAGING_SCOPE');

const api = cloudflareClient(getCloudflareToken(), account);
const path = `/d1/database/${databaseId}`;
const database = await api('GET', path);
if (database.uuid !== databaseId || database.name !== databaseName)
  throw Error('FIRST_OPERATION_STAGING_IDENTITY');
const sql = `SELECT environment,database_name,schema_version FROM deployment_identity WHERE singleton=1;
SELECT name FROM d1_migrations ORDER BY id LIMIT 100;
SELECT name FROM sqlite_schema WHERE type='table' AND (name GLOB 'r02_*' OR name GLOB 'r03_*' OR name GLOB 'r04_*' OR name GLOB 'r07_*' OR name IN ('release_isolation','r10_first_operation')) ORDER BY name LIMIT 100`;
const rows = await api('POST', `${path}/query`, { sql, params: [] });
const identity = rows[0]?.results?.[0];
if (
  rows.length !== 3 ||
  rows.some((row) => row.success !== true || row.meta?.rows_written !== 0) ||
  identity?.environment !== 'staging' ||
  identity.database_name !== databaseName ||
  identity.schema_version !== 2 ||
  rows[1].results.length >= 100 ||
  rows[2].results.length >= 100
)
  throw Error('FIRST_OPERATION_STAGING_INSPECTION_INVALID');
const bookmark = await api('GET', `${path}/time_travel/bookmark`);
if (typeof bookmark.bookmark !== 'string' || !bookmark.bookmark)
  throw Error('FIRST_OPERATION_BOOKMARK_UNAVAILABLE');
console.log(
  JSON.stringify(
    {
      at: new Date().toISOString(),
      account,
      databaseId,
      identity,
      bytes: database.file_size ?? null,
      migrations: rows[1].results.map(({ name }) => name),
      scienceTables: rows[2].results.map(({ name }) => name),
      rowsRead: rows.reduce((n, row) => n + row.meta.rows_read, 0),
      rowsWritten: 0,
      bookmark: bookmark.bookmark,
    },
    null,
    2,
  ),
);
