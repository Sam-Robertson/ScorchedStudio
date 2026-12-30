---
name: refresh-dashboards
description: Write the day's insights for the Scorched reports (on the site at /admin/reporting, the This week page) and check their data. Use when Sam asks to refresh, update or reload the dashboard, reports or insights, or says the numbers look stale.
---

# Refresh the reporting dashboard

Since 2026-12-04 the reports are admin pages under `/admin/reporting` that read live
data (see `scorched-starter/docs/dashboards/README.md`). There is no snapshot to
rebuild: every page is current whenever it is opened. The only thing written daily is
the "What to do about it" card on the This week page, which shows the newest set saved
to `/api/admin/insights` (table `report_insights`). The old Claude artifact and the
snapshot script are deleted.

## Write insights by hand

From `scorched-starter/`, with `ADMIN_PASSWORD` in `.env`:

1. Sign in: POST `https://www.scorchedstudio.com/api/admin/verify` with
   `{"password": ...}` built from the env var (never print it). Keep the token in a
   file in the scratchpad, not in output.
2. GET `/api/admin/facts` (10 to 20 seconds) and `/api/admin/insights` (yesterday's
   set, or `null`) with `Authorization: Bearer <token>`.
3. Write `{"asOf": facts.asOf, "items": [...]}`, 4 to 6 items, most important first.
   Each item `{kind, title, body, why, action, watch, tone, tab}`:
   - `kind`: `act`, `why`, `check`, `target` (always one when `facts.targets` is not
     null; when the month has no target, say so and suggest one), `good`. At least one
     `act`; a `check` whenever something looks off.
   - `title` under 9 words, stating the finding. `body` one to three sentences under
     50 words with the numbers and windows. `why` only from facts in the file, worded
     as a reading; never cite a campaign or cause that is not in the facts. `action`
     one specific move sized for a small studio, never "consider" or "monitor".
     `watch` the number that should move, and by when.
   - `tone`: good, bad, warn, neutral. `tab`: home, pl, monthly, costs, cash,
     bookings, marketing, website, sales, plan, normalized. These ids predate the
     current pages and are kept because the routine and the API use them; the
     page maps them (pl, monthly, costs, cash, sales, plan go to Financials; normalized
     to For the accountant).
   - Always one on bookings, and one on the website when `facts.web` is present.
     `seats.next7` is booked so far, not a drop. Carry forward an open `act` item with
     today's numbers and its days open; drop it once its watch number moved. No em
     dashes, no invented numbers.
   - The site rejects: title over 120 characters, body over 600, why/action over 400,
     watch over 300, more than 8 items.
4. POST the JSON to `/api/admin/insights`. The newest set is the one shown.

## Automatic run

A cloud routine named "Write Scorched daily insights" (id trig_019ahGHduhcsrqiWNZz2x7Bv,
https://claude.ai/code/routines/trig_019ahGHduhcsrqiWNZz2x7Bv) does the same steps daily
at 12:00 UTC (5:00 AM Denver in winter). It signs in with the ADMIN_PASSWORD variable on
the Default cloud environment, whose network access must allow www.scorchedstudio.com.
Google Analytics is read by the site itself now, so the routine needs no GA variables.
To check on it, use RemoteTrigger `list_runs` then `get_run_log`. To change its writing
rules, update its prompt with RemoteTrigger `update`.

## Notes

- Monthly targets and normalized EBITDA adjustments are entered at Admin, Reporting,
  Report inputs; the dashboard reads them live.
- The Website tab and the facts' `web` section need `GA_PROPERTY_ID` and
  `GA_SERVICE_ACCOUNT_JSON` in Vercel (set 2026-12-29).
- To change a report, edit its page under `scorched-starter/app/admin/reporting/` and its
  builder under `scorched-starter/lib/reporting/`, then deploy the site.
