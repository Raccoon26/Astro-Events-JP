import type { TrialQueueEnv } from '../../src/unattended/trial-queue-scheduler';
import { superviseStagedTick, supervisorTicks } from './staged-supervisor';

type Scope = {
  generation: number;
  closeoutAt: number;
  expiresAt: number;
  slots: number[];
  cronFor: Record<string, string>;
  db: string;
  queue: string;
  dbCount: number;
  processorVersion: string;
  fixtureVersion: string;
};

type StagedEnv = {
  TRIAL_DB: D1Database;
  TRIAL_QUEUE: NonNullable<TrialQueueEnv['TRIAL_QUEUE']>;
  ANALYTICS_SQL: AnalyticsSQLBinding;
  CF_VERSION_METADATA: { id: string };
  R10C_STAGE_SCOPE: string;
  R10C_READ: string;
  R10C_OBS: string;
  R10C_EDITOR: string;
};

export default {
  fetch() {
    return new Response(null, { status: 404 });
  },
  async scheduled(event, env) {
    const scope: Scope = JSON.parse(env.R10C_STAGE_SCOPE);
    const ticks = supervisorTicks(
      scope.slots,
      scope.generation,
      scope.closeoutAt,
      scope.expiresAt,
    );
    if (
      ticks.length !== Object.keys(scope.cronFor).length ||
      ticks.some(({ at }) => typeof scope.cronFor[at] !== 'string')
    )
      throw Error('INVALID_SUPERVISOR_CRON');
    const versions = {
      'astro-r10br2-trial': env.CF_VERSION_METADATA.id,
      'astro-r10br5-processor': scope.processorVersion,
      'astro-r10br2-fixture': scope.fixtureVersion,
    };
    const result = await superviseStagedTick(
      event,
      scope.cronFor,
      ticks,
      scope.generation,
      {
        db: env.TRIAL_DB,
        queue: env.TRIAL_QUEUE,
        analytics: env.ANALYTICS_SQL,
        versions: { br6: versions, r10c: versions },
        readAccount: async () => {
          const { readTrialAccount } = await import('./account-meter');
          return readTrialAccount(scope, env);
        },
        shutdown: async () => {
          const { shutdownStagedTrial } = await import('./control-plane');
          return shutdownStagedTrial(env.TRIAL_DB, env.R10C_EDITOR);
        },
      },
    );
    console.log(JSON.stringify({ tag: 'r10c-staged-supervisor', result }));
  },
} satisfies ExportedHandler<StagedEnv>;
