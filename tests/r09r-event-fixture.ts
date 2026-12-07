import assert from 'node:assert/strict';
import { CollectionOrchestrator } from '../src/collection/orchestrator';
import { VerificationStore } from '../src/verification/store';
import {
  approvalFixture,
  fixtureTransport,
  sourceFixture,
  usage,
} from './collection-fixtures';
import { verificationFixture } from './verification-fixtures';

/** Runs the native collector and verifier using entirely synthetic official evidence. */
export async function seedLocalEvent(db: D1Database, clock: () => number) {
  const at = new Date(clock()).toISOString();
  const expiresAt = new Date(clock() + 5 * 86_400_000).toISOString();
  const { packet } = await verificationFixture({
    schedule: '開催日2026年12月10日 13:30〜15:00',
  });
  const document = packet.documents[0];
  assert.ok(document);
  const source = {
    ...sourceFixture(),
    nextCrawlAt: at,
    robotsCheckedAt: at,
    termsReviewedAt: at,
    checkedAt: at,
  };
  const baseApproval = approvalFixture(source);
  const approval = {
    ...baseApproval,
    reviewedAt: at,
    expiresAt,
    testEvidence: { ...baseApproval.testEvidence, checkedAt: at },
  };
  const content =
    '<html><body><ul><li><h2><a href="/events/synthetic">' +
    packet.relationship.quote +
    '</a></h2><p>' +
    document.text.replaceAll('\n', '。') +
    '</p></li></ul></body></html>';
  const transport = fixtureTransport((url) =>
    url.pathname === '/robots.txt'
      ? new Response('', { status: 404 })
      : new Response(content, {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
  );
  const collector = new CollectionOrchestrator(
    db,
    transport,
    true,
    {},
    clock,
    async () => {},
  );
  await collector.registry.register({ ...source, state: 'review' });
  await collector.store.approve(source, approval, at);
  await collector.store.enqueue(source, at);
  const step = () =>
    collector.step({
      environment: 'staging',
      localOnly: true,
      accountUsage: usage,
    });
  assert.equal((await step()).state, 'parsed');
  assert.equal((await step()).state, 'completed');
  const picked = await db
    .prepare(
      'SELECT candidate_id,fingerprint FROM event_candidates WHERE source_id=?',
    )
    .bind(source.id)
    .first<{ candidate_id: string; fingerprint: string }>();
  assert.ok(picked);
  packet.candidateId = picked.candidate_id;
  packet.fingerprint = picked.fingerprint;
  packet.reviewedAt = at;
  document.checkedAt = at;
  const verification = new VerificationStore(db, {
    enabled: true,
    localOnly: true,
    clock,
  });
  const reviewed = await verification.preview(packet.candidateId, packet);
  assert.equal(reviewed.result.event.verificationStatus, 'Verified');
  assert.equal(
    (await verification.commit(reviewed.loaded, reviewed.result, usage))
      .changed,
    true,
  );
  return { source: source.id, event: reviewed.result.event.stableEventId };
}
