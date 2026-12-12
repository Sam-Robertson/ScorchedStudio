"use client";

// Website: Google Analytics traffic next to the real bookings.
// Data from /api/admin/reporting/website (lib/reporting/website.ts).

import { useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  C, Card, ChipGroup, DataTable, Delta, Fine, Filters, Grid2, LegendRow, ReportBody, ReportPage, SectionTitle, ShareBars, Tile, Tiles,
  axisTick, dayLabel, money0, monthLabel, num, pct, tooltipStyle, useReport,
} from "@/components/admin/reporting/ui";
import type { WebsiteReport } from "@/lib/reporting/website";

const RANGES = [
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
  { value: 365, label: "12 months" },
];

const CHANNEL_NOTES: Record<string, string> = {
  "Organic Search": "Google and Bing results",
  Direct: "typed address or an untagged link (texts, DMs, some apps)",
  "Paid Social": "Instagram, Facebook and TikTok ads",
  "Organic Social": "unpaid Instagram, TikTok and Facebook links",
  "AI Assistant": "ChatGPT and similar",
};

type Connected = Extract<WebsiteReport, { connected: true }>;

export default function WebsitePage() {
  const [days, setDays] = useState(30);
  const { data, error, loading } = useReport<WebsiteReport>(`/api/admin/reporting/website?days=${days}`);
  const r = data && data.connected ? (data as Connected) : null;

  const weeks = useMemo(() => (r?.weeks ?? []).map((w) => ({ label: dayLabel(w.week), Sessions: w.sessions, Bookings: w.bookings })), [r]);

  return (
    <ReportPage title="Website" intro="Visits to scorchedstudio.com from Google Analytics, next to the bookings they turn into. GA counts what browsers report, so it misses some visits and bookings; the booking system is the real count.">
      <Filters>
        <ChipGroup options={RANGES} value={days} onChange={setDays} />
      </Filters>
      <ReportBody loading={loading} error={error} ready={!!data}>
        {data && !data.connected && (
          <Card title="Google Analytics isn't connected">
            <p className="text-sm text-neutral-600">{data.reason}</p>
          </Card>
        )}
        {r && <Body r={r} weeks={weeks} />}
      </ReportBody>
    </ReportPage>
  );
}

function Body({ r, weeks }: { r: Connected; weeks: { label: string; Sessions: number; Bookings: number }[] }) {
  const t = r.totals, p = r.prevTotals;
  const engagement = t.sessions ? t.engaged / t.sessions : null;
  const prevEngagement = p && p.sessions ? p.engaged / p.sessions : null;
  const conversion = t.sessions ? r.bookings.gaSaw / t.sessions : null;
  const trackedLate = r.trackingSince.events != null && r.trackingSince.events > r.range.start;
  const organic = r.channels.find((c) => c.channel === "Organic Search");
  const paid = r.channels.find((c) => c.channel === "Paid Social");
  const totalSessions = r.channels.reduce((s, c) => s + c.sessions, 0);
  const since = (d: string | null) => (d ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");
  const monthsNote = `Monthly data from GA, covering ${r.months.map((m) => monthLabel(m, true)).join(", ")}, so a range that starts mid-month includes that whole month.`;

  return (
    <>
      <Tiles>
        <Tile label="Visits (sessions)" value={num(t.sessions)} sub={<Delta now={t.sessions} prev={p ? p.sessions : null} />} />
        <Tile label="Engaged visits" value={pct(engagement)} sub={engagement != null && prevEngagement != null ? <Delta now={engagement} prev={prevEngagement} format="points" /> : "visits that lasted 10s+, viewed 2+ pages or booked"} />
        <Tile
          label="Bookings GA saw"
          value={num(r.bookings.gaSaw)}
          sub={<>the booking system has {num(r.bookings.realTracked)} made {trackedLate ? <>since tracking began {since(r.trackingSince.events)}</> : "in this range"}{r.bookings.gaSaw > r.bookings.realTracked ? ". GA counts each time a confirmation page loads, so it runs high" : ""}</>}
        />
        <Tile label="Visits that booked" value={pct(conversion, 1)} sub={trackedLate ? <>GA bookings per visit; it only counted bookings from {since(r.trackingSince.events)}, so this reads low</> : "bookings GA saw per visit"} />
      </Tiles>

      {organic && paid && paid.sessions > 0 && (
        <Card className="mb-6" title="Ad visits rarely book on the spot">
          <p className="text-sm text-neutral-700">
            Paid Social brought {num(paid.sessions)} visits and {num(paid.keyEvents)} booking{paid.keyEvents === 1 ? "" : "s"} or other actions during those visits ({pct(paid.sessions ? paid.keyEvents / paid.sessions : null, 1)}).
            Google search brought {num(organic.sessions)} visits and {num(organic.keyEvents)} ({pct(organic.sessions ? organic.keyEvents / organic.sessions : null, 1)}).
            Some people who tap an ad come back later and book another way, which GA cannot connect, so ads may do better than this shows; the Marketing page has bookings by what customers said.
          </p>
        </Card>
      )}

      <Card className="mb-6" title="Visits and bookings by week" note="Weeks start on Monday. Bookings are the ones GA saw, from the confirmation page; the first and last weeks may be partial.">
        <ResponsiveContainer width="100%" height={240}>
          <ComposedChart data={weeks} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} minTickGap={16} />
            <YAxis yAxisId="s" tick={axisTick} axisLine={false} tickLine={false} width={44} />
            <Tooltip {...tooltipStyle} formatter={(v, n) => [num(Number(v)), n]} labelFormatter={(l) => `Week of ${l}`} />
            <Bar yAxisId="s" dataKey="Sessions" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={28} />
          </ComposedChart>
        </ResponsiveContainer>
        <ResponsiveContainer width="100%" height={120}>
          <ComposedChart data={weeks} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} minTickGap={16} />
            <YAxis tick={axisTick} axisLine={false} tickLine={false} width={44} allowDecimals={false} />
            <Tooltip {...tooltipStyle} formatter={(v) => [num(Number(v)), "Bookings GA saw"]} labelFormatter={(l) => `Week of ${l}`} />
            <Line dataKey="Bookings" stroke={C.s2} strokeWidth={2} dot={{ r: 3, fill: C.s2 }} />
          </ComposedChart>
        </ResponsiveContainer>
        <LegendRow items={[{ label: "Visits", color: C.s1 }, { label: "Bookings GA saw", color: C.s2 }]} />
      </Card>

      <Grid2>
        <Card title="Where visits come from" note="GA's grouping. Actions per 100 visits shows which channel brings people who book or buy, not just people.">
          <DataTable
            head={["Channel", "Visits", "Share", "Actions", "Actions per 100 visits"]}
            rows={r.channels.map((c) => [
              <span key={c.channel} title={CHANNEL_NOTES[c.channel]}>{c.channel}{CHANNEL_NOTES[c.channel] && <span className="block text-xs text-neutral-500">{CHANNEL_NOTES[c.channel]}</span>}</span>,
              num(c.sessions),
              pct(totalSessions ? c.sessions / totalSessions : null),
              num(c.keyEvents),
              c.sessions ? ((c.keyEvents / c.sessions) * 100).toFixed(1) : "--",
            ])}
          />
        </Card>
        <Card
          title="What visitors did"
          note={<>Events the site sends GA when something happens. Value is what GA was told it was worth: the amount paid online, or the studio fee a reservation collects at the door.{r.events.every((e) => e.prev == null) && <> GA started counting these on {since(r.trackingSince.events)}, so there is no earlier period to compare.</>}</>}
        >
          <DataTable
            head={["Action", "Count", "Period before", "Value"]}
            rows={r.events.map((e) => [e.label, num(e.count), e.prev == null ? "--" : num(e.prev), e.value ? money0(e.value) : "--"])}
          />
        </Card>
      </Grid2>

      <SectionTitle sub={monthsNote}>Pages, sources and places</SectionTitle>
      <Grid2>
        <Card title="Most viewed pages" note="Bounce is the share of visitors who left without engaging. High on a page people land on is normal; high on a page they chose to open is worth a look.">
          <DataTable
            head={["Page", "Views", "Visitors", "Bounce", "Time each"]}
            rows={r.pages.map((pg) => [<span key={pg.path} className="break-all">{pg.path}</span>, num(pg.views), num(pg.visitors), pct(pg.bounce), `${Math.round(pg.secondsPerVisitor)}s`])}
          />
        </Card>
        <Card title="Exact sources" note="The site or app each visit started from, as source / medium.">
          <DataTable
            head={["Source", "Visits", "Actions"]}
            rows={r.sources.map((s) => [<span key={s.source} className="break-all">{s.source}</span>, num(s.sessions), num(s.keyEvents)])}
          />
        </Card>
      </Grid2>
      <Grid2>
        <Card
          title="Where visitors are"
          note={`GA's best guess from the network. "On cellular, location unknown" groups Phoenix, Denver, Englewood CO and Tempe, where the big mobile carriers' gateways sit: a Utah phone on cellular data is placed there, and most of those visits are local.`}
        >
          <ShareBars rows={r.cities.map((c) => ({ label: c.city, value: c.sessions }))} />
        </Card>
        <Card title="Phones and computers">
          <ShareBars rows={r.devices.map((d) => ({ label: d.device[0].toUpperCase() + d.device.slice(1), value: d.sessions, extra: <span className="text-neutral-400"> · {num(d.keyEvents)} actions</span> }))} color={C.s2} />
        </Card>
      </Grid2>
      <Fine>
        Range {dayLabel(r.range.start)} to {dayLabel(r.range.end)}{p ? <>, compared with {dayLabel(r.prevRange.start)} to {dayLabel(r.prevRange.end)}</> : <>; GA&apos;s data here starts {since(r.trackingSince.sessions)}, so there is no full earlier period to compare</>}.
        {" "}Yesterday and today fill in during the day, so the last days run light.
      </Fine>
    </>
  );
}
