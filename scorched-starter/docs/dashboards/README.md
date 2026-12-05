# Reporting

The reports are admin pages under `/admin/reporting`, one page per question,
with a shared tab bar:

| Page | Route | Built by |
|---|---|---|
| This week | `/admin/reporting` | `api/admin/reporting/week` (facts + slot fill) and `api/admin/insights` |
| Bookings | `/admin/reporting/bookings` | `lib/reporting/bookings.ts` |
| Marketing | `/admin/reporting/marketing` | `lib/marketing-report.ts` (also the social media manager's page) |
| Money | `/admin/reporting/money` | `lib/reporting/money.ts` |
| Members & courses | `/admin/reporting/members` | `lib/reporting/members.ts` |
| Website | `/admin/reporting/website` | `lib/reporting/website.ts` (Google Analytics via `lib/ga-report.ts`) |
| For the accountant | `/admin/reporting/accountant` | balance sheet, cash flow, every account by month, lender coverage, normalized EBITDA |

Every page fetches one endpoint under `/api/admin/reporting/` that returns
aggregates only; customer names, emails and phones never leave the server.
All of them are admin only except Marketing, which the `marketing` role can
also read. Shared UI (tiles, cards, chips, tables, chart colours that follow
the admin's dark mode) is `components/admin/reporting/ui.tsx`; shared server
helpers (bookings loader, customer matching, dates) are `lib/reporting/common.ts`.

## Rules the numbers follow

- **Whole months.** Trends use full ledger months. The month in progress is
  shown on its own as "so far", never as the last point of a trend.
- **One meaning of returning.** A booking is from a returning customer when the
  same email or phone had a confirmed booking made on an earlier day
  (`returningFlags`), the same rule the daily insights' facts use.
- **How full.** The booking page caps each start time at the location's
  capacity, and 90-minute sessions start every 30 minutes, so the reports show
  seats per night and per start time, with "% of seats" as a secondary figure.
  Only start times that were open count (`lib/reporting/fill.ts` uses the
  booking page's own `getSlotsForDate`, so holidays and blocked days drop out).
- **No comparisons against nothing.** A change against an earlier period is
  hidden when that period predates the data (Google Analytics bookings start
  in late October 2026).
- **Cost of goods** is booked when supplies are bought, so gross margin is
  also shown as a 3-month average.

## Inputs and insights

Monthly targets and normalized EBITDA adjustments are entered at
`/admin/reporting/inputs`. The "What to do about it" card on This week shows
the newest set from `report_insights`, written each morning by a cloud routine
from `/api/admin/facts` (`lib/report-facts.js`); see
`.claude/skills/refresh-dashboards/SKILL.md`. The insight `tab` ids are fixed by
that routine and mapped to the pages above in `app/admin/reporting/page.tsx`.

## History

From 2026-10-12 to 2026-12-04 the reports were a vanilla JS dashboard published
as a Claude artifact from a daily data snapshot, then briefly served at
`/admin-reports/` inside an iframe. Both were retired on 2026-12-04 when these
pages replaced them.
