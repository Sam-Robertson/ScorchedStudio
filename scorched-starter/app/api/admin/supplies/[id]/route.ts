import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin, requireInStudio } from "@/lib/admin-session";
import { removeSupply, setSupplyLevel } from "@/lib/supplies";

type Ctx = { params: Promise<{ id: string }> };
const schema = z.object({ level: z.enum(["good", "low", "out"]), location: z.enum(["orem", "slc"]) });
const isId = (id: string) => z.string().uuid().safeParse(id).success;

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const session = requireInStudio(req);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !isId(id)) return Response.json({ error: "Invalid input" }, { status: 400 });
  if (session.location && session.location !== parsed.data.location) return Response.json({ error: "Unauthorized" }, { status: 403 });
  try {
    await setSupplyLevel(id, parsed.data.location, parsed.data.level);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("SUPPLIES_LEVEL_ERROR", e);
    return Response.json({ error: "That did not save. Try again." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!isId(id)) return Response.json({ error: "Invalid input" }, { status: 400 });
  try {
    await removeSupply(id);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("SUPPLIES_REMOVE_ERROR", e);
    return Response.json({ error: "Could not remove it" }, { status: 500 });
  }
}
