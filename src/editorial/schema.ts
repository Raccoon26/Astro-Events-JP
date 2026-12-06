/** Workshop fixtures are installed separately from every operational migration. */
export const studioSchema = [
  "CREATE TABLE r07_identity(mode TEXT PRIMARY KEY CHECK(mode='editorial-fixture-v1'))",
  "INSERT INTO r07_identity VALUES('editorial-fixture-v1')",
  `CREATE TABLE r07_budget(day TEXT PRIMARY KEY, jobs INTEGER NOT NULL, sends INTEGER NOT NULL)`,
  `CREATE TABLE r07_draft (
    id TEXT PRIMARY KEY, item TEXT NOT NULL, revision INTEGER NOT NULL, epoch INTEGER NOT NULL,
    channel TEXT NOT NULL CHECK(channel IN ('x','telegram')), purpose TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('draft','verification-wait','rights-wait','editorial-wait','approved','posted','correction-required','withdrawn')),
    body TEXT NOT NULL CHECK(json_valid(body)), fingerprint TEXT NOT NULL, created INTEGER NOT NULL, approved_at INTEGER, approved_by TEXT,
    source_key TEXT NOT NULL, title_key TEXT NOT NULL, UNIQUE(item,revision,epoch,channel,purpose)
  )`,
  'CREATE INDEX r07_draft_state ON r07_draft(state,created,id)',
  'CREATE INDEX r07_draft_source ON r07_draft(source_key,created,id)',
  'CREATE INDEX r07_draft_title ON r07_draft(title_key,created,id)',
  `CREATE TABLE r07_publication (
    draft TEXT PRIMARY KEY REFERENCES r07_draft(id), item TEXT NOT NULL, revision INTEGER NOT NULL,
    posted_at INTEGER NOT NULL, url TEXT UNIQUE, copy_hash TEXT NOT NULL UNIQUE, actor TEXT NOT NULL
  )`,
  'CREATE INDEX r07_publication_item ON r07_publication(item,revision)',
  `CREATE TABLE r07_preference (
    recipient TEXT PRIMARY KEY, rev INTEGER NOT NULL, chat TEXT NOT NULL UNIQUE,
    settings TEXT NOT NULL CHECK(json_valid(settings))
  )`,
  `CREATE TABLE r07_group (
    id TEXT PRIMARY KEY, recipient TEXT NOT NULL REFERENCES r07_preference(recipient), rev INTEGER NOT NULL, period TEXT NOT NULL,
    cadence TEXT NOT NULL CHECK(cadence IN ('immediate','daily','weekly')), members TEXT NOT NULL CHECK(json_valid(members)), made INTEGER NOT NULL
  )`,
  `CREATE TABLE r07_intent (
    recipient TEXT NOT NULL REFERENCES r07_preference(recipient), draft TEXT NOT NULL REFERENCES r07_draft(id),
    rev INTEGER NOT NULL, cadence TEXT NOT NULL, period TEXT NOT NULL, due INTEGER NOT NULL, priority INTEGER NOT NULL, copy_key TEXT NOT NULL,
    queue_id TEXT REFERENCES r07_group(id), retired TEXT CHECK(retired IN ('age','not-current')), PRIMARY KEY(recipient,draft), UNIQUE(recipient,copy_key)
  )`,
  'CREATE INDEX r07_due ON r07_intent(recipient,rev,cadence,period,due,priority DESC,draft) WHERE queue_id IS NULL AND retired IS NULL',
  'CREATE INDEX r07_dispatch_due ON r07_intent(recipient,rev,due,priority DESC,draft) WHERE queue_id IS NULL AND retired IS NULL',
  'CREATE INDEX r07_group_members ON r07_intent(queue_id,draft)',
  'CREATE INDEX r07_intent_expiry ON r07_intent(due,recipient,draft) WHERE queue_id IS NULL AND retired IS NULL',
  `CREATE TABLE r07_outbox (
    id TEXT PRIMARY KEY, batch TEXT NOT NULL REFERENCES r07_group(id), part TEXT NOT NULL CHECK(part IN ('copy','management')),
    state TEXT NOT NULL CHECK(state IN ('pending','sending','sent','failed','uncertain','held')),
    body TEXT NOT NULL, body_hash TEXT NOT NULL, condition_hash TEXT NOT NULL, started INTEGER, lease INTEGER, owner TEXT,
    attempts INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER, reason TEXT, receipt TEXT UNIQUE, completed INTEGER,
    UNIQUE(batch,part)
  )`,
  'CREATE INDEX r07_outbox_state ON r07_outbox(state,lease,id)',
  `CREATE TABLE r07_attempt (
    delivery TEXT NOT NULL REFERENCES r07_outbox(id), owner TEXT NOT NULL, started INTEGER NOT NULL,
    finished INTEGER, result TEXT, PRIMARY KEY(delivery,owner)
  )`,
] as const;
