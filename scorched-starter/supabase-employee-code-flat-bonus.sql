-- Run this in the Supabase SQL editor after supabase-employee-codes-setup.sql.
-- Lets a staff-code bonus be a flat dollar amount per sale as well as a
-- percent of the sale. Additive only: existing rows stay percent with the
-- rate they already have.

ALTER TABLE locations ADD COLUMN IF NOT EXISTS employee_code_bonus_type TEXT NOT NULL DEFAULT 'percent'
  CHECK (employee_code_bonus_type IN ('percent', 'amount'));
ALTER TABLE locations ADD COLUMN IF NOT EXISTS employee_code_bonus_amount_cents INT NOT NULL DEFAULT 0
  CHECK (employee_code_bonus_amount_cents >= 0);

ALTER TABLE employee_codes ADD COLUMN IF NOT EXISTS bonus_type TEXT NOT NULL DEFAULT 'percent'
  CHECK (bonus_type IN ('percent', 'amount'));
-- Cents per sale when bonus_type is 'amount'; bonus_pct is used for 'percent'.
ALTER TABLE employee_codes ADD COLUMN IF NOT EXISTS bonus_amount_cents INT NOT NULL DEFAULT 0
  CHECK (bonus_amount_cents >= 0);
