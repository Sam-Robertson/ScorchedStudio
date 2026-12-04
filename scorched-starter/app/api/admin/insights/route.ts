// app/api/admin/insights/route.ts
// The Home tab's insights (supabase-report-insights-setup.sql).
// GET: the newest set, or null when none has been written yet.
// POST: save a new set, {asOf, items}. Written daily by Claude from
// /api/admin/facts; the writing rules live in the refresh-dashboards skill.
import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-session";
import { getSupabase } from "@/lib/supabase";

const TABS = ["home", "pl", "monthly", "costs", "cash", "bookings", "marketing", "website", "sales", "plan", "normalized"] as const;

const itemSchema = z.object({
  kind: z.enum(["act", "why", "check", "target", "good"]).optional(),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(600),
  why: z.string().trim().max(400).optional(),
  action: z.string().trim().max(400).optional(),
  watch: z.string().trim().max(300).optional(),
  tone: z.enum(["good", "bad", "warn", "neutral"]).default("neutral"),
  tab: z.enum(TABS).optional(),
});

const bodySchema = z.object({
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  items: z.array(itemSchema).min(1).max(8),
});

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { data, error } = await getSupabase()
    .from("report_insights")
    .select("as_of, generated_at, items")
    .order("generated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    // Table not created yet: the Home tab shows its placeholder.
    console.error("ADMIN_INSIGHTS_GET_ERROR", error);
    return Response.json(null);
  }
  return Response.json(data ? { asOf: data.as_of, generatedAt: data.generated_at, items: data.items } : null);
}

export async function POST(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid insights" }, { status: 400 });
  const { data, error } = await getSupabase()
    .from("report_insights")
    .insert({ as_of: parsed.data.asOf, items: parsed.data.items })
    .select("id, generated_at")
    .single();
  if (error) {
    console.error("ADMIN_INSIGHTS_POST_ERROR", error);
    return Response.json({ error: "Could not save the insights" }, { status: 500 });
  }
  return Response.json(data);
}
