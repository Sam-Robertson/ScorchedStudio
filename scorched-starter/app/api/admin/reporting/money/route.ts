// app/api/admin/reporting/money/route.ts
// The Financials section (lib/reporting/money.ts). Admin only.
//   ?part=profit|revenue|costs|cash  which report (default profit; cash is the
//                                  cash cards on the Profit page)
//   ?months=1..24                    whole months ending last month
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-session";
import { buildMoneyReport, type MoneyPart } from "@/lib/reporting/money";

const PARTS: MoneyPart[] = ["profit", "revenue", "costs", "cash"];

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const months = Math.min(24, Math.max(1, Number(params.get("months")) || 6));
  const part = (PARTS as string[]).includes(params.get("part") ?? "") ? (params.get("part") as MoneyPart) : "profit";
  try {
    return Response.json(await buildMoneyReport(req, part, months));
  } catch (e) {
    console.error("REPORT_MONEY_ERROR", part, e);
    return Response.json({ error: "Could not build the financial report" }, { status: 500 });
  }
}
