"use client";

// Money: full ledger months only, with the month in progress on its own.
// Data from /api/admin/reporting/money (lib/reporting/money.ts).

import Link from "next/link";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  C, Card, ChipGroup, DataTable, Delta, Fine, Filters, Grid2, LegendRow, ReportBody, ReportPage, SectionTitle, ShareBars, Tile, Tiles,
  axisTick, money0, moneyK, monthLabel, num, pct, tooltipStyle, useReport,
} from "@/components/admin/reporting/ui";
import type { MoneyReport } from "@/lib/reporting/money";

const RANGES = [
  { value: 3, label: "3 months" },
  { value: 6, label: "6 months" },
  { value: 12, label: "12 months" },
];
const WEEKDAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default function MoneyPage() {
  const [months, setMonths] = useState(6);
  const { data, error, loading } = useReport<MoneyReport>(`/api/admin/reporting/money?months=${months}`);

  const t = useMemo(() => {
    if (!data) return null;
    const s = (k: "revenue" | "ebitda" | "netIncome" | "grossProfit" | "labor" | "marketing") => data.months.reduce((a, m) => a + m[k], 0);
    const revenue = s("revenue");
    const half = Math.floor(data.months.length / 2);
    return { revenue, ebitda: s("ebitda"), net: s("netIncome"), gp: s("grossProfit"), labor: s("labor"), marketing: s("marketing"), half };
  }, [data]);

  const chart = useMemo(() => (data?.months ?? []).map((m) => ({
    label: monthLabel(m.month),
    Revenue: m.revenue,
    EBITDA: m.ebitda,
    Target: m.target?.revenue ?? undefined,
    margin3: m.grossMargin3 != null ? Math.round(m.grossMargin3 * 1000) / 10 : null,
    margin: m.grossMargin != null ? Math.round(m.grossMargin * 1000) / 10 : null,
  })), [data]);
  const hasTargets = data?.months.some((m) => m.target?.revenue != null);

  const spend = useMemo(() => (data?.months ?? []).map((m) => ({
    label: monthLabel(m.month),
    "Supplies (COGS)": Math.max(0, m.cogs),
    Labor: Math.max(0, m.labor),
    Rent: Math.max(0, m.rent),
    "Everything else": Math.max(0, m.otherOpex + m.marketing),
  })), [data]);

  const lastFull = data?.months[data.months.length - 1];
  const sf = data?.soFar;

  return (
    <ReportPage title="Money" intro="Whole months from the accounting ledger, so a half-finished month never drags a trend down. The month in progress has its own card. Profit here is EBITDA: before loan interest and depreciation.">
      <Filters>
        <ChipGroup options={RANGES} value={months} onChange={setMonths} />
      </Filters>
      <ReportBody loading={loading} error={error} ready={!!data}>
        {data && t && lastFull && sf && (
          <>
            <Tiles>
              <Tile label={`Revenue, last ${data.months.length} months`} value={money0(t.revenue)} sub={`${money0(t.revenue / data.months.length)} a month on average`} />
              <Tile label={`Profit (EBITDA), last ${data.months.length} months`} value={money0(t.ebitda)} tone={t.ebitda >= 0 ? "good" : "bad"} sub={`${money0(t.net)} after interest and depreciation`} />
              <Tile label={`${monthLabel(lastFull.month, true)} profit`} value={money0(lastFull.ebitda)} tone={lastFull.ebitda >= 0 ? "good" : "bad"} sub={<>on {money0(lastFull.revenue)} revenue{lastFull.target?.revenue != null && <>, target {money0(lastFull.target.revenue)}</>}</>} />
              <Tile label="Cash on hand" value={money0(data.cash.onHand)} sub={runway(data.cash.onHand, data.cash.avg3)} />
            </Tiles>

            <Card
              className="mb-6"
              title={`${monthLabel(sf.month, true)} so far (day ${sf.day} of ${sf.daysInMonth})`}
              action={<Link href="/admin/reporting/inputs" className="text-xs text-[#884A20] hover:underline whitespace-nowrap">{sf.target ? "Edit target" : "Set a target"}</Link>}
            >
              <div className="grid gap-4 sm:grid-cols-3 text-sm">
                <div>
                  <p className="text-neutral-500">Square in-studio sales</p>
                  <p className="text-xl font-bold tabular-nums">{money0(sf.square)}</p>
                  <p className="text-xs"><Delta now={sf.square} prev={sf.squarePrevSamePoint} label={`vs ${monthLabel(lastFull.month, true).split(" ")[0]} ${sf.day}`} /></p>
                </div>
                <div>
                  <p className="text-neutral-500">Ledger revenue so far</p>
                  <p className="text-xl font-bold tabular-nums">{money0(sf.revenue)}</p>
                  <p className="text-xs text-neutral-500">payouts post a few days late</p>
                </div>
                <div>
                  <p className="text-neutral-500">To compare</p>
                  <p className="tabular-nums">{sf.target?.revenue != null ? <>Target {money0(sf.target.revenue)}</> : <span className="text-neutral-500">No target yet</span>}</p>
                  <p className="text-xs text-neutral-500 tabular-nums">Last month {money0(lastFull.revenue)}{sf.lastYearRevenue != null && <> · a year ago {money0(sf.lastYearRevenue)}</>}</p>
                </div>
              </div>
            </Card>

            <Grid2>
              <Card title="Revenue and profit by month" note={hasTargets ? "The dashed line is the revenue target you set under Report inputs." : "Set monthly targets under Report inputs and they show here as a line."}>
                <ResponsiveContainer width="100%" height={240}>
                  <ComposedChart data={chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v) => money0(Number(v))} />
                    <ReferenceLine y={0} stroke={C.muted} />
                    <Bar dataKey="Revenue" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={28} />
                    <Bar dataKey="EBITDA" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={28} />
                    {hasTargets && <Line dataKey="Target" stroke={C.ink} strokeDasharray="4 3" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />}
                  </ComposedChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "Revenue", color: C.s1 }, { label: "Profit (EBITDA)", color: C.s2 }, ...(hasTargets ? [{ label: "Revenue target", color: C.ink, dashed: true }] : [])]} />
              </Card>
              <Card title="Where the money goes" note="Supplies are counted when bought, not when used, so a big supply order makes one month look expensive and the next look cheap.">
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={spend} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v) => money0(Number(v))} />
                    <Bar dataKey="Labor" stackId="c" fill={C.s1} stroke={C.surface} strokeWidth={2} maxBarSize={32} />
                    <Bar dataKey="Rent" stackId="c" fill={C.s2} stroke={C.surface} strokeWidth={2} maxBarSize={32} />
                    <Bar dataKey="Supplies (COGS)" stackId="c" fill={C.s3} stroke={C.surface} strokeWidth={2} maxBarSize={32} />
                    <Bar dataKey="Everything else" stackId="c" fill={C.muted} stroke={C.surface} strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={32} />
                  </BarChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "Labor", color: C.s1 }, { label: "Rent", color: C.s2 }, { label: "Supplies (COGS)", color: C.s3 }, { label: "Everything else", color: C.muted }]} />
              </Card>
            </Grid2>

            <Grid2>
              <Card title="Gross margin" note="What is left of each sales dollar after supplies. The solid line averages 3 months so a supply order does not swing it; the dots are each month alone, for reference.">
                <ResponsiveContainer width="100%" height={200}>
                  <ComposedChart data={chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={40} domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
                    <Tooltip {...tooltipStyle} formatter={(v, n) => [`${v}%`, n === "margin3" ? "3-month average" : "This month alone"]} />
                    <Line dataKey="margin3" stroke={C.s1} strokeWidth={2} dot={false} />
                    <Line dataKey="margin" stroke="none" dot={{ r: 3, fill: C.muted }} />
                  </ComposedChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "3-month average", color: C.s1 }, { label: "Each month alone", color: C.muted }]} />
              </Card>
              <Card title={`Costs over the last ${data.months.length} months`}>
                <ShareBars rows={data.costs.map((c) => ({ label: c.label, value: c.amount }))} format={money0} color={C.s2} />
                <Fine>Click through to the accountant page for every account by month.</Fine>
              </Card>
            </Grid2>

            <SectionTitle sub="Cash in the bank and clearing accounts, what running the studio adds or uses each month (before loan payments and equipment), and what the studio owes.">Cash</SectionTitle>
            <Grid2>
              <Card title="Cash from running the studio, by month">
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={data.cash.operating.map((o) => ({ label: monthLabel(o.month), amount: o.amount }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v) => [money0(Number(v)), "Operating cash flow"]} />
                    <ReferenceLine y={0} stroke={C.muted} />
                    <Bar dataKey="amount" fill={C.s1} radius={[4, 4, 4, 4]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
                <Fine>Last 3 months averaged {data.cash.avg3 == null ? "--" : money0(data.cash.avg3)} a month. {runway(data.cash.onHand, data.cash.avg3)}</Fine>
              </Card>
              <Card title="What the studio has and owes">
                <DataTable
                  head={["Has", "Balance"]}
                  rows={data.cash.accounts.map((a) => [a.name, money0(a.balance)])}
                  foot={["Cash on hand", money0(data.cash.onHand)]}
                />
                <DataTable
                  className="mt-4"
                  head={["Owes", "Balance"]}
                  rows={data.cash.owed.map((a) => [owedLabel(a.name), money0(a.balance)])}
                  foot={["Total owed", money0(data.cash.owed.reduce((s, a) => s + a.balance, 0))]}
                />
              </Card>
            </Grid2>

            <SectionTitle sub={`Square sales in the studio from ${monthLabel(data.sales.from.slice(0, 7), true)} through ${monthLabel(data.sales.to.slice(0, 7), true)}. Online bookings, courses and memberships go through Stripe and are in the ledger above, not here.`}>What sells in the studio</SectionTitle>
            <Tiles cols={3}>
              <Tile label="Square sales" value={money0(data.sales.total)} />
              <Tile label="Orders" value={num(data.sales.orders)} />
              <Tile label="Average order" value={data.sales.avgOrder == null ? "--" : money0(data.sales.avgOrder)} sub="before discounts and refunds" />
            </Tiles>
            <Grid2>
              <Card title="Top items">
                <ShareBars rows={data.sales.topItems.map((i) => ({ label: i.name, value: i.revenue, extra: <span className="text-neutral-400"> · {num(i.quantity)} sold</span> }))} format={money0} />
              </Card>
              <Card title="Sales by day of the week" note="Square sales on each weekday, added up over the range.">
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={[...data.sales.byWeekday].sort((a, b) => WEEKDAY_ORDER.indexOf(a.day) - WEEKDAY_ORDER.indexOf(b.day)).map((d) => ({ label: d.day.slice(0, 3), revenue: d.revenue }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v) => [money0(Number(v)), "Square sales"]} />
                    <Bar dataKey="revenue" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </Card>
            </Grid2>
            <Fine>
              Gross margin {pct(lastFull.grossMargin3)} (3-month average to {monthLabel(lastFull.month, true)}). Labor was {pct(t.revenue ? t.labor / t.revenue : null)} of revenue and marketing {pct(t.revenue ? t.marketing / t.revenue : null)} over the range.
              {" "}Balance sheet, cash flow, lender coverage and every account by month are on <Link href="/admin/reporting/accountant" className="text-[#884A20] hover:underline">For the accountant</Link>.
            </Fine>
          </>
        )}
      </ReportBody>
    </ReportPage>
  );
}

function runway(onHand: number, avg3: number | null): string {
  if (avg3 == null) return "";
  if (avg3 >= 0) return "Running the studio has been adding cash over the last 3 months.";
  return `At the last 3 months' pace that lasts about ${Math.floor(onHand / -avg3)} months, before loan payments.`;
}

function owedLabel(name: string): string {
  if (/Deferred Revenue/i.test(name)) return "Gift cards sold, not yet used";
  return name;
}
