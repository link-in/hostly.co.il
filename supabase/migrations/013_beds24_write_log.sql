-- Log of every write Hostly sends to Beds24 from the dashboard and its jobs
-- (prices, minimum stay, blocks). Reads are not logged. The onboarding flow
-- keeps its own log in onboarding_audit_log.
-- Written by src/lib/beds24/writeLog.ts; a failed insert never fails the write.

CREATE TABLE IF NOT EXISTS beds24_write_log (
  id                BIGSERIAL   PRIMARY KEY,
  user_id           TEXT        REFERENCES users(id) ON DELETE SET NULL,
  source            TEXT        NOT NULL,          -- e.g. 'dashboard.rooms', 'cron.block-sync'
  method            TEXT        NOT NULL,
  path              TEXT        NOT NULL,
  http_status       INTEGER,
  success           BOOLEAN     NOT NULL,
  error             TEXT,
  request_cost      INTEGER,
  credits_remaining INTEGER,
  payload           JSONB,                         -- what was sent (calendar writes carry no guest data)
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS beds24_write_log_user_created_idx ON beds24_write_log (user_id, created_at DESC);

-- Read and written only by server code with the service role.
ALTER TABLE beds24_write_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service_role_only" ON beds24_write_log
  USING (FALSE);
