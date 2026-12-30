// The supplies list. Staff see and mark their own location; the admin sees
// both and manages what is on the list.
import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin, requireInStudio } from "@/lib/admin-session";
import { addSupply, getSupplies } from "@/lib/supplies";

export async function GET(req: NextRequest) {
  if (!requireInStudio(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return Response.json({ supplies: await getSupplies() });
  } catch (e) {
    console.error("SUPPLIES_GET_ERROR", e);
    return Response.json({ error: "Could not load the supplies list" }, { status: 500 });
  }
}

const schema = z.object({ name: z.string().trim().min(1).max(80) });

export async function POST(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter a name" }, { status: 400 });
  try {
    await addSupply(parsed.data.name);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("SUPPLIES_ADD_ERROR", e);
    return Response.json({ error: "Could not add it" }, { status: 500 });
  }
}
