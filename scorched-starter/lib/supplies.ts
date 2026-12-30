// lib/supplies.ts — server-only
//
// The supplies list: things the studio uses rather than sells, marked Good,
// Low or Out at each location. Low or Out is an open equipment_reports row
// pointing at the supply; Good is having none open (supabase-supplies-setup.sql).
import type { LocationKey } from "@/lib/admin-session";
import { getSupabase } from "@/lib/supabase";

export type SupplyLevel = "good" | "low" | "out";
export type Supply = { id: string; name: string; places: Record<LocationKey, { level: SupplyLevel; since: string | null }> };
export type OpenSupply = { reportId: string; name: string; location: LocationKey; level: "low" | "out"; alertedAt: string | null };

type OpenRow = { id: string; supply_id: string; location: LocationKey; supply_level: "low" | "out" | null; alerted_at: string | null; created_at: string };

async function load(): Promise<{ supplies: { id: string; name: string }[]; open: OpenRow[] }> {
  const sb = getSupabase();
  const [s, r] = await Promise.all([
    sb.from("supplies").select("id, name").eq("active", true).order("name"),
    sb.from("equipment_reports").select("id, supply_id, location, supply_level, alerted_at, created_at").eq("status", "Open").not("supply_id", "is", null),
  ]);
  if (s.error) throw s.error;
  if (r.error) throw r.error;
  return { supplies: s.data ?? [], open: (r.data ?? []) as OpenRow[] };
}

export async function getSupplies(): Promise<Supply[]> {
  const { supplies, open } = await load();
  return supplies.map((s) => {
    const at = (loc: LocationKey) => {
      const row = open.find((o) => o.supply_id === s.id && o.location === loc);
      return { level: row?.supply_level ?? (row ? "low" : "good"), since: row?.created_at ?? null } as const;
    };
    return { ...s, places: { orem: at("orem"), slc: at("slc") } };
  });
}

export async function getOpenSupplies(): Promise<OpenSupply[]> {
  const { supplies, open } = await load();
  return open.flatMap((o) => {
    const supply = supplies.find((s) => s.id === o.supply_id);
    return supply ? [{ reportId: o.id, name: supply.name, location: o.location, level: o.supply_level ?? "low", alertedAt: o.alerted_at }] : [];
  }).sort((a, b) => (a.level === b.level ? a.name.localeCompare(b.name) : a.level === "out" ? -1 : 1));
}

export async function setSupplyLevel(supplyId: string, location: LocationKey, level: SupplyLevel): Promise<void> {
  const sb = getSupabase();
  const now = new Date().toISOString();
  const openRow = () => sb.from("equipment_reports").select("id, supply_level").eq("supply_id", supplyId).eq("location", location).eq("status", "Open").maybeSingle();

  if (level === "good") {
    const { error } = await sb.from("equipment_reports").update({ status: "Resolved", resolved_at: now, updated_at: now })
      .eq("supply_id", supplyId).eq("location", location).eq("status", "Open");
    if (error) throw error;
    return;
  }

  const { data: supply, error: supplyErr } = await sb.from("supplies").select("name").eq("id", supplyId).single();
  if (supplyErr) throw supplyErr;
  const notes = level === "out" ? `Out of ${supply.name}` : `Low on ${supply.name}`;

  let { data: existing, error } = await openRow();
  if (error) throw error;
  if (!existing) {
    const { error: insertErr } = await sb.from("equipment_reports").insert({ category: "Low Inventory", notes, location, supply_id: supplyId, supply_level: level });
    if (!insertErr) return;
    // Someone else opened it in the same moment: update theirs instead.
    if (insertErr.code !== "23505") throw insertErr;
    ({ data: existing, error } = await openRow());
    if (error) throw error;
    if (!existing) return;
  }
  if (existing.supply_level === level) return;
  const { error: updateErr } = await sb.from("equipment_reports")
    // Low turning into Out is worth emailing again; Out easing to Low is not.
    .update({ supply_level: level, notes, updated_at: now, ...(level === "out" ? { alerted_at: null } : {}) })
    .eq("id", existing.id);
  if (updateErr) throw updateErr;
}

/** Adds a supply, or brings back one that was removed under the same name. */
export async function addSupply(name: string): Promise<void> {
  const { error } = await getSupabase().from("supplies").upsert({ name, active: true }, { onConflict: "name" });
  if (error) throw error;
}

/** Takes a supply off the list and closes anything open on it. */
export async function removeSupply(id: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from("supplies").update({ active: false }).eq("id", id);
  if (error) throw error;
  await Promise.all((["orem", "slc"] as const).map((loc) => setSupplyLevel(id, loc, "good")));
}
