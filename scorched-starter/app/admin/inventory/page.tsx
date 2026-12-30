"use client";

// Inventory: what to order now, what is on its way, and every item with what
// is left at each location and in all. Counts are entered on ./count. The
// numbers come from /api/admin/inventory (lib/inventory.ts); order sizes are
// worked out here so changing "months to cover" is instant.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ClipboardCheck, Plus } from "lucide-react";
import { Card } from "@/components/admin/reporting/ui";
import { SuppliesToBuy } from "@/components/admin/Supplies";
import { useAdminSession } from "@/lib/adminSession";
import { todayInDenverYmd } from "@/lib/timezone";
import {
  addDaysYmd, COVER_MONTHS, daysLeft, DEFAULT_COVER_MONTHS, needsCount, STALE_COUNT_DAYS, suggestedOrder, type StockStatus,
} from "@/lib/inventory-rules";
import type { InventoryReport, StockItem } from "@/lib/inventory";

type Loc = "orem" | "slc";
const PLACES: { key: Loc; short: string; name: string }[] = [
  { key: "orem", short: "Orem", name: "Orem" },
  { key: "slc", short: "SLC", name: "Salt Lake City" },
];
const placeName = (k: Loc) => PLACES.find((p) => p.key === k)!.name;

const STATUS: Record<StockStatus, { label: string; cls: string }> = {
  order: { label: "Order now", cls: "bg-red-100 text-red-700" },
  count: { label: "Needs a count", cls: "bg-amber-100 text-amber-700" },
  soon: { label: "Order soon", cls: "bg-amber-100 text-amber-700" },
  ok: { label: "Enough", cls: "bg-green-100 text-green-700" },
  idle: { label: "Not counted", cls: "bg-neutral-100 text-neutral-600" },
};
const STATUS_ORDER: StockStatus[] = ["order", "count", "soon", "ok", "idle"];
const COVER_KEY = "inventory-cover-months";
const LOW_DAYS = 14;

const inputCls = "rounded-lg border border-black/20 bg-white px-3 py-2 text-sm outline-none focus:border-black/40 w-full";
const primaryBtn = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#884A20] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap";
const plainBtn = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-black/20 bg-white px-4 py-2 text-sm font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 whitespace-nowrap";
const linkBtn = "text-sm text-neutral-500 underline underline-offset-2 hover:text-neutral-900 disabled:opacity-50";

const n0 = (n: number) => Math.round(n).toLocaleString("en-US");
const day = (ymd: string, year = false) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
const stampDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Denver" });
const ageDays = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
function howLong(days: number): string {
  if (days < 14) return `${days} day${days === 1 ? "" : "s"}`;
  if (days < 84) return `${Math.round(days / 7)} weeks`;
  if (days < 730) return `${Math.round(days / 30)} months`;
  return `${Math.floor(days / 365)}+ years`;
}

/** Sends a change and reloads; returns false (with the message kept) if it failed. */
type Send = (path: string, method: string, body?: unknown) => Promise<string | null>;

export default function InventoryPage() {
  const { token } = useAdminSession();
  const [data, setData] = useState<InventoryReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cover, setCoverState] = useState<number>(DEFAULT_COVER_MONTHS);
  const [adding, setAdding] = useState(false);
  const [showStopped, setShowStopped] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/inventory", { headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? "Could not load inventory");
      setData(body);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load inventory");
    }
  }, [token]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const saved = Number(localStorage.getItem(COVER_KEY));
    if ((COVER_MONTHS as readonly number[]).includes(saved)) setCoverState(saved);
  }, []);
  const setCover = (m: number) => { setCoverState(m); localStorage.setItem(COVER_KEY, String(m)); };

  const send: Send = useCallback(async (path, method, body) => {
    try {
      const res = await fetch(`/api/admin/inventory${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) return (await res.json().catch(() => null))?.error ?? "That did not save. Try again.";
      await load();
      return null;
    } catch {
      return "That did not save. Check the connection and try again.";
    }
  }, [token, load]);

  const items = useMemo(() => {
    const left = (i: StockItem) => daysLeft(i.onHand, i.rate) ?? Infinity;
    return (data?.items ?? []).filter((i) => i.active)
      .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || (left(a) === left(b) ? a.name.localeCompare(b.name) : left(a) - left(b)));
  }, [data]);
  const stopped = (data?.items ?? []).filter((i) => !i.active);
  const toOrder = items.filter((i) => i.status === "order");
  const onTheWay = items.flatMap((i) => i.openOrders.map((o) => ({ item: i, order: o }))).sort((a, b) => a.order.orderDate.localeCompare(b.order.orderDate));

  return (
    <section className="container-px py-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="h2 font-bold">Inventory</h1>
          <p className="text-sm text-neutral-500 mt-2 max-w-2xl">
            What is left is each location&apos;s last count, plus deliveries, less what Square has sold since{data?.salesThrough ? ` (through ${day(data.salesThrough)})` : ""}.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={plainBtn} aria-expanded={adding} onClick={() => setAdding((v) => !v)}><Plus className="w-4 h-4" aria-hidden /> Add item</button>
          <Link href="/admin/inventory/count" className={primaryBtn}><ClipboardCheck className="w-4 h-4" aria-hidden /> Count stock</Link>
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-red-600 mb-4">{error}</p>}
      {!data && !error && <p className="text-sm text-neutral-500">Loading…</p>}
      {adding && <Card className="mb-6" title="New item"><ItemForm send={send} onDone={() => setAdding(false)} /></Card>}

      {data && (
        <>
          <Card
            className="mb-6"
            title="Order now"
            action={toOrder.length > 0 && (
              <label className="flex items-center gap-2 text-sm text-neutral-600">
                Order enough for
                <select className="rounded-lg border border-black/20 bg-white px-2 py-1 text-sm" value={cover} onChange={(e) => setCover(Number(e.target.value))}>
                  {COVER_MONTHS.map((m) => <option key={m} value={m}>{m} months</option>)}
                </select>
              </label>
            )}
            note={toOrder.length > 0 ? `The amount covers the wait for delivery and then ${cover} months of sales, less what you have and what is on its way.` : undefined}
          >
            {toOrder.length === 0
              ? <p className="text-sm text-neutral-600">Nothing needs ordering{items.some((i) => i.status === "count") ? " among the items with a good count. Some still need counting, below." : "."}</p>
              : <ul>{toOrder.map((i) => <OrderRow key={i.id} item={i} suggested={suggestedOrder(i, cover)} send={send} />)}</ul>}
          </Card>

          {onTheWay.length > 0 && (
            <Card className="mb-6" title="On the way">
              <ul>{onTheWay.map(({ item, order }) => <OnTheWayRow key={order.id} item={item} order={order} send={send} />)}</ul>
            </Card>
          )}

          <SuppliesToBuy />

          <Card title="Everything" note={`Soonest to run out first. A location's number turns red when it has under ${LOW_DAYS} days left there.`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-neutral-500 text-right">
                    <th className="font-normal text-left py-2 pr-3">Item</th>
                    {PLACES.map((p) => <th key={p.key} className="font-normal px-3 py-2 hidden sm:table-cell">{p.short}</th>)}
                    <th className="font-normal px-3 py-2">Total</th>
                    <th className="font-normal px-3 py-2 hidden md:table-cell">Sold a month</th>
                    <th className="font-normal px-3 py-2 hidden sm:table-cell">Lasts</th>
                    <th className="font-normal px-3 py-2 hidden lg:table-cell">Last count</th>
                    <th className="font-normal py-2 pl-3">Status</th>
                  </tr>
                </thead>
                <tbody>{items.map((i) => <ItemRow key={i.id} item={i} send={send} />)}</tbody>
              </table>
            </div>
            {items.length === 0 && <p className="text-sm text-neutral-500 py-4">No items yet. Add the first one above.</p>}
          </Card>

          {stopped.length > 0 && (
            <div className="mt-4">
              <button type="button" className={linkBtn} aria-expanded={showStopped} onClick={() => setShowStopped((v) => !v)}>
                {showStopped ? "Hide" : "Show"} {stopped.length} item{stopped.length === 1 ? "" : "s"} no longer tracked
              </button>
              {showStopped && (
                <ul className="mt-2 max-w-md">
                  {stopped.map((i) => (
                    <li key={i.id} className="flex justify-between gap-4 py-2 text-sm border-t border-black/5">
                      <span className="text-neutral-700">{i.name}</span>
                      <ActionButton className={linkBtn} run={() => send(`/${i.id}`, "PATCH", { active: true })}>Track again</ActionButton>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ── Order now ─────────────────────────────────────────────────────────────────

function OrderRow({ item, suggested, send }: { item: StockItem; suggested: number; send: Send }) {
  const [open, setOpen] = useState(false);
  const left = daysLeft(item.onHand, item.rate);
  return (
    <li className="border-t border-black/5 first:border-t-0 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-neutral-900">{item.name}</p>
          <p className="text-sm text-neutral-600">
            {n0(item.onHand ?? 0)} left{left != null && <>, gone in about {howLong(left)} (around {day(addDaysYmd(todayInDenverYmd(), left))})</>}. Delivery takes {item.leadIsAssumed ? "about 60 days (a guess until you log one)" : `${n0(item.leadDays)} days`}.
            {item.incoming > 0 && ` ${n0(item.incoming)} on the way.`}
          </p>
        </div>
        <div className="flex items-center gap-4">
          {suggested > 0 && <p className="text-sm text-neutral-600">Order <span className="text-lg font-bold tabular-nums text-neutral-900">{n0(suggested)}</span></p>}
          <button type="button" className={plainBtn} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Cancel" : "I ordered it"}</button>
        </div>
      </div>
      {open && <OrderForm item={item} suggested={suggested} send={send} onDone={() => setOpen(false)} />}
    </li>
  );
}

function OrderForm({ item, suggested, send, onDone }: { item: StockItem; suggested?: number; send: Send; onDone: () => void }) {
  const [qty, setQty] = useState(suggested ? String(suggested) : "");
  const [date, setDate] = useState(todayInDenverYmd());
  return (
    <SendForm label="Save order" onDone={onDone} run={() => send("/purchase-orders", "POST", { item_id: item.id, order_date: date, quantity_ordered: Number(qty) })}>
      <Field label="How many"><input className={inputCls} type="number" inputMode="numeric" min="1" step="1" required value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      <Field label="Ordered on"><input className={inputCls} type="date" required max={todayInDenverYmd()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
    </SendForm>
  );
}

// ── On the way ────────────────────────────────────────────────────────────────

function OnTheWayRow({ item, order, send }: { item: StockItem; order: StockItem["openOrders"][number]; send: Send }) {
  const [mode, setMode] = useState<"receive" | "remove" | null>(null);
  const [date, setDate] = useState(todayInDenverYmd());
  const [qty, setQty] = useState<Record<Loc, string>>({ orem: order.quantity ? String(order.quantity) : "", slc: "" });
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <li className="border-t border-black/5 first:border-t-0 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold text-neutral-900">{order.quantity ? `${n0(order.quantity)} × ` : ""}{item.name}</p>
          <p className="text-sm text-neutral-600">Ordered {day(order.orderDate, true)}, due around {day(addDaysYmd(order.orderDate, Math.round(item.leadDays)))}.{order.notes ? ` ${order.notes}` : ""}</p>
        </div>
        {mode == null && (
          <div className="flex items-center gap-4">
            <button type="button" className={linkBtn} onClick={() => setMode("remove")}>Remove</button>
            <button type="button" className={plainBtn} onClick={() => setMode("receive")}>It arrived</button>
          </div>
        )}
        {mode === "remove" && (
          <div className="flex items-center gap-4 text-sm">
            <span className="text-neutral-700">Remove this order?</span>
            <button type="button" className={linkBtn} onClick={() => setMode(null)}>Keep it</button>
            <ActionButton className={plainBtn} run={async () => { const e = await send(`/purchase-orders/${order.id}`, "DELETE"); setProblem(e); return e; }}>Remove</ActionButton>
          </div>
        )}
      </div>
      {problem && <p role="alert" className="text-sm text-red-600 mt-2">{problem}</p>}
      {mode === "receive" && (
        <SendForm label="Add to stock" onDone={() => setMode(null)} onCancel={() => setMode(null)}
          run={() => send(`/purchase-orders/${order.id}`, "PATCH", { arrival_date: date, orem: Number(qty.orem) || 0, slc: Number(qty.slc) || 0 })}>
          {PLACES.map((p) => (
            <Field key={p.key} label={`Went to ${p.name}`}><input className={inputCls} type="number" inputMode="numeric" min="0" step="1" placeholder="0" value={qty[p.key]} onChange={(e) => setQty((q) => ({ ...q, [p.key]: e.target.value }))} /></Field>
          ))}
          <Field label="Arrived on"><input className={inputCls} type="date" required min={order.orderDate} max={todayInDenverYmd()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </SendForm>
      )}
    </li>
  );
}

// ── Everything ────────────────────────────────────────────────────────────────

function PlaceStock({ item, place }: { item: StockItem; place: Loc }) {
  const p = item.places[place];
  if (p.onHand == null) return <span className={needsCount(p) ? "text-amber-700" : "text-neutral-400"}>{needsCount(p) ? "count it" : "–"}</span>;
  if (p.onHand < 0) return <span className="text-amber-700">count it</span>;
  const left = daysLeft(p.onHand, p.rate);
  return <span className={left != null && left < LOW_DAYS ? "text-red-600 font-semibold" : ""}>{n0(p.onHand)}</span>;
}

function ItemRow({ item, send }: { item: StockItem; send: Send }) {
  const [open, setOpen] = useState(false);
  const left = item.status === "count" ? null : daysLeft(item.onHand, item.rate);
  const counted = PLACES.flatMap((p) => item.places[p.key].countedAt ?? []).sort()[0]; // the older of the two
  return (
    <>
      <tr className="border-t border-black/5 text-right tabular-nums text-neutral-700">
        <td className="text-left py-2.5 pr-3">
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`inline-flex items-center gap-1.5 text-left text-neutral-900 hover:underline ${open ? "font-semibold" : ""}`}>
            {item.name}<ChevronDown className={`w-3.5 h-3.5 shrink-0 text-neutral-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
          </button>
          <span className="block sm:hidden text-xs text-neutral-500 mt-0.5">
            {PLACES.map((p, i) => <span key={p.key}>{i > 0 && " · "}{p.short} <PlaceStock item={item} place={p.key} /></span>)}
          </span>
        </td>
        {PLACES.map((p) => <td key={p.key} className="px-3 hidden sm:table-cell"><PlaceStock item={item} place={p.key} /></td>)}
        <td className="px-3 font-semibold text-neutral-900">{item.onHand == null ? "–" : n0(item.onHand)}</td>
        <td className="px-3 hidden md:table-cell">{item.rate > 0 ? n0(item.rate * 30) : "–"}</td>
        <td className="px-3 hidden sm:table-cell whitespace-nowrap">{left == null ? "–" : howLong(left)}</td>
        <td className={`px-3 hidden lg:table-cell whitespace-nowrap ${counted && ageDays(counted) > STALE_COUNT_DAYS ? "text-amber-700" : ""}`}>{counted ? stampDay(counted) : "never"}</td>
        <td className="pl-3"><span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${STATUS[item.status].cls}`}>{STATUS[item.status].label}</span></td>
      </tr>
      {open && <tr><td colSpan={8} className="pb-5"><ItemDetail item={item} send={send} /></td></tr>}
    </>
  );
}

function ItemDetail({ item, send }: { item: StockItem; send: Send }) {
  const [mode, setMode] = useState<"order" | "move" | "edit" | "stop" | null>(null);
  const close = () => setMode(null);
  return (
    <div className="rounded-lg bg-neutral-50 p-4 text-left">
      <div className="grid gap-6 md:grid-cols-2">
        <div className="text-sm text-neutral-700 space-y-1.5">
          {PLACES.map((p) => {
            const s = item.places[p.key];
            return (
              <p key={p.key}>
                <span className="font-semibold text-neutral-900">{p.name}:</span>{" "}
                {s.onHand == null ? "never counted." : <>{n0(s.onHand)} left{s.countedAt ? `, counted ${stampDay(s.countedAt)}` : ", not counted yet"}, {n0(s.soldSinceCount)} sold since.</>}
                {s.onHand != null && s.onHand < 0 && " More has sold than was counted, so a delivery or a count is missing."}
              </p>
            );
          })}
          <p>Delivery takes {item.leadIsAssumed ? "about 60 days (a guess until an order arrives)" : `${n0(item.leadDays)} days on average`}. Keeping {n0(item.safety)} spare.</p>
          {!item.everSold && <p className="text-amber-700">Square has not sold anything called exactly &ldquo;{item.name}&rdquo; lately. If it is still for sale, make the names match.</p>}
          {item.sku && <p>SKU {item.sku}</p>}
        </div>
        <div>
          <p className="text-sm font-semibold text-neutral-900 mb-1">History</p>
          {item.history.length === 0 ? <p className="text-sm text-neutral-500">No counts or deliveries yet.</p> : (
            <ul className="text-sm text-neutral-700 space-y-1">
              {item.history.map((h, i) => (
                <li key={i} className="flex justify-between gap-4">
                  <span>{h.kind === "count" ? `Counted ${n0(h.quantity)} in ${placeName(h.location)}` : h.kind === "delivery" ? `${n0(h.quantity)} delivered to ${placeName(h.location)}` : `${n0(Math.abs(h.quantity))} moved ${h.quantity < 0 ? "out of" : "to"} ${placeName(h.location)}`}</span>
                  <span className="text-neutral-500 whitespace-nowrap">{stampDay(h.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {mode == null && (
        <div className="flex flex-wrap gap-x-5 gap-y-2 mt-4">
          <button type="button" className={linkBtn} onClick={() => setMode("order")}>Log an order</button>
          <button type="button" className={linkBtn} onClick={() => setMode("move")}>Move between locations</button>
          <button type="button" className={linkBtn} onClick={() => setMode("edit")}>Edit</button>
          <button type="button" className={linkBtn} onClick={() => setMode("stop")}>Stop tracking</button>
        </div>
      )}
      {mode === "order" && <OrderForm item={item} send={send} onDone={close} />}
      {mode === "move" && <MoveForm item={item} send={send} onDone={close} />}
      {mode === "edit" && <ItemForm item={item} send={send} onDone={close} />}
      {mode === "stop" && (
        <div className="flex flex-wrap items-center gap-4 mt-4 text-sm">
          <span className="text-neutral-700">Take {item.name} off this page and the count sheets? Its history is kept.</span>
          <button type="button" className={linkBtn} onClick={close}>Keep it</button>
          <ActionButton className={plainBtn} run={() => send(`/${item.id}`, "PATCH", { active: false })}>Stop tracking</ActionButton>
        </div>
      )}
      {mode != null && mode !== "stop" && <button type="button" className={`${linkBtn} mt-3`} onClick={close}>Cancel</button>}
    </div>
  );
}

function MoveForm({ item, send, onDone }: { item: StockItem; send: Send; onDone: () => void }) {
  const [from, setFrom] = useState<Loc>("orem");
  const [qty, setQty] = useState("");
  const to: Loc = from === "orem" ? "slc" : "orem";
  return (
    <SendForm label="Move" onDone={onDone} run={() => send("/moves", "POST", { item_id: item.id, from, to, quantity: Number(qty) })}>
      <Field label="Direction">
        <select className={inputCls} value={from} onChange={(e) => setFrom(e.target.value as Loc)}>
          <option value="orem">Orem to Salt Lake City</option>
          <option value="slc">Salt Lake City to Orem</option>
        </select>
      </Field>
      <Field label="How many"><input className={inputCls} type="number" inputMode="numeric" min="1" step="1" max={Math.max(0, item.places[from].onHand ?? 0)} required value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
    </SendForm>
  );
}

function ItemForm({ item, send, onDone }: { item?: StockItem; send: Send; onDone: () => void }) {
  const [name, setName] = useState(item?.name ?? "");
  const [sku, setSku] = useState(item?.sku ?? "");
  const [safety, setSafety] = useState(String(item?.safety ?? 7));
  return (
    <SendForm label={item ? "Save" : "Add item"} onDone={onDone} run={() => send(item ? `/${item.id}` : "", item ? "PATCH" : "POST", { name, sku: sku || null, safety_buffer_units: Number(safety) })}>
      <Field label="Name, exactly as in Square"><input className={inputCls} required value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="SKU (optional)"><input className={inputCls} value={sku} onChange={(e) => setSku(e.target.value)} /></Field>
      <Field label="Spares to always keep"><input className={inputCls} type="number" inputMode="numeric" min="0" step="1" required value={safety} onChange={(e) => setSafety(e.target.value)} /></Field>
    </SendForm>
  );
}

// ── Form pieces ───────────────────────────────────────────────────────────────

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-xs text-neutral-600 w-full sm:w-48"><span className="block mb-1">{label}</span>{children}</label>;
}

function SendForm({ label, run, onDone, onCancel, children }: { label: string; run: () => Promise<string | null>; onDone: () => void; onCancel?: () => void; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="mt-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const err = await run();
        setBusy(false);
        setProblem(err);
        if (!err) onDone();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        {children}
        <button type="submit" disabled={busy} className={primaryBtn}>{busy ? "Saving…" : label}</button>
        {onCancel && <button type="button" className={`${linkBtn} py-2`} onClick={onCancel}>Cancel</button>}
      </div>
      {problem && <p role="alert" className="text-sm text-red-600 mt-2">{problem}</p>}
    </form>
  );
}

function ActionButton({ run, className, children }: { run: () => Promise<string | null>; className: string; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <>
      <button type="button" disabled={busy} className={className} onClick={async () => { setBusy(true); setProblem(await run()); setBusy(false); }}>{children}</button>
      {problem && <span role="alert" className="text-sm text-red-600">{problem}</span>}
    </>
  );
}
