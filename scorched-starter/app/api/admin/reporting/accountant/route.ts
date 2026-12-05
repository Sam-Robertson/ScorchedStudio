// app/api/admin/reporting/accountant/route.ts
// "For the accountant" (lib/reporting/accountant.ts). Admin only.
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-session";
import { buildAccountantReport } from "@/lib/reporting/accountant";

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const m = params.get("months");
  const months = m === "all" ? null : [6, 12].includes(Number(m)) ? Number(m) : 6;
  try {
    return Response.json(await buildAccountantReport(req, months, params.get("asOf")));
  } catch (e) {
    console.error("REPORT_ACCOUNTANT_ERROR", e);
    return Response.json({ error: "Could not build the accountant report" }, { status: 500 });
  }
}
