"use client";

// Money > Cash: what is in the bank, how it moved each month (running the
// studio, equipment, loans and owner money), how long it lasts, and what is
// owed. Month-end balances are the balance sheet as of each month end.
// Data from /api/admin/reporting/money?part=cash (lib/reporting/money.ts).

import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  C, Card, ChipGroup, DataTable, Fine, Filters, Grid2, LegendRow, ReportBody, ReportPage, Tile, Tiles,
  axisTick, money0, moneyK, monthLabel, soFarCells, soFarLegend, tooltipStyle, useMonthRange, useReport,
} from "@/components/admin/reporting/ui";
import type { CashReport } from "@/lib/reporting/money";

const negCls = (n: number) => (n < 0 ? "text-red-600" : "");

export default function CashPage() {
  const { months, setMonths, options } = useMonthRange();
  const { data, error, loading } = useReport<CashReport>(`/api/admin/reporting/money?part=cash&months=${months}`);

  const balance = useMemo(() => data ? [
    ...data.months.map((m) => ({ label: monthLabel(m.month), cash: m.endBalance })),
    { label: `${monthLabel(data.current.month)}*`, cash: data.onHand },
  ] : [], [data]);
  // Whole months, then the month in progress as a lighter last bar.
  const flows = useMemo(() => (data ? [...data.months.map((m) => ({ m, partial: false })), { m: data.current, partial: true }] : []).map(({ m, partial }) => ({
    label: monthLabel(m.month) + (partial ? "*" : ""),
    partial,
    "Running the studio": m.operating,
    "Equipment and investments": m.investing,
    "Loans and owner money": m.financing,
  })), [data]);
  const owedTotal = (data?.owed ?? []).reduce((s, a) => s + a.balance, 0);
  const sum = (k: "operating" | "investing" | "financing" | "net") => (data?.months ?? []).reduce((s, m) => s + m[k], 0);

  return (
    <ReportPage title="Cash" intro="Cash in the bank and in card clearing, how it moved each month and why, and what the studio owes. 'Running the studio' is cash from sales less cash spent on costs, before loan payments and equipment.">
      <Filters>
        <ChipGroup options={options} value={months} onChange={setMonths} />
      </Filters>
      <ReportBody loading={loading} error={error} ready={!!data}>
        {data && data.months.length > 0 && (
          <>
            <Tiles>
              <Tile label="Cash on hand" value={money0(data.onHand)} sub={<>today; {money0(data.months[data.months.length - 1].endBalance)} at the end of {monthLabel(data.months[data.months.length - 1].month, true)}</>} />
              <Tile
                label={data.lastMonth ? `Running the studio, ${monthLabel(data.lastMonth.month, true).split(" ")[0]}` : "Running the studio, last month"}
                value={data.lastMonth ? money0(data.lastMonth.operating) : "--"}
                tone={data.lastMonth ? (data.lastMonth.operating >= 0 ? "good" : "bad") : undefined}
                sub={data.lastMonth ? <>cash {data.lastMonth.operating >= 0 ? "added" : "used"}; all in, the bank moved {money0(data.lastMonth.net)}</> : null}
              />
              <Tile label="Running the studio, 3-month average" value={data.avg3 == null ? "--" : money0(data.avg3)} tone={data.avg3 == null ? undefined : data.avg3 >= 0 ? "good" : "bad"} sub={runway(data.onHand, data.avg3)} />
              <Tile label="Owed" value={money0(owedTotal)} sub="cards, loans, sales tax and unused gift cards" />
            </Tiles>

            <Grid2>
              <Card title="Cash at each month end" note={`* ${monthLabel(data.current.month, true).split(" ")[0]} is the balance today.`}>
                <ResponsiveContainer width="100%" height={230}>
                  <LineChart data={balance} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v) => [money0(Number(v)), "Cash"]} />
                    <ReferenceLine y={0} stroke={C.muted} />
                    <Line dataKey="cash" stroke={C.s1} strokeWidth={2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </Card>
              <Card title="Where cash came from and went, by month" note="Above zero is cash in, below is cash out. Loans and owner money covers loan draws, loan payments and money the owner put in or took out.">
                <ResponsiveContainer width="100%" height={230}>
                  <BarChart data={flows} stackOffset="sign" margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v) => money0(Number(v))} />
                    <ReferenceLine y={0} stroke={C.muted} />
                    <Bar dataKey="Running the studio" stackId="f" fill={C.s1} maxBarSize={28}>{soFarCells(flows)}</Bar>
                    <Bar dataKey="Equipment and investments" stackId="f" fill={C.s3} maxBarSize={28}>{soFarCells(flows)}</Bar>
                    <Bar dataKey="Loans and owner money" stackId="f" fill={C.s2} maxBarSize={28}>{soFarCells(flows)}</Bar>
                  </BarChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "Running the studio", color: C.s1 }, { label: "Equipment and investments", color: C.s3 }, { label: "Loans and owner money", color: C.s2 }, soFarLegend(data.current.month)]} />
              </Card>
            </Grid2>

            <Card className="mb-6" title="Cash flow by month">
              <DataTable
                head={["Month", "Running the studio", "Equipment", "Loans and owner", "Net change", "Cash at month end"]}
                rows={[{ ...data.current, partial: true }, ...[...data.months].reverse().map((m) => ({ ...m, partial: false }))].map((m) => [
                  m.partial ? <span key="l" className="text-neutral-500">{monthLabel(m.month, true)} so far</span> : monthLabel(m.month, true),
                  <span key="o" className={negCls(m.operating)}>{money0(m.operating)}</span>,
                  money0(m.investing),
                  money0(m.financing),
                  <span key="n" className={`font-semibold ${negCls(m.net)}`}>{money0(m.net)}</span>,
                  money0(m.endBalance),
                ])}
                foot={["Total", money0(sum("operating")), money0(sum("investing")), money0(sum("financing")), money0(sum("net")), ""]}
              />
            </Card>

            <Grid2>
              <Card title="What the studio has">
                <DataTable head={["Account", "Balance"]} rows={data.accounts.map((a) => [a.name, money0(a.balance)])} foot={["Cash on hand", money0(data.onHand)]} />
              </Card>
              <Card title="What the studio owes">
                <DataTable head={["Owed to", "Balance"]} rows={data.owed.map((a) => [owedLabel(a.name), money0(a.balance)])} foot={["Total owed", money0(owedTotal)]} />
              </Card>
            </Grid2>
            <Fine>Newest month first; the month so far is not in the total, and its closing cash is today&apos;s. The balance sheet as of any date, and the lender&apos;s debt coverage, are on For the accountant.</Fine>
          </>
        )}
      </ReportBody>
    </ReportPage>
  );
}

function runway(onHand: number, avg3: number | null): string {
  if (avg3 == null) return "";
  if (avg3 >= 0) return "running the studio has been adding cash";
  return `at that pace, today's cash lasts about ${Math.floor(onHand / -avg3)} months, before loan payments`;
}

function owedLabel(name: string): string {
  if (/Deferred Revenue/i.test(name)) return "Gift cards sold, not yet used";
  return name;
}
