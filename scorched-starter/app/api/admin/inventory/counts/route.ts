// The count sheet. A location's counter login counts its own stock; the admin
// says which location (?location= / body.location).
import { NextRequest } from "next/server";
import { z } from "zod";
import { requireInStudio, type LocationKey, type Session } from "@/lib/admin-session";
import { getCountSheet, recordCounts } from "@/lib/inventory";

// A location login's own location always wins over what the request asks for.
const locationFor = (session: Session, asked: unknown): LocationKey | null =>
  session.location ?? (asked === "orem" || asked === "slc" ? asked : null);

export async function GET(req: NextRequest) {
  const session = requireInStudio(req);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const location = locationFor(session, new URL(req.url).searchParams.get("location"));
  if (!location) return Response.json({ error: "Pick a location" }, { status: 400 });
  try {
    return Response.json({ items: await getCountSheet(location) });
  } catch (e) {
    console.error("INVENTORY_COUNT_SHEET_ERROR", e);
    return Response.json({ error: "Could not load the count sheet" }, { status: 500 });
  }
}

const schema = z.object({
  location: z.enum(["orem", "slc"]).optional(),
  counts: z.array(z.object({ itemId: z.string().uuid(), quantity: z.number().int().min(0).max(100000) })).min(1).max(500),
}).refine((v) => new Set(v.counts.map((c) => c.itemId)).size === v.counts.length);

export async function POST(req: NextRequest) {
  const session = requireInStudio(req);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Counts must be whole numbers, 0 or more" }, { status: 400 });
  const location = locationFor(session, parsed.data.location);
  if (!location) return Response.json({ error: "Pick a location" }, { status: 400 });
  try {
    await recordCounts(parsed.data.counts, location, session.role === "admin" ? "admin" : "staff");
    return Response.json({ saved: parsed.data.counts.length });
  } catch (e) {
    console.error("INVENTORY_COUNT_SAVE_ERROR", e);
    return Response.json({ error: "Could not save the counts. Nothing was changed." }, { status: 500 });
  }
}
