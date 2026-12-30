"use client";

// Reporting home: "This week". Headline numbers, how full the coming days
// are, the month against its target, and the insights Claude writes each
// morning (cloud routine, see .claude/skills/refresh-dashboards). Data from
// /api/admin/reporting/week (facts + slot fill) and /api/admin/insights.

import Link from "next/link";
import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell } from "recharts";
import { vulfMono } from "@/app/fonts";
import {
  C, Card, Delta, Fine, Grid2, LegendRow, ReportBody, ReportPage, Tile, Tiles,
  axisTick, dayLabel, money0, monthLabel, num, tooltipStyle, useReport,
} from "@/components/admin/reporting/ui";

type Cmp = { now: number; prev: number; changePct: number | null };
type Facts = {
  asOf: string;
  squareSales: { last7: Cmp; monthToDate: Cmp };
  ledger: { lastFullMonth: { month: string; revenue: number; netIncome: number; ebitda: number } | null };
  bookings: {
    madeConfirmed: { last7: Cmp; last28: Cmp };
    seats: { last7: Cmp; next7: Cmp };
    cancellationRatePct: { last28: number | null; prev28: number | null };
    returning: { last28: { returning: number; confirmed: number } };
  };
  targets: null | {
    thisMonth: null | { month: string; revenueTarget: number; revenueSoFar: number; revenuePctOfTarget: number; elapsedPct: number; onPaceFor: number; neededPerDay: number | null; daysLeft: number; ebitdaTarget: number | null; ebitdaSoFar: number };
    lastFullMonth: null | { month: string; revenueTarget: number; revenueActual: number; ebitdaTarget: number | null; ebitdaActual: number };
  };
  trend: { months: { month: string; partial: boolean; revenue: number; ebitda: number }[]; sameMonthLastYear: { month: string; revenue: number } | null };
  cash: { onHand: number; operatingCashFlow: { lastFullMonth: { month: string; amount: number } | null } };
  web: null | { sessions: { last7: Cmp } };
};
type FillDay = { date: string; offered: number; seats: number; openSlots: number };
type WeekReport = { today: string; facts: Facts; fill: { days: FillDay[]; capacity: Record<string, number> } };
type Insight = { kind?: "act" | "why" | "check" | "target" | "good"; title: string; body: string; why?: string; action?: string; watch?: string; tone: "good" | "bad" | "warn" | "neutral"; tab?: string };
type Insights = { asOf: string; generatedAt: string; items: Insight[] } | null;

// Insight tab ids are fixed by the daily routine (app/api/admin/insights);
// they predate these pages, so map each to where its numbers live now.
const TAB_HREF: Record<string, { href: string; label: string }> = {
  home: { href: "/admin/reporting", label: "This week" },
  bookings: { href: "/admin/reporting/bookings", label: "Bookings" },
  marketing: { href: "/admin/reporting/marketing", label: "Marketing" },
  website: { href: "/admin/reporting/website", label: "Website" },
  pl: { href: "/admin/reporting/money", label: "Profit & cash" },
  monthly: { href: "/admin/reporting/money", label: "Profit & cash" },
  costs: { href: "/admin/reporting/money/costs", label: "Costs" },
  cash: { href: "/admin/reporting/money#cash", label: "Cash" },
  sales: { href: "/admin/reporting/money/revenue", label: "Revenue" },
  plan: { href: "/admin/reporting/money", label: "Profit & cash" },
  normalized: { href: "/admin/reporting/accountant", label: "For the accountant" },
};
const KIND_LABEL: Record<string, string> = { act: "Do this week", why: "What is behind it", check: "Worth checking", target: "Against target", good: "Working" };
const TONE_DOT: Record<string, string> = { good: "bg-green-600", bad: "bg-red-600", warn: "bg-amber-500", neutral: "bg-neutral-400" };

const cmpPrev = (c: Cmp | undefined) => (c ? c.prev : null);

export default function ThisWeekPage() {
  const week = useReport<WeekReport>("/api/admin/reporting/week");
  const insights = useReport<Insights>("/api/admin/insights");
  const f = week.data?.facts;
  const today = week.data?.today;

  const allDays = useMemo(() => (week.data?.fill.days ?? []).map((d) => ({
    ...d,
    label: dayLabel(d.date),
    weekday: new Date(d.date + "T12:00:00Z").toLocaleString("en-US", { weekday: "short", timeZone: "UTC" }),
    fill: d.offered ? d.seats / d.offered : 0,
    future: today ? d.date > today : false,
  })), [week.data, today]);
  // What each weekday usually seats: the average of its open nights over the
  // last 8 weeks, so a coming night reads against its own normal.
  const typical = useMemo(() => {
    const acc = new Map<string, { seats: number; n: number }>();
    for (const d of allDays) if (!d.future && d.offered > 0 && d.date !== today) {
      const a = acc.get(d.weekday) ?? { seats: 0, n: 0 };
      a.seats += d.seats; a.n += 1; acc.set(d.weekday, a);
    }
    return new Map([...acc].map(([k, v]) => [k, v.n ? v.seats / v.n : 0]));
  }, [allDays, today]);
  const days = allDays.filter((d) => today && d.date > addDaysClient(today, -14));
  const past7 = days.filter((d) => !d.future && today && d.date > addDaysClient(today, -7));
  const next7 = days.filter((d) => d.future && today && d.date <= addDaysClient(today, 7));
  const sumOf = (xs: typeof days, k: "seats" | "offered") => xs.reduce((s, d) => s + d[k], 0);
  const quiet = next7
    .filter((d) => d.offered > 0)
    .map((d) => ({ ...d, usual: typical.get(d.weekday) ?? 0 }))
    .sort((a, b) => (a.seats - a.usual) - (b.seats - b.usual))
    .slice(0, 3);
  const usualNext7 = next7.filter((d) => d.offered > 0).reduce((s, d) => s + (typical.get(d.weekday) ?? 0), 0);

  return (
    <ReportPage title="This week" intro={f ? <>Numbers as of {new Date(f.asOf + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })}. Sales are Square in-studio takings, bookings are online bookings, and money is the accounting ledger.</> : undefined}>
      <ReportBody loading={week.loading} error={week.error} ready={!!f}>
        {f && (
          <>
            <Tiles>
              <Tile label="In-studio sales, last 7 days" value={money0(f.squareSales.last7.now)} sub={<Delta now={f.squareSales.last7.now} prev={cmpPrev(f.squareSales.last7)} label="vs the week before" />} />
              <Tile label="Bookings made, last 7 days" value={num(f.bookings.madeConfirmed.last7.now)} sub={<Delta now={f.bookings.madeConfirmed.last7.now} prev={cmpPrev(f.bookings.madeConfirmed.last7)} label="vs the week before" />} href="/admin/reporting/bookings" />
              <Tile label="Seats booked, next 7 days" value={num(sumOf(next7, "seats"))} sub={<>booked so far; those nights usually seat about {num(usualNext7)} by the end. {num(sumOf(past7, "seats"))} sat in the last 7 days</>} href="/admin/reporting/bookings" />
              <Tile label="Cash on hand" value={money0(f.cash.onHand)} sub={f.cash.operatingCashFlow.lastFullMonth ? <>running the studio {f.cash.operatingCashFlow.lastFullMonth.amount >= 0 ? "added" : "used"} {money0(Math.abs(f.cash.operatingCashFlow.lastFullMonth.amount))} in {monthLabel(f.cash.operatingCashFlow.lastFullMonth.month, true)}</> : null} href="/admin/reporting/money#cash" />
            </Tiles>

            <MonthPace f={f} today={today!} />

            <InsightsCard data={insights.data} loading={insights.loading} />

            <Grid2>
              <Card
                title="How full each day is"
                note="Seats per day. Past days are what sat; days ahead are what is booked so far, and most bookings come in a day or two before the visit. How full each start time runs is on the Bookings page." 
              >
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={days} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={2} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={36} allowDecimals={false} />
                    <Tooltip {...tooltipStyle} formatter={(v, _n, p) => [`${num(Number(v))} seats`, (p.payload as { future: boolean }).future ? "Booked so far" : "Sat"]} labelFormatter={(l, p) => `${(p?.[0]?.payload as { weekday?: string })?.weekday ?? ""} ${l}`} />
                    {today && <ReferenceLine x={dayLabel(today)} stroke={C.muted} strokeDasharray="3 3" />}
                    <Bar dataKey="seats" radius={[4, 4, 0, 0]} maxBarSize={22}>
                      {days.map((d) => <Cell key={d.date} fill={d.future ? C.s2 : C.s1} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "Sat (past 14 days)", color: C.s1 }, { label: "Booked so far (next 14 days)", color: C.s2 }]} />
              </Card>
              <Card title="Quietest nights coming up" note="Open nights in the next 7 days furthest below what that weekday usually seats (its average over the last 8 weeks). These are where a text to past customers or a story post has the most room.">
                {quiet.length === 0 ? (
                  <p className="text-sm text-neutral-500">No open nights in the next 7 days.</p>
                ) : (
                  <ul className="divide-y divide-black/5">
                    {quiet.map((d) => (
                      <li key={d.date} className="flex items-center justify-between py-2.5 text-sm">
                        <span className="text-neutral-900">{d.weekday} {d.label}</span>
                        <span className="tabular-nums text-neutral-600">{num(d.seats)} booked so far · usually {num(d.usual)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-500`}>Cancellations, last 28 days</p>
                    <p className="tabular-nums mt-1">{f.bookings.cancellationRatePct.last28 ?? "--"}% <span className="text-neutral-500">vs {f.bookings.cancellationRatePct.prev28 ?? "--"}% before</span></p>
                  </div>
                  <div>
                    <p className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-500`}>Returning customers, last 28 days</p>
                    <p className="tabular-nums mt-1">{num(f.bookings.returning.last28.returning)} <span className="text-neutral-500">of {num(f.bookings.returning.last28.confirmed)} bookings</span></p>
                  </div>
                </div>
              </Card>
            </Grid2>
            <Fine>Every number links to its page: Bookings for seats and sources; Financials (Profit & cash, Revenue, Costs) for the ledger, targets and cash.</Fine>
          </>
        )}
      </ReportBody>
    </ReportPage>
  );
}

function addDaysClient(ymd: string, n: number) {
  const d = new Date(ymd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// The month so far: against its target when one is set, otherwise against
// last month at the same point and the same month last year.
function MonthPace({ f, today }: { f: Facts; today: string }) {
  const t = f.targets?.thisMonth;
  const month = today.slice(0, 7);
  const cur = f.trend.months.find((m) => m.month === month);
  const lastFull = f.ledger.lastFullMonth;
  const ly = f.trend.sameMonthLastYear;
  return (
    <Card
      className="mb-6"
      title={`${monthLabel(month, true)} so far`}
      action={<Link href="/admin/reporting/inputs" className="text-xs text-[#884A20] hover:underline whitespace-nowrap">{t ? "Edit target" : "Set a target"}</Link>}
    >
      {t ? (
        <>
          <div className="flex items-baseline justify-between gap-3 text-sm mb-2">
            <span><span className="text-xl font-bold tabular-nums">{money0(t.revenueSoFar)}</span> <span className="text-neutral-500">of {money0(t.revenueTarget)} revenue target</span></span>
            <span className={t.revenuePctOfTarget >= t.elapsedPct ? "text-green-700" : "text-red-600"}>{t.revenuePctOfTarget >= t.elapsedPct ? "ahead of pace" : "behind pace"}</span>
          </div>
          <div className="relative h-2.5 rounded-full bg-neutral-100 overflow-hidden" role="img" aria-label={`${Math.round(t.revenuePctOfTarget)}% of target with ${Math.round(t.elapsedPct)}% of the month gone`}>
            <div className="h-full rounded-full" style={{ width: `${Math.min(100, t.revenuePctOfTarget)}%`, background: C.s1 }} />
            <div className="absolute top-0 h-full w-0.5 bg-neutral-900" style={{ left: `${t.elapsedPct}%` }} />
          </div>
          <p className="text-xs text-neutral-500 mt-2">
            {Math.round(t.revenuePctOfTarget)}% of target with {Math.round(t.elapsedPct)}% of the month gone (the black mark).
            {t.neededPerDay != null && t.daysLeft > 0 && <> The last {t.daysLeft} days need {money0(t.neededPerDay)} a day.</>}
            {" "}The ledger fills in as payouts and payroll post, so early in the month it runs behind.
          </p>
        </>
      ) : (
        <p className="text-sm text-neutral-600">
          No target for {monthLabel(month, true)} yet. Revenue so far is {money0(cur?.revenue ?? 0)} in the ledger and {money0(f.squareSales.monthToDate.now)} in Square
          {" "}(<Delta now={f.squareSales.monthToDate.now} prev={cmpPrev(f.squareSales.monthToDate)} label="vs last month at this point" />).
          {lastFull && <> Last month did {money0(lastFull.revenue)}{ly ? <>, and {monthLabel(ly.month, true)} did {money0(ly.revenue)}</> : null}.</>}
        </p>
      )}
      {f.targets?.lastFullMonth && (
        <p className="text-xs text-neutral-500 mt-3 border-t border-black/5 pt-3">
          {monthLabel(f.targets.lastFullMonth.month, true)}: {money0(f.targets.lastFullMonth.revenueActual)} revenue against a {money0(f.targets.lastFullMonth.revenueTarget)} target
          {f.targets.lastFullMonth.ebitdaTarget != null && <>, {money0(f.targets.lastFullMonth.ebitdaActual)} EBITDA against {money0(f.targets.lastFullMonth.ebitdaTarget)}</>}.
        </p>
      )}
    </Card>
  );
}

function InsightsCard({ data, loading }: { data: Insights | undefined; loading: boolean }) {
  const when = data?.asOf ? new Date(data.asOf + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null;
  return (
    <Card
      className="mb-6"
      title="What to do about it"
      action={when ? <span className="text-xs text-neutral-500 whitespace-nowrap">Written by Claude from the {when} numbers</span> : undefined}
      note="Claude writes these every morning from the same numbers on these pages. 'Likely why' is a reading of the numbers, not a certainty; 'Watch' is the number that should move if the move works."
    >
      {loading && !data && <p className="text-sm text-neutral-400">Loading…</p>}
      {!loading && !data && <p className="text-sm text-neutral-500">No insights yet. They are written each morning at 5 AM.</p>}
      {data && (
        <ol className="divide-y divide-black/5">
          {data.items.map((it, i) => {
            const link = it.tab ? TAB_HREF[it.tab] : undefined;
            return (
              <li key={i} className="py-3 first:pt-0">
                <div className="flex items-start gap-2.5">
                  <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${TONE_DOT[it.tone] ?? TONE_DOT.neutral}`} aria-hidden />
                  <div className="min-w-0">
                    <p className="text-sm">
                      {it.kind && <span className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-500 mr-2`}>{KIND_LABEL[it.kind]}</span>}
                      <span className="font-semibold text-neutral-900">{it.title}</span>
                    </p>
                    <p className="text-sm text-neutral-700 mt-1">{it.body}</p>
                    <dl className="mt-1.5 space-y-1 text-sm">
                      {it.why && <Line label="Likely why">{it.why}</Line>}
                      {it.action && <Line label="Do">{it.action}</Line>}
                      {it.watch && <Line label="Watch">{it.watch}</Line>}
                    </dl>
                    {link && <Link href={link.href} className="inline-block mt-1.5 text-xs text-[#884A20] hover:underline">See it in {link.label}</Link>}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr] gap-2">
      <dt className={`${vulfMono.className} text-[10px] uppercase tracking-wider text-neutral-500 pt-1`}>{label}</dt>
      <dd className="text-neutral-700">{children}</dd>
    </div>
  );
}
