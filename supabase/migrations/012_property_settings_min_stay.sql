-- Per-property settings. For now: the minimum-stay rule by day of week.
-- Weekend nights are Thursday and Friday; every other night is midweek.
-- A property without a row uses the default rule in code (2 weekend, 1 midweek),
-- see DEFAULT_MIN_STAY_RULE in src/lib/dashboard/minStay.ts.

CREATE TABLE IF NOT EXISTS property_settings (
  user_id          TEXT        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property_id      TEXT        NOT NULL,
  weekend_min_stay INTEGER     NOT NULL DEFAULT 2 CHECK (weekend_min_stay BETWEEN 1 AND 365),
  midweek_min_stay INTEGER     NOT NULL DEFAULT 1 CHECK (midweek_min_stay BETWEEN 1 AND 365),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, property_id)
);

-- Read and written only by server code with the service role.
ALTER TABLE property_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service_role_only" ON property_settings
  USING (FALSE);
