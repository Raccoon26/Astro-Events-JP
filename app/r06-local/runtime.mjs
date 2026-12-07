import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { preflight } from '../../scripts/path-policy.mjs';
import { localIdentity } from './auth.mjs';

function schema() {
  const queries = [];
  let sql = '',
    trigger = false;
  for (const line of readFileSync(
    new URL('./schema.sql', import.meta.url),
    'utf8',
  ).split(/\r?\n/)) {
    if (line.startsWith('CREATE TRIGGER')) trigger = true;
    sql += line + '\n';
    if (line.endsWith(';') && (!trigger || line === 'END;')) {
      queries.push(sql.trim());
      sql = '';
      trigger = false;
    }
  }
  if (sql.trim()) throw new Error('Incomplete isolated SQL statement');
  return queries;
}

export function jpegVerifier() {
  let busy = false;
  return async (request) => {
    if (
      request.method !== 'POST' ||
      new URL(request.url).origin !== 'https://jpeg-decoder.invalid'
    )
      return new Response(null, { status: 404 });
    if (busy) return new Response(null, { status: 503 });
    busy = true;
    try {
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength < 24 || bytes.byteLength > 800000)
        return new Response(null, { status: 422 });
      const worker = new Worker(new URL('./decoder.mjs', import.meta.url), {
        workerData: new Uint8Array(bytes),
        resourceLimits: {
          maxOldGenerationSizeMb: 72,
          maxYoungGenerationSizeMb: 12,
        },
      });
      try {
        const image = await new Promise((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error('Decode timeout')),
            2200,
          );
          worker.once('error', (error) => {
            clearTimeout(timeout);
            reject(error);
          });
          worker.once('message', (result) => {
            clearTimeout(timeout);
            resolve(result);
          });
          worker.once('exit', () => {
            clearTimeout(timeout);
            resolve(null);
          });
        });
        return image
          ? Response.json(image)
          : new Response(null, { status: 422 });
      } finally {
        await worker.terminate();
      }
    } catch {
      return new Response(null, { status: 503 });
    } finally {
      busy = false;
    }
  };
}

export const fixtureBudget = () => ({
  validUntil: Date.now() + 60 * 60_000,
  accountBytes: 0,
  reservedBytes: 0,
  classA: 0,
  writes: 0,
  memberBytes: 12_000_000,
});

export async function runtime({
  port = 0,
  identity = localIdentity(),
  decoder = jpegVerifier(),
  staffKey,
  budget = fixtureBudget(),
  mode = 'isolated',
  operationGate,
  meterEffectGate,
  allowAppeals = false,
  accountMeter = false,
} = {}) {
  preflight();
  const bundle = await build({
    entryPoints: [
      accountMeter
        ? 'app/r09-local/member-meter.ts'
        : 'src/membership/worker.ts',
    ],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'esm',
  });
  const digest = staffKey
    ? createHash('sha256').update(staffKey).digest('hex')
    : '';
  const meterKey = accountMeter ? randomBytes(32).toString('hex') : undefined;
  const emulator = new Miniflare(
    convertV4MiniflareOptions({
      host: '127.0.0.1',
      port,
      modules: true,
      script: bundle.outputFiles[0].text,
      compatibilityDate: '2026-11-11',
      d1Databases: { DB: 'r06-test-membership' },
      r2Buckets: { MEDIA: 'r06-test-private-images' },
      serviceBindings: {
        IDENTITY: identity,
        IMAGE_DECODER: decoder,
        ...(operationGate ? { OPERATION_GATE: operationGate } : {}),
        ...(meterEffectGate ? { LOCAL_EFFECT_GATE: meterEffectGate } : {}),
      },
      bindings: {
        COMMUNITY_MODE: mode,
        STAFF_DIGEST: digest,
        BUDGET: JSON.stringify(budget),
        ...(meterKey ? { LOCAL_METER_KEY: meterKey } : {}),
        ...(allowAppeals ? { APPEALS_MODE: 'isolated' } : {}),
      },
    }),
  );
  try {
    const db = await emulator.getD1Database('DB');
    await db.batch(schema().map((sql) => db.prepare(sql)));
    return {
      emulator,
      db,
      bucket: await emulator.getR2Bucket('MEDIA'),
      meterKey,
    };
  } catch (error) {
    await emulator.dispose();
    throw error;
  }
}
