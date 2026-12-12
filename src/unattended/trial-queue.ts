import { CollectionError } from '../collection/types';
import { trialRobots, trialRssPath } from './trial-endpoint';
import { maxTrialRequests } from './trial-limits';
import type { TrialQueueEnv, TrialQueueWork } from './trial-queue-scheduler';

type Phase = TrialQueueWork['phase'];
type QueueEnv = TrialQueueEnv & TrialEnv;
type DeliveryPermit = (
  db: D1Database,
  now: number,
  message: TrialQueueWork,
) => D1PreparedStatement;

import {
  acquireTrialResponse,
  type TrialIo,
  trialFailure,
  verifyTrialRobots,
} from './trial-transport';
import type { TrialEnv } from './workers-dev-trial';

type Stage = {
  armed_at?: number;
  deadline: number;
  rrset?: string | null;
  v4: number;
  v6: number;
  robots_at?: number | null;
  fetched_at?: number | null;
  raw_type?: string | null;
  raw_text?: string | null;
  wire?: string | null;
};

const authorized = `EXISTS (
  SELECT 1 FROM r10br2_slots s
  JOIN r10br4_arm a ON a.slot=s.scheduled_at
  WHERE s.scheduled_at=p.slot AND s.started_at=p.generation AND s.finished=0
    AND a.armed_at=p.armed_at AND a.mode='https'
  ) AND EXISTS (SELECT 1 FROM r10br2_control WHERE id=1 AND stopped=0)`;

const active = `SELECT 1 FROM r10br5_stage p
  WHERE p.slot=? AND p.generation=? AND p.phase=? AND p.deadline>?
    AND ${authorized}`;

function readWork(body: unknown): TrialQueueWork | undefined {
  if (
    body === null ||
    typeof body !== 'object' ||
    Object.keys(body).length !== 3 ||
    !('slot' in body) ||
    typeof body.slot !== 'number' ||
    !Number.isSafeInteger(body.slot) ||
    body.slot <= 0 ||
    body.slot % 60_000 !== 0 ||
    body.slot > 8.64e15 ||
    !('generation' in body) ||
    typeof body.generation !== 'number' ||
    !Number.isSafeInteger(body.generation) ||
    body.generation < body.slot ||
    body.generation - body.slot >= 5 * 60_000 ||
    !('phase' in body) ||
    (body.phase !== 0 &&
      body.phase !== 2 &&
      body.phase !== 4 &&
      body.phase !== 6)
  )
    return;
  return { slot: body.slot, generation: body.generation, phase: body.phase };
}

export function trialQueueConsumer(
  io: TrialIo,
  now = Date.now,
  deliveryPermit?: DeliveryPermit,
): ExportedHandler<QueueEnv> {
  return {
    fetch: () => new Response(null, { status: 404 }),
    async queue(batch, env) {
      if (batch.messages.length !== 1) return;
      const work = readWork(batch.messages[0]?.body);
      if (
        !work ||
        !env.TRIAL_DB ||
        !env.TRIAL_QUEUE ||
        !env.TRIAL_SIGNING_KEY ||
        !env.TRIAL_VERIFY_KEY
      )
        return;
      await processStage(
        work,
        env.TRIAL_DB,
        env.TRIAL_QUEUE,
        env.TRIAL_SIGNING_KEY,
        env.TRIAL_VERIFY_KEY,
        io,
        now,
        deliveryPermit,
      );
    },
  };
}

async function processStage(
  work: TrialQueueWork,
  db: D1Database,
  queue: NonNullable<TrialQueueEnv['TRIAL_QUEUE']>,
  signingKey: string,
  verifyKey: string,
  io: TrialIo,
  now: () => number,
  deliveryPermit?: DeliveryPermit,
) {
  const { slot, generation, phase } = work;
  const claimed = phase + 1;
  const guard = () => [slot, generation, claimed, now()] as const;
  // Before robots, no prior response, DNS snapshot or signature is needed.
  const projection =
    phase === 0
      ? 'deadline,v4,v6'
      : 'armed_at,deadline,rrset,robots_at,v4,v6,fetched_at,raw_type,raw_text,wire';
  const claim = db
    .prepare(`UPDATE r10br5_stage AS p SET phase=?
    WHERE p.slot=? AND p.generation=? AND p.phase=? AND p.deadline>?
      AND ${authorized}
    RETURNING ${projection}`)
    .bind(claimed, slot, generation, phase, now());
  let step: Stage | null | undefined;
  if (phase === 0 && deliveryPermit) {
    // Check the post-claim state, including any stop triggered by the write.
    const [updated, approval] = await db.batch<Stage>([
      claim,
      db.prepare(active).bind(...guard()),
    ]);
    if (approval?.results.length !== 1) return;
    step = updated?.results[0];
  } else {
    step = await claim.first<Stage>();
  }
  if (!step) return;
  const remaining = step.deadline - now();
  if (remaining <= 0) return;
  const signal = AbortSignal.timeout(remaining);
  const check = async () => {
    signal.throwIfAborted();
    if (
      !(await db
        .prepare(active)
        .bind(...guard())
        .first())
    )
      throw new CollectionError('policy-changed');
    signal.throwIfAborted();
  };
  const finish = async (
    result: string,
    id: string | null,
    parsedItems?: number,
  ) => {
    const predicates = guard();
    // Keep the outcome, capture and settlement atomic on current approval.
    const writes = [
      db
        .prepare(`INSERT INTO r10br4_result
      SELECT ?,?,?,?,?,? WHERE EXISTS (${active})`)
        .bind(slot, result, now(), step.v4, step.v6, id, ...predicates),
    ];
    if (id !== null && parsedItems !== undefined) {
      writes.push(
        db
          .prepare(`INSERT OR IGNORE INTO r10br4_quarantine
        SELECT ?,?,? WHERE EXISTS (${active})`)
          .bind(id, step.wire ?? null, parsedItems, ...predicates),
      );
    }
    writes.push(
      db
        .prepare(`UPDATE r10br2_slots SET finished=1
      WHERE scheduled_at=? AND EXISTS (${active})`)
        .bind(slot, ...predicates),
    );
    await db.batch(writes);
  };
  const advance = async (next: Phase, statement: D1PreparedStatement) => {
    const message = { slot, generation, phase: next };
    let deadline = step.deadline;
    if (deliveryPermit) {
      // The second statement sees the new phase in the same D1 transaction.
      const [write, permit] = await db.batch<{ deadline: number }>([
        statement,
        deliveryPermit(db, now(), message),
      ]);
      const allowed = permit?.results[0];
      if (write?.meta.changes !== 1 || !allowed) return;
      deadline = Math.min(deadline, allowed.deadline);
    } else if ((await statement.run()).meta.changes !== 1) return;
    if (!signal.aborted && now() < deadline)
      await queue.send(message, { delaySeconds: 1 });
  };
  try {
    if (phase === 0 || phase === 2) {
      if (phase === 2) {
        if (!step.rrset || step.robots_at == null)
          throw new CollectionError('policy-changed');
        const gap = step.robots_at + 1000 - now();
        if (gap > 0) await new Promise((resolve) => setTimeout(resolve, gap));
      }
      let snapshot = '';
      const raw = await acquireTrialResponse(
        phase === 0 ? '/robots.txt' : trialRssPath,
        {
          io,
          signal,
          // Phase zero claims on current approval immediately before DNS.
          // RSS can wait for crawl spacing, so re-read approval after the wait.
          check:
            phase === 0 && deliveryPermit
              ? async () => {
                  if (now() >= step.deadline)
                    throw new CollectionError('policy-changed');
                }
              : check,
          async reserveRequest() {
            const permit = await db
              .prepare(`UPDATE r10br2_slots SET requests=requests+1
            WHERE scheduled_at=? AND requests<? AND EXISTS (${active})`)
              .bind(slot, maxTrialRequests, ...guard())
              .run();
            if (permit.meta.changes !== 1) {
              await check();
              return false;
            }
            return !signal.aborted && now() < step.deadline;
          },
          recordDns(addresses, v4, v6) {
            if (phase === 2 && addresses !== step.rrset)
              throw new CollectionError('dns-protection-unavailable');
            snapshot = addresses;
            step.v4 = v4;
            step.v6 = v6;
          },
        },
      );
      if (phase === 0) {
        // The protected fixture evaluates the pinned policy before serving it.
        // A different response never authorizes an RSS request.
        if (deliveryPermit) {
          if (raw.text !== trialRobots)
            throw new CollectionError('robots-denied');
        } else verifyTrialRobots(raw.text);
        await advance(
          2,
          db
            .prepare(`UPDATE r10br5_stage SET phase=2,rrset=?,v4=?,v6=?,robots_at=?
          WHERE slot=? AND EXISTS (${active})
          ${deliveryPermit ? 'AND EXISTS (SELECT 1 FROM r10c_fixture_receipts WHERE slot=r10br5_stage.slot AND phase=1)' : ''}`)
            .bind(snapshot, step.v4, step.v6, now(), slot, ...guard()),
        );
      } else {
        const { verifyTrialRss } = await import('./trial-rss');
        verifyTrialRss(raw.text);
        await advance(
          4,
          db
            .prepare(`UPDATE r10br5_stage SET phase=4,fetched_at=?,raw_type=?,raw_text=?
          WHERE slot=? AND EXISTS (${active})`)
            .bind(now(), raw.type, raw.text, slot, ...guard()),
        );
      }
    } else if (phase === 4) {
      if (
        step.armed_at == null ||
        step.fetched_at == null ||
        !step.raw_type ||
        !step.raw_text
      )
        throw new CollectionError('policy-changed');
      const { importTrialKey, sealTrialCapture } = await import(
        './trial-capture'
      );
      const key = await importTrialKey(signingKey, true);
      const wire = await sealTrialCapture(
        { type: step.raw_type, text: step.raw_text },
        step.fetched_at,
        slot,
        step.armed_at,
        key,
        now,
      );
      await advance(
        6,
        db
          .prepare(`UPDATE r10br5_stage SET phase=6,wire=?,raw_text=NULL,raw_type=NULL
        WHERE slot=? AND EXISTS (${active})`)
          .bind(wire, slot, ...guard()),
      );
    } else {
      if (!step.wire || step.armed_at == null)
        throw new CollectionError('policy-changed');
      const [{ importTrialKey }, { verifyTrialCapture }] = await Promise.all([
        import('./trial-capture'),
        import('./trial-quarantine'),
      ]);
      const key = await importTrialKey(verifyKey, false);
      const { id, parsedItems } = await verifyTrialCapture(
        step.wire,
        slot,
        step.armed_at,
        key,
        now(),
      );
      await finish('signed-quarantine', id, parsedItems);
    }
  } catch (error) {
    await finish(trialFailure(error, signal), null);
  }
}
