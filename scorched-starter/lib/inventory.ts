// lib/inventory.ts — server-only data layer for inventory items, the stock
// ledger and purchase orders.
//
// The ledger holds physical counts, deliveries and moves between locations.
// Each row belongs to one location, named in its reason:
//   count:<time>|<location>|<who>   received:<order>|<location>   moved:<time>|<location>
// (counts from before there were two locations have no name and are Orem's).
// Sales are never written to
// it: they are read from the daily Square settlements each time, from the last
// count on, so there is no upload to forget and nothing to double-count. A
// count is stored as the difference that makes that location's sum equal what
// was counted, so "sum of the ledger, less sales since the last count" is what
// is left there. The math is in lib/inventory-rules.ts.
import type { LocationKey } from "@/lib/admin-session";
import { getSupabase } from "@/lib/supabase";
import { loadSquareSettlementSummaries } from "@/lib/accounting/settlement-summary-rows";
import { denverDateKey, STUDIO_TIMEZONE, todayInDenverYmd } from "@/lib/timezone";
import {
  addDaysYmd, averageLeadDays, dailyRate, DEFAULT_LEAD_DAYS, salesCountFrom, soldFrom, stockStatus, totalStock,
  type DaySales, type StockStatus,
} from "@/lib/inventory-rules";

export type InventoryItemRecord = {
  id: string;
  name: string;
  sku: string | null;
  safety_buffer_units: number;
  active: boolean;
  created_at: string;
  updated_at: string;
};

export type PurchaseOrderRecord = {
  id: string;
  item_id: string;
  quantity_ordered: number | null;
  order_date: string;
  arrival_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

type LedgerRow = { item_id: string; delta: number; reason: string; created_at: string };

export type StockEvent = { at: string; kind: "count" | "delivery" | "move"; quantity: number; location: LocationKey };

export type StockPlace = {
  onHand: number | null; // estimated; null when never counted
  countedAt: string | null;
  soldSinceCount: number;
  rate: number; // units a day
};

export type StockItem = {
  id: string;
  name: string;
  sku: string | null;
  safety: number;
  active: boolean;
  places: Record<LocationKey, StockPlace>;
  onHand: number | null; // all locations; null when none has been counted
  rate: number;
  everSold: boolean; // Square has sold something by this name in the window read
  leadDays: number;
  leadIsAssumed: boolean;
  incoming: number;
  openOrders: { id: string; orderDate: string; quantity: number | null; notes: string | null }[];
  status: StockStatus;
  history: StockEvent[]; // newest first
};

export type InventoryReport = { items: StockItem[]; salesThrough: string | null };

const nameKey = (s: string) => s.toLowerCase().trim();
export const STOCK_LOCATIONS: LocationKey[] = ["orem", "slc"];
const placeOf = (l: LedgerRow): LocationKey => (l.reason.split("|")[1] === "slc" ? "slc" : "orem");
const isCount = (l: LedgerRow) => l.reason.startsWith("count:");
const denverHour = (iso: string) =>
  Number(new Intl.DateTimeFormat("en-US", { timeZone: STUDIO_TIMEZONE, hour: "2-digit", hourCycle: "h23" }).format(new Date(iso)));

async function loadLedger(itemIds?: string[]): Promise<LedgerRow[]> {
  // Paged: a silently truncated ledger would be a wrong stock number.
  const rows: LedgerRow[] = [];
  for (let from = 0; ; from += 1000) {
    let q = getSupabase().from("inventory_stock_ledger").select("item_id, delta, reason, created_at").order("created_at").order("id").range(from, from + 999);
    if (itemIds) q = q.in("item_id", itemIds);
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...((data ?? []) as LedgerRow[]));
    if ((data ?? []).length < 1000) return rows;
  }
}

export async function getInventory(): Promise<InventoryReport> {
  const sb = getSupabase();
  const [itemsRes, posRes, ledger] = await Promise.all([
    sb.from("inventory_items").select("*").order("name"),
    sb.from("inventory_purchase_orders").select("*").order("order_date"),
    loadLedger(),
  ]);
  if (itemsRes.error) throw itemsRes.error;
  if (posRes.error) throw posRes.error;
  const items = itemsRes.data as InventoryItemRecord[];
  const orders = posRes.data as PurchaseOrderRecord[];

  const placeKey = (itemId: string, loc: string) => `${itemId}|${loc}`;
  const lastCounts = new Map<string, LedgerRow>();
  for (const l of ledger) if (isCount(l)) lastCounts.set(placeKey(l.item_id, placeOf(l)), l);

  // Far enough back for the 90-day rate and for the oldest live count.
  const today = todayInDenverYmd();
  const uncounted = ledger.filter((l) => !lastCounts.has(placeKey(l.item_id, placeOf(l))));
  const oldest = [...lastCounts.values(), ...uncounted];
  const start = [addDaysYmd(today, -100), ...oldest.map((l) => denverDateKey(l.created_at))].sort()[0];
  const days = await loadSquareSettlementSummaries(start, today);
  const salesThrough = days.length ? days[days.length - 1].settle_date : null;
  const sales = new Map<string, DaySales[]>();
  for (const d of days) {
    for (const [name, qty] of Object.entries(d.summary.itemQty)) {
      const key = placeKey(nameKey(name), d.location);
      const list = sales.get(key) ?? [];
      list.push({ date: d.settle_date, qty: Number(qty) });
      sales.set(key, list);
    }
  }

  return {
    salesThrough,
    items: items.map((item) => {
      const mine = ledger.filter((l) => l.item_id === item.id);
      const itemOrders = orders.filter((o) => o.item_id === item.id);
      const salesAt = (loc: LocationKey) => sales.get(placeKey(nameKey(item.name), loc)) ?? [];
      const places = Object.fromEntries(STOCK_LOCATIONS.map((loc): [LocationKey, StockPlace] => {
        const last = lastCounts.get(placeKey(item.id, loc));
        const inLedger = mine.filter((l) => placeOf(l) === loc);
        // Before a first count, sales come off from the first stock to arrive.
        const since = last ?? inLedger[0];
        const soldSinceCount = since ? soldFrom(salesAt(loc), salesCountFrom(denverDateKey(since.created_at), denverHour(since.created_at))) : 0;
        return [loc, {
          // Stock that was delivered or moved in counts even before a first count.
          onHand: inLedger.length ? Math.round(inLedger.reduce((s, l) => s + l.delta, 0) - soldSinceCount) : null,
          countedAt: last?.created_at ?? null,
          soldSinceCount,
          rate: salesThrough ? dailyRate(salesAt(loc), salesThrough) : 0,
        }];
      })) as Record<LocationKey, StockPlace>;
      const total = totalStock(Object.values(places));
      const lead = averageLeadDays(itemOrders);
      const leadDays = lead ?? DEFAULT_LEAD_DAYS;
      const open = itemOrders.filter((o) => !o.arrival_date);
      const incoming = open.reduce((s, o) => s + (o.quantity_ordered ?? 0), 0);

      const running: Record<LocationKey, number> = { orem: 0, slc: 0 };
      const history: StockEvent[] = [];
      for (const l of mine) {
        const location = placeOf(l);
        running[location] += l.delta;
        if (isCount(l)) history.push({ at: l.created_at, kind: "count", quantity: running[location], location });
        else if (l.delta !== 0) history.push({ at: l.created_at, kind: l.reason.startsWith("moved:") ? "move" : "delivery", quantity: l.delta, location });
      }

      return {
        id: item.id,
        name: item.name,
        sku: item.sku,
        safety: item.safety_buffer_units,
        active: item.active,
        places,
        onHand: total.onHand,
        rate: total.rate,
        everSold: STOCK_LOCATIONS.some((loc) => salesAt(loc).length > 0),
        leadDays,
        leadIsAssumed: lead == null,
        incoming,
        openOrders: open.map((o) => ({ id: o.id, orderDate: o.order_date, quantity: o.quantity_ordered, notes: o.notes })),
        status: stockStatus({ ...total, incoming, leadDays, safety: item.safety_buffer_units }),
        history: history.reverse().slice(0, 10),
      };
    }),
  };
}

// ── Items ─────────────────────────────────────────────────────────────────────

export async function createItem(input: { name: string; sku: string | null; safety_buffer_units: number }): Promise<InventoryItemRecord> {
  const { data, error } = await getSupabase()
    .from("inventory_items")
    .insert({ name: input.name.trim(), sku: input.sku?.trim() || null, safety_buffer_units: input.safety_buffer_units })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateItem(
  id: string,
  patch: Partial<Pick<InventoryItemRecord, "name" | "sku" | "safety_buffer_units" | "active">>
): Promise<InventoryItemRecord> {
  const { data, error } = await getSupabase()
    .from("inventory_items")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// ── Physical counts ───────────────────────────────────────────────────────────

/** What a location's count sheet lists. No stock numbers, so nobody counts to match. */
export async function getCountSheet(location: LocationKey): Promise<{ id: string; name: string; countedAt: string | null }[]> {
  const [{ data, error }, ledger] = await Promise.all([
    getSupabase().from("inventory_items").select("id, name").eq("active", true).order("name"),
    loadLedger(),
  ]);
  if (error) throw error;
  const last = new Map(ledger.filter((l) => isCount(l) && placeOf(l) === location).map((l) => [l.item_id, l.created_at]));
  return (data ?? []).map((i) => ({ id: i.id, name: i.name, countedAt: last.get(i.id) ?? null }));
}

/** Saves one location's sheet of counts together: all of them, or none if one fails. */
export async function recordCounts(counts: { itemId: string; quantity: number }[], location: LocationKey, by: string): Promise<void> {
  const ledger = (await loadLedger(counts.map((c) => c.itemId))).filter((l) => placeOf(l) === location);
  const reason = `count:${new Date().toISOString()}|${location}|${by}`;
  const { error } = await getSupabase().from("inventory_stock_ledger").insert(
    counts.map((c) => ({
      item_id: c.itemId,
      delta: c.quantity - ledger.filter((l) => l.item_id === c.itemId).reduce((s, l) => s + l.delta, 0),
      reason,
    }))
  );
  if (error) throw error;
}

/** Moves stock from one location to the other. Both rows go in together. */
export async function moveStock(itemId: string, from: LocationKey, to: LocationKey, quantity: number): Promise<void> {
  const stamp = `moved:${new Date().toISOString()}`;
  const { error } = await getSupabase().from("inventory_stock_ledger").insert([
    { item_id: itemId, delta: -quantity, reason: `${stamp}|${from}` },
    { item_id: itemId, delta: quantity, reason: `${stamp}|${to}` },
  ]);
  if (error) throw error;
}

// ── Purchase orders ───────────────────────────────────────────────────────────

export async function createPurchaseOrder(input: {
  item_id: string;
  order_date: string;
  quantity_ordered: number;
  notes: string | null;
}): Promise<PurchaseOrderRecord> {
  const { data, error } = await getSupabase().from("inventory_purchase_orders").insert(input).select().single();
  if (error) throw error;
  return data;
}

/**
 * Closes an order and adds what arrived, split by where it went. The stock
 * rows go in first and are keyed on the order, so a failure part way leaves
 * the order open to retry without adding it twice. A delivery dated before a
 * location's last count was on the shelf when it was counted there, so it
 * closes the order and adds nothing.
 */
export async function receivePurchaseOrder(poId: string, arrivalDate: string, arrived: Record<LocationKey, number>): Promise<{ added: number }> {
  const sb = getSupabase();
  const { data: po, error } = await sb.from("inventory_purchase_orders").select("*").eq("id", poId).single();
  if (error) throw error;
  if (po.arrival_date) return { added: 0 };

  const ledger = await loadLedger([po.item_id]);
  const rows = STOCK_LOCATIONS.filter((loc) => arrived[loc] > 0).map((loc) => {
    const lastCount = ledger.filter((l) => isCount(l) && placeOf(l) === loc).at(-1);
    const counted = lastCount && arrivalDate < denverDateKey(lastCount.created_at);
    return { item_id: po.item_id, delta: counted ? 0 : arrived[loc], reason: `received:${poId}|${loc}` };
  });
  const { error: ledgerErr } = await sb.from("inventory_stock_ledger").upsert(rows, { onConflict: "item_id,reason", ignoreDuplicates: true });
  if (ledgerErr) throw ledgerErr;
  const { error: updateErr } = await sb
    .from("inventory_purchase_orders")
    .update({ arrival_date: arrivalDate, updated_at: new Date().toISOString() })
    .eq("id", poId);
  if (updateErr) throw updateErr;
  return { added: rows.reduce((s, r) => s + r.delta, 0) };
}

/** Removes an order logged by mistake. A received order stays: it is history. */
export async function cancelPurchaseOrder(poId: string): Promise<void> {
  const { error } = await getSupabase().from("inventory_purchase_orders").delete().eq("id", poId).is("arrival_date", null);
  if (error) throw error;
}
