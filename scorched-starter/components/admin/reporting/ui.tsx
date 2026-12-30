"use client";

// Shared pieces for the reporting pages under /admin/reporting. Plain Tailwind
// colour classes, so the admin's dark mode (app/admin/admin-theme.css) repaints
// them; chart colours come from the --rep-* variables in that file.

import { useEffect, useState } from "react";
import { Cell, Line } from "recharts";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { vulfMono } from "@/app/fonts";
import { useAdminSession } from "@/lib/adminSession";

// ── Chart colours (categorical slots 1-3, then status) ──────────────────────
export const C = {
  s1: "var(--rep-1)",
  s2: "var(--rep-2)",
  s3: "var(--rep-3)",
  s4: "var(--rep-4)",
  s5: "var(--rep-5)",
  good: "var(--rep-good)",
  bad: "var(--rep-bad)",
  surface: "var(--rep-surface)",
  ink: "var(--rep-ink)",
  muted: "var(--rep-muted)",
  grid: "var(--rep-grid)",
  cursor: "var(--rep-cursor)",
};
// Axis and tooltip props every chart shares.
export const axisTick = { fontSize: 11, fill: C.muted };
export const tooltipStyle = {
  contentStyle: { background: C.surface, border: "1px solid var(--rep-grid)", borderRadius: 10, fontSize: 12, color: C.ink },
  labelStyle: { color: C.ink, fontWeight: 600 },
  itemStyle: { color: C.ink },
  cursor: { fill: C.cursor },
};

// ── Formatting ──────────────────────────────────────────────────────────────
export const money0 = (n: number) => `${Math.round(n) < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
export const money2 = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const moneyK = (n: number) => (Math.abs(n) >= 1000 ? `${n < 0 ? "-" : ""}$${(Math.abs(n) / 1000).toFixed(Math.abs(n) >= 10000 ? 0 : 1)}k` : money0(n));
export const num = (n: number) => Math.round(n).toLocaleString("en-US");
export const pct = (x: number | null | undefined, digits = 0) => (x == null || !isFinite(x) ? "--" : `${(x * 100).toFixed(digits)}%`);
export function monthLabel(ym: string, long = false) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleString("en-US", { month: long ? "long" : "short", year: long ? "numeric" : "2-digit", timeZone: "UTC" });
}
export function dayLabel(ymd: string) {
  return new Date(ymd + "T12:00:00Z").toLocaleString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

// ── Data loading ────────────────────────────────────────────────────────────
/** GETs a reporting endpoint with the admin session; reloads when the url changes. */
export function useReport<T>(url: string | null) {
  const { token } = useAdminSession();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    setLoading(true);
    fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error((await r.json().catch(() => null))?.error || "Could not load the report"))))
      .then((d: T) => { if (!cancelled) { setData(d); setError(null); } })
      .catch((e: Error) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [url, token]);
  return { data, error, loading };
}

// ── Layout ──────────────────────────────────────────────────────────────────
const PAGES = [
  { href: "/admin/reporting", label: "This week" },
  { href: "/admin/reporting/bookings", label: "Bookings" },
  { href: "/admin/reporting/marketing", label: "Marketing" },
  { href: "/admin/reporting/money", label: "Money" },
  { href: "/admin/reporting/members", label: "Members & courses" },
  { href: "/admin/reporting/website", label: "Website" },
  { href: "/admin/reporting/accountant", label: "For the accountant" },
];

// The Money section is four pages under one top tab, with its own row.
const MONEY_PAGES = [
  { href: "/admin/reporting/money", label: "Profit" },
  { href: "/admin/reporting/money/revenue", label: "Revenue" },
  { href: "/admin/reporting/money/costs", label: "Costs" },
  { href: "/admin/reporting/money/cash", label: "Cash" },
];

/** Page frame: report tabs, title, one-line description, then the content. */
export function ReportPage({ title, intro, children, tabs = true }: { title: string; intro?: React.ReactNode; children: React.ReactNode; tabs?: boolean }) {
  const pathname = usePathname();
  // Only the admin sees every report; the social media manager has just hers.
  const { role } = useAdminSession();
  const showTabs = tabs && role === "admin";
  return (
    <section className="container-px py-8 max-w-6xl mx-auto">
      {showTabs && (
        <nav className="flex gap-1 overflow-x-auto -mx-1 px-1 pb-1 mb-6 border-b border-black/10" aria-label="Reports">
          {PAGES.map((p) => {
            const active = p.href === "/admin/reporting" ? pathname === p.href : pathname?.startsWith(p.href);
            return (
              <Link
                key={p.href}
                href={p.href}
                className={`whitespace-nowrap px-3 py-2 text-sm -mb-px border-b-2 transition-colors ${
                  active ? "border-[#884A20] text-neutral-900 font-semibold" : "border-transparent text-neutral-500 hover:text-neutral-800"
                }`}
              >
                {p.label}
              </Link>
            );
          })}
        </nav>
      )}
      {showTabs && pathname?.startsWith("/admin/reporting/money") && (
        <nav className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1 mb-6" aria-label="Money reports">
          {MONEY_PAGES.map((p) => {
            const active = p.href === "/admin/reporting/money" ? pathname === p.href : pathname?.startsWith(p.href);
            return (
              <Link
                key={p.href}
                href={p.href}
                aria-current={active ? "page" : undefined}
                className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm transition-colors ${
                  active ? "bg-neutral-900 text-white font-semibold" : "bg-neutral-100 text-neutral-600 hover:text-neutral-900"
                }`}
              >
                {p.label}
              </Link>
            );
          })}
        </nav>
      )}
      <div className="mb-6">
        <h1 className="h2 font-bold">{title}</h1>
        {intro && <p className="text-sm text-neutral-500 mt-2 max-w-2xl">{intro}</p>}
      </div>
      {children}
    </section>
  );
}

/** Loading and error states around a report body. */
export function ReportBody({ loading, error, ready, children }: { loading: boolean; error: string | null; ready: boolean; children: React.ReactNode }) {
  return (
    <>
      {error && <p className="text-sm text-red-600 mb-4">{error}</p>}
      {loading && !ready && <p className={`${vulfMono.className} text-xs text-neutral-400`}>Loading…</p>}
      {ready && <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>{children}</div>}
    </>
  );
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`${vulfMono.className} rounded-full border px-3 py-1.5 text-xs transition-colors ${
        active ? "border-black bg-black text-white" : "border-black/20 text-neutral-600 hover:border-black/40"
      }`}
    >
      {children}
    </button>
  );
}

/** A row of chips for picking one value. */
export function ChipGroup<T extends string | number>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {options.map((o) => (
        <Chip key={String(o.value)} active={o.value === value} onClick={() => onChange(o.value)}>{o.label}</Chip>
      ))}
    </div>
  );
}

export function Filters({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-6">{children}</div>;
}
export function FilterDivider() {
  return <span className="w-px h-5 bg-black/10" aria-hidden />;
}

/**
 * Change against an earlier period. Pass prev = null when there is nothing
 * honest to compare with (no data back then), and the line says so instead of
 * showing a made-up jump.
 */
export function Delta({ now, prev, label = "vs the period before", invert = false, format = "pct" }: { now: number; prev: number | null; label?: string; invert?: boolean; format?: "pct" | "points" }) {
  if (prev == null) return <span className="text-neutral-400">nothing to compare with yet</span>;
  if (format === "points") {
    const d = (now - prev) * 100;
    const tone = Math.abs(d) < 0.5 ? "text-neutral-500" : (d > 0) !== invert ? "text-green-700" : "text-red-600";
    return <span><span className={tone}>{d > 0 ? "+" : ""}{d.toFixed(1)} pts</span> <span className="text-neutral-500">{label}</span></span>;
  }
  if (prev === 0) return <span className="text-neutral-500">{now === 0 ? "same as" : "up from 0"} {label.replace(/^vs /, "")}</span>;
  const change = (now - prev) / Math.abs(prev);
  const tone = Math.abs(change) < 0.005 ? "text-neutral-500" : (change > 0) !== invert ? "text-green-700" : "text-red-600";
  return <span><span className={tone}>{change > 0 ? "+" : ""}{Math.round(change * 100)}%</span> <span className="text-neutral-500">{label}</span></span>;
}

// Label, value and sub share the parent grid's rows, so the numbers line up
// across a row of tiles even when one label wraps.
export function Tile({ label, value, sub, tone, href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "good" | "bad"; href?: string }) {
  const body = (
    <>
      <p className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-500`}>{label}</p>
      <p className={`text-2xl font-bold mt-1 tabular-nums ${tone === "good" ? "text-green-700" : tone === "bad" ? "text-red-600" : "text-neutral-900"}`}>{value}</p>
      {sub && <p className="text-xs text-neutral-500 mt-1 leading-snug">{sub}</p>}
    </>
  );
  const cls = "grid grid-rows-subgrid row-span-3 gap-y-0 rounded-xl border border-black/10 bg-white p-4";
  return href ? <Link href={href} className={`${cls} hover:border-black/25 transition-colors`}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function Tiles({ children, cols = 4 }: { children: React.ReactNode; cols?: 2 | 3 | 4 }) {
  const lg = cols === 4 ? "lg:grid-cols-4" : cols === 3 ? "lg:grid-cols-3" : "lg:grid-cols-2";
  return <div className={`grid gap-3 grid-cols-2 ${lg} mb-6`}>{children}</div>;
}

export function Card({ title, note, action, children, className = "" }: { title?: React.ReactNode; note?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-black/10 bg-white p-4 ${className}`}>
      {(title || action) && (
        <div className="flex items-start justify-between gap-3 mb-3">
          {title && <p className="font-semibold text-sm text-neutral-900">{title}</p>}
          {action}
        </div>
      )}
      {children}
      {note && <p className="text-xs text-neutral-500 mt-3 leading-relaxed">{note}</p>}
    </div>
  );
}

export function Grid2({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-4 lg:grid-cols-2 mb-6">{children}</div>;
}

export function SectionTitle({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mt-8 mb-3">
      <h2 className="text-lg font-bold text-neutral-900">{children}</h2>
      {sub && <p className="text-sm text-neutral-500 mt-1 max-w-2xl">{sub}</p>}
    </div>
  );
}

/** Horizontal share bars, for "how customers heard about us" style lists. */
export function ShareBars({ rows, color = C.s1, format = (n: number) => num(n) }: { rows: { label: string; value: number; extra?: React.ReactNode }[]; color?: string; format?: (n: number) => string }) {
  const total = rows.reduce((s, r) => s + r.value, 0);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] sm:grid-cols-[minmax(0,13rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate text-neutral-800" title={r.label}>{r.label}</span>
          <span className="h-2 rounded-full bg-neutral-100 overflow-hidden">
            <span className="block h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
          </span>
          <span className="tabular-nums text-neutral-600 text-right min-w-24">
            {format(r.value)}{total > 0 && ` · ${Math.round((r.value / total) * 100)}%`}{r.extra}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Simple table: first column left, the rest right-aligned numbers. */
export function DataTable({ head, rows, foot, className = "" }: { head: React.ReactNode[]; rows: React.ReactNode[][]; foot?: React.ReactNode[]; className?: string }) {
  return (
    <div className={`overflow-x-auto ${className}`}>
      <table className="w-full text-sm">
        <thead>
          <tr className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-500 text-right`}>
            {head.map((h, i) => <th key={i} className={`font-normal px-3 py-2 whitespace-nowrap ${i === 0 ? "text-left pl-0" : ""}`}>{h}</th>)}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-black/5 text-right">
              {r.map((c, j) => <td key={j} className={`px-3 py-2 ${j === 0 ? "text-left pl-0 text-neutral-900" : "text-neutral-700 whitespace-nowrap"}`}>{c}</td>)}
            </tr>
          ))}
        </tbody>
        {foot && (
          <tfoot className="tabular-nums font-semibold">
            <tr className="border-t border-black/15 text-right">
              {foot.map((c, j) => <td key={j} className={`px-3 py-2 ${j === 0 ? "text-left pl-0" : ""}`}>{c}</td>)}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** Small "i" note under a chart, for definitions people will ask about. */
export function Fine({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-neutral-500 max-w-3xl leading-relaxed mt-2">{children}</p>;
}

/** Legend for recharts, in text ink (identity carried by the swatch). */
export function LegendRow({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-neutral-600">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          {i.dashed
            ? <span className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: i.color }} />
            : <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: i.color }} />}
          {i.label}
        </span>
      ))}
    </div>
  );
}

/**
 * How many whole months the Money pages cover. Shared across the four pages
 * (sessionStorage) so moving from Profit to Costs keeps the same window.
 * "Year to date" is the whole months of this year, so it is not offered in
 * January, when there are none yet.
 */
export function useMonthRange(initial = 6) {
  const [months, setMonthsState] = useState(initial);
  useEffect(() => {
    const saved = Number(sessionStorage.getItem("report-money-months"));
    if (saved >= 1 && saved <= 24) setMonthsState(saved);
  }, []);
  const setMonths = (n: number) => {
    setMonthsState(n);
    sessionStorage.setItem("report-money-months", String(n));
  };
  const ytd = new Date().getMonth(); // whole months so far this year
  const options = [
    { value: 3, label: "3 months" },
    { value: 6, label: "6 months" },
    { value: 12, label: "12 months" },
    ...(ytd >= 1 && ![3, 6, 12].includes(ytd) ? [{ value: ytd, label: "This year" }] : []),
    { value: 24, label: "Since opening" },
  ];
  return { months, setMonths, options };
}

/**
 * The month in progress sits at the end of the monthly charts as a lighter
 * bar, marked with a * on the axis. Recharts only reads <Cell> elements that
 * are direct children of a <Bar>, so this returns the array to spread in.
 */
export const SO_FAR_OPACITY = 0.4;
export function soFarCells(rows: { partial?: boolean }[]) {
  return rows.map((r, i) => <Cell key={i} fillOpacity={r.partial ? SO_FAR_OPACITY : 1} />);
}
/** Legend swatch for the lighter so-far bar. */
export const soFarLegend = (month: string, color: string = C.s1) => ({ label: `* ${monthLabel(month, true).split(" ")[0]} so far`, color: `color-mix(in srgb, ${color} 40%, transparent)` });

/**
 * The line-chart version: solid through the last whole month, then dashed to
 * a hollow dot for the month in progress. Rows need `partial` on the last one
 * and to pass through soFarRows with the same keys. Returns an array of
 * <Line>s; only the invisible carrier line feeds the tooltip.
 */
export function soFarRows<T extends { partial?: boolean }>(rows: T[], keys: (keyof T & string)[]) {
  return rows.map((r, i) => ({
    ...r,
    ...Object.fromEntries(keys.flatMap((k) => [
      [`${k}__whole`, r.partial ? null : r[k]],
      [`${k}__now`, r.partial || rows[i + 1]?.partial ? r[k] : null],
    ])),
  }));
}
export function soFarLine(key: string, color: string, yAxisId?: string) {
  const axis = yAxisId ? { yAxisId } : {};
  return [
    <Line key={`${key}-whole`} {...axis} dataKey={`${key}__whole`} stroke={color} strokeWidth={2} dot={false} activeDot={false} tooltipType="none" />,
    <Line key={`${key}-now`} {...axis} dataKey={`${key}__now`} stroke={color} strokeWidth={2} strokeDasharray="4 3" dot={false} activeDot={false} tooltipType="none" isAnimationActive={false} />,
    <Line
      key={key} {...axis} dataKey={key} stroke={color} strokeOpacity={0} strokeWidth={2} activeDot={{ strokeOpacity: 1 }}
      dot={(p: { cx?: number; cy?: number; index?: number; value?: unknown; payload?: { partial?: boolean } }) => (
        p.cx == null || p.cy == null || p.value == null
          ? <g key={p.index} />
          : <circle key={p.index} cx={p.cx} cy={p.cy} r={p.payload?.partial ? 3.5 : 2.5} fill={p.payload?.partial ? C.surface : color} stroke={color} strokeWidth={2} />
      )}
    />,
  ];
}
/** Legend entry for the dashed so-far stretch of a line. */
export const soFarLineLegend = (month: string) => ({ label: `* ${monthLabel(month, true).split(" ")[0]} so far`, color: C.muted, dashed: true });

/** A small ratio tile row cell: label, value, and a line under it. */
export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div>
      <p className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-500`}>{label}</p>
      <p className="text-lg font-bold tabular-nums mt-0.5 text-neutral-900">{value}</p>
      {sub && <p className="text-xs text-neutral-500 leading-snug">{sub}</p>}
    </div>
  );
}
