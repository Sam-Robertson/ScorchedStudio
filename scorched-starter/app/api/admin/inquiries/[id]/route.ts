// app/api/admin/inquiries/[id]/route.ts
import { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-session";
import { getSupabase } from "@/lib/supabase";

const patchSchema = z.object({ handled: z.boolean() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!requireAdmin(req)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Invalid input" }, { status: 400 });
  }

  const { data, error } = await getSupabase()
    .from("contact_inquiries")
    .update({ handled_at: parsed.data.handled ? new Date().toISOString() : null })
    .eq("id", id)
    .select()
    .single();

  if (error) {
    console.error("ADMIN_INQUIRIES_PATCH_ERROR", error);
    return Response.json({ error: "Failed to update inquiry" }, { status: 500 });
  }
  return Response.json(data);
}
