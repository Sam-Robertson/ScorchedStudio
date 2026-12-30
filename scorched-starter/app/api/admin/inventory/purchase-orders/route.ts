import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-session";
import { createPurchaseOrder } from "@/lib/inventory";

const schema = z.object({
  item_id: z.string().uuid(),
  order_date: z.string().date(),
  quantity_ordered: z.number().int().min(1).max(100000),
  notes: z.string().trim().max(500).nullable().optional(),
});

export async function POST(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter the order date and how many you ordered" }, { status: 400 });
  try {
    return Response.json({ purchaseOrder: await createPurchaseOrder({ ...parsed.data, notes: parsed.data.notes || null }) });
  } catch (e) {
    console.error("INVENTORY_ORDER_ERROR", e);
    return Response.json({ error: "Could not save the order" }, { status: 500 });
  }
}
