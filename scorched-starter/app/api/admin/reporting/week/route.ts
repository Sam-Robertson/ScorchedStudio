// app/api/admin/reporting/week/route.ts
// The "This week" report: the facts the daily insights are written from
// (/api/admin/facts, lib/report-facts.js) plus how full the last 7 days were
// and how full the next 14 are so far. Eight weeks back so each coming
// night can be compared with what that weekday usually seats. Admin only: the facts carry the P&L.
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-session";
import { GET as factsGET } from "@/app/api/admin/facts/route";
import { addDays, callRoute, loadBookings, todayInDenverYmd } from "@/lib/reporting/common";
import { buildFill } from "@/lib/reporting/fill";

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const today = todayInDenverYmd();
  try {
    const [facts, bookings] = await Promise.all([callRoute(req, factsGET, "/api/admin/facts"), loadBookings()]);
    const fill = await buildFill(bookings, addDays(today, -56), addDays(today, 14), null);
    return Response.json({ today, facts, fill });
  } catch (e) {
    console.error("REPORT_WEEK_ERROR", e);
    return Response.json({ error: "Could not build this week's report" }, { status: 500 });
  }
}
