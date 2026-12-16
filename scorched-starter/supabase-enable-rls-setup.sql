-- Run this in the Supabase SQL editor.
-- Security settings that clear the Supabase security advisor. All three parts
-- were applied to production on 2026-12-15.
--
--   A. Row-Level Security on every table in the public schema
--      (advisor: "Table publicly accessible", rls_disabled_in_public).
--   B. Reporting views respect that lock (advisor: "Security Definer View").
--   C. Functions look up tables in a fixed place
--      (advisor: "Function Search Path Mutable").
--
-- Why this is safe for the site: the app only talks to Supabase from the
-- server with SUPABASE_SERVICE_ROLE_KEY, and the service role skips RLS. No
-- policies are added, so the public (anon) API key can no longer read or write
-- any of these tables, which is the point.
--
-- Safe to run more than once. A new table, view or function added later needs
-- the same treatment: rerun this file (part A picks up new tables by itself;
-- add new views and functions to the lists in B and C).

-- ── A. Row-Level Security on every public table ────────────────────────────

-- 1. What is exposed right now (run this alone first to see the list).
SELECT c.relname AS table_without_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND NOT c.relrowsecurity
ORDER BY 1;

-- 2. Turn RLS on for each of them.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT c.relrowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;
END $$;

-- 3. Should now return no rows.
SELECT c.relname AS table_without_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND NOT c.relrowsecurity
ORDER BY 1;

-- ── B. Views respect the lock ──────────────────────────────────────────────
-- A view normally runs with its owner's rights, which skips RLS on the tables
-- underneath. security_invoker makes it run with the caller's rights instead.

ALTER VIEW IF EXISTS public.course_cohort_availability SET (security_invoker = true);
ALTER VIEW IF EXISTS public.v_account_month         SET (security_invoker = true);
ALTER VIEW IF EXISTS public.v_pl_monthly            SET (security_invoker = true);
ALTER VIEW IF EXISTS public.v_pl_lines              SET (security_invoker = true);
ALTER VIEW IF EXISTS public.v_seasonality           SET (security_invoker = true);
ALTER VIEW IF EXISTS public.v_pl_normalized         SET (security_invoker = true);
ALTER VIEW IF EXISTS public.v_projection_vs_actual  SET (security_invoker = true);
ALTER VIEW IF EXISTS public.v_dscr_ttm              SET (security_invoker = true);
ALTER VIEW IF EXISTS public.v_cash_flow_monthly     SET (security_invoker = true);

-- ── C. Functions use a fixed search path ───────────────────────────────────
-- "public, extensions" is what the server key already used, so this pins the
-- existing behaviour. Functions missing from this database are skipped.

DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN (
        'redeem_membership_entitlement',
        'enroll_in_cohort',
        'assert_entry_balanced',
        'assert_period_unlocked',
        'assert_period_unlocked_line',
        'post_journal_entry',
        'balance_sheet',
        'tax_export_year',
        'marketing_touch_updated_at',
        'consent_events_merge_in_progress',
        'consent_events_is_append_only',
        'merge_subscribers',
        'claim_sms_queue_batch',
        'acquire_marketing_worker_lock',
        'release_marketing_worker_lock'
      )
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions', f.sig);
  END LOOP;
END $$;
