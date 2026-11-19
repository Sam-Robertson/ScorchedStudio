// app/api/admin/staff-codes/uses/route.ts
// The bonus ledger. Managers can see their location's rows; only the full
// admin (who runs Square Payroll) can mark rows paid or void them.
import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-session";
import { requireActiveManager } from "@/lib/locations";
import { getSupabase } from "@/lib/supabase";
import { denverDayRangeUTC } from "@/lib/timezone";

const ymd = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  const session = await requireActiveManager(req);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  const status = req.nextUrl.searchParams.get("status");

  let query = getSupabase()
    .from("employee_code_uses")
    .select("*, staff:staff_id(name), code:code_id(code)")
    .order("created_at", { ascending: false })
    .limit(2000);
  if (session.role !== "admin") query = query.eq("location", session.location!);
  // Pay-period dates are Denver calendar days, inclusive of both ends.
  if (from && ymd.test(from)) query = query.gte("created_at", denverDayRangeUTC(from).startUTC);
  if (to && ymd.test(to)) query = query.lt("created_at", denverDayRangeUTC(to).endUTC);
  if (status === "unpaid" || status === "paid" || status === "void") query = query.eq("status", status);

  const { data, error } = await query;
  if (error) {
    console.error("STAFF_CODE_USES_GET_ERROR", error);
    return Response.json({ error: "Couldn't load bonuses." }, { status: 500 });
  }
  return Response.json(data ?? []);
}

const patchSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
  status: z.enum(["unpaid", "paid", "void"]),
});

export async function PATCH(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid input" }, { status: 400 });
  const { ids, status } = parsed.data;

  const { error } = await getSupabase()
    .from("employee_code_uses")
    .update({ status, paid_at: status === "paid" ? new Date().toISOString() : null })
    .in("id", ids);
  if (error) {
    console.error("STAFF_CODE_USES_PATCH_ERROR", error);
    return Response.json({ error: "Couldn't update bonuses." }, { status: 500 });
  }
  return Response.json({ ok: true });
}
