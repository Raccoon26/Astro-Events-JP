import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import initSqlJs from 'sql.js';

// Generate additive staging shapes from their canonical definitions, with no fixture data or grants.
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `export { fixtureSchema } from './src/unattended/store.ts';
      export { scienceFixtureSchema } from './src/astronomy/ingestion/quarantine.ts';
      export { catalogFixtureSchema } from './src/astronomy/catalog/schema.ts';
      export { studioSchema } from './src/editorial/schema.ts';`,
  },
  bundle: true,
  format: 'esm',
  write: false,
});
const schemas = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
);
const statements = [
  schemas.fixtureSchema,
  schemas.scienceFixtureSchema,
  schemas.catalogFixtureSchema,
  schemas.studioSchema,
]
  .flat()
  .filter((sql) => !sql.startsWith('INSERT INTO '));
if (
  statements.some(
    (sql) =>
      !/^CREATE (?:TABLE|(?:UNIQUE )?INDEX) r0[2347]_/.test(sql) ||
      sql.includes(';'),
  )
)
  throw Error('STAGING_SCIENCE_DDL_NOT_ADDITIVE');
const ddl = `${statements.join(';\n\n')};\n`;
const ledger = readFileSync('staging/first-operation.sql', 'utf8').replace(
  /\r\n/g,
  '\n',
);
const SQL = await initSqlJs();
const db = new SQL.Database();
db.run('PRAGMA foreign_keys=ON');
for (const name of [
  '0001_foundation',
  '0002_deployment_identity',
  '0003_registry',
  '0004_collection',
])
  db.run(readFileSync(`migrations/${name}.sql`, 'utf8'));
const inventory = () =>
  db.exec(
    'SELECT name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name',
  )[0].values;
const previous = inventory();
db.run('BEGIN');
db.run(ddl);
db.run(ledger);
db.run('COMMIT');
const current = new Map(inventory());
if (
  previous.some(([name, sql]) => current.get(name) !== sql) ||
  db.exec('PRAGMA foreign_key_check').length ||
  db.exec('PRAGMA quick_check')[0].values[0][0] !== 'ok'
)
  throw Error('FIRST_OPERATION_DDL_INTEGRITY');
for (const name of [
  'r02_identity',
  'r02_grants',
  'r04_identity',
  'r04_source',
  'r07_identity',
  'r07_preference',
  'r10_first_operation',
])
  if (db.exec(`SELECT count(*) FROM ${name}`)[0].values[0][0] !== 0)
    throw Error('FIRST_OPERATION_INITIAL_AUTHORITY');
db.close();
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
console.error(
  JSON.stringify({
    schema: '0004',
    scienceStatements: statements.length,
    scienceSha256: sha256(ddl),
    ledgerSha256: sha256(ledger),
    integrity: 'ok',
    initializedApprovals: 0,
  }),
);
process.stdout.write(ddl);
