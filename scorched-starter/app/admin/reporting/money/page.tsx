"use client";

// Money > Profit: is the studio making money, is this month on track, what
// revenue covers costs, and the month-by-month P&L. Whole ledger months only;
// the month in progress has its own card.
// Data from /api/admin/reporting/money?part=profit (lib/reporting/money.ts).

import Link from "next/link";
import { useMemo } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  C, Card, ChipGroup, DataTable, Delta, Fine, Filters, Grid2, LegendRow, ReportBody, ReportPage, Stat, Tile, Tiles,
  axisTick, money0, moneyK, monthLabel, pct, tooltipStyle, useMonthRange, useReport,
} from "@/components/admin/reporting/ui";
import type { ProfitReport } from "@/lib/reporting/money";

const negCls = (n: number) => (n < 0 ? "text-red-600" : "");
// Dollars out of every $100 of revenue.
const per100 = (part: number, revenue: number) => (revenue > 0 ? money0((part / revenue) * 100) : "--");

export default function ProfitPage() {
  const { months, setMonths, options } = useMonthRange();
  const { data, error, loading } = useReport<ProfitReport>(`/api/admin/reporting/money?part=profit&months=${months}`);

  const chart = useMemo(() => (data?.months ?? []).map((m) => ({
    label: monthLabel(m.month),
    Revenue: m.revenue,
    "Gross profit": m.grossProfit,
    EBITDA: m.ebitda,
    Target: m.target?.revenue ?? undefined,
    gm3: m.grossMargin3 != null ? Math.round(m.grossMargin3 * 1000) / 10 : null,
    em: m.ebitdaMargin != null ? Math.round(m.ebitdaMargin * 1000) / 10 : null,
  })), [data]);
  const hasTargets = data?.months.some((m) => m.target?.revenue != null);
  const n = data?.months.length ?? 0;
  const t = data?.totals;
  const p = data?.prevTotals ?? null;
  const share = (x: number, rev: number) => (rev > 0 ? x / rev : null);

  return (
    <ReportPage title="Profit" intro="Whole months from the accounting ledger, so a half-finished month never drags a trend down. Profit is EBITDA: before loan interest and depreciation. Every 'vs before' compares with the same number of months just before.">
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

            <SoFar d={data} />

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
              <Card title="Revenue and profit by month" note={hasTargets ? "The dashed line is the revenue target from Report inputs." : <>Set monthly targets under <Link href="/admin/reporting/inputs" className="text-[#884A20] hover:underline">Report inputs</Link> and they show here as a line.</>}>
                <ResponsiveContainer width="100%" height={250}>
                  <ComposedChart data={chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v) => money0(Number(v))} />
                    <ReferenceLine y={0} stroke={C.muted} />
                    <Bar dataKey="Revenue" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="Gross profit" fill={C.s3} radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="EBITDA" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={22} />
                    {hasTargets && <Line dataKey="Target" stroke={C.ink} strokeDasharray="4 3" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />}
                  </ComposedChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "Revenue", color: C.s1 }, { label: "Gross profit", color: C.s3 }, { label: "Profit (EBITDA)", color: C.s2 }, ...(hasTargets ? [{ label: "Revenue target", color: C.ink, dashed: true }] : [])]} />
              </Card>
              <Card title="Margins by month" note="Gross margin is averaged over 3 months, because supplies are booked when bought and one big order swings a single month. EBITDA margin is each month alone.">
                <ResponsiveContainer width="100%" height={250}>
                  <LineChart data={chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={44} tickFormatter={(v) => `${v}%`} />
                    <Tooltip {...tooltipStyle} formatter={(v, name) => [`${v}%`, name === "gm3" ? "Gross margin (3-month)" : "EBITDA margin"]} />
                    <ReferenceLine y={0} stroke={C.muted} />
                    <Line dataKey="gm3" stroke={C.s3} strokeWidth={2} dot={{ r: 2.5 }} />
                    <Line dataKey="em" stroke={C.s2} strokeWidth={2} dot={{ r: 2.5 }} />
                  </LineChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "Gross margin (3-month average)", color: C.s3 }, { label: "EBITDA margin", color: C.s2 }]} />
              </Card>
            </Grid2>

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
                rows={[...data.months].reverse().map((m) => [
                  monthLabel(m.month, true),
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
              Newest month first. Account by account detail is on <Link href="/admin/reporting/money/costs" className="text-[#884A20] hover:underline">Costs</Link>; the balance sheet, lender coverage and normalized EBITDA are on <Link href="/admin/reporting/accountant" className="text-[#884A20] hover:underline">For the accountant</Link>.
            </Fine>
          </>
        )}
      </ReportBody>
    </ReportPage>
  );
}

// The month in progress: against its target when one is set (pace, what it
// is on pace for, what each remaining day needs), else against last month.
function SoFar({ d }: { d: ProfitReport }) {
  const sf = d.soFar;
  const lastMonthName = monthLabel(d.months[d.months.length - 1]?.month ?? sf.month, true).split(" ")[0];
  const elapsed = sf.day / sf.daysInMonth;
  const tr = sf.target?.revenue ?? null;
  const onPace = elapsed > 0 ? sf.revenue / elapsed : 0;
  const daysLeft = sf.daysInMonth - sf.day;
  const needPerDay = tr != null && daysLeft > 0 ? Math.max(0, (tr - sf.revenue) / daysLeft) : null;
  return (
    <Card
      className="mb-6"
      title={`${monthLabel(sf.month, true)} so far (day ${sf.day} of ${sf.daysInMonth})`}
      action={<Link href="/admin/reporting/inputs" className="text-xs text-[#884A20] hover:underline whitespace-nowrap">{sf.target ? "Edit target" : "Set a target"}</Link>}
      note="The ledger fills in as card payouts and payroll post, a few days behind, so early in the month it runs low. Square is same-day."
    >
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <Stat label="Square in-studio sales" value={money0(sf.square)} sub={<Delta now={sf.square} prev={sf.squarePrevSamePoint} label={`vs ${lastMonthName} ${sf.day}`} />} />
        <Stat label="Ledger revenue so far" value={money0(sf.revenue)} sub={<>profit so far <span className={negCls(sf.ebitda)}>{money0(sf.ebitda)}</span></>} />
        {tr != null ? (
          <>
            <Stat label="On pace for" value={money0(onPace)} sub={<span className={onPace >= tr ? "text-green-700" : "text-red-600"}>{onPace >= tr ? "+" : ""}{money0(onPace - tr)} vs the {money0(tr)} target</span>} />
            <Stat label={needPerDay === 0 ? "Target met" : "Needed per day"} value={needPerDay == null ? "--" : needPerDay === 0 ? money0(sf.revenue - tr) + " over" : money0(needPerDay)} sub={`for the ${daysLeft} day${daysLeft === 1 ? "" : "s"} left`} />
          </>
        ) : (
          <>
            <Stat label="On pace for" value={money0(onPace)} sub="if the rest of the month matches so far" />
            <Stat label="To compare" value={money0(sf.lastMonthRevenue)} sub={<>all of {lastMonthName}{sf.lastYearRevenue != null && <> · {money0(sf.lastYearRevenue)} a year ago</>}</>} />
          </>
        )}
      </div>
    </Card>
  );
}
