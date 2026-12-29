-- Run this in the Supabase SQL editor.
-- Every message sent through the group events form and the contact page, so an
-- inquiry is still on record when its email fails or gets missed. Written by
-- /api/contact, shown at the top of /admin/events.
--
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS contact_inquiries (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source          TEXT NOT NULL,              -- 'group-events' or 'web' (contact page)
  location        TEXT CHECK (location IN ('orem', 'slc')),
  name            TEXT NOT NULL,
  email           TEXT NOT NULL,
  phone           TEXT,
  group_size      TEXT,                       -- free text on the form ("10-15")
  preferred_date  TEXT,
  message         TEXT,
  email_sent      BOOLEAN NOT NULL,           -- false: the studio never got the email
  handled_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_inquiries_created_at_idx ON contact_inquiries (created_at DESC);

-- Server-only: the service role key bypasses RLS, and with no policies
-- nothing else can read it.
ALTER TABLE contact_inquiries ENABLE ROW LEVEL SECURITY;
