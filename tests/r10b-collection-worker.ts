import { ZERO } from '../src/operations/policy';
import { rehearseCloudflareSlot } from '../src/unattended/cloudflare-rehearsal';
import { ScheduledCollector } from '../src/unattended/runner';
import { IsolatedCollectionStore } from '../src/unattended/store';
import {
  approvalFixture,
  fixtureTransport,
  NOW,
  pageResponse,
  sourceFixture,
} from './collection-fixtures';

export const fixtureSource = sourceFixture();
export const fixtureApproval = approvalFixture(fixtureSource);

export default {
  async scheduled(controller: ScheduledController, env: { DB: D1Database }) {
    let now = Date.parse(NOW);
    const collector = new ScheduledCollector(
      new IsolatedCollectionStore(env.DB),
      async (id) =>
        id === fixtureSource.id
          ? { source: fixtureSource, approval: fixtureApproval }
          : null,
      fixtureTransport((url) => {
        now += 1050;
        return url.pathname === '/robots.txt'
          ? new Response(null, { status: 404 })
          : pageResponse();
      }),
      () => now,
    );
    await rehearseCloudflareSlot(
      controller,
      { lane: 'events', kind: 'event', sourceId: fixtureSource.id },
      {
        account: {
          ...ZERO,
          checkedAt: NOW,
          plan: 'free',
          provenance: 'fixture',
          cronTriggers: 1,
          projectDatabaseBytes: 0,
          cpuP99Ms: 2,
          telemetryUnit: 'records',
        },
      },
      collector,
      now,
      new AbortController().signal,
    );
  },
} satisfies ExportedHandler<{ DB: D1Database }>;
