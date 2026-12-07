import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/**
 * One isolated storage authority owns the physical D1/R2 bindings. Other
 * processes submit commands through it and never receive those bindings.
 */
export function openStorageFence(filename, clock = Date.now) {
  const db = new DatabaseSync(filename);
  const boot = randomUUID();
  const owner = new AsyncLocalStorage();
  const activity = new AsyncLocalStorage();
  let inFlight = 0;
  let onDrain;
  let closed = false;

  try {
    db.exec(`
      PRAGMA busy_timeout=2000;
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS fence (id INTEGER PRIMARY KEY CHECK(id=1),
        boot TEXT NOT NULL, generation INTEGER NOT NULL, phase TEXT NOT NULL,
        requester TEXT, approver TEXT);
      CREATE TABLE IF NOT EXISTS lease (id TEXT PRIMARY KEY, generation INTEGER NOT NULL,
        runner TEXT NOT NULL, until_ms INTEGER NOT NULL, state TEXT NOT NULL,
        protective INTEGER NOT NULL CHECK(protective IN (0,1)));
      CREATE INDEX IF NOT EXISTS lease_runner ON lease(runner,state);
      CREATE INDEX IF NOT EXISTS lease_state ON lease(state);
    `);
    const initialized = db
      .prepare("INSERT OR IGNORE INTO fence VALUES(1,?,1,'open',NULL,NULL)")
      .run(boot);
    if (initialized.changes !== 1)
      throw Error('A persisted authority requires explicit detached recovery');
  } catch (error) {
    db.close();
    throw error;
  }

  const state = db.prepare('SELECT * FROM fence WHERE id=1');
  const valid = db.prepare(`SELECT 1 FROM lease l JOIN fence f ON f.id=1
    WHERE l.id=? AND l.generation=f.generation AND f.boot=?
      AND (f.phase IN ('open','draining') OR (f.phase='stopped' AND l.protective=1))
      AND l.state='active' AND l.until_ms>?`);
  const change = db.prepare(
    "UPDATE lease SET state=? WHERE id=? AND state IN ('active','revoked')",
  );
  const linger = 6000;
  const matches = (generation) => {
    const expected = owner.getStore()?.expectedGeneration;
    return expected == null || expected === generation;
  };

  function guard() {
    const current = activity.getStore();
    if (current?.kind === 'sealed') {
      const currentState = state.get();
      if (
        currentState.generation === current.generation &&
        currentState.phase === 'sealed'
      )
        return;
    }
    if (
      !current ||
      current.kind !== 'work' ||
      !valid.get(current.id, boot, clock())
    )
      throw Error('Storage fence rejected this effect');
  }

  const fence = {
    state: () => ({ ...state.get() }),
    guard,
    ticket() {
      guard();
      const permit = activity.getStore();
      if (permit?.kind !== 'work') throw Error('Work lease required');
      return permit.id;
    },
    accepts(ticket) {
      return (
        !closed &&
        typeof ticket === 'string' &&
        /^[a-f0-9-]{36}$/u.test(ticket) &&
        !!valid.get(ticket, boot, clock())
      );
    },
    forRunner: (runner, operation, expectedGeneration) =>
      owner.run({ runner, expectedGeneration }, operation),
    disconnect(runner) {
      db.prepare(
        "UPDATE lease SET state='revoked' WHERE runner=? AND state='active'",
      ).run(runner);
    },
    async run(operation, { protective = false } = {}) {
      const principal = owner.getStore();
      const current = state.get();
      if (
        closed ||
        (principal?.expectedGeneration != null &&
          principal.expectedGeneration !== current.generation)
      )
        return { state: 'stale-generation' };
      if (
        current.phase !== 'open' &&
        !(protective && current.phase === 'stopped')
      )
        return { state: 'stopped' };
      const id = randomUUID();
      db.prepare("INSERT INTO lease VALUES(?,?,?,?,'active',?)").run(
        id,
        current.generation,
        principal?.runner ?? 'authority',
        clock() + linger,
        Number(protective),
      );
      inFlight++;
      const heartbeat = setInterval(() => {
        if (valid.get(id, boot, clock()))
          db.prepare(
            "UPDATE lease SET until_ms=? WHERE id=? AND state='active'",
          ).run(clock() + linger, id);
      }, 1500);
      try {
        const value = await activity.run({ kind: 'work', id }, async () => {
          guard();
          const result = await operation();
          guard();
          return result;
        });
        change.run('completed', id);
        return value;
      } catch (error) {
        // The caller may disappear after an effect. Never claim it was rolled back.
        change.run('uncertain', id);
        throw error;
      } finally {
        clearInterval(heartbeat);
        inFlight--;
        if (!inFlight) onDrain?.();
      }
    },
    stop(actor) {
      if (!matches(state.get().generation)) return false;
      return (
        db
          .prepare(
            "UPDATE fence SET phase='stopped',requester=?,approver=NULL WHERE id=1 AND phase='open'",
          )
          .run(actor).changes === 1
      );
    },
    resume(actor) {
      if (
        inFlight ||
        !matches(state.get().generation) ||
        db.prepare("SELECT 1 FROM lease WHERE state='uncertain' LIMIT 1").get()
      )
        return false;
      return (
        db
          .prepare(`UPDATE fence SET phase='open',generation=generation+1,approver=?
        WHERE id=1 AND phase='stopped' AND requester<>? AND requester IS NOT NULL`)
          .run(actor, actor).changes === 1
      );
    },
    async exclusive(operation) {
      const current = state.get();
      const previous = current.phase;
      if (!matches(current.generation))
        throw Error('Storage generation changed');
      if (!['open', 'stopped'].includes(previous))
        throw Error('Storage fence is already closing');
      db.prepare("UPDATE fence SET phase='draining' WHERE id=1").run();
      try {
        if (inFlight)
          await new Promise((resolve) => {
            onDrain = resolve;
          });
        if (
          db
            .prepare(
              "SELECT 1 FROM lease WHERE state IN ('active','revoked','uncertain') LIMIT 1",
            )
            .get()
        )
          throw Error('Unsettled storage leases');
        const generation = current.generation + 1;
        db.prepare(
          "UPDATE fence SET phase='sealed',generation=? WHERE id=1",
        ).run(generation);
        const value = await activity.run({ kind: 'sealed', generation }, () =>
          operation({ authority: boot, generation }),
        );
        db.prepare('UPDATE fence SET phase=? WHERE id=1').run(previous);
        return value;
      } catch (error) {
        db.prepare("UPDATE fence SET phase='quarantined' WHERE id=1").run();
        throw error;
      } finally {
        onDrain = undefined;
      }
    },
    close() {
      if (inFlight) throw Error('Storage authority has active effects');
      if (closed) return;
      closed = true;
      db.prepare("UPDATE fence SET phase='quarantined' WHERE id=1").run();
      db.close();
    },
  };
  return fence;
}
