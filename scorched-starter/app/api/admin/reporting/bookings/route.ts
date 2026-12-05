// app/api/admin/reporting/bookings/route.ts
// The Bookings report (lib/reporting/bookings.ts). Aggregates only. Admin only
// for now; it carries nothing the social media manager's report lacks, so it
// could open to her later.
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-session";
import { buildBookingsReport } from "@/lib/reporting/bookings";
import { parseLocation } from "@/lib/reporting/common";

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const days = [30, 90, 180].includes(Number(params.get("days"))) ? Number(params.get("days")) : 90;
  try {
    return Response.json(await buildBookingsReport(days, parseLocation(params.get("location"))));
  } catch (e) {
    console.error("REPORT_BOOKINGS_ERROR", e);
    return Response.json({ error: "Could not build the bookings report" }, { status: 500 });
  }
}
