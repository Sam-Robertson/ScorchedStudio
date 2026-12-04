// app/api/admin/web/[name]/route.ts
// Google Analytics documents for the dashboard's Website tab (lib/ga-report.ts):
// /api/admin/web/meta says whether GA is connected; daily, channels, sources,
// pages, events, cities and devices return {id, from, to, rows}.
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-session";
import { WEB_REPORT_NAMES, webMeta, webReport } from "@/lib/ga-report";

export async function GET(req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { name } = await params;
  if (name === "meta") return Response.json(await webMeta());
  if (!WEB_REPORT_NAMES.includes(name)) return Response.json({ error: "Not found" }, { status: 404 });
  try {
    return Response.json(await webReport(name));
  } catch (e) {
    console.error("ADMIN_WEB_REPORT_ERROR", name, e);
    return Response.json({ error: "Could not read Google Analytics" }, { status: 502 });
  }
}
