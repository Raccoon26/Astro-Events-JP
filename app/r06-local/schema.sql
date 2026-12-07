
PRAGMA foreign_keys=ON;

CREATE TABLE members (
    id TEXT PRIMARY KEY,
    provider_uid TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    name_search TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    avatar TEXT REFERENCES photos(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','deleted')),
    terms TEXT,
    consent_at INTEGER,
    auth_floor INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX member_names ON members(status,name_search,id);
CREATE TABLE sessions (
    hash TEXT PRIMARY KEY,
    id TEXT UNIQUE NOT NULL,
    member TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL,
    absolute_expires INTEGER NOT NULL
);
CREATE INDEX session_members ON sessions(member);
CREATE TABLE usage (
    scope TEXT NOT NULL,
    window INTEGER NOT NULL,
    total INTEGER NOT NULL,
    PRIMARY KEY(scope,window)
);

CREATE TABLE posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member TEXT NOT NULL REFERENCES members(id),
    kind TEXT NOT NULL CHECK(kind IN ('board','gallery')),
    board TEXT NOT NULL CHECK(board IN ('question','observation','equipment','chat')),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    search TEXT NOT NULL,
    shooting TEXT NOT NULL CHECK(json_valid(shooting)),
    requested_key TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    change_marker TEXT,
    created INTEGER NOT NULL,
    score INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'visible' CHECK(state IN ('visible','hidden','deleted')),
    UNIQUE(member,requested_key)
);
CREATE INDEX posts_recent ON posts(kind,state,id DESC);
CREATE INDEX posts_board ON posts(kind,state,board,id DESC);
CREATE INDEX posts_popular ON posts(kind,state,score DESC,id DESC);
CREATE INDEX posts_owner ON posts(member,state,id DESC);
CREATE TABLE tags (
    post INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    normalized TEXT NOT NULL,
    PRIMARY KEY(post,normalized)
);
CREATE INDEX tags_search ON tags(normalized,post);

CREATE TABLE photos (
    id TEXT PRIMARY KEY,
    member TEXT NOT NULL REFERENCES members(id),
    post INTEGER REFERENCES posts(id),
    purpose TEXT NOT NULL CHECK(purpose IN ('post','gallery','avatar')),
    digest TEXT NOT NULL,
    bytes INTEGER NOT NULL CHECK(bytes > 0),
    width INTEGER NOT NULL CHECK(width > 0),
    height INTEGER NOT NULL CHECK(height > 0),
    created INTEGER NOT NULL,
    lease_until INTEGER NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('quarantine','ready','discard')),
    UNIQUE(member,purpose,digest)
);
CREATE INDEX photos_post ON photos(post,state);
CREATE INDEX photos_cleanup ON photos(state,lease_until);
CREATE TABLE storage_usage (
    scope TEXT PRIMARY KEY,
    bytes INTEGER NOT NULL CHECK(bytes >= 0)
);
CREATE TRIGGER reserve_photo AFTER INSERT ON photos BEGIN
    INSERT INTO storage_usage VALUES ('all',NEW.bytes)
      ON CONFLICT(scope) DO UPDATE SET bytes=bytes+NEW.bytes;
    INSERT INTO storage_usage VALUES (NEW.member,NEW.bytes)
      ON CONFLICT(scope) DO UPDATE SET bytes=bytes+NEW.bytes;
END;
CREATE TRIGGER release_photo AFTER DELETE ON photos BEGIN
    UPDATE storage_usage SET bytes=bytes-OLD.bytes WHERE scope IN ('all',OLD.member);
END;

CREATE TABLE comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post INTEGER NOT NULL REFERENCES posts(id),
    member TEXT NOT NULL REFERENCES members(id),
    parent INTEGER REFERENCES comments(id),
    body TEXT NOT NULL,
    request_key TEXT NOT NULL,
    created INTEGER NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    state TEXT NOT NULL DEFAULT 'visible' CHECK(state IN ('visible','hidden','deleted')),
    UNIQUE(member,request_key)
);
CREATE INDEX comments_post ON comments(post,state,id);
CREATE TABLE likes (
    post INTEGER NOT NULL REFERENCES posts(id),
    member TEXT NOT NULL REFERENCES members(id),
    PRIMARY KEY(post,member)
);
CREATE TRIGGER count_like AFTER INSERT ON likes BEGIN
    UPDATE posts SET score=score+1 WHERE id=NEW.post;
END;
CREATE TRIGGER uncount_like AFTER DELETE ON likes BEGIN
    UPDATE posts SET score=score-1 WHERE id=OLD.post;
END;
CREATE TABLE saved (
    member TEXT NOT NULL REFERENCES members(id),
    kind TEXT NOT NULL CHECK(kind IN ('post','event','content','attendance')),
    target TEXT NOT NULL,
    PRIMARY KEY(member,kind,target)
);
CREATE TABLE follows (
    member TEXT NOT NULL REFERENCES members(id),
    target TEXT NOT NULL REFERENCES members(id),
    CHECK(member <> target),
    PRIMARY KEY(member,target)
);
CREATE INDEX follows_reverse ON follows(target,member);
CREATE TABLE blocks (
    member TEXT NOT NULL REFERENCES members(id),
    target TEXT NOT NULL REFERENCES members(id),
    CHECK(member <> target),
    PRIMARY KEY(member,target)
);
CREATE INDEX blocks_reverse ON blocks(target,member);
CREATE TABLE notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member TEXT NOT NULL REFERENCES members(id),
    comment INTEGER NOT NULL UNIQUE REFERENCES comments(id),
    seen INTEGER NOT NULL DEFAULT 0 CHECK(seen IN (0,1))
);
CREATE INDEX inbox_member ON notifications(member,id DESC);
CREATE TABLE notification_settings (
    member TEXT PRIMARY KEY REFERENCES members(id),
    enabled INTEGER NOT NULL CHECK(enabled IN (0,1))
);
CREATE TABLE reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member TEXT NOT NULL REFERENCES members(id),
    kind TEXT NOT NULL CHECK(kind IN ('post','gallery','comment','member')),
    target TEXT NOT NULL,
    reason TEXT NOT NULL CHECK(reason IN ('spam','harassment','copyright','privacy','other')),
    description TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','resolved')),
    created INTEGER NOT NULL
);
CREATE UNIQUE INDEX open_report ON reports(member,kind,target) WHERE state='open';
CREATE INDEX reports_queue ON reports(state,id);
CREATE TABLE moderation_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report INTEGER NOT NULL REFERENCES reports(id),
    action TEXT NOT NULL CHECK(action IN ('hide','restore','delete','dismiss')),
    actor TEXT NOT NULL CHECK(actor='isolated-staff'),
    at INTEGER NOT NULL
);
