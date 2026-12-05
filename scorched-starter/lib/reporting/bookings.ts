// lib/reporting/bookings.ts (server-only)
//
// The Bookings report: how full each start time runs, which nights are quiet,
// how far ahead people book, where they hear about us, and who comes back.
// Bookings made are counted by the Denver day they were made; seats by the
// session date. "Returning" has one meaning everywhere (lib/reporting/common
// returningFlags, same rule as the daily insights' facts).
import { buildFill } from "@/lib/reporting/fill";
import {
  addDays, daysBetween, loadBookings, median, monthOf, monthsEnding, returningFlags, round2, todayInDenverYmd, WEEKDAYS,
  type LocationKey, type ReportBooking,
} from "@/lib/reporting/common";

type Window = { start: string; end: string };

export type BookingsReport = {
  asOf: string;
  window: Window;
  prevWindow: Window;
  capacity: Record<string, number>;
  totals: Record<"now" | "prev", {
    made: number; // confirmed bookings made in the window
    seats: number; // seats that sat (session date in the window)
    avgParty: number | null;
    cancelRate: number | null; // share of bookings made in the window later cancelled
    medianLead: number | null; // days between booking and visit
    returning: number; // of `made`, how many from a customer who booked before
    fill: number | null; // seats / seats offered over open start times
  }>;
  heat: { weekday: string; slot: string; fill: number; seatsPerNight: number; nights: number }[];
  slots: string[];
  weekdays: { weekday: string; nights: number; seatsPerNight: number; fill: number | null }[];
  lead: { label: string; count: number }[];
  sources: { source: string; bookings: number; guests: number; avgParty: number; cancelRate: number; returning: number }[];
  months: { month: string; partial: boolean; made: number; seats: number; returning: number }[];
  seatsOutsideHours: number;
};

const LEAD_BUCKETS = [
  { label: "Same day", max: 0 },
  { label: "1 to 2 days", max: 2 },
  { label: "3 to 7 days", max: 7 },
  { label: "8 to 30 days", max: 30 },
  { label: "More than 30", max: Infinity },
];

export async function buildBookingsReport(days: number, location: LocationKey | null): Promise<BookingsReport> {
  const today = todayInDenverYmd();
  const window = { start: addDays(today, -(days - 1)), end: today };
  const prevWindow = { start: addDays(window.start, -days), end: addDays(window.start, -1) };

  const all = await loadBookings();
  const isReturning = returningFlags(all); // across both studios: a customer is a customer
  const bookings = location ? all.filter((b) => b.location === location) : all;

  const [fillNow, fillPrev] = await Promise.all([
    buildFill(bookings, window.start, window.end, location),
    buildFill(bookings, prevWindow.start, prevWindow.end, location),
  ]);

  const in_ = (d: string, w: Window) => d >= w.start && d <= w.end;
  const totalsFor = (w: Window, fill: typeof fillNow) => {
    const made = bookings.filter((b) => in_(b.made, w));
    const confirmed = made.filter((b) => b.status === "confirmed");
    const sat = bookings.filter((b) => b.status === "confirmed" && in_(b.date, w));
    const offered = fill.days.reduce((s, d) => s + d.offered, 0);
    const inHours = fill.days.reduce((s, d) => s + d.seats, 0);
    return {
      made: confirmed.length,
      seats: sat.reduce((s, b) => s + b.party_size, 0),
      avgParty: confirmed.length ? round2(confirmed.reduce((s, b) => s + b.party_size, 0) / confirmed.length) : null,
      cancelRate: made.length ? made.filter((b) => b.status === "cancelled").length / made.length : null,
      medianLead: median(confirmed.map((b) => Math.max(0, daysBetween(b.made, b.date)))),
      returning: confirmed.filter((b) => isReturning.get(b.id)).length,
      fill: offered ? inHours / offered : null,
    };
  };

  // Weekday x start time: seats per night and fill, over open nights only.
  const heat = fillNow.cells.map((c) => ({
    weekday: c.weekday,
    slot: c.slot,
    fill: c.offered ? c.seats / c.offered : 0,
    seatsPerNight: c.nights ? round2(c.seats / c.nights) : 0,
    nights: c.nights,
  }));
  const weekdays = WEEKDAYS.map((weekday) => {
    const open = fillNow.days.filter((d) => d.offered > 0 && weekdayOfDate(d.date) === weekday);
    const seats = open.reduce((s, d) => s + d.seats, 0), offered = open.reduce((s, d) => s + d.offered, 0);
    return { weekday, nights: open.length, seatsPerNight: open.length ? round2(seats / open.length) : 0, fill: offered ? seats / offered : null };
  });

  const confirmedMade = bookings.filter((b) => b.status === "confirmed" && in_(b.made, window));
  const lead = LEAD_BUCKETS.map((bk, i) => ({
    label: bk.label,
    count: confirmedMade.filter((b) => {
      const d = Math.max(0, daysBetween(b.made, b.date));
      const min = i === 0 ? -Infinity : LEAD_BUCKETS[i - 1].max;
      return d > min && d <= bk.max;
    }).length,
  }));

  const bySource = new Map<string, ReportBooking[]>();
  for (const b of bookings) if (in_(b.made, window)) {
    const k = b.referral_source?.trim() || "Not recorded";
    bySource.set(k, [...(bySource.get(k) ?? []), b]);
  }
  const sources = [...bySource].map(([source, list]) => {
    const conf = list.filter((b) => b.status === "confirmed");
    const guests = conf.reduce((s, b) => s + b.party_size, 0);
    return {
      source,
      bookings: conf.length,
      guests,
      avgParty: conf.length ? round2(guests / conf.length) : 0,
      cancelRate: list.length ? list.filter((b) => b.status === "cancelled").length / list.length : 0,
      returning: conf.filter((b) => isReturning.get(b.id)).length,
    };
  }).filter((s) => s.bookings > 0).sort((a, b) => b.bookings - a.bookings);

  // Twelve months for the trend, whatever the window.
  const currentMonth = monthOf(today);
  const months = monthsEnding(currentMonth, 12).map((month) => {
    const made = bookings.filter((b) => b.status === "confirmed" && monthOf(b.made) === month);
    return {
      month,
      partial: month === currentMonth,
      made: made.length,
      seats: bookings.filter((b) => b.status === "confirmed" && monthOf(b.date) === month && b.date <= today).reduce((s, b) => s + b.party_size, 0),
      returning: made.filter((b) => isReturning.get(b.id)).length,
    };
  }).filter((m, i, arr) => m.made > 0 || m.seats > 0 || arr.slice(0, i).some((x) => x.made > 0));

  return {
    asOf: today,
    window,
    prevWindow,
    capacity: fillNow.capacity,
    totals: { now: totalsFor(window, fillNow), prev: totalsFor(prevWindow, fillPrev) },
    heat,
    slots: fillNow.slots,
    weekdays,
    lead,
    sources,
    months,
    seatsOutsideHours: fillNow.seatsOutsideHours,
  };
}

function weekdayOfDate(ymd: string) {
  return WEEKDAYS[new Date(ymd + "T12:00:00Z").getUTCDay()];
}
