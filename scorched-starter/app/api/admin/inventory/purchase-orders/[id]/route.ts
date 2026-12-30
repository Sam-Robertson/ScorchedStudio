import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-session";
import { cancelPurchaseOrder, receivePurchaseOrder } from "@/lib/inventory";

type Ctx = { params: Promise<{ id: string }> };
const qty = z.number().int().min(0).max(100000);
const schema = z.object({ arrival_date: z.string().date(), orem: qty, slc: qty })
  .refine((v) => v.orem + v.slc > 0);

export async function PATCH(req: NextRequest, { params }: Ctx) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter the date it arrived and how many came" }, { status: 400 });
  try {
    return Response.json(await receivePurchaseOrder((await params).id, parsed.data.arrival_date, { orem: parsed.data.orem, slc: parsed.data.slc }));
  } catch (e) {
    console.error("INVENTORY_RECEIVE_ERROR", e);
    return Response.json({ error: "Could not mark it received" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await cancelPurchaseOrder((await params).id);
    return Response.json({ ok: true });
  } catch (e) {
    console.error("INVENTORY_CANCEL_ERROR", e);
    return Response.json({ error: "Could not remove the order" }, { status: 500 });
  }
}
