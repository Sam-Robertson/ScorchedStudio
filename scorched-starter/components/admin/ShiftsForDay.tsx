"use client";

// components/admin/ShiftsForDay.tsx
// Staff shifts (synced from Square) on the admin bookings calendar. Admin
// role only: /api/admin/shifts is requireAdmin, so callers must not enable
// this for location or marketing logins.
import { useCallback, useEffect, useState } from "react";
import { vulfMono } from "@/app/fonts";
import type { ScheduleShiftWithStaff } from "@/lib/supabase";
import { fmtShiftTime, monthShiftWindow, shiftLocation } from "@/lib/shift-days";

// Loads published shifts for a calendar month (m is 1-12). Does nothing while
// `enabled` is false.
export function useMonthShifts(token: string, y: number, m: number, enabled: boolean) {
  const [shifts, setShifts] = useState<ScheduleShiftWithStaff[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");

  const load = useCallback(async () => {
    if (!enabled) return;
    const { start, end } = monthShiftWindow(y, m);
    try {
      const res = await fetch(
        `/api/admin/shifts?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setShifts(res.ok ? await res.json() : []);
    } catch {
      setShifts([]);
    }
  }, [token, y, m, enabled]);

  useEffect(() => {
    if (!enabled) {
      setShifts([]);
      return;
    }
    setShifts([]);
    load();
  }, [load, enabled]);

  const sync = useCallback(async () => {
    if (!enabled) return;
    setSyncing(true);
    setSyncMessage("");
    try {
      const res = await fetch("/api/admin/shifts/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        const result = await res.json();
        setSyncMessage(`Synced ${result.shiftsSynced} shifts`);
        await load();
      } else {
        setSyncMessage("Sync failed");
      }
    } catch {
      setSyncMessage("Sync failed");
    }
    setSyncing(false);
  }, [token, enabled, load]);

  return { shifts, syncing, syncMessage, sync };
}

// The selected day's shifts, listed above that day's bookings.
export default function ShiftsForDay({ shifts }: { shifts: ScheduleShiftWithStaff[] }) {
  if (shifts.length === 0) return null;
  return (
    <div className="mb-4">
      <p className={`${vulfMono.className} text-[10px] uppercase tracking-wide text-neutral-400 mb-1.5`}>
        Working
      </p>
      <ul className="rounded-2xl border border-black/10 bg-white divide-y divide-black/5">
        {shifts.map((s) => {
          const start = fmtShiftTime(s.start_at);
          const end = fmtShiftTime(s.end_at);
          const location = shiftLocation(s);
          return (
            <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-2">
              <div className="min-w-0">
                <p className="text-sm font-medium truncate">{s.staff_name ?? "Unassigned"}</p>
                {(s.job_title || location) && (
                  <p className={`${vulfMono.className} text-[10px] text-neutral-500 truncate`}>
                    {[s.job_title, location?.name].filter(Boolean).join(", ")}
                  </p>
                )}
              </div>
              <p className={`${vulfMono.className} text-xs text-neutral-500 shrink-0`}>
                {start}
                {end && ` - ${end}`}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
