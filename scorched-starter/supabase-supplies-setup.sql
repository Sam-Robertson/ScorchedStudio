-- Run this in the Supabase SQL editor.
-- The supplies list (Good / Low / Out per location) and the reorder email.
--
-- A supply's level is not stored on the supply. Low or Out is an open
-- "Low Inventory" row in equipment_reports that points at it, and Good is
-- having none open, so the list and the request history cannot disagree.
--
-- Only adds things; the site works the same before and after. Safe to re-run.

CREATE TABLE IF NOT EXISTS supplies (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL UNIQUE,
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE equipment_reports
  ADD COLUMN IF NOT EXISTS supply_id UUID REFERENCES supplies(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS supply_level TEXT CHECK (supply_level IN ('low', 'out')),
  -- When the reorder email last included it; null means not emailed yet.
  ADD COLUMN IF NOT EXISTS alerted_at TIMESTAMPTZ;

-- One open row per supply per location, even if two people tap at once.
CREATE UNIQUE INDEX IF NOT EXISTS equipment_reports_open_supply_idx
  ON equipment_reports (supply_id, location)
  WHERE supply_id IS NOT NULL AND status = 'Open';

-- When the reorder email first listed the item; cleared once it no longer
-- needs ordering, so the next time it runs low is news again.
ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS order_alerted_at TIMESTAMPTZ;

-- Server-only: the service role key bypasses RLS, and with no policies
-- nothing else can read it.
ALTER TABLE supplies ENABLE ROW LEVEL SECURITY;

-- Starting list: what staff have reported running out of.
INSERT INTO supplies (name) VALUES
  ('Air freshener'), ('Bottled water'), ('Drinks'), ('Gloves'), ('Hand soap'), ('Painters tape'),
  ('Paper bags'), ('Printer paper'), ('Small trash bags'), ('Tissues'), ('Wax')
ON CONFLICT (name) DO NOTHING;
