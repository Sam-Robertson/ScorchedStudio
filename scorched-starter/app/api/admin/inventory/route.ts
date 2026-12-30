import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-session";
import { createItem, getInventory } from "@/lib/inventory";

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return Response.json(await getInventory());
  } catch (e) {
    console.error("INVENTORY_GET_ERROR", e);
    return Response.json({ error: "Could not load inventory" }, { status: 500 });
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().max(60).nullable().optional(),
  safety_buffer_units: z.number().int().min(0).max(100000).default(7),
});

export async function POST(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter a name and a whole number of spares to keep" }, { status: 400 });
  try {
    return Response.json({ item: await createItem({ ...parsed.data, sku: parsed.data.sku ?? null }) });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return Response.json({ error: "An item with this name already exists" }, { status: 409 });
    console.error("INVENTORY_CREATE_ERROR", e);
    return Response.json({ error: "Could not add the item" }, { status: 500 });
  }
}
