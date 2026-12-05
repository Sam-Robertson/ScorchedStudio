// app/api/admin/reporting/website/route.ts
// The Website report (lib/reporting/website.ts). Admin only.
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-session";
import { buildWebsiteReport } from "@/lib/reporting/website";

const DAYS = [30, 90, 365];

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const asked = Number(new URL(req.url).searchParams.get("days"));
  const days = DAYS.includes(asked) ? asked : 30;
  try {
    return Response.json(await buildWebsiteReport(days));
  } catch (e) {
    console.error("REPORT_WEBSITE_ERROR", e);
    return Response.json({ error: "Could not build the website report" }, { status: 500 });
  }
}
