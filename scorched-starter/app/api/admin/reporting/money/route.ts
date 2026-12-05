// app/api/admin/reporting/money/route.ts
// The Money report (lib/reporting/money.ts). Admin only: P&L and cash.
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-session";
import { buildMoneyReport } from "@/lib/reporting/money";

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const months = Math.min(24, Math.max(3, Number(new URL(req.url).searchParams.get("months")) || 6));
  try {
    return Response.json(await buildMoneyReport(req, months));
  } catch (e) {
    console.error("REPORT_MONEY_ERROR", e);
    return Response.json({ error: "Could not build the money report" }, { status: 500 });
  }
}
