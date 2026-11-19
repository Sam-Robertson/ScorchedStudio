"use client";

// Employee discount codes and the bonuses they earn. The full admin sets up
// managers and bonus rates and marks bonuses paid; a location's manager login
// creates codes for its own staff and can see their bonuses.

import { useCallback, useEffect, useMemo, useState } from "react";
import { vulfMono } from "@/app/fonts";
import { useAdminSession } from "@/lib/adminSession";
import { formatDenverDate, todayInDenverYmd } from "@/lib/timezone";

type LocationKey = "orem" | "slc";
type Staff = { id: string; name: string; location: LocationKey | null };
type Code = {
  id: string;
  staff_id: string;
  staff_name: string;
  location: LocationKey;
  code: string;
  discount_type: "percent" | "amount";
  discount_value: number;
  bonus_pct: number;
  active: boolean;
  created_at: string;
  uses: number;
  unpaid_cents: number;
};
type Loc = {
  key: LocationKey;
  name: string;
  manager_staff_id: string | null;
  manager_name: string | null;
  has_manager_password: boolean;
  bonus_pct: number;
};
type Overview = {
  role: "admin" | "location";
  location: LocationKey | null;
  limits: { percent: number; amountCents: number };
  staff: Staff[];
  codes: Code[];
  locations: Loc[];
};
type Use = {
  id: string;
  staff_id: string;
  location: LocationKey;
  kind: "course" | "membership";
  customer_email: string | null;
  amount_paid_cents: number;
  discount_cents: number;
  bonus_cents: number;
  status: "unpaid" | "paid" | "void";
  paid_at: string | null;
  created_at: string;
  staff: { name: string } | null;
  code: { code: string } | null;
};

const inputCls =
  "rounded-lg border border-black/20 bg-white px-3 py-2 text-sm outline-none focus:border-black/40 w-full";
const btnCls =
  "rounded-lg bg-brand text-white px-4 py-2 text-sm font-semibold disabled:opacity-50 whitespace-nowrap";
const ghostBtnCls =
  "rounded-lg border border-black/15 px-3 py-1.5 text-xs text-neutral-700 hover:bg-black/5 disabled:opacity-50 whitespace-nowrap";
const LOCATION_NAME: Record<LocationKey, string> = { orem: "Orem", slc: "Salt Lake City" };

function fmtCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function describe(c: Pick<Code, "discount_type" | "discount_value">): string {
  return c.discount_type === "percent" ? `${c.discount_value}% off` : `${fmtCents(c.discount_value)} off`;
}

function daysAgoYmd(days: number): string {
  const d = new Date(`${todayInDenverYmd()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export default function StaffCodesPage() {
  const { token, role, manager } = useAdminSession();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isAdmin = role === "admin";

  const authHeaders = useMemo(
    () => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" }),
    [token]
  );

  const load = useCallback(() => {
    fetch("/api/admin/staff-codes", { headers: authHeaders })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error ?? r.statusText);
        setOverview(data);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [authHeaders]);

  useEffect(() => {
    if (isAdmin || manager) load();
  }, [isAdmin, manager, load]);

  if (!isAdmin && !manager) {
    return (
      <section className="container-px py-12 sm:py-16 max-w-3xl mx-auto">
        <h1 className="h2 font-bold mb-4">Staff codes</h1>
        <p className="text-sm text-neutral-500">Log in with your location&apos;s manager password to manage staff codes.</p>
      </section>
    );
  }

  return (
    <section className="container-px py-12 sm:py-16 max-w-4xl mx-auto space-y-12">
      <div>
        <h1 className="h2 font-bold">Staff codes</h1>
        <p className="text-sm text-neutral-500 mt-2">
          Discount codes for courses and memberships, one set per employee. Each paid checkout that uses a code earns
          that employee a bonus. Square can&apos;t take bonuses automatically, so each pay period, enter the totals
          below in the Additional column on Square&apos;s Run Payroll screen.
        </p>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {!overview && !error && <p className={`${vulfMono.className} text-xs text-neutral-400`}>Loading…</p>}

      {overview && (
        <>
          {isAdmin && <SetupSection overview={overview} headers={authHeaders} onChange={load} />}
          <CodesSection overview={overview} headers={authHeaders} onChange={load} />
          <BonusesSection isAdmin={isAdmin} headers={authHeaders} onChange={load} />
        </>
      )}
    </section>
  );
}

// ── Setup (admin only) ───────────────────────────────────────────────────────

function SetupSection({
  overview,
  headers,
  onChange,
}: {
  overview: Overview;
  headers: Record<string, string>;
  onChange: () => void;
}) {
  const [message, setMessage] = useState<string | null>(null);

  async function patch(body: object, ok: string) {
    setMessage(null);
    const res = await fetch("/api/admin/staff-codes/setup", { method: "PATCH", headers, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setMessage(res.ok ? ok : data.error ?? "Something went wrong.");
    if (res.ok) onChange();
    return res.ok;
  }

  const unassigned = overview.staff.filter((s) => !s.location).length;

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">Managers and bonus rates</h2>
      {message && <p className="text-sm text-neutral-600">{message}</p>}

      <div className="grid gap-4 md:grid-cols-2">
        {overview.locations.map((loc) => (
          <LocationSetupCard key={loc.key} loc={loc} staff={overview.staff} onPatch={patch} />
        ))}
      </div>

      <details className="rounded-xl border border-black/10 bg-white" open={unassigned > 0}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
          Employee locations
          {unassigned > 0 && <span className="ml-2 text-amber-700">{unassigned} unassigned</span>}
        </summary>
        <div className="divide-y divide-black/5 border-t border-black/10">
          {overview.staff.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 px-4 py-2">
              <span className="text-sm text-neutral-800 truncate">{s.name}</span>
              <select
                className={`${inputCls} max-w-[11rem]`}
                value={s.location ?? ""}
                onChange={(e) =>
                  patch(
                    { type: "staff", staffId: s.id, location: e.target.value || null },
                    `${s.name} updated.`
                  )
                }
              >
                <option value="">Unassigned</option>
                <option value="orem">Orem</option>
                <option value="slc">Salt Lake City</option>
              </select>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

function LocationSetupCard({
  loc,
  staff,
  onPatch,
}: {
  loc: Loc;
  staff: Staff[];
  onPatch: (body: object, ok: string) => Promise<boolean>;
}) {
  const [managerId, setManagerId] = useState(loc.manager_staff_id ?? "");
  const [password, setPassword] = useState("");
  const [bonus, setBonus] = useState(String(loc.bonus_pct));
  const [saving, setSaving] = useState(false);
  const here = staff.filter((s) => s.location === loc.key);

  useEffect(() => setManagerId(loc.manager_staff_id ?? ""), [loc.manager_staff_id]);
  useEffect(() => setBonus(String(loc.bonus_pct)), [loc.bonus_pct]);

  async function save() {
    setSaving(true);
    const body: Record<string, unknown> = { type: "location", key: loc.key };
    if (managerId !== (loc.manager_staff_id ?? "")) body.managerStaffId = managerId || null;
    if (password) body.managerPassword = password;
    const pct = Number(bonus);
    if (bonus.trim() !== "" && !Number.isNaN(pct) && pct !== loc.bonus_pct) body.bonusPct = pct;
    const ok = await onPatch(body, `${loc.name} saved.`);
    if (ok) setPassword("");
    setSaving(false);
  }

  const needsPassword = !!managerId && !loc.has_manager_password && !password;

  return (
    <div className="rounded-xl border border-black/10 bg-white p-4 space-y-3">
      <p className="font-semibold">{loc.name}</p>
      <div>
        <label className="block text-xs font-medium text-neutral-600 mb-1">Manager</label>
        <select className={inputCls} value={managerId} onChange={(e) => setManagerId(e.target.value)}>
          <option value="">No manager</option>
          {here.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        {here.length === 0 && (
          <p className="text-xs text-neutral-400 mt-1">No employees assigned here yet. Assign them below.</p>
        )}
      </div>
      {managerId && (
        <div>
          <label className="block text-xs font-medium text-neutral-600 mb-1">
            Manager password {loc.has_manager_password && <span className="text-neutral-400">(set; type to replace)</span>}
          </label>
          <input
            type="password"
            className={inputCls}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 8 characters"
            autoComplete="new-password"
          />
          <p className="text-xs text-neutral-400 mt-1">
            Separate from the counter password, which stays as it is for everyone else.
          </p>
        </div>
      )}
      <div>
        <label className="block text-xs font-medium text-neutral-600 mb-1">Bonus, % of what the customer pays</label>
        <input
          type="number"
          min={0}
          max={100}
          step={0.5}
          className={inputCls}
          value={bonus}
          onChange={(e) => setBonus(e.target.value)}
        />
        <p className="text-xs text-neutral-400 mt-1">Applies to new codes made at this location. Existing codes keep their rate.</p>
      </div>
      <button className={btnCls} onClick={save} disabled={saving || needsPassword}>
        {saving ? "Saving…" : "Save"}
      </button>
      {needsPassword && <p className="text-xs text-amber-700">Set a password so the manager can log in.</p>}
    </div>
  );
}

// ── Codes ────────────────────────────────────────────────────────────────────

function CodesSection({
  overview,
  headers,
  onChange,
}: {
  overview: Overview;
  headers: Record<string, string>;
  onChange: () => void;
}) {
  const isAdmin = overview.role === "admin";
  const eligible = overview.staff.filter((s) => s.location);
  const [staffId, setStaffId] = useState("");
  const [code, setCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);
  const [discountType, setDiscountType] = useState<"percent" | "amount">("percent");
  const [discountValue, setDiscountValue] = useState("10");
  const [bonusPct, setBonusPct] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);

  const selected = eligible.find((s) => s.id === staffId);
  const locationRate = overview.locations.find((l) => l.key === selected?.location)?.bonus_pct ?? 0;

  // Suggest FIRSTNAME + value (e.g. MAYA10) until the code is edited by hand.
  useEffect(() => {
    if (codeTouched || !selected) return;
    const first = selected.name.split(/\s+/)[0].toUpperCase().replace(/[^A-Z0-9]/g, "");
    setCode(`${first}${discountValue.replace(/\D/g, "")}`);
  }, [selected, discountValue, codeTouched]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const raw = Number(discountValue);
    if (!staffId || !code.trim() || !raw || raw <= 0) {
      setMessage("Pick an employee, a code and a discount.");
      return;
    }
    setSaving(true);
    const body: Record<string, unknown> = {
      staffId,
      code: code.trim(),
      discountType,
      discountValue: discountType === "percent" ? Math.round(raw) : Math.round(raw * 100),
    };
    if (isAdmin && bonusPct.trim() !== "") body.bonusPct = Number(bonusPct);
    const res = await fetch("/api/admin/staff-codes", { method: "POST", headers, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setMessage(data.error ?? "Couldn't create the code.");
      return;
    }
    setMessage(`${data.code} is live.`);
    setCode("");
    setCodeTouched(false);
    setStaffId("");
    setBonusPct("");
    onChange();
  }

  async function toggle(c: Code) {
    const res = await fetch(`/api/admin/staff-codes/${c.id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ active: !c.active }),
    });
    if (res.ok) onChange();
    else setMessage((await res.json().catch(() => ({}))).error ?? "Couldn't update the code.");
  }

  const codes = overview.codes.filter((c) => showInactive || c.active);
  const inactiveCount = overview.codes.filter((c) => !c.active).length;

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">Codes</h2>

      <form onSubmit={create} className="rounded-xl border border-black/10 bg-white p-4 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-neutral-600 mb-1">Employee</label>
            <select className={inputCls} value={staffId} onChange={(e) => setStaffId(e.target.value)}>
              <option value="">Choose…</option>
              {eligible.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}{isAdmin ? ` (${LOCATION_NAME[s.location!]})` : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-600 mb-1">Code</label>
            <input
              className={`${inputCls} uppercase`}
              value={code}
              onChange={(e) => { setCode(e.target.value.toUpperCase()); setCodeTouched(true); }}
              placeholder="MAYA10"
              spellCheck={false}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-600 mb-1">Discount</label>
            <div className="flex gap-2">
              <select
                className={`${inputCls} max-w-[7rem]`}
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as "percent" | "amount")}
              >
                <option value="percent">% off</option>
                <option value="amount">$ off</option>
              </select>
              <input
                type="number"
                min={1}
                max={discountType === "percent" ? overview.limits.percent : overview.limits.amountCents / 100}
                step={discountType === "percent" ? 1 : 0.01}
                className={inputCls}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
              />
            </div>
            <p className="text-xs text-neutral-400 mt-1">
              Memberships: first payment only. Up to {overview.limits.percent}% or ${overview.limits.amountCents / 100}.
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-600 mb-1">Employee bonus</label>
            {isAdmin ? (
              <input
                type="number"
                min={0}
                max={100}
                step={0.5}
                className={inputCls}
                value={bonusPct}
                onChange={(e) => setBonusPct(e.target.value)}
                placeholder={`${locationRate}% (location rate)`}
              />
            ) : (
              <p className="text-sm text-neutral-700 py-2">{locationRate}% of what the customer pays</p>
            )}
          </div>
        </div>
        {message && <p className="text-sm text-neutral-600">{message}</p>}
        <button type="submit" className={btnCls} disabled={saving}>
          {saving ? "Creating…" : "Create code"}
        </button>
      </form>

      {codes.length === 0 ? (
        <p className="text-sm text-neutral-400 italic">No codes yet.</p>
      ) : (
        <div className="space-y-2">
          {codes.map((c) => (
            <div
              key={c.id}
              className={`rounded-xl border border-black/10 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${c.active ? "" : "opacity-60"}`}
            >
              <div className="min-w-0">
                <p className={`${vulfMono.className} text-sm font-semibold text-neutral-900`}>{c.code}</p>
                <p className="text-xs text-neutral-500">
                  {c.staff_name}
                  {overview.role === "admin" ? ` · ${LOCATION_NAME[c.location]}` : ""} · {describe(c)} · {c.bonus_pct}% bonus
                </p>
              </div>
              <div className="flex items-center gap-4">
                <div className="text-right">
                  <p className="text-sm text-neutral-800">{c.uses} {c.uses === 1 ? "use" : "uses"}</p>
                  {c.unpaid_cents > 0 && <p className="text-xs text-neutral-500">{fmtCents(c.unpaid_cents)} unpaid</p>}
                </div>
                <button className={ghostBtnCls} onClick={() => toggle(c)}>
                  {c.active ? "Turn off" : "Turn on"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {inactiveCount > 0 && (
        <button className="text-xs text-neutral-500 underline" onClick={() => setShowInactive((v) => !v)}>
          {showInactive ? "Hide turned-off codes" : `Show ${inactiveCount} turned-off ${inactiveCount === 1 ? "code" : "codes"}`}
        </button>
      )}
    </div>
  );
}

// ── Bonuses ──────────────────────────────────────────────────────────────────

function BonusesSection({
  isAdmin,
  headers,
  onChange,
}: {
  isAdmin: boolean;
  headers: Record<string, string>;
  onChange: () => void;
}) {
  const [from, setFrom] = useState(daysAgoYmd(13));
  const [to, setTo] = useState(todayInDenverYmd());
  const [status, setStatus] = useState<"unpaid" | "paid" | "void" | "">("unpaid");
  const [uses, setUses] = useState<Use[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    const qs = new URLSearchParams({ from, to, ...(status ? { status } : {}) });
    fetch(`/api/admin/staff-codes/uses?${qs}`, { headers })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error ?? r.statusText);
        setUses(data);
      })
      .catch((e) => setMessage(e instanceof Error ? e.message : String(e)));
  }, [from, to, status, headers]);

  useEffect(() => { load(); }, [load]);

  const groups = useMemo(() => {
    const byStaff = new Map<string, { name: string; rows: Use[]; bonus: number }>();
    for (const u of uses ?? []) {
      const g = byStaff.get(u.staff_id) ?? { name: u.staff?.name ?? "Unknown", rows: [], bonus: 0 };
      g.rows.push(u);
      if (u.status !== "void") g.bonus += u.bonus_cents;
      byStaff.set(u.staff_id, g);
    }
    return [...byStaff.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  }, [uses]);

  async function setRows(ids: string[], next: Use["status"]) {
    setBusy(true);
    setMessage(null);
    const res = await fetch("/api/admin/staff-codes/uses", {
      method: "PATCH",
      headers,
      body: JSON.stringify({ ids, status: next }),
    });
    setBusy(false);
    if (!res.ok) {
      setMessage((await res.json().catch(() => ({}))).error ?? "Couldn't update.");
      return;
    }
    load();
    onChange();
  }

  function downloadCsv() {
    const rows = [["Employee", "Total bonus", "Uses"]];
    for (const [, g] of groups) rows.push([g.name, (g.bonus / 100).toFixed(2), String(g.rows.length)]);
    rows.push([]);
    rows.push(["Date", "Employee", "Code", "Kind", "Customer", "Paid", "Discount", "Bonus", "Status"]);
    for (const u of uses ?? []) {
      rows.push([
        formatDenverDate(u.created_at),
        u.staff?.name ?? "",
        u.code?.code ?? "",
        u.kind,
        u.customer_email ?? "",
        (u.amount_paid_cents / 100).toFixed(2),
        (u.discount_cents / 100).toFixed(2),
        (u.bonus_cents / 100).toFixed(2),
        u.status,
      ]);
    }
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `staff-code-bonuses-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold">Bonuses</h2>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs font-medium text-neutral-600 mb-1">From</label>
          <input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-medium text-neutral-600 mb-1">To</label>
          <input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-medium text-neutral-600 mb-1">Status</label>
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="unpaid">Unpaid</option>
            <option value="paid">Paid</option>
            <option value="void">Void</option>
            <option value="">All</option>
          </select>
        </div>
        {uses && uses.length > 0 && (
          <button className={ghostBtnCls} onClick={downloadCsv}>Download CSV</button>
        )}
      </div>

      {message && <p className="text-sm text-red-600">{message}</p>}
      {!uses && <p className={`${vulfMono.className} text-xs text-neutral-400`}>Loading…</p>}
      {uses && uses.length === 0 && <p className="text-sm text-neutral-400 italic">Nothing in this range.</p>}

      <div className="space-y-3">
        {groups.map(([staffId, g]) => {
          const unpaidIds = g.rows.filter((u) => u.status === "unpaid").map((u) => u.id);
          return (
            <details key={staffId} className="rounded-xl border border-black/10 bg-white">
              <summary className="cursor-pointer px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm font-medium text-neutral-900">{g.name}</span>
                <span className="flex items-center gap-3">
                  <span className="text-sm text-neutral-600">
                    {g.rows.length} {g.rows.length === 1 ? "sale" : "sales"} ·{" "}
                    <span className="font-semibold text-neutral-900">{fmtCents(g.bonus)}</span>
                  </span>
                  {isAdmin && unpaidIds.length > 0 && (
                    <button
                      className={ghostBtnCls}
                      disabled={busy}
                      onClick={(e) => { e.preventDefault(); setRows(unpaidIds, "paid"); }}
                    >
                      Mark paid
                    </button>
                  )}
                </span>
              </summary>
              <div className="divide-y divide-black/5 border-t border-black/10">
                {g.rows.map((u) => (
                  <div key={u.id} className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-neutral-600">
                      {formatDenverDate(u.created_at)} · <span className={vulfMono.className}>{u.code?.code}</span> ·{" "}
                      {u.kind === "course" ? "Course" : "Membership"} · paid {fmtCents(u.amount_paid_cents)}
                      {u.customer_email ? ` · ${u.customer_email}` : ""}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className={u.status === "void" ? "line-through text-neutral-400" : "text-neutral-900 font-medium"}>
                        {fmtCents(u.bonus_cents)}
                      </span>
                      <span className="text-neutral-400">{u.status}</span>
                      {isAdmin && u.status !== "void" && (
                        <button className={ghostBtnCls} disabled={busy} onClick={() => setRows([u.id], "void")}>
                          Void
                        </button>
                      )}
                      {isAdmin && u.status !== "unpaid" && (
                        <button className={ghostBtnCls} disabled={busy} onClick={() => setRows([u.id], "unpaid")}>
                          Undo
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          );
        })}
      </div>

      {isAdmin && (
        <p className="text-xs text-neutral-400">
          Refunds don&apos;t cancel a bonus automatically. Void the row if a customer is refunded.
        </p>
      )}
    </div>
  );
}
