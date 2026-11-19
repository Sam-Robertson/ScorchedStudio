// app/api/admin/staff-codes/[id]/route.ts
// Turn an employee code off (or back on). Turning it off deactivates the
// Stripe promotion code, so customers can no longer redeem it.
import { NextRequest } from "next/server";
import { requireActiveManager } from "@/lib/locations";
import { z } from "zod";
import { getEmployeeCode, setEmployeeCodeActive } from "@/lib/employee-codes";

const schema = z.object({ active: z.boolean() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireActiveManager(req);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid input" }, { status: 400 });

  const { id } = await params;
  const code = await getEmployeeCode(id).catch(() => null);
  if (!code || (session.role !== "admin" && code.location !== session.location)) {
    return Response.json({ error: "Code not found." }, { status: 404 });
  }

  try {
    await setEmployeeCodeActive(code, parsed.data.active);
    return Response.json({ ...code, active: parsed.data.active });
  } catch (err) {
    console.error("STAFF_CODES_PATCH_ERROR", err);
    return Response.json({ error: "Couldn't update the code." }, { status: 500 });
  }
}
