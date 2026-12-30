"use client";

// Financials > Revenue: where the money comes from, what a guest brings in, and
// what sells at the counter. Ledger revenue by account and month, online
// booking guests for per-guest figures, and Square for in-studio sales.
// Data from /api/admin/reporting/money?part=revenue (lib/reporting/money.ts).

import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  C, Card, ChipGroup, DataTable, Delta, Fine, Filters, Grid2, LegendRow, ReportBody, ReportPage, SectionTitle, Tile, Tiles,
  axisTick, dayLabel, money0, money2, moneyK, monthLabel, num, pct, soFarCells, soFarLegend, soFarLine, soFarRows, tooltipStyle, useMonthRange, useReport,
} from "@/components/admin/reporting/ui";
import type { RevenueReport } from "@/lib/reporting/money";

const ACCOUNT_COLOR = [C.s1, C.s2, C.s3, C.muted];
const WEEK_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default function RevenuePage() {
  const { months, setMonths, options } = useMonthRange();
  const { data, error, loading } = useReport<RevenueReport>(`/api/admin/reporting/money?part=revenue&months=${months}`);

  const accounts = useMemo(() => data?.accounts ?? [], [data]);
  // Whole months, then the month in progress as a lighter last bar.
  const byMonth = useMemo(() => (data ? [...data.months.map((m) => ({ m, partial: false })), { m: data.current, partial: true }] : []).map(({ m, partial }) => ({
    label: monthLabel(m.month) + (partial ? "*" : ""),
    partial,
    ...Object.fromEntries(accounts.map((a) => [a.name, m.byAccount[a.code] ?? 0])),
    "A year before": m.revenueLastYear ?? undefined,
  })), [data, accounts]);
  const hasLastYear = data?.months.some((m) => m.revenueLastYear != null);

  // Per-guest figures only over months with online booking counts.
  const guestMonths = useMemo(() => (data?.months ?? []).filter((m) => data?.guestsFrom && m.month >= data.guestsFrom), [data]);
  const guest = useMemo(() => {
    const rev = guestMonths.reduce((s, m) => s + m.revenue, 0);
    const seats = guestMonths.reduce((s, m) => s + m.seats, 0);
    const bookings = guestMonths.reduce((s, m) => s + m.bookings, 0);
    return { rev, seats, bookings, perSeat: seats ? rev / seats : null, partyAvg: bookings ? seats / bookings : null };
  }, [guestMonths]);
  // The month so far divides by the guests who have already visited, not the
  // ones booked for later in the month (see perSeat in lib/reporting/money.ts).
  const perGuestChart = soFarRows([
    ...guestMonths.map((m) => ({ label: monthLabel(m.month), partial: false, Guests: m.seats, "Revenue per guest": m.perSeat as number | null })),
    ...(data && guestMonths.length ? [{ label: monthLabel(data.current.month) + "*", partial: true, Guests: data.current.seats, "Revenue per guest": data.current.perSeat }] : []),
  ], ["Revenue per guest"]);

  const n = data?.months.length ?? 0;
  const t = data?.totals, p = data?.prevTotals ?? null;
  const sq = data?.square;
  const weekly = (sq?.weekly ?? []).map((w) => ({ label: dayLabel(w.week), sales: w.netSales, orders: w.orders, partial: w.partial }));

  return (
    <ReportPage title="Revenue" intro="Where the money comes from. Revenue is the accounting ledger; totals are whole months, and the lighter last bar and the dashed end of a line are this month so far. Guests are confirmed online bookings by visit date, so per-guest figures start when online booking opened (April 2026). In-studio sales are Square, same day.">
      <Filters>
        <ChipGroup options={options} value={months} onChange={setMonths} />
      </Filters>
      <ReportBody loading={loading} error={error} ready={!!data}>
        {data && t && sq && n > 0 && (
          <>
            <Tiles>
              <Tile label={`Revenue, ${n} months`} value={money0(t.revenue)} sub={<>{money0(t.revenue / n)} a month · <Delta now={t.revenue} prev={p?.revenue ?? null} label="vs before" /></>} />
              <Tile label="Guests booked online" value={num(guest.seats)} sub={data.guestsFrom ? <>{num(guest.seats / Math.max(1, guestMonths.length))} a month{data.prevGuestsCounted && p ? <> · <Delta now={t.seats} prev={p.seats} label="vs before" /></> : null}</> : "online booking opened April 2026"} href="/admin/reporting/bookings" />
              <Tile label="Revenue per guest" value={guest.perSeat == null ? "--" : money2(guest.perSeat)} sub={guest.partyAvg ? <>ledger revenue per online guest; {guest.partyAvg.toFixed(1)} guests a booking</> : "ledger revenue per online guest"} />
              <Tile label="Average Square order" value={sq.avgOrder == null ? "--" : money2(sq.avgOrder)} sub={<Delta now={sq.avgOrder ?? 0} prev={sq.prev?.avgOrder ?? null} label="vs before" />} />
            </Tiles>

            <Grid2>
              <Card title="Revenue by month" note={hasLastYear ? "Bars are by ledger account; the dashed line is the same month a year earlier." : "Bars by ledger account. A same-month-last-year line appears once there is a year of history to compare."}>
                <ResponsiveContainer width="100%" height={240}>
                  <ComposedChart data={byMonth} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v) => money0(Number(v))} />
                    {accounts.map((a, i) => (
                      <Bar key={a.code} dataKey={a.name} stackId="r" fill={ACCOUNT_COLOR[i % ACCOUNT_COLOR.length]} stroke={C.surface} strokeWidth={1} maxBarSize={32} radius={i === accounts.length - 1 ? [4, 4, 0, 0] : undefined}>{soFarCells(byMonth)}</Bar>
                    ))}
                    {hasLastYear && <Line dataKey="A year before" stroke={C.ink} strokeDasharray="4 3" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />}
                  </ComposedChart>
                </ResponsiveContainer>
                <LegendRow items={[...accounts.map((a, i) => ({ label: a.name, color: ACCOUNT_COLOR[i % ACCOUNT_COLOR.length] })), ...(hasLastYear ? [{ label: "A year before", color: C.ink, dashed: true }] : []), soFarLegend(data.current.month)]} />
              </Card>
              <Card title="Guests and revenue per guest" note="Bars are guests whose visit fell in the month (online bookings only); the line is that month's ledger revenue divided by them. Walk-ins paid at the counter raise revenue without adding guests here, so read the line for its direction more than its level. This month so far divides by guests who have already visited.">
                {perGuestChart.length === 0 ? (
                  <p className="text-sm text-neutral-500">No months with online bookings in this range.</p>
                ) : (
                  <>
                    <ResponsiveContainer width="100%" height={240}>
                      <ComposedChart data={perGuestChart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                        <CartesianGrid stroke={C.grid} vertical={false} />
                        <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                        <YAxis yAxisId="g" tick={axisTick} axisLine={false} tickLine={false} width={36} allowDecimals={false} />
                        <YAxis yAxisId="r" orientation="right" tick={axisTick} axisLine={false} tickLine={false} width={44} tickFormatter={(v) => `$${v}`} />
                        <Tooltip {...tooltipStyle} formatter={(v, name) => (name === "Guests" ? [num(Number(v)), name] : [money2(Number(v)), name])} />
                        <Bar yAxisId="g" dataKey="Guests" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={28}>{soFarCells(perGuestChart)}</Bar>
                        {soFarLine("Revenue per guest", C.s2, "r")}
                      </ComposedChart>
                    </ResponsiveContainer>
                    <LegendRow items={[{ label: "Guests (left)", color: C.s1 }, { label: "Revenue per guest (right)", color: C.s2 }, soFarLegend(data.current.month)]} />
                  </>
                )}
              </Card>
            </Grid2>

            <Card className="mb-6" title="Revenue by account">
              <DataTable
                head={["Account", "Total", "Share", "A month", ...(p ? ["Before", "Change"] : [])]}
                rows={accounts.map((a) => [
                  a.name,
                  money0(a.total),
                  pct(t.revenue ? a.total / t.revenue : null),
                  money0(a.total / n),
                  ...(p ? [money0(a.prevTotal ?? 0), <Delta key="d" now={a.total} prev={a.prevTotal} label="" />] : []),
                ])}
                foot={["Total", money0(t.revenue), "100%", money0(t.revenue / n), ...(p ? [money0(p.revenue), <Delta key="d" now={t.revenue} prev={p.revenue} label="" />] : [])]}
              />
            </Card>

            <SectionTitle sub={`Square sales at the counter, ${dayLabel(sq.from)} to ${dayLabel(sq.to)}: admissions paid in the studio, add-ons and retail. Net of discounts and refunds; gift card sales are left out (they are counted when used).`}>In the studio</SectionTitle>
            <Tiles>
              <Tile label="Square net sales" value={money0(sq.total)} sub={<Delta now={sq.total} prev={sq.prev?.total ?? null} label="vs before" />} />
              <Tile label="Orders" value={num(sq.orders)} sub={<Delta now={sq.orders} prev={sq.prev?.orders ?? null} label="vs before" />} />
              <Tile label="Items per order" value={sq.itemsPerOrder == null ? "--" : sq.itemsPerOrder.toFixed(1)} sub={sq.prev?.itemsPerOrder != null ? `${sq.prev.itemsPerOrder.toFixed(1)} before` : `${num(sq.items)} items sold`} />
              <Tile label="Average order" value={sq.avgOrder == null ? "--" : money2(sq.avgOrder)} sub="before discounts and refunds" />
            </Tiles>
            <Grid2>
              <Card title="Square sales by week" note="Weeks run Monday to Sunday and go through today; the lighter last bar is this week so far. The totals above stop at the end of last month.">
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={weekly} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} minTickGap={16} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} labelFormatter={(l) => `Week of ${l}`} formatter={(v, _n, item) => [`${money0(Number(v))} · ${num((item.payload as { orders: number }).orders)} orders`, "Square sales"]} />
                    <Bar dataKey="sales" fill={C.s1} radius={[3, 3, 0, 0]} maxBarSize={20}>{soFarCells(weekly)}</Bar>
                  </BarChart>
                </ResponsiveContainer>
              </Card>
              <Card title="An average day, by weekday" note="Square sales per trading day on each weekday (days with no orders, like closed days, are left out), so a weekday that happens to fall more often in the range is not favoured.">
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={[...sq.byWeekday].sort((a, b) => WEEK_ORDER.indexOf(a.day) - WEEK_ORDER.indexOf(b.day)).filter((d) => d.days > 0 && d.avgPerDay > 0).map((d) => ({ label: d.day.slice(0, 3), avg: d.avgPerDay, days: d.days }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v, _n, item) => [`${money0(Number(v))} (over ${(item.payload as { days: number }).days} days)`, "Average day"]} />
                    <Bar dataKey="avg" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </Card>
            </Grid2>
            <Card className="mb-2" title="What sells">
              <DataTable
                head={["Item", "Revenue", "Share", "Sold", "Average price"]}
                rows={sq.topItems.map((i) => [i.name, money0(i.revenue), pct(sq.total ? i.revenue / sq.total : null), num(i.quantity), i.quantity ? money2(i.revenue / i.quantity) : "--"])}
              />
            </Card>
            <Fine>Item revenue is before discounts, so shares can add up past 100% of net sales. Online bookings, courses and memberships are paid through Stripe; they are in the ledger revenue above, not in Square.</Fine>
          </>
        )}
      </ReportBody>
    </ReportPage>
  );
}
