// app/api/admin/reporting/members/route.ts
// The Members & courses report (lib/reporting/members.ts). Admin only.
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-session";
import { buildMembersReport } from "@/lib/reporting/members";

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const months = Math.min(24, Math.max(3, Number(new URL(req.url).searchParams.get("months")) || 6));
  try {
    return Response.json(await buildMembersReport(req, months));
  } catch (e) {
    console.error("REPORT_MEMBERS_ERROR", e);
    return Response.json({ error: "Could not build the members report" }, { status: 500 });
  }
}
