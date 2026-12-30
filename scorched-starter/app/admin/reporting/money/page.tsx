"use client";

// Financials > Profit & cash: is the studio making money, is this month on track, what
// revenue covers costs, and the month-by-month P&L. Tiles and totals are
// whole ledger months; the month in progress is the lighter last bar.
// Data from /api/admin/reporting/money?part=profit, and ?part=cash for the two
// cash cards (lib/reporting/money.ts).

import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  C, Card, ChipGroup, DataTable, Delta, Fine, Filters, Grid2, LegendRow, ReportBody, ReportPage, Stat, Tile, Tiles,
  SO_FAR_OPACITY,
  axisTick, money0, moneyK, monthLabel, pct, soFarCells, soFarLegend, soFarLine, soFarRows, soFarLineLegend, tooltipStyle, useMonthRange, useReport,
} from "@/components/admin/reporting/ui";
import type { CashReport, ProfitReport } from "@/lib/reporting/money";

const negCls = (n: number) => (n < 0 ? "text-red-600" : "");
// Dollars out of every $100 of revenue.
const per100 = (part: number, revenue: number) => (revenue > 0 ? money0((part / revenue) * 100) : "--");

const toRow = (m: ProfitReport["months"][number], partial = false) => ({
  label: monthLabel(m.month) + (partial ? "*" : ""),
  partial,
  Revenue: m.revenue,
  "Gross profit": m.grossProfit,
  EBITDA: m.ebitda,
  Target: m.target?.revenue ?? undefined,
  gm3: m.grossMargin3 != null ? Math.round(m.grossMargin3 * 1000) / 10 : null,
  em: m.ebitdaMargin != null ? Math.round(m.ebitdaMargin * 1000) / 10 : null,
});

export default function ProfitPage() {
  const { months, setMonths, options } = useMonthRange();
  const { data, error, loading } = useReport<ProfitReport>(`/api/admin/reporting/money?part=profit&months=${months}`);

  const chart = useMemo(() => (data?.months ?? []).map((m) => toRow(m)), [data]);
  const sf = data?.soFar;
  const onPace = sf && sf.day > 0 ? sf.revenue / (sf.day / sf.daysInMonth) : 0;
  // The month in progress as the last bar: revenue so far, with a dashed
  // outline up to what it is on pace for.
  const chartWithNow = useMemo(() => (data ? [...chart, { ...toRow(data.current, true), pace: Math.max(0, onPace - data.current.revenue) }] : []), [data, chart, onPace]);
  const margins = useMemo(() => soFarRows(data ? [...chart, toRow(data.current, true)] : [], ["gm3", "em"]), [data, chart]);
  const hasTargets = data?.months.some((m) => m.target?.revenue != null) || data?.current.target?.revenue != null;
  const n = data?.months.length ?? 0;
  const t = data?.totals;
  const p = data?.prevTotals ?? null;
  const share = (x: number, rev: number) => (rev > 0 ? x / rev : null);

  return (
    <ReportPage title="Profit & cash" intro="From the accounting ledger. Totals use whole months, so a half-finished month never drags a trend down; the lighter last bar and the dashed end of a line are this month so far. Profit is EBITDA: before loan interest and depreciation. Every 'vs before' compares with the same number of months just before.">
      <Filters>
        <ChipGroup options={options} value={months} onChange={setMonths} />
      </Filters>
      <ReportBody loading={loading} error={error} ready={!!data}>
        {data && t && n > 0 && (
          <>
            <Tiles>
              <Tile label={`Revenue, ${n} months`} value={money0(t.revenue)} sub={<>{money0(t.revenue / n)} a month · <Delta now={t.revenue} prev={p?.revenue ?? null} label="vs before" /></>} href="/admin/reporting/money/revenue" />
              <Tile label="Gross margin" value={pct(share(t.grossProfit, t.revenue))} sub={<>left after supplies · <Delta now={share(t.grossProfit, t.revenue) ?? 0} prev={p ? share(p.grossProfit, p.revenue) : null} format="points" label="vs before" /></>} />
              <Tile label="Profit (EBITDA)" value={money0(t.ebitda)} tone={t.ebitda >= 0 ? "good" : "bad"} sub={<>{pct(share(t.ebitda, t.revenue))} of revenue · {p ? <>{money0(p.ebitda)} before</> : "nothing to compare with yet"}</>} />
              <Tile label="Net income" value={money0(t.netIncome)} tone={t.netIncome >= 0 ? "good" : "bad"} sub={`after ${money0(t.ebitda - t.netIncome)} of loan interest and depreciation`} />
            </Tiles>

            <Card className="mb-6" title="What it takes to break even" note="Operating costs (labor, rent, marketing and the rest) are treated as fixed for the month; supplies and card fees as moving with sales. Both from the last 3 whole months, so it moves as spending does.">
              <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
                <Stat label="Revenue a month to break even" value={data.breakEven.revenue == null ? "--" : money0(data.breakEven.revenue)} sub={data.breakEven.revenue == null ? null : <>about {money0(data.breakEven.revenue / 30.4)} a day</>} />
                <Stat label="Last 3 months averaged" value={money0(data.breakEven.avgRevenue)} sub={data.breakEven.revenue == null ? null : data.breakEven.avgRevenue >= data.breakEven.revenue
                  ? <span className="text-green-700">{money0(data.breakEven.avgRevenue - data.breakEven.revenue)} a month above</span>
                  : <span className="text-red-600">{money0(data.breakEven.revenue - data.breakEven.avgRevenue)} a month short</span>} />
                <Stat label="Fixed costs a month" value={money0(data.breakEven.fixedPerMonth)} sub="labor, rent, marketing, software, insurance and the rest" />
                <Stat label="Costs that move with sales" value={pct(data.breakEven.variableRate)} sub="supplies and card fees, per dollar of revenue" />
              </div>
            </Card>

            <Grid2>
              <Card
                title="Revenue and profit by month"
                action={<Link href="/admin/reporting/inputs" className="text-xs text-[#884A20] hover:underline whitespace-nowrap">{data.current.target ? "Edit targets" : "Set a target"}</Link>}
              >
                <ResponsiveContainer width="100%" height={250}>
                  <ComposedChart data={chartWithNow} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v, name) => (name === "pace" ? [money0(onPace), "On pace for"] : [money0(Number(v)), name])} />
                    <ReferenceLine y={0} stroke={C.muted} />
                    <Bar dataKey="Revenue" stackId="rev" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={22}>{soFarCells(chartWithNow)}</Bar>
                    <Bar dataKey="pace" stackId="rev" fill="transparent" stroke={C.s1} strokeDasharray="3 2" strokeOpacity={SO_FAR_OPACITY * 2} radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="Gross profit" fill={C.s3} radius={[4, 4, 0, 0]} maxBarSize={22}>{soFarCells(chartWithNow)}</Bar>
                    <Bar dataKey="EBITDA" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={22}>{soFarCells(chartWithNow)}</Bar>
                    {hasTargets && <Line dataKey="Target" stroke={C.ink} strokeDasharray="4 3" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />}
                  </ComposedChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "Revenue", color: C.s1 }, { label: "Gross profit", color: C.s3 }, { label: "Profit (EBITDA)", color: C.s2 }, ...(hasTargets ? [{ label: "Revenue target", color: C.ink, dashed: true }] : []), soFarLegend(data.current.month), { label: "On pace for", color: C.s1, dashed: true }]} />
                {sf && <PaceLine d={data} onPace={onPace} />}
              </Card>
              <Card title="Margins by month" note="Gross margin is averaged over 3 months, because supplies are booked when bought and one big order swings a single month. EBITDA margin is each month alone. This month uses what has posted so far, so it can still move.">
                <ResponsiveContainer width="100%" height={250}>
                  <LineChart data={margins} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={44} tickFormatter={(v) => `${v}%`} />
                    <Tooltip {...tooltipStyle} formatter={(v, name) => [`${v}%`, name === "gm3" ? "Gross margin (3-month)" : "EBITDA margin"]} />
                    <ReferenceLine y={0} stroke={C.muted} />
                    {soFarLine("gm3", C.s3)}
                    {soFarLine("em", C.s2)}
                  </LineChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "Gross margin (3-month average)", color: C.s3 }, { label: "EBITDA margin", color: C.s2 }, soFarLineLegend(data.current.month)]} />
              </Card>
            </Grid2>

            <CashCards months={months} />

            <Card className="mb-6" title="Out of every $100 of revenue" note={p ? "The last column is the same share in the months just before, in dollars per $100." : undefined}>
              <DataTable
                head={["", "Per $100", "Total", ...(p ? ["Before"] : [])]}
                rows={([
                  ["Supplies (COGS)", t.cogs, p?.cogs],
                  ["Labor", t.labor, p?.labor],
                  ["Rent", t.rent, p?.rent],
                  ["Marketing", t.marketing, p?.marketing],
                  ["Everything else", t.otherOpex, p?.otherOpex],
                ] as [string, number, number | undefined][]).map(([label, v, pv]) => [
                  label,
                  per100(v, t.revenue),
                  money0(v),
                  ...(p ? [pv != null ? per100(pv, p.revenue) : "--"] : []),
                ])}
                foot={[
                  "Left as profit (EBITDA)",
                  <span key="a" className={negCls(t.ebitda)}>{per100(t.ebitda, t.revenue)}</span>,
                  <span key="b" className={negCls(t.ebitda)}>{money0(t.ebitda)}</span>,
                  ...(p ? [<span key="c" className={negCls(p.ebitda)}>{per100(p.ebitda, p.revenue)}</span>] : []),
                ]}
              />
            </Card>

            <Card className="mb-2" title="Profit and loss by month">
              <DataTable
                head={["Month", "Revenue", "vs a year ago", "Supplies", "Gross profit", "Labor", "Rent", "Marketing", "Other", "EBITDA", "Margin", "Net income"]}
                rows={[{ ...data.current, partial: true }, ...[...data.months].reverse().map((m) => ({ ...m, partial: false }))].map((m) => [
                  m.partial ? <span key="l" className="text-neutral-500">{monthLabel(m.month, true)} so far</span> : monthLabel(m.month, true),
                  money0(m.revenue),
                  m.revenueLastYear ? <Delta key="d" now={m.revenue} prev={m.revenueLastYear} label="" /> : <span key="d" className="text-neutral-400">--</span>,
                  money0(m.cogs),
                  money0(m.grossProfit),
                  money0(m.labor),
                  money0(m.rent),
                  money0(m.marketing),
                  money0(m.otherOpex),
                  <span key="e" className={`font-semibold ${negCls(m.ebitda)}`}>{money0(m.ebitda)}</span>,
                  <span key="m" className={negCls(m.ebitda)}>{pct(m.ebitdaMargin)}</span>,
                  <span key="n" className={negCls(m.netIncome)}>{money0(m.netIncome)}</span>,
                ])}
                foot={["Total", money0(t.revenue), "", money0(t.cogs), money0(t.grossProfit), money0(t.labor), money0(t.rent), money0(t.marketing), money0(t.otherOpex), money0(t.ebitda), pct(share(t.ebitda, t.revenue)), money0(t.netIncome)]}
              />
            </Card>
            <Fine>
              Newest month first; the month so far is not in the total. Account by account detail is on <Link href="/admin/reporting/money/costs" className="text-[#884A20] hover:underline">Costs</Link>; the balance sheet, lender coverage and normalized EBITDA are on <Link href="/admin/reporting/accountant" className="text-[#884A20] hover:underline">For the accountant</Link>.
            </Fine>
          </>
        )}
      </ReportBody>
    </ReportPage>
  );
}

// Cash: what is in the bank and what is owed. Loads on its own because it
// reads a balance sheet per month, which is slower than the P&L. The old Cash
// page and the This week tile link here as #cash.
function CashCards({ months }: { months: number }) {
  const { data, error } = useReport<CashReport>(`/api/admin/reporting/money?part=cash&months=${months}`);
  const ref = useRef<HTMLDivElement>(null);
  const jumped = useRef(false);
  useEffect(() => {
    if (jumped.current || window.location.hash !== "#cash" || (!data && !error)) return;
    jumped.current = true;
    ref.current?.scrollIntoView({ block: "start" });
  }, [data, error]);
  const chart = data ? soFarRows([
    ...data.months.map((m) => ({ label: monthLabel(m.month), partial: false, cash: m.endBalance })),
    { label: monthLabel(data.current.month) + "*", partial: true, cash: data.current.endBalance },
  ], ["cash"]) : [];
  const owed = data?.owed.reduce((s, a) => s + a.balance, 0) ?? 0;
  return (
    <div ref={ref} id="cash" className="scroll-mt-20">
      <Grid2>
        <Card title="Cash in the bank" note={data ? `Balance at each month end; * is today. ${runway(data)}` : undefined}>
          {error ? <p className="text-sm text-red-600">{error}</p> : !data ? <p className="text-sm text-neutral-500">Loading…</p> : (
            <>
              <p className="text-2xl font-bold tabular-nums text-neutral-900 mb-3">{money0(data.onHand)}</p>
              <ResponsiveContainer width="100%" height={190}>
                <LineChart data={chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke={C.grid} vertical={false} />
                  <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                  <Tooltip {...tooltipStyle} formatter={(v) => [money0(Number(v)), "Cash"]} />
                  {soFarLine("cash", C.s1)}
                </LineChart>
              </ResponsiveContainer>
            </>
          )}
        </Card>
        <Card title="What the studio owes" note={<>Month-by-month cash flow is on <Link href="/admin/reporting/accountant" className="text-[#884A20] hover:underline">For the accountant</Link>.</>}>
          {error ? <p className="text-sm text-red-600">{error}</p> : !data ? <p className="text-sm text-neutral-500">Loading…</p> : (
            <>
              <p className="text-2xl font-bold tabular-nums text-neutral-900 mb-3">{money0(owed)}</p>
              <DataTable head={["Owed", "Balance"]} rows={data.owed.map((a) => [/Deferred Revenue/i.test(a.name) ? "Gift cards sold, not yet used" : a.name, money0(a.balance)])} />
            </>
          )}
        </Card>
      </Grid2>
    </div>
  );
}

function runway(d: CashReport): string {
  const last = d.lastMonth ? `Running the studio ${d.lastMonth.operating >= 0 ? "added" : "used"} ${money0(Math.abs(d.lastMonth.operating))} in ${monthLabel(d.lastMonth.month, true).split(" ")[0]}` : "";
  if (d.avg3 == null) return last && `${last}.`;
  const avg = `${d.avg3 >= 0 ? "added" : "used"} ${money0(Math.abs(d.avg3))} a month over the last 3`;
  const lasts = d.avg3 < 0 ? ` At that pace today's cash lasts about ${Math.floor(d.onHand / -d.avg3)} months, before loan payments.` : "";
  return `${last ? `${last}, and` : "Running the studio"} ${avg}.${lasts}`;
}

// One line under the chart for the month in progress: where it stands
// against its target (or last month), and Square, which is same-day while
// the ledger runs a few days behind.
function PaceLine({ d, onPace }: { d: ProfitReport; onPace: number }) {
  const sf = d.soFar;
  const tr = sf.target?.revenue ?? null;
  const lastMonthName = monthLabel(d.months[d.months.length - 1]?.month ?? sf.month, true).split(" ")[0];
  return (
    <p className="text-xs text-neutral-600 mt-3 pt-3 border-t border-black/5 leading-relaxed">
      <span className="font-semibold text-neutral-900">Day {sf.day} of {sf.daysInMonth}:</span> {money0(sf.revenue)} so far, on pace for{" "}
      {tr != null
        ? <span className={onPace >= tr ? "text-green-700" : "text-red-600"}>{money0(onPace)} against the {money0(tr)} target</span>
        : <>{money0(onPace)} ({money0(sf.lastMonthRevenue)} in {lastMonthName})</>}
      . Square {money0(sf.square)}, <Delta now={sf.square} prev={sf.squarePrevSamePoint} label={`vs ${lastMonthName} ${sf.day}`} />.
    </p>
  );
}
