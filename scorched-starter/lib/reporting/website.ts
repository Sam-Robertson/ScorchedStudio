// lib/reporting/website.ts (server-only)
//
// The Website report at /admin/reporting/website: Google Analytics traffic
// (lib/ga-report.ts) next to the real bookings, so it is clear how much GA
// catches. Comparisons with the period before are left out (null) whenever
// that period starts before GA was tracking the thing being compared:
// sessions from the first day in the daily report, events from the first day
// a booking_confirmed event arrived.
import { webReport } from "@/lib/ga-report";
import { addDays, loadBookings, todayInDenverYmd } from "@/lib/reporting/common";

type Row = (string | number)[];

const CARRIER_GATEWAYS: Record<string, string> = { Phoenix: "Arizona", Tempe: "Arizona", Denver: "Colorado", Englewood: "Colorado" };
export const CARRIER_LABEL = "On cellular, location unknown";

export const EVENT_LABELS: Record<string, string> = {
  booking_confirmed: "Bookings",
  purchase: "Online payments",
  course_enrolled: "Course enrollments",
  membership_started: "Memberships started",
  contact_submitted: "Contact messages",
  job_application: "Job applications",
  newsletter_signup: "Newsletter signups",
  begin_checkout: "Checkouts started",
};

export type WebsiteReport =
  | { connected: false; reason: string }
  | {
      connected: true;
      range: { start: string; end: string; days: number };
      prevRange: { start: string; end: string };
      trackingSince: { sessions: string | null; events: string | null };
      totals: { sessions: number; engaged: number; newUsers: number; users: number; keyEvents: number };
      prevTotals: { sessions: number; engaged: number; keyEvents: number | null } | null; // null: GA was not tracking yet
      bookings: { gaSaw: number; prevGaSaw: number | null; real: number; realTracked: number; trackedFrom: string | null };
      weeks: { week: string; sessions: number; engaged: number; bookings: number }[];
      channels: { channel: string; sessions: number; keyEvents: number }[];
      events: { name: string; label: string; count: number; value: number; prev: number | null }[];
      months: string[]; // months the monthly-only lists cover
      sources: { source: string; sessions: number; keyEvents: number }[];
      pages: { path: string; views: number; visitors: number; bounce: number; secondsPerVisitor: number }[];
      cities: { city: string; sessions: number; keyEvents: number }[];
      devices: { device: string; sessions: number; keyEvents: number }[];
    };

const num = (v: string | number) => Number(v) || 0;

/** Monday of the week a date falls in, so weeks line up with how the studio thinks. */
function weekOf(ymd: string): string {
  const d = new Date(ymd + "T12:00:00Z");
  const back = (d.getUTCDay() + 6) % 7;
  return addDays(ymd, -back);
}

function addMonthKeys(start: string, end: string): string[] {
  const out: string[] = [];
  let [y, m] = start.slice(0, 7).split("-").map(Number);
  const last = end.slice(0, 7);
  for (;;) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    out.push(k);
    if (k >= last) break;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

export async function buildWebsiteReport(days: number): Promise<WebsiteReport> {
  const end = todayInDenverYmd();
  const start = addDays(end, -(days - 1));
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -(days - 1));

  let docs: Record<string, Row[]>;
  try {
    const names = ["daily", "channels", "events", "sources", "pages", "cities", "devices"];
    const got = await Promise.all(names.map((n) => webReport(n)));
    docs = Object.fromEntries(names.map((n, i) => [n, got[i].rows]));
  } catch (e) {
    const msg = (e as Error).message || "";
    return { connected: false, reason: /not set/.test(msg) ? "GA_PROPERTY_ID and GA_SERVICE_ACCOUNT_JSON are not set on the site." : "Google Analytics did not answer. Try again in a few minutes." };
  }

  const inRange = (d: string, s: string, e: string) => d >= s && d <= e;

  // daily: [date, sessions, activeUsers, newUsers, screenPageViews, engagedSessions, keyEvents, eventCount, userEngagementDuration]
  const daily = docs.daily;
  const sessionsSince = daily.length ? daily.map((r) => String(r[0])).sort()[0] : null;
  const sumDaily = (s: string, e: string) => {
    const t = { sessions: 0, engaged: 0, newUsers: 0, users: 0, keyEvents: 0 };
    for (const r of daily) if (inRange(String(r[0]), s, e)) {
      t.sessions += num(r[1]); t.users += num(r[2]); t.newUsers += num(r[3]); t.engaged += num(r[5]); t.keyEvents += num(r[6]);
    }
    return t;
  };
  const totals = sumDaily(start, end);

  // events: [date, eventName, eventCount, eventValue]
  const events = docs.events;
  const eventsSince = events.filter((r) => r[1] === "booking_confirmed" && num(r[2]) > 0).map((r) => String(r[0])).sort()[0] ?? null;
  const prevEventsOk = eventsSince != null && eventsSince <= prevStart;
  const prevSessionsOk = sessionsSince != null && sessionsSince <= prevStart;
  const prev = sumDaily(prevStart, prevEnd);

  const eventTotals = (s: string, e: string) => {
    const m = new Map<string, { count: number; value: number }>();
    for (const r of events) if (inRange(String(r[0]), s, e)) {
      const k = String(r[1]);
      const cur = m.get(k) ?? { count: 0, value: 0 };
      cur.count += num(r[2]); cur.value += num(r[3]);
      m.set(k, cur);
    }
    return m;
  };
  const evNow = eventTotals(start, end), evPrev = eventTotals(prevStart, prevEnd);

  // Weekly series (sessions from daily, bookings from events).
  const weekMap = new Map<string, { sessions: number; engaged: number; bookings: number }>();
  for (const r of daily) if (inRange(String(r[0]), start, end)) {
    const w = weekOf(String(r[0]));
    const cur = weekMap.get(w) ?? { sessions: 0, engaged: 0, bookings: 0 };
    cur.sessions += num(r[1]); cur.engaged += num(r[5]);
    weekMap.set(w, cur);
  }
  for (const r of events) if (r[1] === "booking_confirmed" && inRange(String(r[0]), start, end)) {
    const w = weekOf(String(r[0]));
    const cur = weekMap.get(w) ?? { sessions: 0, engaged: 0, bookings: 0 };
    cur.bookings += num(r[2]);
    weekMap.set(w, cur);
  }
  const weeks = [...weekMap].map(([week, v]) => ({ week, ...v })).sort((a, b) => a.week.localeCompare(b.week));

  // channels: [date, channel, sessions, activeUsers, keyEvents]
  const ch = new Map<string, { sessions: number; keyEvents: number }>();
  for (const r of docs.channels) if (inRange(String(r[0]), start, end)) {
    const k = String(r[1]);
    const cur = ch.get(k) ?? { sessions: 0, keyEvents: 0 };
    cur.sessions += num(r[2]); cur.keyEvents += num(r[4]);
    ch.set(k, cur);
  }
  const channels = [...ch].map(([channel, v]) => ({ channel, ...v })).sort((a, b) => b.sessions - a.sessions);

  // Monthly-only documents cover every month the range touches, whole.
  const months = addMonthKeys(start, end);
  const inMonths = (r: Row) => months.includes(String(r[0]));
  const fold = <T extends Record<string, number>>(rows: Row[], key: (r: Row) => string, pick: (r: Row) => T) => {
    const m = new Map<string, T>();
    for (const r of rows) if (inMonths(r)) {
      const k = key(r);
      const add = pick(r);
      const cur = m.get(k);
      if (!cur) m.set(k, { ...add });
      else for (const f of Object.keys(add) as (keyof T)[]) (cur[f] as number) += add[f] as number;
    }
    return m;
  };

  // sources: [yearMonth, sourceMedium, sessions, activeUsers, keyEvents]
  const sources = [...fold(docs.sources, (r) => String(r[1]), (r) => ({ sessions: num(r[2]), keyEvents: num(r[4]) }))]
    .map(([source, v]) => ({ source, ...v })).sort((a, b) => b.sessions - a.sessions).slice(0, 12);

  // pages: [yearMonth, pagePath, views, activeUsers, bounceRate, userEngagementDuration]
  const pageAcc = fold(docs.pages.filter((r) => !String(r[1]).startsWith("/admin")), (r) => String(r[1]), (r) => ({ views: num(r[2]), visitors: num(r[3]), bounceW: num(r[4]) * num(r[3]), seconds: num(r[5]) }));
  const pages = [...pageAcc].map(([path, v]) => ({ path, views: v.views, visitors: v.visitors, bounce: v.visitors ? v.bounceW / v.visitors : 0, secondsPerVisitor: v.visitors ? v.seconds / v.visitors : 0 }))
    .sort((a, b) => b.views - a.views).slice(0, 15);

  // cities: [yearMonth, city, region, sessions, activeUsers, keyEvents]. Phones on
  // cellular data exit through carrier gateways GA places in these cities.
  const cityName = (r: Row) => (CARRIER_GATEWAYS[String(r[1])] === String(r[2]) ? CARRIER_LABEL : String(r[1]) === "(not set)" ? "Unknown" : `${r[1]}, ${r[2]}`);
  const cities = [...fold(docs.cities, cityName, (r) => ({ sessions: num(r[3]), keyEvents: num(r[5]) }))]
    .map(([city, v]) => ({ city, ...v })).sort((a, b) => b.sessions - a.sessions).slice(0, 12);

  // devices: [yearMonth, deviceCategory, sessions, activeUsers, keyEvents]
  const devices = [...fold(docs.devices, (r) => String(r[1]), (r) => ({ sessions: num(r[2]), keyEvents: num(r[4]) }))]
    .map(([device, v]) => ({ device, ...v })).sort((a, b) => b.sessions - a.sessions);

  // Real confirmed bookings made in the range, to show how much GA catches.
  const bookings = await loadBookings();
  const madeBetween = (s: string) => bookings.filter((b) => b.status === "confirmed" && b.made >= s && b.made <= end).length;
  const real = madeBetween(start);
  // Only the part of the range GA was counting bookings in, for a fair match.
  const trackedFrom = eventsSince == null ? null : eventsSince > start ? eventsSince : start;
  const realTracked = trackedFrom ? madeBetween(trackedFrom) : 0;

  const eventNames = new Set([...Object.keys(EVENT_LABELS), ...evNow.keys()]);
  return {
    connected: true,
    range: { start, end, days },
    prevRange: { start: prevStart, end: prevEnd },
    trackingSince: { sessions: sessionsSince, events: eventsSince },
    totals,
    prevTotals: prevSessionsOk ? { sessions: prev.sessions, engaged: prev.engaged, keyEvents: prevEventsOk ? prev.keyEvents : null } : null,
    bookings: { gaSaw: evNow.get("booking_confirmed")?.count ?? 0, prevGaSaw: prevEventsOk ? evPrev.get("booking_confirmed")?.count ?? 0 : null, real, realTracked, trackedFrom },
    weeks,
    channels,
    events: [...eventNames]
      .map((name) => ({ name, label: EVENT_LABELS[name] ?? name, count: evNow.get(name)?.count ?? 0, value: Math.round((evNow.get(name)?.value ?? 0) * 100) / 100, prev: prevEventsOk ? evPrev.get(name)?.count ?? 0 : null }))
      .filter((e) => e.count > 0 || (e.prev ?? 0) > 0)
      .sort((a, b) => b.count - a.count),
    months,
    sources,
    pages,
    cities,
    devices,
  };
}
