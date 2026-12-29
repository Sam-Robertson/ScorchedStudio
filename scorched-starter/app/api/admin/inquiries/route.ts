// app/api/admin/inquiries/route.ts
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-session";
import { getSupabase } from "@/lib/supabase";

// Newest messages from the group events form and the contact page.
export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, error } = await getSupabase()
    .from("contact_inquiries")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    console.error("ADMIN_INQUIRIES_GET_ERROR", error);
    return Response.json({ error: "Failed to load inquiries" }, { status: 500 });
  }
  return Response.json(data);
}
