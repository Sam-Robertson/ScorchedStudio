# Reporting dashboard

Reporting lives on the site at `/admin/reporting` (admin login only). The page
source is in `public/admin-reports/`: `reports.html` plus `shared.css`,
`shared.js` (chrome, data layer, charts), `home.js` (Home), `financials.js`
(Money: P&L, monthly P&L, costs, cash and balance; Plan: targets, normalized
EBITDA) and `operations.js` (Customers: bookings and capacity, marketing,
website; Sales). Plain HTML and vanilla JS with Chart.js 4.4.1 from cdnjs.
`/admin/reporting` shows it in an iframe so its stylesheet stays apart from the
admin's Tailwind; deep links like `/admin/reporting#costs` still work.

## Site mode

When served from `/admin-reports/`, `shared.js` runs in site mode: it reads the
admin's own `adminToken`, calls the API on the same origin, and sends an expired
session back to `/admin`. Every tab reads live data:

- Money, Plan, Bookings, Marketing, Sales: the accounting report routes and
  `/api/admin/bookings`.
- Home tiles: `/api/admin/facts` (lib/report-facts.js, the comparisons that used
  to be computed by the snapshot script).
- Home insights: `/api/admin/insights` (table `report_insights`,
  supabase-report-insights-setup.sql). GET returns the newest set; POST
  `{asOf, items}` saves one. Claude writes them from the facts.
- Website: `/api/admin/web/<meta|daily|channels|sources|pages|events|cities|devices>`
  (lib/ga-report.ts, Google Analytics Data API, cached an hour). Needs
  `GA_PROPERTY_ID` and `GA_SERVICE_ACCOUNT_JSON` on the server.

The social media manager's login does not see this page; her report is
`/admin/reporting/marketing`.

## History

From 2026-10-12 to 2026-12-04 the same page was a published Claude artifact
(https://claude.ai/artifact/Fm3coEiirc481Tiu3gxW8r) reading a daily data snapshot
built by `scripts/dashboard-snapshot.mjs` and republished by a cloud routine (see
the refresh-dashboards skill). Outside site mode the page still runs that way,
so the artifact keeps working until it is retired.
