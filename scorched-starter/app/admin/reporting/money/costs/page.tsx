"use client";

// Financials > Costs: one month at a time. What it cost against what came in,
// where it went, and whether each cost is usual. The chart shows any category,
// or one account inside it, over time: pick it from the chart's own menu or
// from the list. Clicking the chart picks the month.
// "Usual" is the average of the 3 whole months before the one shown.
// Data from /api/admin/reporting/money?part=costs (lib/reporting/money.ts).

import { useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  C, Card, Chip, ChipGroup, Filters, LegendRow, ReportBody, ReportPage,
  axisTick, money0, moneyK, monthLabel, pct, tooltipStyle, useMonthRange, useReport,
} from "@/components/admin/reporting/ui";
import type { CostGroup, CostsReport } from "@/lib/reporting/money";

const GROUPS: { key: CostGroup; label: string; note?: string }[] = [
  { key: "labor", label: "Labor" },
  { key: "rent", label: "Rent" },
  { key: "cogs", label: "Cost of goods", note: "Booked when bought, not when used, so one big order lands in a single month." },
  { key: "supplies", label: "Supplies" },
  { key: "marketing", label: "Marketing" },
  { key: "processing", label: "Card fees" },
  { key: "other", label: "Everything else" },
];

// What the chart shows: everything, a category, or one account ("6400").
type Selected = "all" | CostGroup | `${number}`;
type Account = CostsReport["accounts"][number];
const monthName = (m: string) => monthLabel(m, true).split(" ")[0];
const sumMonth = (accounts: Account[], m: string) => accounts.reduce((s, a) => s + (a.byMonth[m] ?? 0), 0);

// Worth pointing out: at least $100 and a quarter away from usual.
const isUnusual = (now: number, usual: number) => Math.abs(now - usual) >= 100 && Math.abs(now - usual) >= Math.abs(usual) * 0.25;

export default function CostsPage() {
  const { months: range, setMonths: setRange, options } = useMonthRange();
  const { data, error, loading } = useReport<CostsReport>(`/api/admin/reporting/money?part=costs&months=${range}`);
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  const [selected, setSelected] = useState<Selected>("all");
  const [openGroup, setOpenGroup] = useState<CostGroup | null>(null);
  const [asShare, setAsShare] = useState(false);

  const month = data ? (pickedMonth && data.months.includes(pickedMonth) ? pickedMonth : data.current) : "";
  const partial = !!data && month === data.current;

  const view = useMemo(() => {
    if (!data) return null;
    const before = data.history.slice(0, data.history.indexOf(month)).slice(-3);
    const usualOf = (accounts: Account[]) => (before.length ? before.reduce((s, m) => s + sumMonth(accounts, m), 0) / before.length : null);
    const groups = GROUPS.map((g) => {
      const accounts = data.accounts.filter((a) => a.group === g.key);
      return {
        ...g,
        now: sumMonth(accounts, month),
        usual: usualOf(accounts),
        accounts: accounts
          .map((a) => ({ code: a.code, name: a.name, now: a.byMonth[month] ?? 0, usual: usualOf([a]) }))
          .filter((a) => Math.abs(a.now) >= 1 || Math.abs(a.usual ?? 0) >= 1)
          .sort((a, b) => b.now - a.now),
      };
    }).sort((a, b) => Number(a.key === "other") - Number(b.key === "other") || b.now - a.now);
    // Under-usual only means something once the month has finished.
    const unusual = groups.flatMap((g) => g.accounts)
      .flatMap((a) => (a.usual != null && isUnusual(a.now, a.usual) && (a.now > a.usual || !partial) ? [{ ...a, usual: a.usual }] : []))
      .sort((a, b) => Math.abs(b.now - b.usual) - Math.abs(a.now - a.usual))
      .slice(0, 3);
    return { groups, unusual, total: sumMonth(data.accounts, month), usual: usualOf(data.accounts), revenue: data.revenue[month] ?? 0 };
  }, [data, month, partial]);

  const chart = useMemo(() => {
    if (!data) return [];
    const accounts = selected === "all" ? data.accounts : data.accounts.filter((a) => a.group === selected || a.code === selected);
    return data.months.map((m) => {
      const cost = sumMonth(accounts, m), revenue = data.revenue[m] ?? 0;
      return { month: m, label: monthLabel(m) + (m === data.current ? "*" : ""), Cost: asShare ? (revenue > 0 ? Math.round((cost / revenue) * 1000) / 10 : null) : cost, Revenue: revenue };
    });
  }, [data, selected, asShare]);

  const at = data?.months.indexOf(month) ?? 0;
  const label = selected === "all" ? "All costs" : GROUPS.find((g) => g.key === selected)?.label ?? data?.accounts.find((a) => a.code === selected)?.name ?? "";
  // Only accounts with something in the range, so the menu has no dead ends;
  // the one being shown always stays, or the menu would name something else.
  const menu = GROUPS.map((g) => ({
    ...g,
    accounts: (data?.accounts ?? []).filter((a) => a.group === g.key && (a.code === selected || data!.months.some((m) => Math.abs(a.byMonth[m] ?? 0) >= 1))).sort((a, b) => a.name.localeCompare(b.name)),
  }));
  // Keeps the list in step: choosing an account opens the category it is in.
  const show = (key: Selected) => {
    setSelected(key);
    setOpenGroup(GROUPS.find((g) => g.key === key)?.key ?? data?.accounts.find((a) => a.code === key)?.group ?? null);
  };
  const showRevenue = selected === "all" && !asShare;
  const left = view ? Math.round(view.revenue) - Math.round(view.total) : 0;
  const max = Math.max(1, ...(view?.groups ?? []).flatMap((g) => [g.now, g.usual ?? 0]));

  return (
    <ReportPage title="Costs" intro="What each month cost, where it went, and what was out of the ordinary. Loan interest and depreciation are left out.">
      <ReportBody loading={loading} error={error} ready={!!data}>
        {data && view && (
          <>
            <Card className="mb-6">
              <div className="flex items-center gap-1 -ml-2 mb-2">
                <StepButton label="Month before" disabled={at <= 0} onClick={() => setPickedMonth(data.months[at - 1])}><ChevronLeft className="w-4 h-4" /></StepButton>
                <h2 className="font-semibold text-neutral-900 min-w-36 text-center" aria-live="polite">{monthLabel(month, true)}</h2>
                <StepButton label="Month after" disabled={at >= data.months.length - 1} onClick={() => setPickedMonth(data.months[at + 1])}><ChevronRight className="w-4 h-4" /></StepButton>
              </div>
              <div className="grid gap-6 md:grid-cols-2">
                <div>
                  <p className="text-4xl font-bold tabular-nums text-neutral-900">{money0(view.total)}</p>
                  <p className="text-sm text-neutral-600 mt-2">
                    {partial ? "spent so far" : "spent"}, against {money0(view.revenue)} of revenue.{" "}
                    <span className={`font-semibold ${left >= 0 ? "text-green-700" : "text-red-600"}`}>{left >= 0 ? `${money0(left)} left over` : `${money0(-left)} short`}</span>
                  </p>
                  {view.usual != null && <p className="text-sm text-neutral-500 mt-1">A usual month costs {money0(view.usual)}.</p>}
                </div>
                <div>
                  <p className="text-sm font-semibold text-neutral-900 mb-2">Out of the ordinary</p>
                  {view.usual == null ? <p className="text-sm text-neutral-500">No earlier months to compare with.</p>
                    : view.unusual.length === 0 ? <p className="text-sm text-neutral-500">{partial ? "Nothing is running above usual." : "Every cost was close to usual."}</p>
                    : (
                      <ul className="space-y-1.5 text-sm">
                        {view.unusual.map((a) => (
                          <li key={a.code} className="flex justify-between gap-4">
                            <span className="text-neutral-800">{a.name}</span>
                            <span className="tabular-nums text-right"><Against now={a.now} usual={a.usual} partial={partial} /></span>
                          </li>
                        ))}
                      </ul>
                    )}
                </div>
              </div>
            </Card>

            <div className="grid gap-4 lg:grid-cols-2 items-start">
              <Card title={`Where it went in ${monthName(month)}`} note="Usual is the average of the 3 months before; the mark on each bar shows it. Pick a cost to see what is in it and chart it over time.">
                <ul>
                  {view.groups.map((g) => {
                    const open = openGroup === g.key;
                    return (
                      <li key={g.key} className="border-t border-black/5 first:border-t-0">
                        <button type="button" aria-expanded={open} onClick={() => show(open ? "all" : g.key)} className="group w-full text-left py-3">
                          <span className="flex items-baseline justify-between gap-3 text-sm">
                            <span className={`inline-flex items-center gap-1.5 text-neutral-900 group-hover:underline ${open ? "font-semibold" : ""}`}>
                              {g.label}
                              <ChevronDown className={`w-3.5 h-3.5 text-neutral-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
                            </span>
                            <span className="font-semibold tabular-nums text-neutral-900">{money0(g.now)}</span>
                          </span>
                          <span className="relative block h-2 rounded-full bg-neutral-100 my-2">
                            <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(Math.max(0, g.now) / max) * 100}%`, background: C.s1 }} />
                            {g.usual != null && g.usual > 0 && <span className="absolute -inset-y-0.5 w-0.5" style={{ left: `calc(${(g.usual / max) * 100}% - 2px)`, background: C.ink }} />}
                          </span>
                          <span className="flex justify-between gap-3 text-xs text-neutral-500 tabular-nums">
                            <span>{view.revenue > 0 ? `${pct(g.now / view.revenue)} of revenue` : ""}</span>
                            {g.usual != null && <Against now={g.now} usual={g.usual} partial={partial} />}
                          </span>
                        </button>
                        {open && (
                          <div className="pb-3 pl-4">
                            {g.note && <p className="text-xs text-neutral-500 mb-2">{g.note}</p>}
                            {g.accounts.length === 0 && <p className="text-xs text-neutral-500">Nothing in this month.</p>}
                            {g.accounts.map((a) => (
                              <button key={a.code} type="button" aria-pressed={selected === a.code} onClick={() => show(selected === a.code ? g.key : (a.code as Selected))}
                                className={`flex w-full justify-between gap-3 text-sm py-1.5 text-left hover:text-neutral-900 hover:underline ${selected === a.code ? "font-semibold text-neutral-900" : "text-neutral-700"}`}>
                                <span>{a.name}</span>
                                <span className="tabular-nums text-right whitespace-nowrap">
                                  {money0(a.now)}{a.usual != null && <span className="text-xs text-neutral-500 inline-block min-w-24">usually {money0(a.usual)}</span>}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>

              <Card
                // Clicking a bar focuses its svg group; the month buttons above are the keyboard way in.
                className="order-first lg:order-none lg:sticky lg:top-6 [&_g:focus]:outline-none"
                title="Costs over time"
                action={<div className="flex gap-1.5"><Chip active={!asShare} onClick={() => setAsShare(false)}>Dollars</Chip><Chip active={asShare} onClick={() => setAsShare(true)}>% of revenue</Chip></div>}
                note={`Click a month to see it. * ${monthName(data.current)} is what has posted so far.`}
              >
                <label className="block text-xs text-neutral-600 mb-3">
                  <span className="block mb-1">Category</span>
                  <select value={selected} onChange={(e) => show(e.target.value as Selected)} className="w-full rounded-lg border border-black/20 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-black/40">
                    <option value="all">All costs</option>
                    {menu.map((g) => (
                      <optgroup key={g.key} label={g.label}>
                        <option value={g.key}>{g.accounts.length > 1 ? `${g.label}, all together` : g.label}</option>
                        {(g.accounts.length > 1 || g.accounts[0]?.code === selected) && g.accounts.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <Filters><ChipGroup options={options} value={range} onChange={setRange} /></Filters>
                <ResponsiveContainer width="100%" height={280}>
                  <ComposedChart accessibilityLayer={false} data={chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} style={{ cursor: "pointer" }}
                    onClick={(s) => { const row = s.activeTooltipIndex == null ? undefined : chart[Number(s.activeTooltipIndex)]; if (row) setPickedMonth(row.month); }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={asShare ? (v) => `${v}%` : moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v, name) => [asShare ? `${v}%` : money0(Number(v)), name === "Cost" ? label : name]} />
                    <Bar dataKey="Cost" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={36}>
                      {chart.map((r) => <Cell key={r.month} fillOpacity={r.month === month ? 1 : 0.4} />)}
                    </Bar>
                    {showRevenue && <Line dataKey="Revenue" stroke={C.ink} strokeDasharray="4 3" strokeWidth={2} dot={{ r: 3 }} />}
                  </ComposedChart>
                </ResponsiveContainer>
                {showRevenue && <LegendRow items={[{ label: "Costs", color: C.s1 }, { label: "Revenue", color: C.ink, dashed: true }]} />}
              </Card>
            </div>
          </>
        )}
      </ReportBody>
    </ReportPage>
  );
}

function StepButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="p-2 rounded-lg text-neutral-600 hover:bg-neutral-100 disabled:opacity-30 disabled:hover:bg-transparent">
      {children}
    </button>
  );
}

// A cost against its usual month. A month in progress is only called out for
// being over; being under just means it is not finished.
function Against({ now, usual, partial }: { now: number; usual: number; partial: boolean }) {
  const d = now - usual;
  if (Math.abs(d) < Math.max(25, Math.abs(usual) * 0.05)) return <span className="text-neutral-500">about usual</span>;
  if (d < 0 && partial) return <span className="text-neutral-500">usually {money0(usual)}</span>;
  return <span className={d > 0 ? "text-red-600" : "text-green-700"}>{money0(Math.abs(d))} {d > 0 ? "over" : "under"} usual</span>;
}
