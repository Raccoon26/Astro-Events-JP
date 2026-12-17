import { contentId } from '../astronomy/catalog/science';
import type { AstronomyCatalog } from '../astronomy/catalog/store';
import { digest } from '../collection/text';
import {
  type AccountObservation,
  assess,
  STRUCTURAL,
} from '../operations/policy';
import { extractUrls, validateLength } from '../posts/length';
import type { FirstOperation } from '../release/first-operation';
import {
  compose,
  draftFingerprint,
  editionFormat,
  type Lane,
  type Prepared,
  type Purpose,
} from './compose';

export type DraftState =
  | Prepared['state']
  | 'verification-wait'
  | 'rights-wait'
  | 'approved'
  | 'posted'
  | 'correction-required'
  | 'withdrawn';
export type DraftRow = {
  id: string;
  item: string;
  revision: number;
  epoch: number;
  channel: Lane;
  purpose: Purpose;
  state: DraftState;
  body: string;
  fingerprint: string;
  created: number;
};
type Held = {
  state: 'verification-wait' | 'rights-wait';
  item: string;
  revision: number;
  epoch: number;
  purpose: Purpose;
  channel: Lane;
};
export type Proposal = Prepared | Held;
export type Fence = { sql: string; args: unknown[] };
const budgetCost = {
  ...STRUCTURAL,
  reads: 2_000,
  writes: 30,
  databaseBytes: 24_576,
};
const ownsFixture = 'editorial-fixture-v1';
const baseline = {
  requests: 281,
  reads: 784_800,
  writes: 63_280,
  databaseBytes: 96_000_000,
  telemetry: 2_000_000,
};
const dailyActions = 23,
  dailySend = 18;
const rightHold = new Set(['rights', 'source-hold', 'claim-hold']);

type XEdit = { base: string; note: string; part: number };

async function editedX(base: Prepared, edit: XEdit) {
  if (
    base.channel !== 'x' ||
    base.fingerprint !== edit.base ||
    typeof edit.note !== 'string' ||
    edit.note.length > 120 ||
    !/^[^<>\p{C}\r\n]+$/u.test(edit.note) ||
    extractUrls(edit.note).length ||
    !Number.isInteger(edit.part) ||
    !base.parts[edit.part]
  )
    return null;
  const extra = '編集部より：' + edit.note;
  const parts = base.parts.map((part, index) => {
    if (index !== edit.part) return part;
    const text = part.text + '\n' + extra;
    const measured = validateLength(text);
    return {
      text,
      weightedLength: measured.valid ? measured.weightedLength : -1,
    };
  });
  if (
    parts.some(
      ({ weightedLength }) => weightedLength < 1 || weightedLength > 280,
    )
  )
    return null;
  const edited = { ...base, text: base.text + '\n' + extra, parts };
  return { ...edited, fingerprint: await draftFingerprint(edited) };
}

export class EditorialStudio {
  constructor(
    readonly db: D1Database,
    readonly catalog: AstronomyCatalog,
    private readonly observe: () => AccountObservation | null,
    readonly clock = Date.now,
    private readonly xEditKey?: CryptoKey,
    private readonly staging?: FirstOperation,
  ) {}
  withXEdits(key: CryptoKey) {
    return new EditorialStudio(
      this.db,
      this.catalog,
      this.observe,
      this.clock,
      key,
      this.staging,
    );
  }

  private editBytes(id: string, edit: XEdit) {
    return Uint8Array.from(
      new TextEncoder().encode(
        JSON.stringify([id, edit.base, edit.note, edit.part]),
      ),
    );
  }
  sql(query: string, ...args: unknown[]) {
    return this.db.prepare(query).bind(...args);
  }
  async budget(send = false) {
    if (
      this.staging
        ? !(await this.staging.readyForScience(this.db))
        : (await this.sql('SELECT mode FROM r07_identity').first('mode')) !==
          ownsFixture
    )
      return false;
    const at = this.clock(),
      day = new Date(at).toISOString().slice(0, 10);
    const account = this.observe();
    if (account?.provenance !== (this.staging ? 'cloudflare' : 'fixture'))
      return false;
    const count = (await this.sql(
      'SELECT jobs,sends FROM r07_budget WHERE day=?',
      day,
    ).first<{ jobs: number; sends: number }>()) ?? { jobs: 0, sends: 0 };
    if (count.jobs >= dailyActions || (send && count.sends >= dailySend))
      return false;
    if (this.staging && (count.jobs >= 23 || (send && count.sends >= 1)))
      return false;
    const previous = {
      requests:
        baseline.requests + count.jobs * budgetCost.requests + count.sends,
      reads: baseline.reads + count.jobs * budgetCost.reads,
      writes: baseline.writes + count.jobs * budgetCost.writes,
      databaseBytes:
        baseline.databaseBytes + count.jobs * budgetCost.databaseBytes,
      telemetry: baseline.telemetry + count.jobs * budgetCost.telemetry,
    };
    if (
      !this.staging &&
      !assess(
        account,
        previous,
        { ...budgetCost, subrequests: send ? 1 : 0 },
        at,
      ).allowed
    )
      return false;
    const fence = this.staging?.scienceFence(at) ?? { sql: '1', args: [] };
    const next = await this.sql(
      `INSERT INTO r07_budget(day,jobs,sends) SELECT ?,1,? WHERE ${fence.sql} ON CONFLICT(day) DO UPDATE SET
      jobs=jobs+1,sends=sends+excluded.sends WHERE jobs=? AND sends=? RETURNING day`,
      day,
      Number(send),
      ...fence.args,
      count.jobs,
      count.sends,
    ).first();
    return next !== null;
  }
  async row(key: string) {
    if (!/^[a-f0-9]{64}$/.test(key)) throw Error('DRAFT_ID');
    return this.sql(
      'SELECT * FROM r07_draft WHERE id=?',
      key,
    ).first<DraftRow>();
  }
  async target(
    item: string,
    channel: Lane,
    personal = false,
  ): Promise<Proposal> {
    const edition = await this.catalog.editorial(item, channel);
    if (edition.state === 'ready') {
      const rendered = await compose(edition, channel, personal);
      if (rendered) return rendered;
    }
    return {
      state: rightHold.has(edition.state) ? 'rights-wait' : 'verification-wait',
      item,
      revision: 0,
      epoch: 0,
      purpose: personal ? 'personal-photo' : 'publication',
      channel,
    };
  }
  async withdrawal(
    item: string,
    channel: Lane,
    expected?: number,
  ): Promise<Prepared | null> {
    const edition = await this.catalog.editorial(item, channel);
    if (
      edition.state !== 'withdrawn' ||
      !('revision' in edition) ||
      (expected !== undefined && edition.revision !== expected)
    )
      return null;
    const old =
      channel === 'x'
        ? await this.sql(
            'SELECT posted_at at FROM r07_publication WHERE item=? AND revision<=? ORDER BY revision DESC LIMIT 1',
            item,
            edition.revision,
          ).first<{ at: number }>()
        : await this.sql(
            `SELECT o.completed at FROM r07_draft d JOIN r07_intent i ON i.draft=d.id
          JOIN r07_outbox o ON o.batch=i.queue_id AND o.part='copy' AND o.state='sent'
          WHERE d.item=? AND d.revision<=? AND d.purpose<>'withdrawal' ORDER BY d.revision DESC,o.completed DESC LIMIT 1`,
            item,
            edition.revision,
          ).first<{ at: number }>();
    if (!old?.at) return null;
    const prior = await this.sql(
      "SELECT body FROM r07_draft WHERE item=? AND channel=? AND revision<=? AND purpose<>'withdrawal' AND state IN ('posted','approved') ORDER BY revision DESC,created DESC,id LIMIT 1",
      item,
      channel,
      edition.revision,
    ).first<{ body: string }>();
    if (!prior) return null;
    const v = JSON.parse(prior.body) as Prepared;
    const text =
      '【撤回のお知らせ】\n先にお知らせした資料が撤回されました。以前の内容は参照しないでください。';
    const value = {
      state: 'draft',
      item,
      revision: edition.revision,
      epoch: edition.epoch,
      purpose: 'withdrawal',
      channel,
      kind: v.kind,
      importance: 100,
      origin: 'notice',
      checkedAt: v.checkedAt,
      publishedAt: new Date(old.at).toISOString(),
      evidence: [],
      title: '',
      text,
      parts:
        channel === 'x'
          ? [{ text, weightedLength: validateLength(text).weightedLength }]
          : [],
      preview: [],
      sourceUrl: null,
    } as const satisfies Omit<Prepared, 'fingerprint'>;
    return {
      ...value,
      parts: [...value.parts],
      fingerprint: await draftFingerprint(value),
    };
  }
  async prepare(
    item: string,
    channel: Lane,
    personal = false,
    withdraw = false,
  ) {
    if (
      !contentId(item) ||
      !['x', 'telegram'].includes(channel) ||
      (personal && channel !== 'x')
    )
      throw Error('DRAFT_INPUT');
    if (!(await this.budget())) throw Error('STUDIO_BUDGET');
    const proposal = withdraw
      ? await this.withdrawal(item, channel)
      : await this.target(item, channel, personal);
    if (!proposal) return null;
    const hash =
      'fingerprint' in proposal
        ? proposal.fingerprint
        : await digest(JSON.stringify(proposal));
    const key = await digest(
      JSON.stringify([
        editionFormat,
        item,
        proposal.revision,
        proposal.epoch,
        channel,
        proposal.purpose,
      ]),
    );
    const sourceKey =
      'sourceUrl' in proposal && proposal.sourceUrl
        ? await digest(
            new URL(proposal.sourceUrl).origin +
              new URL(proposal.sourceUrl).pathname,
          )
        : '';
    const titleKey =
      'title' in proposal && proposal.title
        ? await digest(
            proposal.title
              .normalize('NFKC')
              .toLowerCase()
              .replace(/[\p{P}\p{Z}\s]+/gu, ''),
          )
        : '';
    await this.sql(
      `INSERT INTO r07_draft(id,item,revision,epoch,channel,purpose,state,body,fingerprint,created,source_key,title_key)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,
      key,
      item,
      proposal.revision,
      proposal.epoch,
      channel,
      proposal.purpose,
      proposal.state,
      JSON.stringify(proposal),
      hash,
      this.clock(),
      sourceKey,
      titleKey,
    ).run();
    const saved = await this.row(key);
    return {
      id: key,
      state: saved?.fingerprint !== hash ? 'editorial-wait' : saved.state,
      fingerprint: saved?.fingerprint ?? hash,
    };
  }
  fence(draft: DraftRow, at: number): Fence {
    if (draft.purpose === 'withdrawal')
      return {
        sql: "EXISTS(SELECT 1 FROM r04_head WHERE id=? AND revision=? AND epoch=? AND state='withdrawn')",
        args: [draft.item, draft.revision, draft.epoch],
      };
    return this.catalog.editorialFence(
      draft.item,
      draft.revision,
      draft.epoch,
      at,
    );
  }
  /** Export X copy only when that channel has its own current approval. */
  async xCopyForTelegram(draft: DraftRow) {
    if (
      draft.channel !== 'telegram' ||
      draft.purpose === 'withdrawal' ||
      !(await this.budget())
    )
      return null;
    const { results } = await this.sql(
      `SELECT * FROM r07_draft
      WHERE item=? AND revision=? AND epoch=? AND channel='x' AND purpose=?
        AND state='approved' LIMIT 2`,
      draft.item,
      draft.revision,
      draft.epoch,
      draft.purpose,
    ).all<DraftRow>();
    if (results.length !== 1) return null;
    const row = results[0];
    if (!row) return null;
    const approved = await this.current(row, false);
    if (
      !approved?.parts.length ||
      approved.parts.some(({ text }) => !validateLength(text).valid)
    )
      return null;
    const current = this.fence(row, this.clock());
    return {
      parts: approved.parts.map(({ text }) => text),
      fence: {
        sql: `(${current.sql}) AND EXISTS(SELECT 1 FROM r07_draft WHERE id=? AND state='approved' AND fingerprint=?)`,
        args: [...current.args, row.id, row.fingerprint],
      },
    };
  }
  async current(row: DraftRow, allowXEdit = true) {
    const proposal =
      row.purpose === 'withdrawal'
        ? await this.withdrawal(row.item, row.channel, row.revision)
        : await this.target(
            row.item,
            row.channel,
            row.purpose === 'personal-photo',
          );
    if (
      proposal?.state !== 'draft' ||
      proposal.revision !== row.revision ||
      proposal.epoch !== row.epoch
    )
      return null;
    if (proposal.fingerprint === row.fingerprint) return proposal;
    if (!allowXEdit || row.channel !== 'x' || !this.xEditKey) return null;
    const { edit, signature } = JSON.parse(row.body) as {
      edit?: XEdit;
      signature?: string;
    };
    if (
      !edit ||
      typeof signature !== 'string' ||
      !/^[a-f0-9]{64}$/.test(signature)
    )
      return null;
    const tag = new Uint8Array(32);
    for (let i = 0; i < tag.length; i++)
      tag[i] = Number.parseInt(signature.slice(i * 2, i * 2 + 2), 16);
    if (
      !(await crypto.subtle.verify(
        'HMAC',
        this.xEditKey,
        tag,
        this.editBytes(row.id, edit),
      ))
    )
      return null;
    const edited = await editedX(proposal, edit);
    return edited?.fingerprint === row.fingerprint ? edited : null;
  }

  async editX(key: string, expected: string, note: string, part: number) {
    if (!this.xEditKey) return null;
    if (!(await this.budget())) throw Error('STUDIO_BUDGET');
    const row = await this.row(key);
    if (
      !row ||
      row.channel !== 'x' ||
      row.fingerprint !== expected ||
      !['draft', 'approved'].includes(row.state) ||
      !(await this.current(row))
    )
      return null;
    const base =
      row.purpose === 'withdrawal'
        ? await this.withdrawal(row.item, 'x', row.revision)
        : await this.target(row.item, 'x', row.purpose === 'personal-photo');
    if (
      base?.state !== 'draft' ||
      base.revision !== row.revision ||
      base.epoch !== row.epoch
    )
      return null;
    const edit = { base: base.fingerprint, note, part };
    const edited = await editedX(base, edit);
    if (!edited) return null;
    const bytes = await crypto.subtle.sign(
      'HMAC',
      this.xEditKey,
      this.editBytes(row.id, edit),
    );
    const signature = Array.from(new Uint8Array(bytes), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    const fence = this.fence(row, this.clock());
    const result = await this.sql(
      "UPDATE r07_draft SET state='draft',approved_by=NULL,approved_at=NULL,body=?,fingerprint=? " +
        "WHERE id=? AND state IN ('draft','approved') AND fingerprint=? AND " +
        fence.sql +
        ' RETURNING id',
      JSON.stringify({ ...edited, edit, signature }),
      edited.fingerprint,
      key,
      expected,
      ...fence.args,
    ).first();
    return result
      ? { id: key, fingerprint: edited.fingerprint, state: 'draft' }
      : null;
  }
  async preview(key: string) {
    if (!(await this.budget())) throw Error('STUDIO_BUDGET');
    const row = await this.row(key);
    if (!row) return null;
    const meta = {
      id: row.id,
      item: row.item,
      revision: row.revision,
      channel: row.channel,
      purpose: row.purpose,
      fingerprint: row.fingerprint,
    };
    const current = await this.current(row);
    const publication = await this.sql(
      'SELECT posted_at AS postedAt,url FROM r07_publication WHERE draft=?',
      key,
    ).first();
    if (current)
      return { ...meta, state: row.state, preview: current, publication };
    const safeProposal =
      row.state === 'editorial-wait'
        ? await this.target(
            row.item,
            row.channel,
            row.purpose === 'personal-photo',
          )
        : null;
    if (
      safeProposal?.state === 'editorial-wait' &&
      safeProposal.fingerprint === row.fingerprint
    )
      return { ...meta, state: row.state, preview: safeProposal, publication };
    const marker = await this.catalog.marker(row.item);
    if (marker?.state === 'withdrawn' && row.purpose !== 'withdrawal')
      return {
        ...meta,
        state: publication ? 'correction-required' : 'withdrawn',
        preview: null,
        publication,
      };
    return {
      ...meta,
      state: publication
        ? 'correction-required'
        : row.state === 'posted' || row.state === 'approved'
          ? 'verification-wait'
          : row.state,
      preview: null,
      publication,
    };
  }
  async approve(key: string, expected: string, actor: string, thread = false) {
    if (!contentId(actor) || !(await this.budget()))
      throw Error('APPROVAL_OR_BUDGET');
    const row = await this.row(key);
    if (!row || row.fingerprint !== expected) return false;
    const draft = await this.current(row);
    if (!draft || (draft.parts.length > 1 && !thread)) return false;
    const at = this.clock(),
      fence = this.fence(row, at);
    const result = await this.sql(
      `UPDATE r07_draft SET state='approved',approved_by=?,approved_at=? WHERE id=? AND state='draft'
      AND fingerprint=? AND ${fence.sql} RETURNING id`,
      actor,
      at,
      key,
      expected,
      ...fence.args,
    ).first();
    if (result) return true;
    const latest = await this.row(key);
    return (
      latest?.state === 'approved' &&
      latest.fingerprint === expected &&
      !!(await this.current(latest))
    );
  }
  async recordPosted(
    key: string,
    expected: string,
    actor: string,
    url: string | null,
  ) {
    if (!contentId(actor) || !(await this.budget()))
      throw Error('PUBLICATION_OR_BUDGET');
    if (
      url !== null &&
      !/^https:\/\/(?:x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/[1-9]\d{0,20}$/.test(
        url,
      )
    )
      throw Error('INVALID_POST_URL');
    const row = await this.row(key);
    if (!row || row.channel !== 'x' || row.fingerprint !== expected)
      return null;
    const saved = await this.sql(
      'SELECT posted_at AS postedAt,url FROM r07_publication WHERE draft=?',
      key,
    ).first<{ postedAt: number; url: string | null }>();
    if (saved) return saved.url === url ? saved : null;
    const ready = await this.current(row);
    if (row.state !== 'approved' || !ready) return null;
    const copyHash = await digest(ready.parts.map((p) => p.text).join('\n\n'));
    const at = this.clock(),
      fence = this.fence(row, at);
    const inserted = await this.db.batch([
      this.sql(
        `INSERT OR IGNORE INTO r07_publication(draft,item,revision,posted_at,url,copy_hash,actor)
        SELECT id,item,revision,?,?,?,? FROM r07_draft WHERE id=? AND state='approved' AND fingerprint=? AND ${fence.sql}`,
        at,
        url,
        copyHash,
        actor,
        key,
        expected,
        ...fence.args,
      ),
      this.sql(
        "UPDATE r07_draft SET state='posted' WHERE id=? AND EXISTS(SELECT 1 FROM r07_publication WHERE draft=?)",
        key,
        key,
      ),
    ]);
    if (inserted[0]?.meta.changes) return { postedAt: at, url };
    const completed = await this.sql(
      'SELECT posted_at AS postedAt,url FROM r07_publication WHERE draft=?',
      key,
    ).first<{ postedAt: number; url: string | null }>();
    return completed?.url === url ? completed : null;
  }
  async relatedDrafts(key: string) {
    if (!(await this.budget())) throw Error('STUDIO_BUDGET');
    const reference = await this.sql(
      'SELECT item,source_key,title_key,created FROM r07_draft WHERE id=?',
      key,
    ).first<{
      item: string;
      source_key: string;
      title_key: string;
      created: number;
    }>();
    if (!reference) return [];
    const [sameSource, sameTitle] = await Promise.all([
      this.sql(
        `SELECT id,item,revision,channel,state,'same-source-path' AS reason FROM r07_draft
        WHERE source_key=? AND source_key<>'' AND created BETWEEN ? AND ? AND item<>? ORDER BY created DESC,id LIMIT 4`,
        reference.source_key,
        reference.created - 172800000,
        reference.created + 172800000,
        reference.item,
      ).all(),
      this.sql(
        `SELECT id,item,revision,channel,state,'similar-title' AS reason FROM r07_draft
        WHERE title_key=? AND title_key<>'' AND created BETWEEN ? AND ? AND item<>? ORDER BY created DESC,id LIMIT 4`,
        reference.title_key,
        reference.created - 172800000,
        reference.created + 172800000,
        reference.item,
      ).all(),
    ]);
    return [
      ...sameSource.results,
      ...sameTitle.results.filter(
        (row) =>
          !sameSource.results.some((candidate) => candidate.id === row.id),
      ),
    ];
  }
  async overview() {
    if (!(await this.budget())) throw Error('STUDIO_BUDGET');
    const drafts = (
      await this.sql(
        'SELECT id,item,revision,channel,purpose,state,fingerprint,created FROM r07_draft ORDER BY created DESC,id LIMIT 24',
      ).all()
    ).results;
    const deliveries = (
      await this.sql(
        'SELECT o.id,o.batch,o.part,o.state,o.attempts,o.reason,g.cadence,g.period FROM r07_outbox o JOIN r07_group g ON g.id=o.batch ORDER BY g.made DESC,o.id LIMIT 24',
      ).all()
    ).results;
    return { drafts, deliveries };
  }
}
