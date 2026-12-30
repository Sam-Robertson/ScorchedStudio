import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-session";
import { updateItem } from "@/lib/inventory";

const schema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  sku: z.string().trim().max(60).nullable().optional(),
  safety_buffer_units: z.number().int().min(0).max(100000).optional(),
  active: z.boolean().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter a name and a whole number of spares to keep" }, { status: 400 });
  try {
    return Response.json({ item: await updateItem((await params).id, parsed.data) });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return Response.json({ error: "An item with this name already exists" }, { status: 409 });
    console.error("INVENTORY_UPDATE_ERROR", e);
    return Response.json({ error: "Could not save the item" }, { status: 500 });
  }
}
