"use client";

// Supplies: things the studio uses up, marked Good, Low or Out per location.
// SuppliesList is the whole list to mark (Repairs & supplies); SuppliesToBuy
// is only what is low or out (Inventory). Data: /api/admin/supplies.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/admin/reporting/ui";
import { useAdminSession, type LocationKey } from "@/lib/adminSession";
import type { Supply, SupplyLevel } from "@/lib/supplies";

const PLACE: Record<LocationKey, string> = { orem: "Orem", slc: "Salt Lake City" };
const LEVELS: { key: SupplyLevel; label: string; on: string }[] = [
  { key: "good", label: "Good", on: "bg-green-100 text-green-700" },
  { key: "low", label: "Low", on: "bg-amber-100 text-amber-700" },
  { key: "out", label: "Out", on: "bg-red-100 text-red-700" },
];
const linkBtn = "text-sm text-neutral-500 underline underline-offset-2 hover:text-neutral-900 disabled:opacity-50";

function useSupplies() {
  const { token } = useAdminSession();
  const [supplies, setSupplies] = useState<Supply[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/supplies", { headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error ?? "Could not load the supplies list");
      setSupplies(body.supplies);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the supplies list");
    }
  }, [token]);
  useEffect(() => { load(); }, [load]);

  const send = useCallback(async (path: string, method: string, body?: unknown): Promise<boolean> => {
    setError(null);
    let problem: string | null = null;
    try {
      const res = await fetch(`/api/admin/supplies${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) problem = (await res.json().catch(() => null))?.error ?? "That did not save. Try again.";
    } catch {
      problem = "That did not save. Check the connection and try again.";
    }
    await load();
    if (problem) setError(problem);
    return !problem;
  }, [token, load]);

  // Shown right away; the reload after saving puts it back if it failed.
  const mark = useCallback((id: string, location: LocationKey, level: SupplyLevel) => {
    setSupplies((prev) => prev?.map((s) => (s.id === id ? { ...s, places: { ...s.places, [location]: { level, since: null } } } : s)) ?? prev);
    return send(`/${id}`, "PATCH", { location, level });
  }, [send]);

  return { supplies, error, send, mark };
}

export function SuppliesList({ locations }: { locations: LocationKey[] }) {
  const { role } = useAdminSession();
  const { supplies, error, send, mark } = useSupplies();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");

  return (
    <Card
      className="mb-8"
      title="Supplies"
      action={role === "admin" && <button type="button" className={linkBtn} aria-expanded={editing} onClick={() => setEditing((v) => !v)}>{editing ? "Done" : "Edit list"}</button>}
      note="Mark anything running low. It goes in the next morning's order email, and back to Good once it is restocked."
    >
      {error && <p role="alert" className="text-sm text-red-600 mb-2">{error}</p>}
      {!supplies && !error && <p className="text-sm text-neutral-500">Loading…</p>}
      {supplies?.length === 0 && <p className="text-sm text-neutral-500">Nothing on the list yet.</p>}
      <ul>
        {supplies?.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-black/5 first:border-t-0 py-2.5">
            <span className="text-sm text-neutral-900">{s.name}</span>
            {editing ? (
              <button type="button" className={linkBtn} aria-label={`Remove ${s.name}`} onClick={() => send(`/${s.id}`, "DELETE")}>Remove</button>
            ) : (
              <span className="flex flex-wrap gap-x-5 gap-y-2">
                {locations.map((loc) => (
                  <span key={loc} className="flex items-center gap-2" role="group" aria-label={`${s.name}, ${PLACE[loc]}`}>
                    {locations.length > 1 && <span className="text-xs text-neutral-500 w-8">{loc === "slc" ? "SLC" : "Orem"}</span>}
                    <span className="inline-flex rounded-lg border border-black/15 overflow-hidden">
                      {LEVELS.map((l) => {
                        const on = s.places[loc].level === l.key;
                        return (
                          <button key={l.key} type="button" aria-pressed={on} onClick={() => { if (!on) mark(s.id, loc, l.key); }}
                            className={`px-3 py-2 text-xs border-l border-black/10 first:border-l-0 ${on ? `font-semibold ${l.on}` : "text-neutral-500 hover:bg-neutral-50"}`}>
                            {l.label}
                          </button>
                        );
                      })}
                    </span>
                  </span>
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
      {editing && (
        <form className="flex gap-2 mt-3" onSubmit={async (e) => { e.preventDefault(); if (name.trim() && await send("", "POST", { name: name.trim() })) setName(""); }}>
          <input aria-label="New supply" placeholder="Add a supply" className="flex-1 min-w-0 rounded-lg border border-black/20 bg-white px-3 py-2 text-sm outline-none focus:border-black/40" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="rounded-lg bg-[#884A20] px-4 py-2 text-sm font-semibold text-white hover:opacity-90">Add</button>
        </form>
      )}
    </Card>
  );
}

export function SuppliesToBuy() {
  const { supplies, error, mark } = useSupplies();
  const low = (supplies ?? []).flatMap((s) => (["orem", "slc"] as const).flatMap((loc) => (s.places[loc].level === "good" ? [] : [{ s, loc, level: s.places[loc].level }])))
    .sort((a, b) => (a.level === b.level ? a.s.name.localeCompare(b.s.name) : a.level === "out" ? -1 : 1));
  return (
    <Card className="mb-6" title="Supplies to buy" action={<Link href="/admin/requests" className={linkBtn}>Full list</Link>}>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!supplies && !error && <p className="text-sm text-neutral-500">Loading…</p>}
      {supplies && low.length === 0 && <p className="text-sm text-neutral-600">No supplies are marked low.</p>}
      <ul>
        {low.map(({ s, loc, level }) => (
          <li key={`${s.id}-${loc}`} className="flex items-center justify-between gap-4 border-t border-black/5 first:border-t-0 py-2.5 text-sm">
            <span className="text-neutral-900">{s.name} <span className={level === "out" ? "text-red-600" : "text-amber-700"}>{level === "out" ? "out" : "low"} at {PLACE[loc]}</span></span>
            <button type="button" className={linkBtn} onClick={() => mark(s.id, loc, "good")}>Restocked</button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
