import { WorkerEntrypoint } from 'cloudflare:workers';
import type { EvidenceCheck } from '../astronomy/catalog/science';
import { contentId, sha256 } from '../astronomy/catalog/science';
import { AstronomyCatalog } from '../astronomy/catalog/store';
import type { AstronomyContent } from '../astronomy/contracts';
import { ScienceQuarantine } from '../astronomy/ingestion/quarantine';
import { scienceSourceCandidates } from '../astronomy/ingestion/sources';
import { EditorialStudio } from '../editorial/studio';
import { ScienceTelegram } from '../editorial/telegram';
import {
  FirstArticleTelegram,
  privateTelegramBindingHash,
} from '../notifications/live-providers';
import type { AccountObservation } from '../operations/policy';
import { sealCapture, stagingScienceAudience } from '../unattended/envelope';
import { IsolatedCollectionStore } from '../unattended/store';
import { importTrialKey } from '../unattended/trial-capture';
import { readFirstNasaRss } from '../unattended/trial-transport';
import {
  FirstOperation,
  firstAccount,
  firstNasaScope,
  firstStagingDb,
  stagingIdentity,
} from './first-operation';
import {
  type FirstStagingIdentity,
  type FirstStagingMeterBinding,
  firstStagingEnabled,
  observeFirstStaging,
} from './first-staging-meter';

interface StagingBindings extends FirstStagingIdentity {
  DB?: D1Database;
  APP_ENV?: string;
  DEPLOYMENT_ENV?: string;
  FIRST_WINDOW_START?: string;
  FIRST_WINDOW_END?: string;
  FIRST_NASA_ENABLED?: string;
  FIRST_NASA_APPROVAL?: string;
  FIRST_NASA_SIGNING_KEY?: string;
  FIRST_NASA_VERIFY_KEY?: string;
  FIRST_COLLECTOR?: string;
  FIRST_REVIEWER?: string;
  FIRST_EDITOR?: string;
  FIRST_TELEGRAM_OPERATOR?: string;
  FIRST_TELEGRAM_ENABLED?: string;
  FIRST_TELEGRAM_RECIPIENT?: string;
  FIRST_TELEGRAM_BOT_TOKEN?: string;
  FIRST_TELEGRAM_BOT_NAME?: string;
  FIRST_TELEGRAM_CHAT_ID?: string;
  FIRST_TELEGRAM_USER_ID?: string;
}

const overhead = {
  migration: {
    requests: 1,
    reads: 600,
    writes: 160,
    databaseBytes: 262_144,
    telemetry: 8192,
    subrequests: 2,
  },
  supervision: {
    requests: 4,
    reads: 4000,
    writes: 200,
    databaseBytes: 65_536,
    telemetry: 32_768,
    subrequests: 35,
  },
  cleanup: {
    requests: 2,
    reads: 1500,
    writes: 60,
    databaseBytes: 32768,
    telemetry: 16_384,
    subrequests: 4,
  },
};
const target = {
  sourceId: firstNasaScope.sourceId,
  kind: firstNasaScope.kind,
  initialUrl: firstNasaScope.url,
  profile: scienceSourceCandidates.find(
    (source) => source.id === firstNasaScope.sourceId,
  )!.profile,
};
type Role = 'collector' | 'reviewer' | 'editor' | 'telegram';
type Revision = { revision: number; epoch: number };
type StagingAction = {
  actor: string;
  db: D1Database;
  clock: () => number;
  grant: string;
  operation: FirstOperation;
  catalog: AstronomyCatalog;
  studio: EditorialStudio;
  evidence: AccountObservation;
};
const held = (code: string) => ({ state: 'held', code }) as const;
const keyId = 'first-staging-nasa';

/** Named RPC only. The public handler and diagnostic Cron never enter this class. */
export class FirstStagingOperations extends WorkerEntrypoint<StagingBindings> {
  #actor(role: Role) {
    const actors = {
      collector: this.env.FIRST_COLLECTOR,
      reviewer: this.env.FIRST_REVIEWER,
      editor: this.env.FIRST_EDITOR,
      telegram: this.env.FIRST_TELEGRAM_OPERATOR,
    };
    const props = this.ctx.props as
      | { actor?: unknown; role?: unknown }
      | undefined;
    const actor = actors[role];
    if (
      !contentId(actor) ||
      props?.role !== role ||
      props.actor !== actor ||
      !contentId(actors.reviewer) ||
      !contentId(actors.editor) ||
      actors.reviewer === actors.editor
    )
      throw Error('FIRST_STAGING_ROLE');
    return actor;
  }

  #database() {
    const env = this.env;
    if (
      !firstStagingEnabled(env) ||
      env.APP_ENV !== 'staging' ||
      env.DEPLOYMENT_ENV !== 'staging' ||
      !env.DB
    )
      throw Error('FIRST_STAGING_DISABLED');
    return env.DB;
  }

  #meter() {
    const { FirstStagingMeter: meter } = this.ctx.exports as unknown as {
      FirstStagingMeter?: FirstStagingMeterBinding;
    };
    if (!meter) throw Error('FIRST_STAGING_METER_BINDING');
    return meter;
  }

  /** Read-only check for the approved deployment, before turning either external effect on. */
  async preflight() {
    try {
      const db = this.#database();
      this.#actor('collector');
      if (
        this.env.FIRST_NASA_ENABLED === 'true' ||
        this.env.FIRST_TELEGRAM_ENABLED === 'true'
      )
        return held('external-effect-enabled');
      const identity = await db
        .prepare(`SELECT 1 WHERE ${stagingIdentity}`)
        .first();
      if (!identity) return held('staging-database-identity');
      const schema = await db
        .prepare(`SELECT COUNT(*) AS tables FROM sqlite_schema WHERE type='table'
        AND name IN ('r02_inbox','r03_item','r04_head','r07_outbox','r10_first_operation')`)
        .first<number>('tables');
      const evidence = await observeFirstStaging(this.#meter());
      return {
        state: 'observed',
        scienceSchemaReady: schema === 5,
        evidence,
      } as const;
    } catch {
      return held('staging-meter-unverified');
    }
  }

  async #run<T>(role: Role, run: (app: StagingAction) => Promise<T>) {
    try {
      return await run(await this.#prepare(role));
    } catch {
      // RPC errors can contain bound arguments or provider messages. Return a fixed code.
      return held('staging-gate-or-action');
    }
  }

  async #prepare(role: Role): Promise<StagingAction> {
    const db = this.#database();
    const actor = this.#actor(role);
    const env = this.env;
    const now = Date.now();
    const start = Date.parse(env.FIRST_WINDOW_START ?? '');
    const end = Date.parse(env.FIRST_WINDOW_END ?? '');
    const grant = env.FIRST_NASA_APPROVAL;
    if (
      !sha256(grant) ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      new Date(start).toISOString() !== env.FIRST_WINDOW_START ||
      new Date(end).toISOString() !== env.FIRST_WINDOW_END ||
      now < start ||
      now >= end ||
      Math.floor(start / 86_400_000) !== Math.floor((end - 1) / 86_400_000) ||
      !(await db
        .prepare(`SELECT 1 FROM r10_first_operation WHERE singleton=1 AND stopped=0
          AND ${stagingIdentity}`)
        .first())
    )
      throw Error('FIRST_STAGING_WINDOW_OR_LEDGER');
    const evidence = await observeFirstStaging(this.#meter());
    const clock = () => {
      const at = Date.now();
      if (at < start || at >= end) throw Error('FIRST_STAGING_WINDOW');
      return at;
    };
    const operation = new FirstOperation(
      db,
      { account: firstAccount, databaseId: firstStagingDb },
      () => evidence,
      overhead,
      clock,
      grant,
    );
    const catalog = new AstronomyCatalog(db, () => evidence, clock, operation);
    const studio = new EditorialStudio(
      db,
      catalog,
      () => evidence,
      clock,
      undefined,
      operation,
    );
    return { actor, db, clock, grant, operation, catalog, studio, evidence };
  }

  async collect() {
    if (this.env.FIRST_NASA_ENABLED !== 'true') return held('nasa-disabled');
    return this.#run('collector', async ({ db, clock, grant, operation }) => {
      const env = this.env;
      if (
        !env.FIRST_NASA_SIGNING_KEY ||
        !env.FIRST_NASA_VERIFY_KEY ||
        env.FIRST_NASA_SIGNING_KEY.length > 160 ||
        env.FIRST_NASA_VERIFY_KEY.length > 80
      )
        return held('nasa-disabled');
      const now = clock();
      const [privateKey, publicKey] = await Promise.all([
        importTrialKey(env.FIRST_NASA_SIGNING_KEY, true),
        importTrialKey(env.FIRST_NASA_VERIFY_KEY, false),
      ]);
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      if (
        !(await crypto.subtle.verify(
          'Ed25519',
          publicKey,
          await crypto.subtle.sign('Ed25519', privateKey, challenge),
          challenge,
        ))
      )
        return held('signing-binding');
      const feed = await readFirstNasaRss(
        operation,
        AbortSignal.timeout(30_000),
      );
      const id = await operation.receiptId();
      if (!id) return held('receipt-scope');
      const keys = new Map([
        [
          keyId,
          {
            key: publicKey,
            lane: firstNasaScope.lane,
            notBefore: now,
            notAfter: now + 30_000,
          },
        ],
      ]);
      const at = clock();
      const signed = await sealCapture(
        {
          ...firstNasaScope,
          id,
          approval: grant,
          fetchedAt: at,
          contentType: feed.type,
          content: feed.text,
        },
        keyId,
        privateKey,
        at,
        stagingScienceAudience,
      );
      const state = await new IsolatedCollectionStore(db, operation).receive(
        signed,
        keys,
        clock(),
        firstNasaScope,
      );
      if (state !== 'accepted') {
        await operation.stop();
        return held(state);
      }
      return { state, id };
    });
  }

  async quarantine() {
    return this.#run(
      'collector',
      async ({ db, clock, operation, evidence }) => {
        const id = await operation.receiptId();
        if (!id) return held('receipt-scope');
        const result = await new ScienceQuarantine(
          db,
          clock,
          operation,
        ).consume(id, target, evidence, AbortSignal.timeout(30_000));
        if (result.state !== 'quarantined') return result;
        const items = await db
          .prepare(`SELECT id FROM r03_item WHERE source_id='nasa' AND kind='news'
        AND json_extract(body,'$.captureId')=? ORDER BY id LIMIT 12`)
          .bind(id)
          .all<{ id: string }>();
        return { ...result, items: items.results.map((item) => item.id) };
      },
    );
  }

  async intake(id: string, copy: Parameters<AstronomyCatalog['ingest']>[1]) {
    return this.#run('editor', async (app) =>
      (await this.#isArticle(app, id))
        ? app.catalog.ingest(id, copy, { revision: 0, epoch: 0 })
        : held('article-scope'),
    );
  }

  async recordRights(
    id: string,
    expected: Revision,
    textRights: AstronomyContent['textRights'],
    reasonJa: string,
  ) {
    return this.#run('editor', async (app) => {
      if (!(await this.#isArticle(app, id))) return held('article-scope');
      const row = await app.db
        .prepare(`SELECT r.body,r.input FROM r04_head h JOIN r04_revision r
        ON r.id=h.id AND r.revision=h.revision WHERE h.id=? AND h.revision=? AND h.epoch=? AND h.state='pending'`)
        .bind(id, expected.revision, expected.epoch)
        .first<{ body: string; input: string }>();
      if (!row) return held('revision-conflict');
      const content = JSON.parse(row.body) as AstronomyContent;
      return app.catalog.append(
        JSON.stringify({
          ...content,
          textRights,
          revision: {
            ...content.revision,
            number: expected.revision + 1,
            previous: expected.revision,
            updatedAt: new Date(app.clock()).toISOString(),
            change: 'update',
            reasonJa,
          },
        }),
        JSON.parse(row.input),
        expected,
      );
    });
  }

  async compare(id: string, expected: Revision, checks: EvidenceCheck[]) {
    return this.#run('reviewer', async (app) =>
      (await this.#isArticle(app, id))
        ? app.catalog.compareEvidence(id, expected, app.actor, checks)
        : held('article-scope'),
    );
  }

  async approve(
    id: string,
    expected: Revision,
    reason: string,
    validUntil: string,
  ) {
    return this.#run('editor', async (app) =>
      (await this.#isArticle(app, id))
        ? app.catalog.approve(id, expected, app.actor, reason, validUntil)
        : held('article-scope'),
    );
  }

  async draft(id: string, channel: 'x' | 'telegram') {
    return this.#run('editor', async (app) =>
      (await this.#isArticle(app, id))
        ? app.studio.prepare(id, channel)
        : held('article-scope'),
    );
  }

  async approveDraft(key: string, fingerprint: string) {
    return this.#run('reviewer', async (app) =>
      (await this.#isDraft(app, key))
        ? app.studio.approve(key, fingerprint, app.actor)
        : held('article-scope'),
    );
  }

  async previewDraft(key: string) {
    return this.#run('reviewer', async (app) =>
      (await this.#isDraft(app, key))
        ? app.studio.preview(key)
        : held('article-scope'),
    );
  }

  async queueCopy(key: string) {
    return this.#run('telegram', async (app) => {
      const recipient = this.env.FIRST_TELEGRAM_RECIPIENT;
      if (!contentId(recipient) || !(await this.#isDraft(app, key, 'telegram')))
        return held('copy-scope');
      const outbox = new ScienceTelegram(app.studio);
      await outbox.schedule(recipient, key);
      const result = await outbox.assemble(recipient, key);
      const id = result?.parts.find((part) => part.part === 'copy')?.id;
      if (!id) return held('copy-not-due');
      return app.db
        .prepare('SELECT id,body_hash AS bodyHash FROM r07_outbox WHERE id=?')
        .bind(id)
        .first<{ id: string; bodyHash: string }>();
    });
  }

  async sendCopy(id: string) {
    if (this.env.FIRST_TELEGRAM_ENABLED !== 'true')
      return held('telegram-disabled');
    return this.#run('telegram', async (app) => {
      const env = this.env;
      if (
        !sha256(id) ||
        !env.FIRST_TELEGRAM_BOT_TOKEN ||
        !env.FIRST_TELEGRAM_BOT_NAME ||
        !env.FIRST_TELEGRAM_CHAT_ID ||
        !env.FIRST_TELEGRAM_USER_ID
      )
        return held('telegram-disabled');
      const row = await this.#copy(app, id);
      if (!row) return held('copy-scope');
      const secrets = {
        botToken: env.FIRST_TELEGRAM_BOT_TOKEN,
        botUsername: env.FIRST_TELEGRAM_BOT_NAME,
        chatId: env.FIRST_TELEGRAM_CHAT_ID,
        userId: env.FIRST_TELEGRAM_USER_ID,
      };
      if (
        !(await app.operation.telegramActive(
          id,
          row.hash,
          await privateTelegramBindingHash(secrets),
        ))
      )
        return held('copy-approval');
      const wire = new FirstArticleTelegram(
        app.operation,
        secrets,
        fetch,
        app.clock,
      );
      return new ScienceTelegram(app.studio).dispatchFirstArticle(id, wire);
    });
  }

  async recoverCopy(id: string) {
    return this.#run('telegram', async (app) =>
      (await this.#copy(app, id))
        ? new ScienceTelegram(app.studio).recover(id)
        : held('copy-scope'),
    );
  }

  async #copy(app: StagingAction, id: string) {
    if (!sha256(id)) return null;
    const row = await app.db
      .prepare(`SELECT json_extract(g.members,'$[0]') AS draft, o.body_hash AS hash FROM r07_outbox o
        JOIN r07_group g ON o.batch=g.id WHERE o.id=? AND o.part='copy' AND g.recipient=?
        AND json_array_length(g.members)=1`)
      .bind(id, this.env.FIRST_TELEGRAM_RECIPIENT ?? '')
      .first<{ draft: string; hash: string }>();
    return row && (await this.#isDraft(app, row.draft, 'telegram'))
      ? row
      : null;
  }

  async stop() {
    try {
      const db = this.#database();
      this.#actor('collector');
      await db
        .prepare(
          `UPDATE r10_first_operation SET stopped=1 WHERE singleton=1 AND ${stagingIdentity}`,
        )
        .run();
      return {
        state:
          (await db
            .prepare(`SELECT stopped FROM r10_first_operation
        WHERE singleton=1 AND ${stagingIdentity}`)
            .first<number>('stopped')) === 1
            ? 'stopped'
            : 'held',
      } as const;
    } catch {
      return held('stop-unverified');
    }
  }

  async #isArticle(app: StagingAction, id: string) {
    const receipt = await app.operation.receiptId();
    return (
      sha256(id) &&
      !!receipt &&
      !!(await app.db
        .prepare(`SELECT 1 FROM r03_item
      WHERE id=? AND source_id='nasa' AND kind='news' AND json_extract(body,'$.captureId')=?`)
        .bind(id, receipt)
        .first())
    );
  }

  async #isDraft(app: StagingAction, id: string, channel?: 'telegram') {
    const row = sha256(id) ? await app.studio.row(id) : null;
    return (
      !!row &&
      (!channel || row.channel === channel) &&
      this.#isArticle(app, row.item)
    );
  }
}
