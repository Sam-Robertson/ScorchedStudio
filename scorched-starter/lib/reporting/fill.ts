// lib/reporting/fill.ts (server-only)
//
// How full the studio was: confirmed seats against the seats the booking page
// offered. The booking system caps each start time at the location's
// capacity (20 at Orem), and start times run every 30 minutes for 90-minute
// sessions, so "full" here means a start time sold out, not the room. Only
// start times that were actually open count: business hours, holidays and
// blocked dates come from the same getSlotsForDate the booking page uses.
// Hours are today's hours applied to past dates, which is close enough while
// the schedule has stayed the same.
import { getSlotsForDate, MAX_CAPACITY } from "@/lib/booking-utils";
import { getLocations } from "@/lib/locations";
import { eachDay, slotMinutes, weekdayOf, type LocationKey, type ReportBooking } from "@/lib/reporting/common";

export type FillDay = { date: string; offered: number; seats: number; openSlots: number };
export type FillCell = { weekday: string; slot: string; offered: number; seats: number; nights: number };
export type FillReport = {
  capacity: Record<string, number>; // seats per start time, by location
  days: FillDay[];
  cells: FillCell[]; // weekday x start time, over the range
  slots: string[]; // every start time that was open at some point, in order
  seatsOutsideHours: number; // booked at a time today's hours do not offer
};

export async function buildFill(bookings: ReportBooking[], start: string, end: string, location: LocationKey | null): Promise<FillReport> {
  const all = await getLocations();
  const locs = all.filter((l) => (location ? l.key === location : true)).map((l) => ({ key: l.key as LocationKey, capacity: l.capacity || MAX_CAPACITY }));
  const capacity = Object.fromEntries(locs.map((l) => [l.key, l.capacity]));

  // Seats booked per location, date and start time.
  const booked = new Map<string, number>();
  for (const b of bookings) {
    if (b.status !== "confirmed" || b.date < start || b.date > end) continue;
    if (location && b.location !== location) continue;
    const k = `${b.location}|${b.date}|${b.time_slot}`;
    booked.set(k, (booked.get(k) ?? 0) + b.party_size);
  }

  const days: FillDay[] = [];
  const cells = new Map<string, FillCell>();
  const slotSet = new Set<string>();
  let inHours = 0;
  const dates = eachDay(start, end);
  for (const date of dates) {
    let offered = 0, seats = 0, openSlots = 0;
    const weekday = weekdayOf(date);
    for (const loc of locs) {
      const slots = await getSlotsForDate(date, loc.key);
      for (const slot of slots) {
        const s = booked.get(`${loc.key}|${date}|${slot}`) ?? 0;
        offered += loc.capacity;
        seats += s;
        openSlots += 1;
        slotSet.add(slot);
        const ck = `${weekday}|${slot}`;
        const cell = cells.get(ck) ?? { weekday, slot, offered: 0, seats: 0, nights: 0 };
        cell.offered += loc.capacity;
        cell.seats += s;
        cell.nights += 1;
        cells.set(ck, cell);
      }
    }
    inHours += seats;
    days.push({ date, offered, seats, openSlots });
  }
  const totalBooked = [...booked.values()].reduce((a, b) => a + b, 0);

  return {
    capacity,
    days,
    cells: [...cells.values()],
    slots: [...slotSet].sort((a, b) => slotMinutes(a) - slotMinutes(b)),
    seatsOutsideHours: totalBooked - inHours,
  };
}
