// lib/shift-days.ts
// Timezone-safe helpers for showing Square staff shifts on the admin bookings
// calendar (formerly the standalone /admin/schedule page).
//
// Square gives real timestamptz values with the shift location's actual UTC
// offset baked in. We never bucket those by the browser's local timezone;
// everything here is computed against STUDIO_TIMEZONE explicitly, since a
// bare UTC day-of-week miscalculation elsewhere has burned this app before.

import { STUDIO_TIMEZONE } from "@/lib/timezone";
import type { ScheduleShiftWithStaff } from "@/lib/supabase";

export type Ymd = { y: number; m: number; d: number };

export function ymdInTimezone(date: Date, timeZone: string = STUDIO_TIMEZONE): Ymd {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { y: get("year"), m: get("month"), d: get("day") };
}

// "YYYY-MM-DD", the same shape bookings use for their date column.
export function dateKey({ y, m, d }: Ymd) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// The studio calendar day a shift starts on, as "YYYY-MM-DD".
export function shiftDateKey(shift: Pick<ScheduleShiftWithStaff, "start_at">) {
  return dateKey(ymdInTimezone(new Date(shift.start_at)));
}

function daysInMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// An ISO instant at UTC midnight of the given calendar date, offset by
// paddingDays. Used only to build a query window wide enough to contain
// every timezone's version of that date (max real-world offset is +-14h),
// never to render anything.
function paddedInstant({ y, m, d }: Ymd, paddingDays: number) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + paddingDays);
  return dt.toISOString();
}

// Query window for a calendar month (m is 1-12), padded a day on each side.
// Results still have to be bucketed with shiftDateKey; shifts from the
// neighbouring months simply fall outside the visible cells.
export function monthShiftWindow(y: number, m: number) {
  const total = daysInMonth(y, m);
  return {
    start: paddedInstant({ y, m, d: 1 }, -1),
    end: paddedInstant({ y, m, d: total }, 2),
  };
}

export function fmtShiftTime(iso: string | null) {
  if (!iso) return null;
  return new Date(iso).toLocaleTimeString("en-US", {
    timeZone: STUDIO_TIMEZONE,
    hour: "numeric",
    minute: "2-digit",
  });
}

// Square location ids we know, mirroring SQUARE_LOCATION_MAP in
// lib/accounting/revenue-job.ts (server-only, so it can't be imported here).
const SQUARE_LOCATIONS: Record<string, { key: "orem" | "slc"; name: string }> = {
  L09CTRSJRPFWY: { key: "orem", name: "Orem" },
  LMS374DMDYN8S: { key: "slc", name: "Salt Lake City" },
};

export function shiftLocation(shift: Pick<ScheduleShiftWithStaff, "square_location_id">) {
  return SQUARE_LOCATIONS[shift.square_location_id] ?? null;
}

export function staffFirstName(name: string | null) {
  return name?.trim().split(/\s+/)[0] || "Unassigned";
}

export function staffInitials(name: string | null) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts.map((p) => p[0]!.toUpperCase()).slice(0, 2).join("");
}

// Group shifts by studio day, sorted by start time within each day.
export function groupShiftsByDay(shifts: ScheduleShiftWithStaff[]) {
  const map: Record<string, ScheduleShiftWithStaff[]> = {};
  for (const shift of shifts) {
    const key = shiftDateKey(shift);
    (map[key] ??= []).push(shift);
  }
  for (const list of Object.values(map)) {
    list.sort((a, b) => a.start_at.localeCompare(b.start_at));
  }
  return map;
}

// Distinct staff working a day, in shift order (one person can have two shifts).
export function staffForDay(shifts: ScheduleShiftWithStaff[]) {
  const seen = new Set<string>();
  const names: Array<string | null> = [];
  for (const s of shifts) {
    if (seen.has(s.square_team_member_id)) continue;
    seen.add(s.square_team_member_id);
    names.push(s.staff_name);
  }
  return names;
}
