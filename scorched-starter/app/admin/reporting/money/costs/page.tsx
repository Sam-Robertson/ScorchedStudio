"use client";

// Money > Costs: where the money goes, account by account, as a share of
// revenue and per guest, and what has grown against the months before.
// Data from /api/admin/reporting/money?part=costs (lib/reporting/money.ts).

import { useMemo } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  C, Card, ChipGroup, DataTable, Delta, Fine, Filters, Grid2, LegendRow, ReportBody, ReportPage, Stat, Tile, Tiles,
  axisTick, money0, money2, moneyK, monthLabel, pct, soFarCells, soFarLegend, soFarLine, soFarLineLegend, soFarRows, tooltipStyle, useMonthRange, useReport,
} from "@/components/admin/reporting/ui";
import type { CostsReport } from "@/lib/reporting/money";

const GROUPS = [
  { key: "labor", label: "Labor", color: C.s1 },
  { key: "rent", label: "Rent", color: C.s2 },
  { key: "cogs", label: "Supplies used (COGS)", color: C.s3 },
  { key: "marketing", label: "Marketing", color: C.s4 },
  { key: "processing", label: "Card fees", color: C.s5 },
  { key: "other", label: "Everything else", color: C.muted },
] as const;

export default function CostsPage() {
  const { months, setMonths, options } = useMonthRange();
  const { data, error, loading } = useReport<CostsReport>(`/api/admin/reporting/money?part=costs&months=${months}`);

  // Whole months, then the month in progress: a lighter last bar, and a
  // dashed last stretch on the share-of-revenue lines.
  const stacked = useMemo(() => (data ? [...data.months.map((m) => ({ m, partial: false })), { m: data.current, partial: true }] : []).map(({ m, partial }) => ({
    label: monthLabel(m.month) + (partial ? "*" : ""),
    partial,
    Revenue: m.revenue,
    ...Object.fromEntries(GROUPS.map((g) => [g.label, Math.max(0, m[g.key])])),
  })), [data]);
  const ratios = useMemo(() => soFarRows((data ? [...data.months.map((m) => ({ m, partial: false })), { m: data.current, partial: true }] : []).map(({ m, partial }) => ({
    label: monthLabel(m.month) + (partial ? "*" : ""),
    partial,
    labor: m.laborPct == null ? null : Math.round(m.laborPct * 1000) / 10,
    cogs: m.cogsPct3 == null ? null : Math.round(m.cogsPct3 * 1000) / 10,
    marketing: m.marketingPct == null ? null : Math.round(m.marketingPct * 1000) / 10,
  })), ["labor", "cogs", "marketing"]), [data]);

  // Per-guest figures over the months with online booking counts only.
  const guest = useMemo(() => {
    const ms = (data?.months ?? []).filter((m) => data?.guestsFrom && m.month >= data.guestsFrom);
    const s = (k: "labor" | "marketing" | "seats" | "bookings" | "total") => ms.reduce((a, m) => a + m[k], 0);
    return { n: ms.length, laborPerSeat: s("seats") ? s("labor") / s("seats") : null, costPerSeat: s("seats") ? s("total") / s("seats") : null, mktPerBooking: s("bookings") ? s("marketing") / s("bookings") : null };
  }, [data]);

  const n = data?.months.length ?? 0;
  const t = data?.totals, p = data?.prevTotals ?? null;
  const share = (x: number, rev: number) => (rev > 0 ? x / rev : null);
  const processing = (data?.months ?? []).reduce((s, m) => s + m.processing, 0);

  return (
    <ReportPage title="Costs" intro="Every cost in the ledger before loan interest and depreciation. Totals are whole months; the lighter last bar and the dashed end of a line are this month so far. Supplies (COGS) are booked when bought, not when used, so their share is averaged over 3 months. 'Before' is the same number of months just before this range.">
      <Filters>
        <ChipGroup options={options} value={months} onChange={setMonths} />
      </Filters>
      <ReportBody loading={loading} error={error} ready={!!data}>
        {data && t && n > 0 && (
          <>
            <Tiles>
              <Tile label={`Costs, ${n} months`} value={money0(t.costs)} sub={<>{money0(t.costs / n)} a month · <Delta now={t.costs} prev={p?.costs ?? null} invert label="vs before" /></>} />
              <Tile label="Labor, share of revenue" value={pct(share(t.labor, t.revenue))} sub={<>{money0(t.labor / n)} a month · <Delta now={share(t.labor, t.revenue) ?? 0} prev={p ? share(p.labor, p.revenue) : null} format="points" invert label="vs before" /></>} />
              <Tile label="Supplies, share of revenue" value={pct(share(t.cogs, t.revenue))} sub={<>{money0(t.cogs / n)} a month · <Delta now={share(t.cogs, t.revenue) ?? 0} prev={p ? share(p.cogs, p.revenue) : null} format="points" invert label="vs before" /></>} />
              <Tile label="Costs vs revenue" value={pct(share(t.costs, t.revenue))} tone={t.costs > t.revenue ? "bad" : "good"} sub={t.costs > t.revenue ? `${money0(t.costs - t.revenue)} more went out than came in` : `${money0(t.revenue - t.costs)} left over`} />
            </Tiles>

            <Card className="mb-6" title="Per guest and per booking" note={guest.n ? `Over the ${guest.n} month${guest.n === 1 ? "" : "s"} in this range with online booking counts (from April 2026). Guests are online bookings by visit date; walk-ins are not counted, so these run a little high.` : "Online booking opened in April 2026; pick a range that reaches it."}>
              <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
                <Stat label="Cost per guest" value={guest.costPerSeat == null ? "--" : money2(guest.costPerSeat)} sub="everything above, per online guest" />
                <Stat label="Labor per guest" value={guest.laborPerSeat == null ? "--" : money2(guest.laborPerSeat)} sub="wages and payroll taxes" />
                <Stat label="Marketing per booking" value={guest.mktPerBooking == null ? "--" : money2(guest.mktPerBooking)} sub="all marketing spend, every booking" />
                <Stat label="Card fees" value={pct(share(processing, t.revenue), 1)} sub={`of revenue, ${money0(processing)} in all`} />
              </div>
            </Card>

            <Grid2>
              <Card title="Costs by month, against revenue">
                <ResponsiveContainer width="100%" height={260}>
                  <ComposedChart data={stacked} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v) => money0(Number(v))} />
                    {GROUPS.map((g, i) => (
                      <Bar key={g.key} dataKey={g.label} stackId="c" fill={g.color} stroke={C.surface} strokeWidth={1} maxBarSize={32} radius={i === GROUPS.length - 1 ? [4, 4, 0, 0] : undefined}>{soFarCells(stacked)}</Bar>
                    ))}
                    <Line dataKey="Revenue" stroke={C.ink} strokeDasharray="4 3" strokeWidth={2} dot={{ r: 3 }} />
                  </ComposedChart>
                </ResponsiveContainer>
                <LegendRow items={[...GROUPS.map((g) => ({ label: g.label, color: g.color })), { label: "Revenue", color: C.ink, dashed: true }, soFarLegend(data.current.month)]} />
              </Card>
              <Card title="Share of revenue by month" note="Labor and marketing are each month alone; supplies are a 3-month average. This month uses what has posted so far, so it can still move.">
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={ratios} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={44} tickFormatter={(v) => `${v}%`} />
                    <Tooltip {...tooltipStyle} formatter={(v, name) => [`${v}%`, name === "labor" ? "Labor" : name === "cogs" ? "Supplies (3-month)" : "Marketing"]} />
                    {soFarLine("labor", C.s1)}
                    {soFarLine("cogs", C.s3)}
                    {soFarLine("marketing", C.s4)}
                  </LineChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "Labor", color: C.s1 }, { label: "Supplies (3-month average)", color: C.s3 }, { label: "Marketing", color: C.s4 }, soFarLineLegend(data.current.month)]} />
              </Card>
            </Grid2>

            <Card className="mb-2" title="Every cost account">
              <DataTable
                head={["Account", "Total", "A month", "Of revenue", `${monthLabel(data.months[n - 1].month, true).split(" ")[0]}`, `${monthLabel(data.current.month, true).split(" ")[0]} so far`, ...(p ? ["Before", "Change"] : [])]}
                rows={data.accounts.map((a) => [
                  <span key="n">{a.name} <span className="text-neutral-400 text-xs">{a.code}</span></span>,
                  money0(a.total),
                  money0(a.avgPerMonth),
                  pct(a.pctOfRevenue, 1),
                  money0(a.lastMonth),
                  money0(a.thisMonth),
                  ...(p ? [money0(a.prevTotal ?? 0), <Delta key="d" now={a.total} prev={a.prevTotal} invert label="" />] : []),
                ])}
                foot={["Total", money0(t.costs), money0(t.costs / n), pct(share(t.costs, t.revenue), 1), money0(data.months[n - 1].total), money0(data.current.total), ...(p ? [money0(p.costs), <Delta key="d" now={t.costs} prev={p.costs} invert label="" />] : [])]}
              />
            </Card>
            <Fine>
              Biggest first; the month so far is not in the total. Green in the change column means the account went down. Below EBITDA and not counted above: {money0(data.belowEbitda.interest)} of loan interest and {money0(data.belowEbitda.depreciation)} of depreciation in this range.
            </Fine>
          </>
        )}
      </ReportBody>
    </ReportPage>
  );
}
