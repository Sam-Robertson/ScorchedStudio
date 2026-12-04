// app/api/admin/reporting/marketing/route.ts
// Aggregates for the marketing report (lib/marketing-report.ts). Open to the
// full admin and the social media manager's login.
import { NextRequest } from "next/server";
import { requireAdminOrMarketing } from "@/lib/admin-session";
import { buildMarketingReport } from "@/lib/marketing-report";

export async function GET(req: NextRequest) {
  if (!requireAdminOrMarketing(req)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const params = new URL(req.url).searchParams;
  const months = Math.min(24, Math.max(1, Number(params.get("months")) || 6));
  const loc = params.get("location");
  const location = loc === "orem" || loc === "slc" ? loc : null;
  try {
    return Response.json(await buildMarketingReport(months, location));
  } catch (e) {
    console.error("MARKETING_REPORT_ERROR", e);
    return Response.json({ error: "Failed to build report" }, { status: 500 });
  }
}
