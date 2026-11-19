-- Run this in the Supabase SQL editor to set up employee discount codes
-- (app/admin/staff-codes). Each code is a Stripe promotion code tied to one
-- employee; every paid course or membership checkout that uses it records a
-- bonus row here, which the pay-period report totals up for Square Payroll.
-- Additive only: nothing existing is changed or dropped.

-- Which studio each employee works at, so a location's manager only sees and
-- makes codes for their own staff. Every scheduled shift on record so far is
-- at Orem (the one Square location in schedule_shifts), so that is a correct
-- backfill. New team members synced from Square start unassigned.
ALTER TABLE staff ADD COLUMN IF NOT EXISTS location TEXT CHECK (location IN ('orem', 'slc'));
UPDATE staff SET location = 'orem' WHERE location IS NULL;

-- One manager per location. The manager gets their own password, separate
-- from the shared counter password, since anyone holding the counter
-- password could otherwise make a code for themselves.
ALTER TABLE locations ADD COLUMN IF NOT EXISTS manager_staff_id UUID REFERENCES staff(id) ON DELETE SET NULL;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS manager_password_hash TEXT;
ALTER TABLE locations ADD COLUMN IF NOT EXISTS manager_password_salt TEXT;
-- Bonus rate for codes made at this location, as a percent of what the
-- customer paid. Only the full admin sets it; it is copied onto each code
-- when the code is made, so changing it later does not reprice old codes.
ALTER TABLE locations ADD COLUMN IF NOT EXISTS employee_code_bonus_pct NUMERIC(5,2) NOT NULL DEFAULT 0
  CHECK (employee_code_bonus_pct >= 0 AND employee_code_bonus_pct <= 100);

CREATE TABLE IF NOT EXISTS employee_codes (
  id                         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id                   UUID        NOT NULL REFERENCES staff(id),
  location                   TEXT        NOT NULL CHECK (location IN ('orem', 'slc')),
  code                       TEXT        NOT NULL,
  discount_type              TEXT        NOT NULL CHECK (discount_type IN ('percent', 'amount')),
  -- Percent (1-100) or cents, depending on discount_type.
  discount_value             INT         NOT NULL CHECK (discount_value > 0),
  bonus_pct                  NUMERIC(5,2) NOT NULL CHECK (bonus_pct >= 0 AND bonus_pct <= 100),
  stripe_coupon_id           TEXT        NOT NULL,
  stripe_promotion_code_id   TEXT        NOT NULL UNIQUE,
  active                     BOOLEAN     NOT NULL DEFAULT true,
  created_by                 TEXT        NOT NULL, -- 'admin' or 'manager:<location>'
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS employee_codes_staff_idx ON employee_codes (staff_id);
CREATE INDEX IF NOT EXISTS employee_codes_location_idx ON employee_codes (location);

CREATE TABLE IF NOT EXISTS employee_code_uses (
  id                          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  code_id                     UUID        NOT NULL REFERENCES employee_codes(id),
  staff_id                    UUID        NOT NULL REFERENCES staff(id),
  location                    TEXT        NOT NULL CHECK (location IN ('orem', 'slc')),
  kind                        TEXT        NOT NULL CHECK (kind IN ('course', 'membership')),
  -- Stripe retries webhooks; this key is what keeps a retry from paying twice.
  stripe_checkout_session_id  TEXT        NOT NULL UNIQUE,
  customer_email              TEXT,
  amount_paid_cents           INT         NOT NULL,
  discount_cents              INT         NOT NULL DEFAULT 0,
  bonus_cents                 INT         NOT NULL,
  -- unpaid -> paid when the bonus goes on a Square paycheck; void for a
  -- refund or anything else that should not earn a bonus.
  status                      TEXT        NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid', 'void')),
  paid_at                     TIMESTAMPTZ,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS employee_code_uses_staff_idx ON employee_code_uses (staff_id);
CREATE INDEX IF NOT EXISTS employee_code_uses_created_idx ON employee_code_uses (created_at);
CREATE INDEX IF NOT EXISTS employee_code_uses_status_idx ON employee_code_uses (status);

-- No policies: only the server's service role (which bypasses RLS) may read
-- or write these, keeping customer emails and bonus amounts off the public API.
ALTER TABLE employee_codes     ENABLE ROW LEVEL SECURITY;
ALTER TABLE employee_code_uses ENABLE ROW LEVEL SECURITY;
