"use client";

// The count sheet: one location, every item, one save. Used by staff on a
// phone at the shelf (a location's login only ever counts its own) and by the
// admin, who picks the location. Items left blank keep their old count. What
// has been typed is kept on the device until it is saved.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAdminSession, type LocationKey } from "@/lib/adminSession";
import { Chip } from "@/components/admin/reporting/ui";

type SheetItem = { id: string; name: string; countedAt: string | null };
const PLACE: Record<LocationKey, string> = { orem: "Orem", slc: "Salt Lake City" };
const draftKey = (loc: LocationKey) => `inventory-count-draft-${loc}`;
const stampDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Denver" });

export default function CountStockPage() {
  const { role, location: own } = useAdminSession();
  const [picked, setPicked] = useState<LocationKey>("orem");
  const location = own ?? picked;
  return (
    <section className="container-px py-8 max-w-xl mx-auto">
      {role === "admin" && <Link href="/admin/inventory" className="text-sm text-neutral-500 underline underline-offset-2 hover:text-neutral-900">Back to inventory</Link>}
      <h1 className="h2 font-bold mt-2">Count stock</h1>
      <p className="text-sm text-neutral-600 mt-2 mb-5">
        Count everything in {PLACE[location]}, on the shelves and in the back. Leave an item blank if you did not count it. Enter 0 if there are none.
      </p>
      {!own && (
        <div className="flex gap-2 mb-5" role="group" aria-label="Location">
          {(["orem", "slc"] as const).map((l) => <Chip key={l} active={l === picked} onClick={() => setPicked(l)}>{PLACE[l]}</Chip>)}
        </div>
      )}
      <Sheet key={location} location={location} />
    </section>
  );
}

function Sheet({ location }: { location: LocationKey }) {
  const { token } = useAdminSession();
  const [items, setItems] = useState<SheetItem[] | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/inventory/counts?location=${location}`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? "Could not load the count sheet");
      setItems(body.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the count sheet");
    }
  }, [location, token]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    try { setCounts(JSON.parse(localStorage.getItem(draftKey(location)) ?? "{}")); } catch {}
  }, [location]);

  function setCount(id: string, value: string) {
    const next = { ...counts, [id]: value.replace(/\D/g, "").slice(0, 5) };
    setCounts(next);
    setSaved(null);
    localStorage.setItem(draftKey(location), JSON.stringify(next));
  }

  const filled = (items ?? []).filter((i) => (counts[i.id] ?? "") !== "");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/inventory/counts", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ location, counts: filled.map((i) => ({ itemId: i.id, quantity: Number(counts[i.id]) })) }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? "Could not save the counts");
      localStorage.removeItem(draftKey(location));
      setCounts({});
      setSaved(body.saved);
      load();
    } catch (err) {
      setError(err instanceof TypeError ? "No connection. Your counts are kept on this device; try again in a moment." : (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!items) return error ? <p role="alert" className="text-sm text-red-600">{error}</p> : <p className="text-sm text-neutral-500">Loading…</p>;
  return (
    <form onSubmit={save}>
      <ul className="rounded-xl border border-black/10 bg-white px-4">
        {items.map((i) => (
          <li key={i.id} className="border-t border-black/5 first:border-t-0">
            <label className="flex items-center justify-between gap-4 py-3">
              <span>
                <span className="block text-neutral-900">{i.name}</span>
                <span className="block text-xs text-neutral-500">{i.countedAt ? `Last counted ${stampDay(i.countedAt)}` : "Not counted yet"}</span>
              </span>
              <input
                className="w-24 rounded-lg border border-black/20 bg-white px-3 py-2.5 text-base text-right tabular-nums outline-none focus:border-black/60"
                inputMode="numeric" pattern="[0-9]*" autoComplete="off" enterKeyHint="next"
                value={counts[i.id] ?? ""} onChange={(e) => setCount(i.id, e.target.value)}
                onKeyDown={(e) => {
                  // Enter steps down the list instead of saving a half-done sheet.
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  const all = [...(e.currentTarget.form?.querySelectorAll("input") ?? [])];
                  all[all.indexOf(e.currentTarget) + 1]?.focus();
                }}
              />
            </label>
          </li>
        ))}
      </ul>
      <div className="sticky bottom-0 -mx-1 px-1 py-4 bg-[var(--admin-page,var(--brand-cream))]">
        {error && <p role="alert" className="text-sm text-red-600 mb-2">{error}</p>}
        <p role="status" className={saved != null ? "text-sm text-green-700 mb-2" : "sr-only"}>{saved != null ? `Saved ${saved} count${saved === 1 ? "" : "s"} for ${PLACE[location]}.` : ""}</p>
        <button type="submit" disabled={busy || filled.length === 0} className="w-full rounded-lg bg-[#884A20] px-4 py-3 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
          {busy ? "Saving…" : filled.length === 0 ? "Enter a count to save" : `Save ${filled.length} count${filled.length === 1 ? "" : "s"} for ${PLACE[location]}`}
        </button>
      </div>
    </form>
  );
}
