"use client";

// Members & courses: memberships, course cohorts and gift cards.
// Data from /api/admin/reporting/members (lib/reporting/members.ts).

import Link from "next/link";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  C, Card, ChipGroup, DataTable, Fine, Filters, Grid2, LegendRow, ReportBody, ReportPage, SectionTitle, Tile, Tiles,
  axisTick, dayLabel, money0, moneyK, monthLabel, num, pct, tooltipStyle, useReport,
} from "@/components/admin/reporting/ui";
import type { MembersReport } from "@/lib/reporting/members";

const RANGES = [
  { value: 6, label: "6 months" },
  { value: 12, label: "12 months" },
];
const LOCATION_NAME: Record<string, string> = { orem: "Orem", slc: "Salt Lake City" };

export default function MembersPage() {
  const [months, setMonths] = useState(6);
  const { data, error, loading } = useReport<MembersReport>(`/api/admin/reporting/members?months=${months}`);

  const m = data?.memberships;
  const upcoming = useMemo(() => (data?.courses.cohorts ?? []).filter((c) => c.upcoming), [data]);
  const past = useMemo(() => (data?.courses.cohorts ?? []).filter((c) => !c.upcoming).reverse(), [data]);
  const seats = useMemo(() => {
    const open = upcoming.filter((c) => c.status !== "cancelled");
    return { capacity: open.reduce((s, c) => s + c.capacity, 0), enrolled: open.reduce((s, c) => s + c.enrolled, 0) };
  }, [upcoming]);
  const courseRevenue = useMemo(() => (data?.courses.enrollmentsByMonth ?? []).reduce((s, r) => s + r.revenue, 0), [data]);
  const giftTotals = useMemo(() => (data?.giftCards.byMonth ?? []).reduce((a, r) => ({ sold: a.sold + r.sold, redeemed: a.redeemed + r.redeemed }), { sold: 0, redeemed: 0 }), [data]);
  const entrancesUsed = useMemo(() => (m?.entrancesUsedByMonth ?? []).reduce((s, r) => s + r.used, 0), [m]);
  const approx = (m?.byMonth ?? []).some((r) => r.canceledApprox > 0);

  const memberChart = (m?.byMonth ?? []).map((r) => ({ label: monthLabel(r.month), Started: r.started, Canceled: r.canceled }));
  const courseChart = (data?.courses.enrollmentsByMonth ?? []).map((r) => ({ label: monthLabel(r.month), Enrollments: r.enrolled, revenue: r.revenue }));
  const giftChart = (data?.giftCards.byMonth ?? []).map((r) => ({ label: monthLabel(r.month), Sold: r.sold, Redeemed: r.redeemed }));

  return (
    <ReportPage title="Members & courses" intro="Memberships, Pyrography courses and gift cards: the money that comes in ahead of a visit. Monthly charts count the month in progress so far.">
      <Filters>
        <ChipGroup options={RANGES} value={months} onChange={setMonths} />
      </Filters>
      <ReportBody loading={loading} error={error} ready={!!data}>
        {data && m && (
          <>
            <Tiles>
              <Tile label="Active members" value={num(m.active)} sub={m.pastDue > 0 ? `plus ${num(m.pastDue)} with a failed payment` : `${num(m.totalEver)} have ever joined`} href="/admin/memberships" />
              <Tile label="Monthly value at list price" value={money0(m.listMonthlyValue)} sub="active plans at full price; coupons like the half-price first month make real charges lower" />
              <Tile label="Upcoming course seats filled" value={`${num(seats.enrolled)} of ${num(seats.capacity)}`} sub={`${pct(seats.capacity ? seats.enrolled / seats.capacity : null)} across ${num(upcoming.length)} upcoming cohorts`} href="/admin/courses" />
              <Tile label="Gift cards not yet used" value={data.giftCards.outstanding == null ? "--" : money0(data.giftCards.outstanding)} sub="owed to customers as visits; ledger account 2200" />
            </Tiles>

            <SectionTitle sub="Stripe subscriptions. Ember and Blaze, monthly or annual.">Memberships</SectionTitle>
            <Grid2>
              <Card title="Members joining and leaving" note={approx ? "Some cancellations have no cancel date from Stripe, so they are dated by the last change to the membership. Close, not exact." : "Joins by the day the subscription started; cancellations by the day Stripe set them to end."}>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={memberChart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={32} allowDecimals={false} />
                    <Tooltip {...tooltipStyle} />
                    <Bar dataKey="Started" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={24} />
                    <Bar dataKey="Canceled" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={24} />
                  </BarChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "Started", color: C.s1 }, { label: "Canceled", color: C.s2 }]} />
              </Card>
              <Card title="Members by plan" note={<>List prices: {data.memberships.plans.map((p) => `${p.name} ${money0(p.monthlyCents / 100)} a month for ${p.entrances} entrances`).join(", ")}. Entrances used in this range: {num(entrancesUsed)}.</>}>
                <DataTable
                  head={["Plan", "Billing", "Active", "Failed payment", "Canceled"]}
                  rows={m.counts.length ? m.counts.map((c) => [c.plan, c.interval === "annual" ? "Annual" : "Monthly", num(c.active), num(c.pastDue), num(c.canceled)]) : [["No memberships yet", "", "", "", ""]]}
                />
              </Card>
            </Grid2>

            <SectionTitle sub="Each cohort meets once a week for four weeks. Revenue is what confirmed students paid online.">Courses</SectionTitle>
            <Card className="mb-4" title="Upcoming cohorts">
              <CohortTable rows={upcoming} empty="No upcoming cohorts. Add one under Studio, Courses." />
            </Card>
            <Grid2>
              <Card title="Course enrollments by month" note={`${money0(courseRevenue)} paid for courses in this range, counted in the month the student enrolled.`}>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={courseChart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={32} allowDecimals={false} />
                    <Tooltip {...tooltipStyle} formatter={(v, _n, p) => [`${num(Number(v))} (${money0((p.payload as { revenue: number }).revenue)})`, "Enrollments"]} />
                    <Bar dataKey="Enrollments" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              </Card>
              <Card title="Past cohorts">
                <CohortTable rows={past} empty="No cohorts have finished yet." compact />
              </Card>
            </Grid2>

            <SectionTitle sub="Square gift cards. Selling one is not revenue yet: it becomes revenue when the card is spent on a visit.">Gift cards</SectionTitle>
            <Grid2>
              <Card title="Gift cards sold and redeemed" note={`${money0(giftTotals.sold)} sold and ${money0(giftTotals.redeemed)} redeemed in this range, from Square's daily settlements.`}>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={giftChart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={44} tickFormatter={moneyK} />
                    <Tooltip {...tooltipStyle} formatter={(v) => money0(Number(v))} />
                    <Bar dataKey="Sold" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={24} />
                    <Bar dataKey="Redeemed" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={24} />
                  </BarChart>
                </ResponsiveContainer>
                <LegendRow items={[{ label: "Sold", color: C.s1 }, { label: "Redeemed", color: C.s2 }]} />
              </Card>
              <Card title="What is still owed">
                <p className="text-2xl font-bold tabular-nums">{data.giftCards.outstanding == null ? "--" : money0(data.giftCards.outstanding)}</p>
                <p className="text-sm text-neutral-600 mt-2 max-w-md">
                  Gift cards sold and not yet spent, as the ledger carries them today (account 2200). It includes cards sold before the Square settlements in the chart begin, so it is larger than the sold minus redeemed shown here.
                </p>
              </Card>
            </Grid2>
            <Fine>
              Members and cohorts link through to <Link href="/admin/memberships" className="text-[#884A20] hover:underline">Memberships</Link> and <Link href="/admin/courses" className="text-[#884A20] hover:underline">Courses</Link> for names and details.
            </Fine>
          </>
        )}
      </ReportBody>
    </ReportPage>
  );
}

type Cohort = MembersReport["courses"]["cohorts"][number];

function CohortTable({ rows, empty, compact = false }: { rows: Cohort[]; empty: string; compact?: boolean }) {
  if (!rows.length) return <p className="text-sm text-neutral-500">{empty}</p>;
  const when = (c: Cohort) => (c.start ? `${dayLabel(c.start)}${c.end && c.end !== c.start ? ` to ${dayLabel(c.end)}` : ""}` : "No dates");
  return compact ? (
    <DataTable
      head={["Cohort", "Students", "Paid"]}
      rows={rows.map((c) => [<span key="c">{c.cohort}<span className="block text-xs text-neutral-500">{when(c)}</span></span>, `${num(c.enrolled)} of ${num(c.capacity)}`, money0(c.revenue)])}
    />
  ) : (
    <DataTable
      head={["Cohort", "Dates", "Studio", "Students", "Full", "Paid", "Waitlist"]}
      rows={rows.map((c) => [
        <span key="c">{c.cohort}<span className="block text-xs text-neutral-500">{c.course}{c.status === "cancelled" ? ", cancelled" : ""}</span></span>,
        when(c),
        LOCATION_NAME[c.location] ?? c.location,
        `${num(c.enrolled)} of ${num(c.capacity)}`,
        <FillBar key="f" value={c.capacity ? c.enrolled / c.capacity : 0} />,
        money0(c.revenue),
        num(c.waitlist),
      ])}
    />
  );
}

function FillBar({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-2 justify-end w-full">
      <span className="h-1.5 w-16 rounded-full bg-neutral-100 overflow-hidden">
        <span className="block h-full rounded-full" style={{ width: `${Math.min(100, value * 100)}%`, background: C.s1 }} />
      </span>
      <span className="w-9 text-right">{pct(value)}</span>
    </span>
  );
}
