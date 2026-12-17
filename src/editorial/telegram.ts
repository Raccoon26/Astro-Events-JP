import { contentId } from '../astronomy/catalog/science';
import type { ContentKind } from '../astronomy/contracts';
import { digest } from '../collection/text';
import { FakeNotificationWire } from '../notifications/fake';
import { FirstArticleTelegram } from '../notifications/live-providers';
import { NotificationProtocol } from '../notifications/protocol';
import { DeliveryFault } from '../notifications/types';
import { jst, labels, type Prepared } from './compose';
import {
  type Cadence,
  deliveryWindow,
  endOfQuiet,
  readPreferences,
} from './preferences';
import { type DraftRow, type EditorialStudio, type Fence } from './studio';

type Target = {
  recipient: string;
  rev: number;
  chat: string;
  settings: string;
};
type Intent = {
  draft: string;
  rev: number;
  cadence: Exclude<Cadence, 'off'>;
  period: string;
  due: number;
};
type Group = {
  id: string;
  recipient: string;
  rev: number;
  period: string;
  cadence: Intent['cadence'];
  members: string;
  made: number;
};
type Delivery = {
  id: string;
  batch: string;
  part: 'copy' | 'management';
  state: 'pending' | 'sending' | 'sent' | 'failed' | 'uncertain' | 'held';
  body: string;
  body_hash: string;
  condition_hash: string;
  started: number | null;
  lease: number | null;
  owner: string | null;
  attempts: number;
  next_attempt: number | null;
  reason: string | null;
  receipt: string | null;
};
const maxMembers = 4;
const maxAge = 8 * 24 * 60 * 60 * 1000;
const short = (hex: string) => /^[a-f0-9]{64}$/.test(hex);

export class ScienceTelegram {
  constructor(private readonly studio: EditorialStudio) {}
  private sql(query: string, ...args: unknown[]) {
    return this.studio.sql(query, ...args);
  }
  private target(recipient: string) {
    return this.sql(
      'SELECT * FROM r07_preference WHERE recipient=?',
      recipient,
    ).first<Target>();
  }
  private async receivedPrevious(draft: DraftRow, recipient: string) {
    if (!['correction', 'withdrawal'].includes(draft.purpose)) return true;
    return !!(await this.sql(
      `SELECT 1 FROM r07_draft old JOIN r07_intent i ON old.id=i.draft
      JOIN r07_outbox o ON o.batch=i.queue_id AND o.part='copy' AND o.state='sent'
      WHERE old.item=? AND (old.revision<? OR old.revision=? AND ?='withdrawal')
      AND old.purpose<>'withdrawal' AND i.recipient=? LIMIT 1`,
      draft.item,
      draft.revision,
      draft.revision,
      draft.purpose,
      recipient,
    ).first());
  }
  async preferences(
    recipient: string,
    chat: string,
    input: unknown,
    expected: number,
  ) {
    if (
      !contentId(recipient) ||
      !/^[1-9][0-9]{0,13}$/.test(chat) ||
      !Number.isInteger(expected) ||
      expected < 0
    )
      throw Error('RECIPIENT_INPUT');
    const setting = readPreferences(input);
    if (!setting || setting.revision !== expected + 1) return false;
    if (!(await this.studio.budget())) throw Error('STUDIO_BUDGET');
    const payload = JSON.stringify(setting);
    if (expected === 0)
      return !!(await this.sql(
        'INSERT OR IGNORE INTO r07_preference VALUES(?,?,?,?) RETURNING recipient',
        recipient,
        setting.revision,
        chat,
        payload,
      ).first());
    return !!(await this.sql(
      'UPDATE r07_preference SET rev=?,settings=? WHERE recipient=? AND chat=? AND rev=? RETURNING recipient',
      setting.revision,
      payload,
      recipient,
      chat,
      expected,
    ).first());
  }
  private parse(target: Target | null) {
    if (!target) return null;
    const prefs = readPreferences(JSON.parse(target.settings));
    return prefs && prefs.revision === target.rev ? { target, prefs } : null;
  }
  async schedule(recipient: string, key: string) {
    if (!contentId(recipient) || !short(key)) throw Error('INTENT_INPUT');
    if (!(await this.studio.budget())) throw Error('STUDIO_BUDGET');
    const selected = this.parse(await this.target(recipient)),
      row = await this.studio.row(key);
    if (
      !selected ||
      !row ||
      row.channel !== 'telegram' ||
      row.state !== 'approved' ||
      !(await this.receivedPrevious(row, recipient))
    )
      return null;
    const proposal = await this.studio.current(row);
    if (!proposal) return null;
    const at = this.studio.clock(),
      schedule = deliveryWindow(
        selected.prefs,
        proposal.kind,
        proposal.importance,
        at,
      );
    if (!schedule) return null;
    const guard = this.studio.fence(row, at);
    const copyKey = await digest(
      JSON.stringify([
        proposal.purpose,
        proposal.text,
        proposal.purpose === 'withdrawal' ? proposal.item : null,
      ]),
    );
    const result = await this.sql(
      `INSERT OR IGNORE INTO r07_intent(recipient,draft,rev,cadence,period,due,priority,copy_key)
      SELECT ?,id,?,?,?,?,?,? FROM r07_draft WHERE id=? AND state='approved' AND fingerprint=?
      AND EXISTS(SELECT 1 FROM r07_preference WHERE recipient=? AND rev=?) AND ${guard.sql}
      ON CONFLICT(recipient,draft) DO UPDATE SET rev=excluded.rev,cadence=excluded.cadence,period=excluded.period,due=excluded.due,priority=excluded.priority
      WHERE r07_intent.queue_id IS NULL AND r07_intent.retired IS NULL AND r07_intent.rev<excluded.rev RETURNING due`,
      recipient,
      selected.prefs.revision,
      schedule.cadence,
      schedule.key,
      schedule.due,
      proposal.importance,
      copyKey,
      key,
      row.fingerprint,
      recipient,
      selected.prefs.revision,
      ...guard.args,
    ).first<number>('due');
    return result === null ? null : { ...schedule, due: result };
  }
  private build(
    cadence: Group['cadence'],
    items: Prepared[],
    xParts: string[] = [],
  ) {
    const body = items.map((item) => item.text).join('\n\n────────\n\n');
    const title =
      cadence === 'daily'
        ? '【天文情報・日次まとめ】\n\n'
        : cadence === 'weekly'
          ? '【天文情報・週次まとめ】\n\n'
          : '';
    const info = title + body;
    const xCopy = xParts.length
      ? '\n\n【X投稿用・手動】\n' +
        xParts
          .map((text, index) => {
            const part =
              xParts.length === 1 ? '' : `${index + 1}/${xParts.length}`;
            const hint = text.length > 256 ? '本文からコピー' : '';
            const label = [part, hint].filter(Boolean).join('｜');
            return label ? `〔${label}〕\n${text}` : text;
          })
          .join('\n\n────────\n\n')
      : '';
    const includesX = xCopy.length > 0 && info.length + xCopy.length <= 4096;
    const copy = includesX ? info + xCopy : info;
    const management = [
      '天文配信の確認',
      ...items.map((value) => {
        const timing = [
          labels[value.kind],
          value.purpose === 'publication'
            ? '新着'
            : value.purpose === 'correction'
              ? '訂正'
              : '撤回',
          jst(value.checkedAt),
        ].join('｜');
        const photos = value.preview.length
          ? value.preview
              .map((p) =>
                p.type === 'attachment'
                  ? p.variant === 'thumbnail'
                    ? 'サムネイルの添付可'
                    : p.variant === 'representative'
                      ? '代表画像の添付可'
                      : '原版の添付可'
                  : '出典リンクのみ',
              )
              .join('、')
          : '写真なし';
        return timing + '\n' + photos;
      }),
    ].join('\n\n');
    if (copy.length > 4096 || management.length > 4096) return null;
    return { copy, management, includesX };
  }
  private async copyBundle(
    drafts: DraftRow[],
    items: Prepared[],
    cadence: Group['cadence'],
  ) {
    const approved =
      drafts.length === 1 && drafts[0]
        ? await this.studio.xCopyForTelegram(drafts[0])
        : null;
    const body = this.build(cadence, items, approved?.parts);
    if (!body) return null;
    // Telegram copy_text permits 1–256 characters. UTF-16 units are a conservative bound.
    const keyboard = approved?.parts
      .map((text, index) =>
        text.length <= 256
          ? [
              {
                text:
                  approved.parts.length === 1
                    ? 'X文面をコピー'
                    : `X文面 ${index + 1} をコピー`,
                copy_text: { text },
              },
            ]
          : [],
      )
      .filter((row) => row.length);
    return {
      ...body,
      keyboard: body.includesX ? keyboard : undefined,
      xFence: body.includesX ? approved?.fence : undefined,
    };
  }
  async assemble(recipient: string, onlyDraft?: string) {
    if (
      !contentId(recipient) ||
      (onlyDraft !== undefined && !short(onlyDraft)) ||
      !(await this.studio.budget())
    )
      throw Error('ASSEMBLY_OR_BUDGET');
    const selected = this.parse(await this.target(recipient)),
      now = this.studio.clock();
    if (!selected?.prefs.enabled || endOfQuiet(now, selected.prefs) > now)
      return null;
    const candidates = (
      await this.sql(
        `SELECT draft,rev,cadence,period,due FROM r07_intent WHERE recipient=? AND rev=?
      AND queue_id IS NULL AND retired IS NULL AND due<=? AND due>=?
      ${onlyDraft === undefined ? '' : 'AND draft=?'} ORDER BY due,priority DESC,draft LIMIT 10`,
        recipient,
        selected.prefs.revision,
        now,
        now - maxAge,
        ...(onlyDraft === undefined ? [] : [onlyDraft]),
      ).all<Intent>()
    ).results;
    const accepted: { draft: DraftRow; current: Prepared; intent: Intent }[] =
      [];
    for (const intent of candidates) {
      const first = accepted[0]?.intent;
      if (
        first &&
        (first.cadence === 'immediate' ||
          first.cadence !== intent.cadence ||
          first.period !== intent.period)
      )
        continue;
      const draft = await this.studio.row(intent.draft);
      if (draft?.state !== 'approved') {
        await this.retire(recipient, intent, 'not-current');
        continue;
      }
      const current = await this.studio.current(draft);
      if (
        !current ||
        selected.prefs.categories[current.kind] !== intent.cadence ||
        !(await this.receivedPrevious(draft, recipient))
      ) {
        if (!current) await this.retire(recipient, intent, 'not-current');
        continue;
      }
      if (
        !this.build(intent.cadence, [
          ...accepted.map((x) => x.current),
          current,
        ])
      )
        break;
      accepted.push({ draft, current, intent });
      if (accepted.length === maxMembers) break;
    }
    const first = accepted[0]?.intent;
    if (!first) return null;
    const manifest = accepted.map((x) => x.draft.id);
    const batch = await digest(
      JSON.stringify([
        recipient,
        selected.prefs.revision,
        first.cadence,
        first.period,
        manifest,
      ]),
    );
    const body = await this.copyBundle(
      accepted.map((x) => x.draft),
      accepted.map((x) => x.current),
      first.cadence,
    );
    if (!body) return null;
    const encoded = JSON.stringify(manifest);
    const guards = accepted.map(({ draft }) => this.studio.fence(draft, now));
    if (body.xFence) guards.push(body.xFence);
    const proof = await this.condition(
      accepted.map((x) => x.current),
      selected.prefs.revision,
    );
    const parts = await Promise.all(
      (['copy', 'management'] as const).map(async (part) => ({
        part,
        id: await digest(batch + ':' + part),
        body: body[part],
        hash: await digest(body[part]),
      })),
    );
    await this.studio.db.batch([
      this.sql(
        `INSERT OR IGNORE INTO r07_group SELECT ?,?,?,?,?,?,?
        WHERE EXISTS(SELECT 1 FROM r07_preference WHERE recipient=? AND rev=?)
        AND (SELECT count(*) FROM r07_intent WHERE recipient=? AND rev=? AND queue_id IS NULL AND retired IS NULL AND draft IN (SELECT value FROM json_each(?)))=?
        AND ${guards.map((g) => g.sql).join(' AND ')}`,
        batch,
        recipient,
        selected.prefs.revision,
        first.period,
        first.cadence,
        encoded,
        now,
        recipient,
        selected.prefs.revision,
        recipient,
        selected.prefs.revision,
        encoded,
        manifest.length,
        ...guards.flatMap((g) => g.args),
      ),
      this.sql(
        `UPDATE r07_intent SET queue_id=? WHERE recipient=? AND rev=? AND queue_id IS NULL AND retired IS NULL AND draft IN (SELECT value FROM json_each(?))
        AND EXISTS(SELECT 1 FROM r07_group WHERE id=?)`,
        batch,
        recipient,
        selected.prefs.revision,
        encoded,
        batch,
      ),
      ...parts.map((value) =>
        this.sql(
          `INSERT OR IGNORE INTO r07_outbox(id,batch,part,state,body,body_hash,condition_hash)
        SELECT ?,?,?,'pending',?,?,? WHERE EXISTS(SELECT 1 FROM r07_group WHERE id=?)`,
          value.id,
          batch,
          value.part,
          value.body,
          value.hash,
          proof,
          batch,
        ),
      ),
    ]);
    return (await this.sql(
      'SELECT id FROM r07_group WHERE id=?',
      batch,
    ).first())
      ? { batch, parts: parts.map(({ id, part }) => ({ id, part })) }
      : null;
  }
  private retire(recipient: string, intent: Intent, reason: 'not-current') {
    return this.sql(
      'UPDATE r07_intent SET retired=? WHERE recipient=? AND draft=? AND rev=? AND queue_id IS NULL AND retired IS NULL',
      reason,
      recipient,
      intent.draft,
      intent.rev,
    ).run();
  }
  async retireExpired() {
    if (!(await this.studio.budget())) throw Error('STUDIO_BUDGET');
    const at = this.studio.clock();
    const expiry = await this.sql(
      `UPDATE r07_intent SET retired='age' WHERE (recipient,draft) IN
        (SELECT recipient,draft FROM r07_intent WHERE queue_id IS NULL AND retired IS NULL AND due<? ORDER BY due,recipient,draft LIMIT 12)`,
      at - maxAge,
    ).run();
    return { retired: expiry.meta.changes };
  }
  private condition(items: Prepared[], revision: number) {
    return digest(
      JSON.stringify([revision, items.map((item) => item.fingerprint)]),
    );
  }
  private async payload(delivery: Delivery) {
    const group = await this.sql(
      'SELECT * FROM r07_group WHERE id=?',
      delivery.batch,
    ).first<Group>();
    if (!group || group.made + maxAge < this.studio.clock()) return null;
    const selected = this.parse(await this.target(group.recipient));
    if (!selected?.prefs.enabled || selected.prefs.revision !== group.rev)
      return null;
    const manifest: unknown = JSON.parse(group.members);
    if (
      !Array.isArray(manifest) ||
      !manifest.length ||
      manifest.length > maxMembers ||
      manifest.some((id) => typeof id !== 'string' || !short(id))
    )
      return null;
    const drafts: DraftRow[] = [];
    const current: Prepared[] = [],
      fences: Fence[] = [];
    for (const id of manifest as string[]) {
      const draft = await this.studio.row(id);
      if (
        !draft ||
        draft.state !== 'approved' ||
        !(await this.receivedPrevious(draft, group.recipient))
      )
        return null;
      const value = await this.studio.current(draft);
      if (
        !value ||
        selected.prefs.categories[value.kind] !== group.cadence ||
        selected.prefs.minimumImportance > value.importance
      )
        return null;
      current.push(value);
      drafts.push(draft);
      fences.push(this.studio.fence(draft, this.studio.clock()));
    }
    const body = await this.copyBundle(drafts, current, group.cadence);
    if (
      !body ||
      body[delivery.part] !== delivery.body ||
      (await this.condition(current, group.rev)) !== delivery.condition_hash ||
      (await digest(delivery.body)) !== delivery.body_hash
    )
      return null;
    if (body.xFence) fences.push(body.xFence);
    return { ...selected, group, fences, keyboard: body.keyboard };
  }
  private delivery(id: string) {
    if (!short(id)) throw Error('DELIVERY_ID');
    return this.sql(
      'SELECT * FROM r07_outbox WHERE id=?',
      id,
    ).first<Delivery>();
  }
  private async held(id: string, reason: string, owner?: string) {
    await this.sql(
      "UPDATE r07_outbox SET state='held',reason=?,owner=NULL,lease=NULL WHERE id=? AND (state IN ('pending','failed') OR (state='sending' AND owner=? AND started IS NULL))",
      reason,
      id,
      owner ?? null,
    ).run();
    return { state: 'held' as const };
  }
  async dispatch(id: string, wire: FakeNotificationWire) {
    if (!(wire instanceof FakeNotificationWire))
      throw Error('STUDIO_BUDGET_OR_MODE');
    return this.dispatchThrough(id, wire);
  }

  async dispatchFirstArticle(id: string, wire: FirstArticleTelegram) {
    if (
      !(wire instanceof FirstArticleTelegram) ||
      wire.operation.db !== this.studio.db
    )
      throw Error('STUDIO_BUDGET_OR_MODE');
    return this.dispatchThrough(id, wire);
  }

  private async dispatchThrough(
    id: string,
    wire: FakeNotificationWire | FirstArticleTelegram,
  ) {
    const first = wire instanceof FirstArticleTelegram ? wire : null;
    if (!(await this.studio.budget(true))) throw Error('STUDIO_BUDGET_OR_MODE');
    const row = await this.delivery(id),
      now = this.studio.clock();
    if (
      !row ||
      !(
        row.state === 'pending' ||
        (row.state === 'failed' &&
          row.next_attempt !== null &&
          row.next_attempt <= now)
      )
    )
      return { state: 'unchanged' as const };
    const valid = await this.payload(row);
    if (!valid) return this.held(id, 'SOURCE_OR_CONSENT_CHANGED');
    if (endOfQuiet(now, valid.prefs) > now) return { state: 'quiet' as const };
    if (first && (row.part !== 'copy' || row.state !== 'pending'))
      return { state: 'unchanged' as const };
    const owner = crypto.randomUUID();
    const startedGuard = (guards: Fence[]) =>
      [
        ...guards.map((f) => f.sql),
        'EXISTS(SELECT 1 FROM r07_preference WHERE recipient=? AND rev=?)',
      ].join(' AND ');
    const args = (guards: Fence[]) => [
      ...guards.flatMap((f) => f.args),
      valid.group.recipient,
      valid.group.rev,
    ];
    const claimed = await this.sql(
      `UPDATE r07_outbox SET state='sending',owner=?,lease=?,attempts=attempts+1,started=NULL
      WHERE id=? AND attempts<3 AND (state='pending' OR state='failed' AND next_attempt<=?)
      AND ${startedGuard(valid.fences)} AND (part='copy' OR EXISTS(SELECT 1 FROM r07_outbox a WHERE a.batch=r07_outbox.batch AND a.part='copy' AND a.state='sent')) RETURNING id`,
      owner,
      now + 30_000,
      id,
      now,
      ...args(valid.fences),
    ).first();
    if (!claimed) return { state: 'unchanged' as const };
    if (first) {
      try {
        if (!(await first.confirm(id, row.body_hash, valid.target.chat)))
          return this.held(id, 'FIRST_TELEGRAM_NOT_AUTHORIZED', owner);
      } catch {
        return this.held(id, 'FIRST_TELEGRAM_IDENTITY_UNVERIFIED', owner);
      }
    }
    const reaffirmed = await this.payload(row),
      at = this.studio.clock();
    if (!reaffirmed || endOfQuiet(at, reaffirmed.prefs) > at)
      return this.held(id, 'SOURCE_OR_CONSENT_CHANGED', owner);
    const [started] = await this.studio.db.batch([
      this.sql(
        `UPDATE r07_outbox SET started=? WHERE id=? AND owner=? AND state='sending' AND started IS NULL AND lease>? AND ${startedGuard(reaffirmed.fences)} RETURNING id`,
        at,
        id,
        owner,
        at,
        ...args(reaffirmed.fences),
      ),
      this.sql(
        `INSERT OR IGNORE INTO r07_attempt(delivery,owner,started)
        SELECT id,owner,started FROM r07_outbox WHERE id=? AND owner=? AND state='sending' AND started=?`,
        id,
        owner,
        at,
      ),
    ]);
    if (!started?.meta.changes)
      return this.held(id, 'START_GUARD_CHANGED', owner);
    let receipt: string, status: 'failed' | 'uncertain';
    try {
      if (wire instanceof FirstArticleTelegram) {
        receipt = await wire.send(
          id,
          row.body_hash,
          owner,
          reaffirmed.target.chat,
          row.body,
          reaffirmed.keyboard,
        );
      } else {
        const response = await new NotificationProtocol(
          wire,
          this.studio.clock,
        ).telegram(reaffirmed.target.chat, {
          chat_id: reaffirmed.target.chat,
          text: row.body,
          link_preview_options: { is_disabled: true },
          ...(row.part === 'copy' && reaffirmed.keyboard?.length
            ? { reply_markup: { inline_keyboard: reaffirmed.keyboard } }
            : {}),
        });
        receipt = response.externalId;
      }
    } catch (error) {
      status =
        error instanceof DeliveryFault && !error.uncertain
          ? 'failed'
          : 'uncertain';
      const raw =
        !first &&
        error instanceof DeliveryFault &&
        status === 'failed' &&
        error.retryAt
          ? Date.parse(error.retryAt)
          : NaN;
      await this.finish(
        id,
        owner,
        status,
        null,
        Number.isFinite(raw) ? raw : null,
      );
      if (first) await first.operation.stop();
      return { state: status };
    }
    const saved = await this.finish(id, owner, 'sent', receipt, null);
    return saved
      ? { state: 'sent' as const, receipt }
      : { state: 'uncertain' as const };
  }
  private async finish(
    id: string,
    owner: string,
    state: 'sent' | 'uncertain' | 'failed',
    receipt: string | null,
    next: number | null,
  ) {
    const at = this.studio.clock();
    const result = await this.studio.db.batch([
      this.sql(
        `UPDATE r07_outbox SET state=?,receipt=?,completed=?,next_attempt=?,owner=NULL,lease=NULL,
        reason=CASE WHEN ?='sent' THEN NULL WHEN ?='failed' THEN 'PROVIDER_REJECTED' ELSE 'RECEIPT_UNKNOWN' END
        WHERE id=? AND owner=? AND state='sending' RETURNING id`,
        state,
        receipt,
        at,
        next,
        state,
        state,
        id,
        owner,
      ),
      this.sql(
        'UPDATE r07_attempt SET finished=?,result=? WHERE delivery=? AND owner=? AND changes()=1',
        at,
        state,
        id,
        owner,
      ),
    ]);
    return !!result[0]?.meta.changes;
  }
  async recover(id: string) {
    if (!short(id) || !(await this.studio.budget()))
      throw Error('RECOVERY_OR_BUDGET');
    const now = this.studio.clock();
    const row = await this.sql(
      `SELECT id,owner,lease,started FROM r07_outbox WHERE id=? AND state='sending'`,
      id,
    ).first<Pick<Delivery, 'id' | 'owner' | 'lease' | 'started'>>();
    return this.recoverLease(row, now);
  }

  async recoverExpired() {
    if (!(await this.studio.budget())) throw Error('RECOVERY_OR_BUDGET');
    const now = this.studio.clock();
    const { results } = await this.sql(
      `SELECT id,owner,lease,started FROM r07_outbox
      WHERE state='sending' AND lease<=? ORDER BY lease,id LIMIT 2`,
      now,
    ).all<Pick<Delivery, 'id' | 'owner' | 'lease' | 'started'>>();
    const recovered = [];
    for (const row of results)
      recovered.push({ id: row.id, ...(await this.recoverLease(row, now)) });
    return recovered;
  }

  private async recoverLease(
    row: Pick<Delivery, 'id' | 'owner' | 'lease' | 'started'> | null,
    now: number,
  ) {
    if (!row?.owner || row.lease === null || row.lease > now)
      return { state: 'unchanged' as const };
    if (row.started !== null) {
      const ok = await this.finish(row.id, row.owner, 'uncertain', null, null);
      return { state: ok ? 'uncertain' : 'unchanged' };
    }
    const reset = await this.sql(
      `UPDATE r07_outbox SET state='pending',owner=NULL,lease=NULL,attempts=attempts-1
      WHERE id=? AND owner=? AND lease<=? AND started IS NULL AND state='sending' RETURNING id`,
      row.id,
      row.owner,
      now,
    ).first();
    return { state: reset ? 'pending' : 'unchanged' };
  }
  async reconcile(id: string, reference: number, wire: FakeNotificationWire) {
    if (
      !(wire instanceof FakeNotificationWire) ||
      !Number.isSafeInteger(reference) ||
      reference < 1 ||
      !(await this.studio.budget())
    )
      throw Error('RECEIPT_OR_BUDGET');
    const row = await this.delivery(id);
    if (
      !row ||
      row.state !== 'uncertain' ||
      row.started === null ||
      row.body_hash !== (await digest(row.body))
    )
      return false;
    const group = await this.sql(
      'SELECT recipient FROM r07_group WHERE id=?',
      row.batch,
    ).first<{ recipient: string }>();
    const target = group ? await this.target(group.recipient) : null;
    const response = wire.messages.get(reference);
    const chat = response?.chat as { id?: unknown } | undefined;
    if (
      !target ||
      response?.message_id !== reference ||
      response.text !== row.body ||
      String(chat?.id) !== target.chat
    )
      return false;
    const result = await this.studio.db.batch([
      this.sql(
        `UPDATE OR IGNORE r07_outbox SET state='sent',reason='SIMULATED_POSITIVE_RECEIPT',receipt=?,completed=?
        WHERE id=? AND state='uncertain' AND receipt IS NULL RETURNING id`,
        String(reference),
        this.studio.clock(),
        id,
      ),
      this.sql(
        "UPDATE r07_attempt SET result='sent-reconciled' WHERE delivery=? AND started=? AND result='uncertain' AND changes()=1",
        id,
        row.started,
      ),
    ]);
    return !!result[0]?.meta.changes;
  }
}
