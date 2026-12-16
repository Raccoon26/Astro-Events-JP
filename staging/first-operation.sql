-- Approval record is supplied separately. Installing this table grants no permission.
CREATE TABLE r10_first_operation (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  stopped INTEGER NOT NULL DEFAULT 0 CHECK (stopped IN (0, 1)),
  nasa_until INTEGER,
  nasa_profile_b_until INTEGER,
  nasa_robots_hash TEXT,
  nasa_started INTEGER,
  nasa_requests INTEGER NOT NULL DEFAULT 0 CHECK (nasa_requests BETWEEN 0 AND 2),
  telegram_until INTEGER,
  telegram_delivery TEXT,
  telegram_body_hash TEXT,
  telegram_binding_hash TEXT,
  telegram_started INTEGER,
  CHECK (nasa_started IS NOT NULL OR nasa_requests = 0),
  CHECK (nasa_robots_hash IS NULL OR (length(nasa_robots_hash) = 64 AND nasa_robots_hash NOT GLOB '*[^0-9a-f]*')),
  CHECK (telegram_body_hash IS NULL OR (length(telegram_body_hash) = 64 AND telegram_body_hash NOT GLOB '*[^0-9a-f]*')),
  CHECK (telegram_binding_hash IS NULL OR (length(telegram_binding_hash) = 64 AND telegram_binding_hash NOT GLOB '*[^0-9a-f]*'))
);
