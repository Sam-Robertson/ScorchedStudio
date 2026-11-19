// app/api/admin/staff-codes/route.ts
// Employee discount codes. The full admin sees every location; a location's
// manager login sees and creates codes for its own staff only.
import { NextRequest } from "next/server";
import { z } from "zod";
import { getSupabase } from "@/lib/supabase";
import { getLocations, requireActiveManager, type LocationRecord } from "@/lib/locations";
import { bonusRuleFrom, type BonusRule } from "@/lib/employee-code-rules";
import {
  CodeTakenError,
  DISCOUNT_LIMITS,
  createEmployeeCode,
  isValidCode,
  normalizeCode,
  type EmployeeCodeRecord,
} from "@/lib/employee-codes";

function locationBonus(l: LocationRecord | undefined): BonusRule {
  return bonusRuleFrom({
    bonus_type: l?.employee_code_bonus_type,
    bonus_pct: l?.employee_code_bonus_pct,
    bonus_amount_cents: l?.employee_code_bonus_amount_cents,
  });
}

type StaffRow = { id: string; name: string; location: "orem" | "slc" | null };

export async function GET(req: NextRequest) {
  const session = await requireActiveManager(req);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const scope = session.role === "admin" ? null : session.location!;
  const supabase = getSupabase();

  try {
    let staffQuery = supabase.from("staff").select("id, name, location").order("name");
    if (scope) staffQuery = staffQuery.eq("location", scope);
    let codesQuery = supabase.from("employee_codes").select("*").order("created_at", { ascending: false });
    if (scope) codesQuery = codesQuery.eq("location", scope);
    let usesQuery = supabase.from("employee_code_uses").select("code_id, status, bonus_cents");
    if (scope) usesQuery = usesQuery.eq("location", scope);

    const [staffRes, codesRes, usesRes, locations] = await Promise.all([staffQuery, codesQuery, usesQuery, getLocations()]);
    if (staffRes.error) throw staffRes.error;
    if (codesRes.error) throw codesRes.error;
    if (usesRes.error) throw usesRes.error;

    const staff = (staffRes.data ?? []) as StaffRow[];
    const nameById = new Map(staff.map((s) => [s.id, s.name]));
    // A manager's code list can name staff who later moved locations.
    const allStaff = scope
      ? ((await supabase.from("staff").select("id, name")).data ?? []) as { id: string; name: string }[]
      : staff;
    for (const s of allStaff) nameById.set(s.id, s.name);

    const stats = new Map<string, { uses: number; unpaid_cents: number }>();
    for (const u of usesRes.data ?? []) {
      const st = stats.get(u.code_id) ?? { uses: 0, unpaid_cents: 0 };
      if (u.status !== "void") st.uses += 1;
      if (u.status === "unpaid") st.unpaid_cents += u.bonus_cents;
      stats.set(u.code_id, st);
    }

    const codes = ((codesRes.data ?? []) as EmployeeCodeRecord[]).map((c) => ({
      ...c,
      bonus: bonusRuleFrom(c),
      staff_name: nameById.get(c.staff_id) ?? "Unknown",
      uses: stats.get(c.id)?.uses ?? 0,
      unpaid_cents: stats.get(c.id)?.unpaid_cents ?? 0,
    }));

    const locs = locations
      .filter((l) => !scope || l.key === scope)
      .map((l) => ({
        key: l.key,
        name: l.name,
        manager_staff_id: l.manager_staff_id ?? null,
        manager_name: l.manager_staff_id ? nameById.get(l.manager_staff_id) ?? null : null,
        has_manager_password: !!l.manager_password_hash,
        bonus: locationBonus(l),
      }));

    return Response.json({
      role: session.role,
      location: session.location,
      limits: session.role === "admin" ? DISCOUNT_LIMITS.admin : DISCOUNT_LIMITS.manager,
      staff,
      codes,
      locations: locs,
    });
  } catch (err) {
    console.error("STAFF_CODES_GET_ERROR", err);
    return Response.json(
      { error: "Couldn't load staff codes. If this is the first run, the employee codes SQL may not have been run yet." },
      { status: 500 }
    );
  }
}

const createSchema = z.object({
  staffId: z.string().uuid(),
  code: z.string().min(1).max(40),
  discountType: z.enum(["percent", "amount"]),
  // Whole percent, or cents for a dollar amount.
  discountValue: z.number().int().positive(),
  // Admin only; managers always get their location's bonus. Percent, or
  // cents for a flat amount per sale.
  bonusType: z.enum(["percent", "amount"]).optional(),
  bonusValue: z.number().min(0).max(50000).optional(),
});

export async function POST(req: NextRequest) {
  const session = await requireActiveManager(req);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const isAdmin = session.role === "admin";

  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid input" }, { status: 400 });
  const { staffId, discountType, discountValue } = parsed.data;

  const code = normalizeCode(parsed.data.code);
  if (!isValidCode(code)) {
    return Response.json({ error: "Codes are 3 to 24 letters, numbers or dashes." }, { status: 400 });
  }

  const limits = isAdmin ? DISCOUNT_LIMITS.admin : DISCOUNT_LIMITS.manager;
  if (discountType === "percent" && discountValue > limits.percent) {
    return Response.json({ error: `The most a code can take off is ${limits.percent}%.` }, { status: 400 });
  }
  if (discountType === "amount" && discountValue > limits.amountCents) {
    return Response.json({ error: `The most a code can take off is $${limits.amountCents / 100}.` }, { status: 400 });
  }

  const { data: staff, error: staffErr } = await getSupabase()
    .from("staff")
    .select("id, name, location")
    .eq("id", staffId)
    .maybeSingle();
  if (staffErr || !staff) return Response.json({ error: "Employee not found." }, { status: 404 });
  if (!staff.location) {
    return Response.json({ error: "Assign this employee to a location first." }, { status: 400 });
  }
  if (!isAdmin && staff.location !== session.location) {
    return Response.json({ error: "That employee isn't at your location." }, { status: 403 });
  }

  const location = (await getLocations()).find((l) => l.key === staff.location);
  const { bonusType, bonusValue } = parsed.data;
  let bonus = locationBonus(location);
  if (isAdmin && bonusType && bonusValue !== undefined) {
    if (bonusType === "percent" && bonusValue > 100) {
      return Response.json({ error: "A percent bonus can't be over 100%." }, { status: 400 });
    }
    bonus = bonusType === "percent"
      ? { type: "percent", pct: bonusValue, amountCents: 0 }
      : { type: "amount", pct: 0, amountCents: Math.round(bonusValue) };
  }

  try {
    const created = await createEmployeeCode({
      staffId: staff.id,
      staffName: staff.name,
      location: staff.location,
      code,
      discountType,
      discountValue,
      bonus,
      createdBy: isAdmin ? "admin" : `manager:${session.location}`,
    });
    return Response.json(created, { status: 201 });
  } catch (err) {
    if (err instanceof CodeTakenError) return Response.json({ error: err.message }, { status: 409 });
    console.error("STAFF_CODES_CREATE_ERROR", err);
    return Response.json({ error: "Couldn't create the code." }, { status: 500 });
  }
}
