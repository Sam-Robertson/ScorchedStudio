import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-session";
import { moveStock } from "@/lib/inventory";

const schema = z.object({
  item_id: z.string().uuid(),
  from: z.enum(["orem", "slc"]),
  to: z.enum(["orem", "slc"]),
  quantity: z.number().int().min(1).max(100000),
}).refine((v) => v.from !== v.to);

export async function POST(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter how many to move" }, { status: 400 });
  try {
    await moveStock(parsed.data.item_id, parsed.data.from, parsed.data.to, parsed.data.quantity);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("INVENTORY_MOVE_ERROR", e);
    return Response.json({ error: "Could not move the stock" }, { status: 500 });
  }
}
