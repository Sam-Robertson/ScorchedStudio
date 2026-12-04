// app/api/admin/facts/route.ts
// The Home tab's facts for the on-site dashboard (lib/report-facts.js). Runs
// the same report handlers the dashboard reads, in process, with the caller's
// own session, then computes the comparisons. Admin only: it carries the P&L
// and cash.
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-session";
import { todayInDenverYmd } from "@/lib/timezone";
import { factsDoc } from "@/lib/report-facts";
import { webReport } from "@/lib/ga-report";
import { GET as plGET } from "@/app/api/admin/accounting/reports/pl/route";
import { GET as seasonalityGET } from "@/app/api/admin/accounting/reports/seasonality/route";
import { GET as balanceGET } from "@/app/api/admin/accounting/reports/balance-sheet/route";
import { GET as cashflowGET } from "@/app/api/admin/accounting/reports/cash-flow/route";
import { GET as salesGET } from "@/app/api/admin/accounting/reports/sales/route";
import { GET as projectionsGET } from "@/app/api/admin/accounting/projections/route";
import { GET as bookingsGET } from "@/app/api/admin/bookings/route";

type Handler = (req: NextRequest) => Promise<Response>;

function daysBefore(ymd: string, n: number): string {
  const d = new Date(ymd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const today = todayInDenverYmd();
  const call = async (handler: Handler, path: string) => {
    const res = await handler(new NextRequest(new URL(path, req.url), { headers: req.headers }));
    if (!res.ok) throw new Error(`${path} returned ${res.status}`);
    return res.json();
  };

  try {
    const [pl, seasonality, balance, cashflow, salesAll, projections, bookings] = await Promise.all([
      call(plGET, "/api/admin/accounting/reports/pl"),
      call(seasonalityGET, "/api/admin/accounting/reports/seasonality"),
      call(balanceGET, `/api/admin/accounting/reports/balance-sheet?asOf=${today}`),
      call(cashflowGET, "/api/admin/accounting/reports/cash-flow"),
      // Facts only compare the last 28 days and month to date, so 90 days of
      // daily sales is plenty; the all-time query can hit the statement timeout.
      call(salesGET, `/api/admin/accounting/reports/sales?start=${daysBefore(today, 90)}&end=${today}`),
      call(projectionsGET, "/api/admin/accounting/projections"),
      call(bookingsGET, "/api/admin/bookings"),
    ]);
    // Website facts when Google Analytics is set up on the server; without it
    // web is null and the Home tab leaves the visits tile out.
    const webDocs = await Promise.all(["daily", "channels", "events", "pages"].map(async (id) => ({ collection: "web", doc_id: id, data: await webReport(id) })))
      .catch(() => []);
    return Response.json(factsDoc({ pl, bookings, salesAll, webDocs, today, balance, cashflow, projections, seasonality }));
  } catch (e) {
    console.error("ADMIN_FACTS_ERROR", e);
    return Response.json({ error: "Could not build the facts" }, { status: 500 });
  }
}
