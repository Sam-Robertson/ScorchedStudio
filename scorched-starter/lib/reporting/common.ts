// lib/reporting/common.ts (server-only)
//
// Shared by the report builders behind /admin/reporting: loading bookings,
// calling the existing accounting report handlers in process, and date math
// in the studio's calendar (America/Denver). Every builder returns aggregates
// only; customer names, emails and phones never leave the server.
import { NextRequest } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { denverDateKey, todayInDenverYmd } from "@/lib/timezone";

export { todayInDenverYmd, denverDateKey };

export type LocationKey = "orem" | "slc";

/** The columns the reports read. Email and phone only to tell customers apart. */
export type ReportBooking = {
  id: string;
  date: string; // session date, YYYY-MM-DD
  time_slot: string; // "7:30 PM"
  party_size: number;
  status: "confirmed" | "cancelled";
  created_at: string;
  location: LocationKey;
  referral_source: string | null;
  amount_paid: number | null;
  email: string | null;
  phone: string | null;
  made: string; // Denver day the booking was made
};

/** Every booking, paged past Supabase's 1000-row cap. Small table (~1k rows). */
export async function loadBookings(location: LocationKey | null = null): Promise<ReportBooking[]> {
  const PAGE = 1000;
  const out: ReportBooking[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = getSupabase()
      .from("bookings")
      .select("id, date, time_slot, party_size, status, created_at, location, referral_source, amount_paid, email, phone")
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (location) q = q.eq("location", location);
    const { data, error } = await q;
    if (error) throw error;
    for (const b of data ?? []) out.push({ ...(b as Omit<ReportBooking, "made">), made: denverDateKey(b.created_at) });
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/**
 * Which bookings belong to the same customer: same email OR same phone,
 * transitively. Same rule as lib/report-facts.js, so "returning" means one
 * thing everywhere: a booking whose customer had a confirmed booking made
 * on an earlier day.
 */
export function returningFlags(bookings: ReportBooking[]): Map<string, boolean> {
  const confirmed = bookings.filter((b) => b.status === "confirmed").sort((a, b) => a.created_at.localeCompare(b.created_at));
  const parent = confirmed.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; };
  const normPhone = (p: string | null) => { if (!p) return null; let d = p.replace(/\D/g, ""); if (d.length === 11 && d.startsWith("1")) d = d.slice(1); return d.length >= 7 ? d : null; };
  const byEmail = new Map<string, number>(), byPhone = new Map<string, number>();
  confirmed.forEach((b, i) => {
    const email = (b.email || "").toLowerCase().trim();
    if (email) { const p = byEmail.get(email); if (p == null) byEmail.set(email, i); else union(p, i); }
    const phone = normPhone(b.phone);
    if (phone) { const p = byPhone.get(phone); if (p == null) byPhone.set(phone, i); else union(p, i); }
  });
  const firstSeen = new Map<number, string>();
  confirmed.forEach((b, i) => { const g = find(i); if (!firstSeen.has(g)) firstSeen.set(g, b.made); });
  const out = new Map<string, boolean>();
  confirmed.forEach((b, i) => out.set(b.id, (firstSeen.get(find(i)) ?? b.made) < b.made));
  return out;
}

/** Customer group id per confirmed booking (for counting unique customers). */
export function customerIds(bookings: ReportBooking[]): Map<string, number> {
  const confirmed = bookings.filter((b) => b.status === "confirmed");
  const parent = confirmed.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const seen = new Map<string, number>();
  confirmed.forEach((b, i) => {
    for (const key of [(b.email || "").toLowerCase().trim(), (b.phone || "").replace(/\D/g, "").slice(-10)]) {
      const usable = key.includes("@") || key.length >= 7;
      if (!usable) continue;
      const p = seen.get(key);
      if (p == null) seen.set(key, i); else { const ra = find(p), rb = find(i); if (ra !== rb) parent[rb] = ra; }
    }
  });
  const out = new Map<string, number>();
  confirmed.forEach((b, i) => out.set(b.id, find(i)));
  return out;
}

// ── Dates (calendar days, no time zone drift: noon UTC anchors) ─────────────
export function addDays(ymd: string, n: number): string {
  const d = new Date(ymd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
}
export function eachDay(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export function weekdayOf(ymd: string): (typeof WEEKDAYS)[number] {
  return WEEKDAYS[new Date(ymd + "T12:00:00Z").getUTCDay()];
}
export function monthOf(ymd: string): string {
  return ymd.slice(0, 7);
}
/** The `count` months ending with `last` (YYYY-MM), oldest first. */
export function monthsEnding(last: string, count: number): string[] {
  const [y, m] = last.split("-").map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}
export function prevMonth(ym: string): string {
  return monthsEnding(ym, 2)[0];
}
export function daysInMonth(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
/** "7:30 PM" -> minutes after midnight, for sorting time slots. */
export function slotMinutes(slot: string): number {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(slot.trim());
  if (!m) return 0;
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === "PM") h += 12;
  return h * 60 + Number(m[2]);
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

// ── Existing report handlers, called in process with the caller's session ───
type Handler = (req: NextRequest) => Promise<Response>;
export async function callRoute<T = unknown>(req: NextRequest, handler: Handler, path: string): Promise<T> {
  const res = await handler(new NextRequest(new URL(path, req.url), { headers: req.headers }));
  if (!res.ok) throw new Error(`${path} returned ${res.status}`);
  return res.json() as Promise<T>;
}

/** Shapes of the accounting report routes this reporting reads. */
export type PlMonth = { period_month: string; revenue: number; cogs: number; gross_profit: number; operating_expenses: number; ebitda: number; depreciation: number; interest: number; net_income: number };
export type PlLine = { period_month: string; code: string; name: string; type: string; amount: number };
export type PlReport = { months: PlMonth[]; lines: PlLine[]; dataStartsAt: string };

export function parseLocation(v: string | null): LocationKey | null {
  return v === "orem" || v === "slc" ? v : null;
}
