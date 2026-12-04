-- Run this in the Supabase SQL editor.
-- Insights for the Home tab of the on-site reporting dashboard
-- (/admin/reporting). Claude writes one set a day from /api/admin/facts and
-- POSTs it to /api/admin/insights; the dashboard shows the newest set. Older
-- sets are kept so a day's insight can be carried forward or compared.

CREATE TABLE IF NOT EXISTS report_insights (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  as_of         DATE NOT NULL,                -- the facts date the set was written from
  generated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- [{kind, title, body, why?, action?, watch?, tone, tab}]
  items         JSONB NOT NULL CHECK (jsonb_typeof(items) = 'array'),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS report_insights_generated_at_idx ON report_insights (generated_at DESC);

-- Server-only, like the rest of the reporting tables: the service role key
-- bypasses RLS, and with no policies nothing else can read it.
ALTER TABLE report_insights ENABLE ROW LEVEL SECURITY;
