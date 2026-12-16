import type { TrialQueueEnv } from '../../src/unattended/trial-queue-scheduler';
import { superviseStagedTick } from './staged-supervisor';

type Scope = {
  generation: number;
  db: string;
  queue: string;
  dbCount: number;
  processorVersion: string;
  fixtureVersion: string;
  structural?: 1;
};

type StagedEnv = {
  TRIAL_DB: D1Database;
  TRIAL_QUEUE?: NonNullable<TrialQueueEnv['TRIAL_QUEUE']>;
  ANALYTICS_SQL: AnalyticsSQLBinding;
  CF_VERSION_METADATA: { id: string };
  R10C_STAGE_SCOPE: string;
  R10C_READ: string;
  R10C_OBS: string;
  R10C_EDITOR?: string;
  R10C_CLOSEOUT_PROBE?: '1';
  R10C_METER_PROBE?: '1';
};

export default {
  fetch() {
    return new Response(null, { status: 404 });
  },
  async scheduled(event, env) {
    // Only fixed identifiers belong in this binding. The sealed UTC schedule lives in D1.
    if (env.R10C_STAGE_SCOPE.length > 512)
      throw Error('INVALID_SUPERVISOR_SCOPE');
    const scope: Scope = JSON.parse(env.R10C_STAGE_SCOPE);
    const closeoutProbe = env.R10C_CLOSEOUT_PROBE === '1';
    const meterProbe = env.R10C_METER_PROBE === '1';
    if (
      closeoutProbe &&
      (env.TRIAL_QUEUE || env.ANALYTICS_SQL || env.R10C_READ || env.R10C_OBS)
    )
      throw Error('CLOSEOUT_PROBE_BINDINGS_NOT_ISOLATED');
    if (
      meterProbe &&
      (closeoutProbe ||
        env.TRIAL_QUEUE ||
        env.R10C_EDITOR ||
        !env.ANALYTICS_SQL ||
        !env.R10C_READ ||
        !env.R10C_OBS)
    )
      throw Error('METER_PROBE_BINDINGS_NOT_ISOLATED');
    if (!meterProbe && !env.R10C_EDITOR) throw Error('SHUTDOWN_NOT_CONFIGURED');
    const versions = {
      'astro-r10br2-trial': env.CF_VERSION_METADATA.id,
      'astro-r10br5-processor': scope.processorVersion,
      'astro-r10br2-fixture': scope.fixtureVersion,
    };
    const result = await superviseStagedTick(event, scope.generation, {
      db: env.TRIAL_DB,
      ...(env.TRIAL_QUEUE ? { queue: env.TRIAL_QUEUE } : {}),
      analytics: env.ANALYTICS_SQL,
      versions: { br6: versions, r10c: versions },
      closeoutProbe,
      meterProbe,
      readProfile: async () => {
        const { readTrialProfile } = await import('./account-meter');
        return readTrialProfile(scope, env);
      },
      readUsage: async (phase) => {
        const { readTrialUsagePart } = await import('./account-meter');
        return readTrialUsagePart(phase, scope, env);
      },
      ...(scope.structural === 1
        ? {
            readStructural: async (phase, slot) => {
              const meter = await import('./account-meter');
              if (phase === 'plan') return meter.readTrialPlan(scope, env);
              if (phase === 'roster' || phase === 'roster-check')
                return meter.readTrialRoster(scope, env);
              if (phase === 'cron-a' || phase === 'cron-b') {
                const { loadStructuralRoster } = await import(
                  './usage-receipts'
                );
                const roster = await loadStructuralRoster(
                  env.TRIAL_DB,
                  scope.generation,
                  slot,
                );
                return meter.readTrialCronShard(scope, env, roster, phase);
              }
              return meter.readTrialUsagePart(
                phase,
                scope,
                env,
                Date.now,
                fetch,
                true,
                true,
              );
            },
          }
        : {}),
      shutdown: async () => {
        if (!env.R10C_EDITOR) throw Error('SHUTDOWN_NOT_CONFIGURED');
        const { shutdownStagedTrial } = await import('./control-plane');
        return shutdownStagedTrial(
          env.TRIAL_DB,
          env.R10C_EDITOR,
          Date.now,
          fetch,
          closeoutProbe,
        );
      },
    });
    console.log(JSON.stringify({ tag: 'r10c-staged-supervisor', result }));
  },
} satisfies ExportedHandler<StagedEnv>;
