"use client";

// Bookings: when people come, how far ahead they book, where they heard about
// us, and who comes back. Data from /api/admin/reporting/bookings
// (lib/reporting/bookings.ts).

import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { vulfMono } from "@/app/fonts";
import {
  C, Card, ChipGroup, DataTable, Delta, FilterDivider, Filters, Fine, Grid2, LegendRow, ReportBody, ReportPage, SectionTitle, Tile, Tiles,
  axisTick, monthLabel, num, pct, tooltipStyle, useReport,
} from "@/components/admin/reporting/ui";
import type { BookingsReport } from "@/lib/reporting/bookings";

const RANGES = [
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
  { value: 180, label: "180 days" },
];
const LOCATIONS = [
  { value: "all", label: "All studios" },
  { value: "orem", label: "Orem" },
  { value: "slc", label: "Salt Lake City" },
];
const DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_LONG: Record<string, string> = { Mon: "Mondays", Tue: "Tuesdays", Wed: "Wednesdays", Thu: "Thursdays", Fri: "Fridays", Sat: "Saturdays", Sun: "Sundays" };

export default function BookingsReportPage() {
  const [days, setDays] = useState(90);
  const [location, setLocation] = useState("all");
  const qs = new URLSearchParams({ days: String(days), ...(location !== "all" ? { location } : {}) });
  const { data, error, loading } = useReport<BookingsReport>(`/api/admin/reporting/bookings?${qs}`);

  const now = data?.totals.now, prev = data?.totals.prev;
  const openDays = useMemo(() => (data?.weekdays ?? []).filter((w) => w.nights > 0).sort((a, b) => DAY_ORDER.indexOf(a.weekday) - DAY_ORDER.indexOf(b.weekday)), [data]);
  const nightsOpen = openDays.reduce((s, w) => s + w.nights, 0);
  const seatsPerNight = nightsOpen ? openDays.reduce((s, w) => s + w.seatsPerNight * w.nights, 0) / nightsOpen : 0;
  const quietest = [...openDays].sort((a, b) => a.seatsPerNight - b.seatsPerNight)[0];
  const busiest = [...openDays].sort((a, b) => b.seatsPerNight - a.seatsPerNight)[0];
  const capacityText = data ? Object.entries(data.capacity).filter(([k]) => location === "all" || k === location).map(([k, v]) => `${v} at ${k === "slc" ? "Salt Lake City" : "Orem"}`).join(" and ") : "";

  return (
    <ReportPage title="Bookings" intro="Online bookings. Bookings made are counted on the day they were made; seats on the day of the visit. Holidays and closed days are left out of every per-night figure.">
      <Filters>
        <ChipGroup options={RANGES} value={days} onChange={setDays} />
        <FilterDivider />
        <ChipGroup options={LOCATIONS} value={location} onChange={setLocation} />
      </Filters>
      <ReportBody loading={loading} error={error} ready={!!data}>
        {data && now && prev && (
          <>
            <Tiles>
              <Tile label="Bookings made" value={num(now.made)} sub={<Delta now={now.made} prev={prev.made} label={`vs the ${days} days before`} />} />
              <Tile label="Seats that sat" value={num(now.seats)} sub={<Delta now={now.seats} prev={prev.seats} label={`vs the ${days} days before`} />} />
              <Tile label="Seats per open night" value={seatsPerNight.toFixed(1)} sub={busiest && quietest ? <>{DAY_LONG[busiest.weekday]} {busiest.seatsPerNight.toFixed(0)}, {DAY_LONG[quietest.weekday]} {quietest.seatsPerNight.toFixed(0)}</> : null} />
              <Tile label="Returning customers" value={pct(now.made ? now.returning / now.made : null)} sub={<>{num(now.returning)} of {num(now.made)} bookings, <Delta now={now.made ? now.returning / now.made : 0} prev={prev.made ? prev.returning / prev.made : null} format="points" label="vs before" /></>} />
            </Tiles>

            <Grid2>
              <Card title="Seats per night, by weekday" note={`Average seats on each open night over the last ${days} days. Quiet nights are where a two-for-one or a text to past customers has the most room.`}>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={openDays.map((w) => ({ label: w.weekday, seats: w.seatsPerNight, nights: w.nights }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={32} />
                    <Tooltip {...tooltipStyle} formatter={(v, _n, p) => [`${Number(v).toFixed(1)} seats a night (${(p.payload as { nights: number }).nights} nights)`, "Average"]} />
                    <Bar dataKey="seats" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={40} />
                  </BarChart>
                </ResponsiveContainer>
              </Card>
              <Card title="How far ahead people book" note={`Days between making the booking and the visit, for bookings made in the last ${days} days. Half book within ${now.medianLead ?? "--"} day${now.medianLead === 1 ? "" : "s"}, so a promotion for a quiet night works best sent a day or two before.`}>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={data.lead} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} width={32} allowDecimals={false} />
                    <Tooltip {...tooltipStyle} formatter={(v) => [num(Number(v)), "Bookings"]} />
                    <Bar dataKey="count" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={40} />
                  </BarChart>
                </ResponsiveContainer>
              </Card>
            </Grid2>

            <Heatmap data={data} capacityText={capacityText} days={days} />

            <SectionTitle sub="What customers picked on the booking form, for bookings made in the range. Cancelled is the share of that source's bookings that were later cancelled.">Where customers heard about us</SectionTitle>
            <Card className="mb-6">
              <DataTable
                head={["Source", "Bookings", "Share", "Guests", "Avg party", "Cancelled", "Returning"]}
                rows={data.sources.map((s) => [
                  s.source,
                  num(s.bookings),
                  pct(now.made ? s.bookings / now.made : null),
                  num(s.guests),
                  s.avgParty.toFixed(1),
                  pct(s.cancelRate),
                  num(s.returning),
                ])}
              />
            </Card>

            <SectionTitle sub="Bookings made each month, and how many came from customers who had booked before. The last bar is the month so far.">Month by month</SectionTitle>
            <Card className="mb-6">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={data.months.map((m) => ({ label: monthLabel(m.month) + (m.partial ? "*" : ""), New: m.made - m.returning, Returning: m.returning, seats: m.seats }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke={C.grid} vertical={false} />
                  <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} width={36} allowDecimals={false} />
                  <Tooltip {...tooltipStyle} />
                  <Bar dataKey="New" stackId="m" fill={C.s1} stroke={C.surface} strokeWidth={2} maxBarSize={36} />
                  <Bar dataKey="Returning" stackId="m" fill={C.s2} stroke={C.surface} strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
              <LegendRow items={[{ label: "First booking", color: C.s1 }, { label: "Booked before", color: C.s2 }]} />
            </Card>

            <Tiles cols={3}>
              <Tile label="Cancelled" value={pct(now.cancelRate, 1)} sub={<Delta now={now.cancelRate ?? 0} prev={prev.cancelRate} format="points" invert label="vs before" />} />
              <Tile label="Average party" value={now.avgParty == null ? "--" : now.avgParty.toFixed(1)} sub={prev.avgParty != null ? `${prev.avgParty.toFixed(1)} the ${days} days before` : undefined} />
              <Tile label="Booked within" value={now.medianLead == null ? "--" : `${now.medianLead} day${now.medianLead === 1 ? "" : "s"}`} sub="half of all bookings, made to visit" />
            </Tiles>
            <Fine>
              A customer is the same person when the email or the phone number matches. &quot;Returning&quot; means they had a confirmed booking made on an earlier day, at either studio.
              {data.seatsOutsideHours > 0 && <> {num(data.seatsOutsideHours)} seats were booked at a time today&apos;s hours no longer offer and are left out of the per-night figures.</>}
            </Fine>
          </>
        )}
      </ReportBody>
    </ReportPage>
  );
}

// Weekday x start time. Shade = seats per night at that start time, scaled to
// the busiest cell in view; the tooltip adds the share of its seats.
function Heatmap({ data, capacityText, days }: { data: BookingsReport; capacityText: string; days: number }) {
  const rows = DAY_ORDER.filter((d) => data.heat.some((h) => h.weekday === d));
  const max = Math.max(0.01, ...data.heat.map((h) => h.seatsPerNight));
  const cell = (d: string, s: string) => data.heat.find((h) => h.weekday === d && h.slot === s);
  return (
    <Card
      className="mb-6"
      title="Busy and quiet start times"
      note={<>Average seats booked at each start time on an open night, over the last {days} days. Darker is busier. Each start time takes up to {capacityText}, and sessions overlap, so no start time is close to full yet: the busiest averages {max.toFixed(1)}.</>}
    >
      <div className="overflow-x-auto">
        <table className="text-xs tabular-nums border-separate" style={{ borderSpacing: 2 }}>
          <thead>
            <tr>
              <th />
              {data.slots.map((s) => <th key={s} className={`${vulfMono.className} font-normal text-[10px] text-neutral-500 px-1 pb-1 whitespace-nowrap`}>{s.replace(":00", "").replace(" PM", "p").replace(" AM", "a")}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d}>
                <th className="text-left font-normal text-neutral-600 pr-2">{d}</th>
                {data.slots.map((s) => {
                  const c = cell(d, s);
                  if (!c) return <td key={s} className="w-10 h-8 rounded" aria-label={`${d} ${s}: closed`} />;
                  const t = c.seatsPerNight / max;
                  return (
                    <td
                      key={s}
                      title={`${DAY_LONG[d]} ${s}: ${c.seatsPerNight.toFixed(1)} seats a night (${pct(c.fill)} of seats) over ${c.nights} nights`}
                      className="w-10 h-8 rounded text-center"
                      style={{
                        background: `color-mix(in oklch, var(--rep-1) ${Math.round(8 + t * 82)}%, var(--rep-heat-0))`,
                        color: t > 0.55 ? "#fff" : "var(--rep-ink)",
                      }}
                    >
                      {c.seatsPerNight >= 0.05 ? c.seatsPerNight.toFixed(1) : ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
