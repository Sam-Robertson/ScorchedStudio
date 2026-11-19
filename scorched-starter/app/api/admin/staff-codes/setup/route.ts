// app/api/admin/staff-codes/setup/route.ts
// Full-admin setup for employee codes: which location each employee works
// at, each location's manager and manager password, and the bonus rate.
import { NextRequest } from "next/server";
import { z } from "zod";
import { hashPassword, requireAdmin, verifyPassword } from "@/lib/admin-session";
import { getSupabase } from "@/lib/supabase";
import { getLocations } from "@/lib/locations";

const schema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("staff"),
    staffId: z.string().uuid(),
    location: z.enum(["orem", "slc"]).nullable(),
  }),
  z.object({
    type: z.literal("location"),
    key: z.enum(["orem", "slc"]),
    managerStaffId: z.string().uuid().nullable().optional(),
    managerPassword: z.string().min(8).max(200).optional(),
    bonusPct: z.number().min(0).max(100).optional(),
  }),
]);

export async function PATCH(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Invalid input. Manager passwords need at least 8 characters." }, { status: 400 });
  }
  const body = parsed.data;
  const supabase = getSupabase();

  if (body.type === "staff") {
    const { error } = await supabase
      .from("staff")
      .update({ location: body.location, updated_at: new Date().toISOString() })
      .eq("id", body.staffId);
    if (error) {
      console.error("STAFF_LOCATION_PATCH_ERROR", error);
      return Response.json({ error: "Couldn't update the employee." }, { status: 500 });
    }
    return Response.json({ ok: true });
  }

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (body.managerStaffId !== undefined) {
    patch.manager_staff_id = body.managerStaffId;
    // Removing the manager also retires their password.
    if (body.managerStaffId === null) {
      patch.manager_password_hash = null;
      patch.manager_password_salt = null;
    }
  }

  if (body.managerPassword) {
    const pw = body.managerPassword;
    // The login form tries passwords in order, so a manager password must
    // not match the admin password, any counter password, or another
    // location's manager password.
    const locations = await getLocations();
    const clash =
      pw === process.env.ADMIN_PASSWORD ||
      locations.some(
        (l) =>
          (l.password_hash && l.password_salt && verifyPassword(pw, l.password_hash, l.password_salt)) ||
          (l.key !== body.key && l.manager_password_hash && l.manager_password_salt &&
            verifyPassword(pw, l.manager_password_hash, l.manager_password_salt))
      );
    if (clash) {
      return Response.json({ error: "Pick a password that isn't used for any other login." }, { status: 400 });
    }
    const { hash, salt } = hashPassword(pw);
    patch.manager_password_hash = hash;
    patch.manager_password_salt = salt;
  }

  if (body.bonusPct !== undefined) patch.employee_code_bonus_pct = body.bonusPct;

  const { error } = await supabase.from("locations").update(patch).eq("key", body.key);
  if (error) {
    console.error("STAFF_CODES_LOCATION_PATCH_ERROR", error);
    return Response.json({ error: "Couldn't update the location." }, { status: 500 });
  }
  return Response.json({ ok: true });
}
