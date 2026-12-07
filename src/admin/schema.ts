export const adminSchema = [
  `CREATE TABLE r08_staff (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL,
    credential TEXT NOT NULL UNIQUE, public_key TEXT NOT NULL,
    counter INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
  )`,
  `CREATE TABLE r08_challenge (
    id TEXT PRIMARY KEY, challenge TEXT NOT NULL, kind TEXT NOT NULL,
    subject TEXT, expires INTEGER NOT NULL
  )`,
  `CREATE INDEX r08_challenge_expiry ON r08_challenge(expires)`,
  `CREATE TABLE r08_invite (
    digest TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, expires INTEGER NOT NULL,
    issuer TEXT NOT NULL REFERENCES r08_staff(id)
  )`,
  `CREATE TABLE r08_session (
    digest TEXT PRIMARY KEY, actor TEXT NOT NULL REFERENCES r08_staff(id),
    authenticated INTEGER NOT NULL, expires INTEGER NOT NULL
  )`,
  `CREATE INDEX r08_session_actor ON r08_session(actor)`,
  `CREATE TABLE r08_audit (
    id INTEGER PRIMARY KEY, actor TEXT NOT NULL, event TEXT NOT NULL, target TEXT NOT NULL,
    reason TEXT NOT NULL, at INTEGER NOT NULL
  )`,
  `CREATE TABLE r08_stop (
    lane TEXT PRIMARY KEY, stopped INTEGER NOT NULL DEFAULT 0 CHECK(stopped IN (0,1)),
    revision INTEGER NOT NULL DEFAULT 0, actor TEXT, reason TEXT, recovery TEXT, at INTEGER
  )`,
  `CREATE TABLE r08_approval (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, target TEXT NOT NULL, payload TEXT NOT NULL,
    requester TEXT NOT NULL REFERENCES r08_staff(id), expires INTEGER NOT NULL,
    approver TEXT REFERENCES r08_staff(id), decided INTEGER,
    outcome TEXT NOT NULL CHECK(outcome IN ('pending','applying','applied','failed')),
    CHECK(approver IS NULL OR approver<>requester)
  )`,
  `CREATE INDEX r08_approval_queue ON r08_approval(outcome,expires)`,
  `CREATE TABLE r08_rights_review (
    item TEXT NOT NULL, revision INTEGER NOT NULL, epoch INTEGER NOT NULL, actor TEXT NOT NULL,
    reason TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(item,revision,epoch)
  )`,
  `CREATE TABLE r08_advertiser (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, created INTEGER NOT NULL
  )`,
  `CREATE TABLE r08_campaign (
    id TEXT PRIMARY KEY, advertiser TEXT REFERENCES r08_advertiser(id),
    slot TEXT NOT NULL CHECK(slot IN ('top','bottom')),
    kind TEXT NOT NULL CHECK(kind IN ('direct','house','banner')),
    title TEXT NOT NULL, body TEXT NOT NULL, destination TEXT, image TEXT,
    starts INTEGER NOT NULL, ends INTEGER NOT NULL CHECK(ends>starts),
    priority INTEGER NOT NULL, pinned INTEGER NOT NULL CHECK(pinned IN (0,1)),
    state TEXT NOT NULL CHECK(state IN ('draft','scheduled','paused','ended')),
    revision INTEGER NOT NULL, changed INTEGER NOT NULL, change_token TEXT,
    CHECK((slot='top' AND kind IN ('direct','house')) OR (slot='bottom' AND kind='banner')),
    CHECK((kind='house' AND advertiser IS NULL) OR (kind<>'house' AND advertiser IS NOT NULL))
  )`,
  `CREATE INDEX r08_campaign_select ON r08_campaign(slot,state,starts,ends)`,
  `CREATE TABLE r08_campaign_scope (
    campaign TEXT NOT NULL REFERENCES r08_campaign(id) ON DELETE CASCADE,
    dimension TEXT NOT NULL CHECK(dimension IN ('category','prefecture','region')),
    value TEXT NOT NULL, PRIMARY KEY(campaign,dimension,value)
  ) WITHOUT ROWID`,
  `CREATE TABLE r08_creative (
    id TEXT PRIMARY KEY,campaign TEXT NOT NULL REFERENCES r08_campaign(id),
    digest TEXT NOT NULL,width INTEGER NOT NULL,height INTEGER NOT NULL,bytes INTEGER NOT NULL,
    actor TEXT NOT NULL REFERENCES r08_staff(id),created INTEGER NOT NULL,UNIQUE(campaign,digest)
  )`,
  `CREATE TABLE r08_announcement (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
    starts INTEGER NOT NULL, ends INTEGER NOT NULL CHECK(ends>starts),
    priority INTEGER NOT NULL, pinned INTEGER NOT NULL CHECK(pinned IN (0,1)),
    state TEXT NOT NULL CHECK(state IN ('draft','scheduled','paused','ended')),
    revision INTEGER NOT NULL, changed INTEGER NOT NULL
  )`,
  `CREATE INDEX r08_announcement_select ON r08_announcement(state,pinned,starts,ends)`,
  `CREATE TABLE r08_ad_daily (
    campaign TEXT NOT NULL REFERENCES r08_campaign(id),
    day TEXT NOT NULL, impressions INTEGER NOT NULL, clicks INTEGER NOT NULL,
    PRIMARY KEY(campaign,day)
  ) WITHOUT ROWID`,
  `CREATE TABLE r08_ad_receipt (
    digest TEXT PRIMARY KEY, campaign TEXT NOT NULL REFERENCES r08_campaign(id),
    day TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('impression','click'))
  ) WITHOUT ROWID`,
  `CREATE INDEX r08_receipt_day ON r08_ad_receipt(day)`,
  `CREATE TABLE r08_receipt_budget (day TEXT PRIMARY KEY, total INTEGER NOT NULL)`,
] as const;
