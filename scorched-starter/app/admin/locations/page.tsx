"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { vulfMono } from "@/app/fonts";
import { getAdminToken } from "@/lib/adminAuth";
import { Trash2 } from "lucide-react";
import type { BusinessHoursRecord, BlockedDateRecord } from "@/lib/supabase";
import { fixedHolidayOf, fixedHolidaysBetween } from "@/lib/booking-rules";
import { todayInDenverYmd } from "@/lib/timezone";

type LocationKey = "orem" | "slc";

type LocationRow = {
  key: LocationKey;
  name: string;
  is_bookable: boolean;
  capacity: number;
  max_party_size: number;
  address: string | null;
  phone: string | null;
  email: string | null;
  opening_estimate: string | null;
  has_password: boolean;
};

// The next occurrence of each fixed holiday, for the read-only list above
// the special dates.
function upcomingFixedHolidays(): Array<{ date: string; name: string }> {
  const today = todayInDenverYmd();
  const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  return fixedHolidaysBetween(today, nextYear).slice(0, 4);
}

// One settings topic on screen at a time. Holidays apply to every studio, so
// that tab hides the studio picker.
const TABS = [
  { id: "hours",    label: "Weekly hours" },
  { id: "holidays", label: "Holidays & closures" },
  { id: "booking",  label: "Booking" },
  { id: "contact",  label: "Contact details" },
  { id: "logins",   label: "Staff logins" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const cardCls = "rounded-2xl border border-black/10 bg-white p-5 sm:p-6";
const saveCls =
  "rounded-lg bg-[#519A70] px-5 py-2.5 text-sm text-white font-semibold hover:opacity-90 disabled:opacity-40";

const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const EMPTY_HOURS: BusinessHoursRecord[] = Array.from({ length: 7 }, (_, weekday) => ({
  location: "orem",
  weekday,
  is_open: false,
  open_time: "17:00",
  close_time: "22:00",
  updated_at: "",
})) as unknown as BusinessHoursRecord[];

const inputCls =
  "rounded-lg border border-black/20 bg-white px-3 py-2 text-sm outline-none focus:border-black/40";

// "11:00:00" or "11:00" -> "11:00 AM"
function formatClock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ampm}`;
}

export default function AdminLocationsPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    const saved = getAdminToken();
    if (!saved) { router.replace("/admin"); return; }
    setToken(saved);
  }, [router]);

  if (!token) return null;
  return <LocationsDashboard token={token} />;
}

function LocationsDashboard({ token }: { token: string }) {
  const authHeaders = { Authorization: `Bearer ${token}` };

  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [locationsLoading, setLocationsLoading] = useState(true);
  const [selected, setSelected] = useState<LocationKey>("orem");
  const [tab, setTab] = useState<TabId>("hours");

  const [hours, setHours] = useState<BusinessHoursRecord[]>([]);
  const [hoursLoading, setHoursLoading] = useState(true);
  const [hoursSaving, setHoursSaving] = useState(false);
  const [hoursError, setHoursError] = useState<string | null>(null);
  const [hoursSaved, setHoursSaved] = useState(false);
  const [hoursDirty, setHoursDirty] = useState(false);
  // Which of the booking and contact forms was just saved.
  const [savedForm, setSavedForm] = useState<"booking" | "contact" | null>(null);

  const [capacityDraft, setCapacityDraft] = useState({ capacity: "", max_party_size: "" });
  const [savingCapacity, setSavingCapacity] = useState(false);
  const [contactDraft, setContactDraft] = useState({ address: "", phone: "", email: "", opening_estimate: "" });
  const [savingContact, setSavingContact] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [settingPassword, setSettingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);

  const [blockedDates, setBlockedDates] = useState<BlockedDateRecord[]>([]);
  const [blockedLoading, setBlockedLoading] = useState(true);
  const [blockedError, setBlockedError] = useState<string | null>(null);
  const [newBlockedDate, setNewBlockedDate] = useState("");
  const [newBlockedReason, setNewBlockedReason] = useState("");
  const [newBlockedMode, setNewBlockedMode] = useState<"closed" | "hours">("closed");
  const [newBlockedOpen, setNewBlockedOpen] = useState("11:00");
  const [newBlockedClose, setNewBlockedClose] = useState("16:00");
  const [addingBlocked, setAddingBlocked] = useState(false);

  const loadLocations = useCallback(() => {
    setLocationsLoading(true);
    fetch("/api/admin/locations", { headers: authHeaders })
      .then((r) => r.json())
      .then((rows) => setLocations(rows ?? []))
      .finally(() => setLocationsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const loadHours = useCallback(() => {
    setHoursLoading(true);
    setHoursError(null);
    setHoursDirty(false);
    fetch(`/api/admin/hours?location=${selected}`, { headers: authHeaders })
      .then((r) => r.json())
      .then(({ hours: rows, error: err }) => {
        if (err) throw new Error(err);
        setHours(rows?.length ? rows : EMPTY_HOURS.map((h) => ({ ...h, location: selected })));
      })
      .catch((e) => setHoursError(e.message))
      .finally(() => setHoursLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, selected]);

  const loadBlockedDates = useCallback(() => {
    setBlockedLoading(true);
    fetch("/api/admin/blocked-dates", { headers: authHeaders })
      .then((r) => r.json())
      .then(({ blockedDates: rows, error: err }) => {
        if (err) throw new Error(err);
        setBlockedDates(rows ?? []);
      })
      .catch((e) => setBlockedError(e.message))
      .finally(() => setBlockedLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => { loadLocations(); }, [loadLocations]);
  useEffect(() => { loadHours(); setHoursSaved(false); }, [loadHours]);
  useEffect(() => { loadBlockedDates(); }, [loadBlockedDates]);

  const current = locations.find((l) => l.key === selected);

  useEffect(() => {
    if (current) {
      setCapacityDraft({ capacity: String(current.capacity), max_party_size: String(current.max_party_size) });
      setContactDraft({
        address: current.address ?? "",
        phone: current.phone ?? "",
        email: current.email ?? "",
        opening_estimate: current.opening_estimate ?? "",
      });
      setPasswordMessage(null);
      setNewPassword("");
      setLocationError(null);
      setSavedForm(null);
    }
    // Only when the studio changes: saving one form must not reset what is
    // still being typed in another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.key]);

  function updateDay(weekday: number, patch: Partial<BusinessHoursRecord>) {
    setHours((prev) => prev.map((h) => (h.weekday === weekday ? { ...h, ...patch } : h)));
    setHoursDirty(true);
    setHoursSaved(false);
  }

  async function saveHours() {
    setHoursSaving(true);
    setHoursError(null);
    setHoursSaved(false);
    try {
      const res = await fetch("/api/admin/hours", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ location: selected, hours }),
      });
      const { hours: rows, error: err } = await res.json();
      if (err) throw new Error(err);
      setHours(rows ?? []);
      setHoursSaved(true);
      setHoursDirty(false);
    } catch (e) {
      setHoursError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setHoursSaving(false);
    }
  }

  async function toggleBookable() {
    if (!current) return;
    setLocationError(null);
    const res = await fetch(`/api/admin/locations/${current.key}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ is_bookable: !current.is_bookable }),
    });
    const data = await res.json();
    if (!res.ok) { setLocationError(data.error ?? "Failed to update"); return; }
    setLocations((prev) => prev.map((l) => (l.key === current.key ? data : l)));
  }

  async function saveCapacity() {
    if (!current) return;
    setSavingCapacity(true);
    setLocationError(null);
    setSavedForm(null);
    try {
      const res = await fetch(`/api/admin/locations/${current.key}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          capacity: Number(capacityDraft.capacity) || current.capacity,
          max_party_size: Number(capacityDraft.max_party_size) || current.max_party_size,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to update");
      setLocations((prev) => prev.map((l) => (l.key === current.key ? data : l)));
      setCapacityDraft({ capacity: String(data.capacity), max_party_size: String(data.max_party_size) });
      setSavedForm("booking");
    } catch (e) {
      setLocationError(e instanceof Error ? e.message : "Failed to update");
    } finally {
      setSavingCapacity(false);
    }
  }

  async function saveContact() {
    if (!current) return;
    setSavingContact(true);
    setLocationError(null);
    setSavedForm(null);
    try {
      const res = await fetch(`/api/admin/locations/${current.key}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          address: contactDraft.address || null,
          phone: contactDraft.phone || null,
          email: contactDraft.email.trim() || null,
          opening_estimate: contactDraft.opening_estimate || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to update");
      setLocations((prev) => prev.map((l) => (l.key === current.key ? data : l)));
      setSavedForm("contact");
    } catch (e) {
      setLocationError(e instanceof Error ? e.message : "Failed to update");
    } finally {
      setSavingContact(false);
    }
  }

  async function setPassword() {
    if (!current || !newPassword) return;
    setSettingPassword(true);
    setPasswordMessage(null);
    try {
      const res = await fetch(`/api/admin/locations/${current.key}/password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ password: newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to set password");
      setPasswordMessage("Password updated.");
      setNewPassword("");
      setLocations((prev) => prev.map((l) => (l.key === current.key ? { ...l, has_password: true } : l)));
    } catch (e) {
      setPasswordMessage(e instanceof Error ? e.message : "Failed to set password");
    } finally {
      setSettingPassword(false);
    }
  }

  async function addBlockedDate(e: React.FormEvent) {
    e.preventDefault();
    if (!newBlockedDate) return;
    setAddingBlocked(true);
    setBlockedError(null);
    try {
      const res = await fetch("/api/admin/blocked-dates", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          date: newBlockedDate,
          reason: newBlockedReason,
          open_time: newBlockedMode === "hours" ? newBlockedOpen : null,
          close_time: newBlockedMode === "hours" ? newBlockedClose : null,
        }),
      });
      const { blockedDate, error: err } = await res.json();
      if (err) throw new Error(err);
      // The server upserts, so a re-added date replaces its earlier row.
      setBlockedDates((prev) =>
        [...prev.filter((b) => b.date !== blockedDate.date), blockedDate].sort((a, b) => a.date.localeCompare(b.date))
      );
      setNewBlockedDate("");
      setNewBlockedReason("");
    } catch (e) {
      setBlockedError(e instanceof Error ? e.message : "Add failed");
    } finally {
      setAddingBlocked(false);
    }
  }

  async function removeBlockedDate(date: string) {
    setBlockedError(null);
    try {
      const res = await fetch(`/api/admin/blocked-dates/${date}`, {
        method: "DELETE",
        headers: authHeaders,
      });
      const { error: err } = await res.json();
      if (err) throw new Error(err);
      setBlockedDates((prev) => prev.filter((b) => b.date !== date));
    } catch (e) {
      setBlockedError(e instanceof Error ? e.message : "Remove failed");
    }
  }

  // Past dates stay in the database but are only clutter here.
  const upcomingDates = blockedDates.filter((b) => b.date >= todayInDenverYmd());
  const sortedHours = [...hours].sort((a, b) => a.weekday - b.weekday);

  return (
    <section className="container-px py-10 sm:py-12 max-w-4xl mx-auto">
      <h1 className="h2 font-bold">Hours &amp; locations</h1>

      <nav className="mt-6 mb-8 flex gap-1 overflow-x-auto border-b border-black/10" aria-label="Location settings">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? "page" : undefined}
            className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors ${
              tab === t.id
                ? "border-[#884A20] text-neutral-900 font-semibold"
                : "border-transparent text-neutral-500 hover:text-neutral-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab !== "holidays" && (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          {locationsLoading ? (
            <p className="text-sm text-neutral-400">Loading…</p>
          ) : (
            locations.map((loc) => (
              <button
                key={loc.key}
                type="button"
                onClick={() => setSelected(loc.key)}
                aria-pressed={selected === loc.key}
                className={`rounded-full px-4 py-2 text-sm transition-colors ${
                  selected === loc.key
                    ? "bg-[#884A20] text-white font-semibold"
                    : "border border-black/15 text-neutral-600 hover:bg-neutral-50"
                }`}
              >
                {loc.name}
                {!loc.is_bookable && " (not open yet)"}
              </button>
            ))
          )}
        </div>
      )}

      {locationError && tab !== "holidays" && (
        <p className="text-sm text-red-600 bg-red-50 rounded-lg px-4 py-3 mb-6">{locationError}</p>
      )}

      {current && tab === "hours" && (
        <div>
          <p className="text-sm text-neutral-500 mb-4">
            The hours {current.name} is open in a normal week. For a one-off change, use Holidays &amp; closures.
          </p>
            {hoursError && (
              <p className="text-sm text-red-600 bg-red-50 rounded-lg px-4 py-3 mb-4">{hoursError}</p>
            )}

            {hoursLoading ? (
              <div className="flex items-center gap-2 text-sm text-neutral-400 py-8 justify-center">
                <span className="inline-block w-4 h-4 border-2 border-neutral-300 border-t-neutral-600 rounded-full animate-spin" />
                Loading hours…
              </div>
            ) : (
              <div className="rounded-2xl border border-black/10 bg-white divide-y divide-black/5">
                {sortedHours.map((day) => (
                  <div key={day.weekday} className="flex flex-wrap items-center gap-3 sm:gap-4 px-4 sm:px-5 py-3.5">
                    <label className="flex items-center gap-2 w-28 flex-shrink-0">
                      <input
                        type="checkbox"
                        checked={day.is_open}
                        onChange={(e) => updateDay(day.weekday, { is_open: e.target.checked })}
                        className="w-4 h-4 accent-[#519A70]"
                      />
                      <span className="text-sm font-medium">
                        {DAY_LABELS[day.weekday]}
                      </span>
                    </label>
                    {day.is_open ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="time"
                          value={day.open_time}
                          onChange={(e) => updateDay(day.weekday, { open_time: e.target.value })}
                          className={inputCls}
                        />
                        <span className="text-neutral-400 text-sm">to</span>
                        <input
                          type="time"
                          value={day.close_time}
                          onChange={(e) => updateDay(day.weekday, { close_time: e.target.value })}
                          className={inputCls}
                        />
                      </div>
                    ) : (
                      <span className="text-sm text-neutral-400">
                        Closed
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}

          <div className="flex items-center gap-3 mt-4">
            <button type="button" onClick={saveHours} disabled={hoursSaving || hoursLoading || !hoursDirty} className={saveCls}>
              {hoursSaving ? "Saving…" : "Save hours"}
            </button>
            {hoursDirty && !hoursSaving && <span className="text-sm text-amber-700">Unsaved changes</span>}
            {hoursSaved && <span className="text-sm text-[#519A70]">Saved</span>}
          </div>
        </div>
      )}

      {current && tab === "booking" && (
        <div className="space-y-6">
          <div className={cardCls}>
            <h2 className="text-base font-semibold">Online booking</h2>
            <p className="text-sm text-neutral-500 mt-1 mb-4">
              When this is off, customers can&apos;t book {current.name}, and the public Locations page shows it as coming
              soon. Changes apply right away.
            </p>
            <label className="inline-flex items-center gap-2 cursor-pointer select-none text-sm font-medium">
              <input
                type="checkbox"
                checked={current.is_bookable}
                onChange={toggleBookable}
                className="w-4 h-4 accent-[#519A70]"
              />
              Customers can book this studio
            </label>
          </div>

          <div className={cardCls}>
            <h2 className="text-base font-semibold mb-4">Booking limits</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block text-sm font-medium">
                Seats per time slot
                <input
                  type="number"
                  min={1}
                  className={`${inputCls} mt-1 block w-full font-normal`}
                  value={capacityDraft.capacity}
                  onChange={(e) => setCapacityDraft((s) => ({ ...s, capacity: e.target.value }))}
                />
              </label>
              <label className="block text-sm font-medium">
                Largest party in one booking
                <input
                  type="number"
                  min={1}
                  className={`${inputCls} mt-1 block w-full font-normal`}
                  value={capacityDraft.max_party_size}
                  onChange={(e) => setCapacityDraft((s) => ({ ...s, max_party_size: e.target.value }))}
                />
              </label>
            </div>
            <div className="flex items-center gap-3 mt-5">
              <button type="button" onClick={saveCapacity} disabled={savingCapacity} className={saveCls}>
                {savingCapacity ? "Saving…" : "Save limits"}
              </button>
              {savedForm === "booking" && <span className="text-sm text-[#519A70]">Saved</span>}
            </div>
          </div>
        </div>
      )}

      {current && tab === "contact" && (
        <div className={cardCls}>
          <p className="text-sm text-neutral-500 mb-5">
            Shown on the public Locations page. Contact messages and job applications for {current.name} go to this email.
          </p>
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block text-sm font-medium sm:col-span-2">
              Address
              <input
                type="text"
                className={`${inputCls} mt-1 block w-full font-normal`}
                value={contactDraft.address}
                onChange={(e) => setContactDraft((s) => ({ ...s, address: e.target.value }))}
              />
            </label>
            <label className="block text-sm font-medium">
              Phone
              <input
                type="tel"
                className={`${inputCls} mt-1 block w-full font-normal`}
                value={contactDraft.phone}
                onChange={(e) => setContactDraft((s) => ({ ...s, phone: e.target.value }))}
              />
            </label>
            <label className="block text-sm font-medium">
              Email
              <input
                type="email"
                className={`${inputCls} mt-1 block w-full font-normal`}
                value={contactDraft.email}
                onChange={(e) => setContactDraft((s) => ({ ...s, email: e.target.value }))}
              />
            </label>
            {!current.is_bookable && (
              <label className="block text-sm font-medium">
                Expected opening
                <input
                  type="text"
                  placeholder="e.g. March 2027"
                  className={`${inputCls} mt-1 block w-full font-normal`}
                  value={contactDraft.opening_estimate}
                  onChange={(e) => setContactDraft((s) => ({ ...s, opening_estimate: e.target.value }))}
                />
              </label>
            )}
          </div>
          <div className="flex items-center gap-3 mt-5">
            <button type="button" onClick={saveContact} disabled={savingContact} className={saveCls}>
              {savingContact ? "Saving…" : "Save contact details"}
            </button>
            {savedForm === "contact" && <span className="text-sm text-[#519A70]">Saved</span>}
          </div>
        </div>
      )}

      {current && tab === "logins" && (
        <div className="space-y-6">
          <div className={cardCls}>
            <h2 className="text-base font-semibold">Counter login</h2>
            <p className="text-sm text-neutral-500 mt-1 mb-4">
              The password everyone at {current.name} shares for bookings, waivers and printing.{" "}
              {current.has_password ? "A password is set. Enter a new one to replace it." : "No password is set, so staff can't log in yet."}
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                aria-label="New counter password"
                placeholder="New password, 6+ characters"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={`${inputCls} flex-1 min-w-[14rem]`}
              />
              <button type="button" onClick={setPassword} disabled={settingPassword || newPassword.length < 6} className={saveCls}>
                {settingPassword ? "Saving…" : current.has_password ? "Change password" : "Set password"}
              </button>
            </div>
            {passwordMessage && <p className="text-sm text-neutral-500 mt-2">{passwordMessage}</p>}
          </div>

          <ManagerCard key={current.key} locationKey={current.key} authHeaders={authHeaders} />
        </div>
      )}

      {tab === "holidays" && (
        <div>
          <p className="text-sm text-neutral-500 mb-4">
            Close a day, or open it with different hours. This applies to every studio. Adding a date again replaces it.
          </p>
        {blockedError && (
          <p className="text-sm text-red-600 bg-red-50 rounded-lg px-4 py-3 mb-4">{blockedError}</p>
        )}

        <form onSubmit={addBlockedDate} className={`${cardCls} flex flex-wrap items-end gap-3 mb-6`}>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">Date</label>
            <input
              type="date"
              required
              min={todayInDenverYmd()}
              value={newBlockedDate}
              onChange={(e) => setNewBlockedDate(e.target.value)}
              className={inputCls}
            />
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="block text-xs text-neutral-500 mb-1">Reason (optional)</label>
            <input
              type="text"
              placeholder="e.g. Thanksgiving"
              value={newBlockedReason}
              onChange={(e) => setNewBlockedReason(e.target.value)}
              className={`${inputCls} w-full`}
            />
          </div>
          <div>
            <label className="block text-xs text-neutral-500 mb-1">That day</label>
            <select
              value={newBlockedMode}
              onChange={(e) => setNewBlockedMode(e.target.value as "closed" | "hours")}
              className={inputCls}
            >
              <option value="closed">Closed all day</option>
              <option value="hours">Open different hours</option>
            </select>
          </div>
          {newBlockedMode === "hours" && (
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Hours</label>
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  required
                  value={newBlockedOpen}
                  onChange={(e) => setNewBlockedOpen(e.target.value)}
                  className={inputCls}
                />
                <span className="text-neutral-400 text-sm">to</span>
                <input
                  type="time"
                  required
                  value={newBlockedClose}
                  onChange={(e) => setNewBlockedClose(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>
          )}
          <button
            type="submit"
            disabled={addingBlocked}
            className={saveCls}
          >
            {addingBlocked ? "Adding…" : "Add date"}
          </button>
        </form>

        {blockedLoading ? (
          <div className="flex items-center gap-2 text-sm text-neutral-400 py-8 justify-center">
            <span className="inline-block w-4 h-4 border-2 border-neutral-300 border-t-neutral-600 rounded-full animate-spin" />
            Loading dates…
          </div>
        ) : upcomingDates.length === 0 ? (
          <p className="text-sm text-neutral-400">No extra closures or special hours coming up.</p>
        ) : (
          <div className="rounded-2xl border border-black/10 bg-white divide-y divide-black/5">
            {upcomingDates.map((b) => (
              <div key={b.date} className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5">
                <div>
                  <p className="text-sm font-medium">
                    {new Date(b.date + "T12:00:00").toLocaleDateString("en-US", {
                      weekday: "short", month: "short", day: "numeric", year: "numeric",
                    })}
                  </p>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    {fixedHolidayOf(b.date)
                      ? `Closed (${fixedHolidayOf(b.date)}, every year)`
                      : b.open_time && b.close_time
                        ? `Open ${formatClock(b.open_time)} to ${formatClock(b.close_time)}`
                        : "Closed"}
                    {b.reason && ` · ${b.reason}`}
                  </p>
                </div>
                <button
                  onClick={() => removeBlockedDate(b.date)}
                  aria-label={`Remove special date ${b.date}`}
                  className="p-2 rounded-lg text-neutral-400 hover:text-red-500 hover:bg-red-50"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="rounded-2xl border border-black/10 bg-neutral-50 px-4 sm:px-5 py-3.5 mt-6">
          <p className="text-sm font-semibold mb-2">Closed every year, all locations</p>
          <ul className="text-xs text-neutral-500 space-y-1">
            {upcomingFixedHolidays().map((h) => (
              <li key={h.date}>
                {h.name} · {new Date(h.date + "T12:00:00").toLocaleDateString("en-US", {
                  weekday: "short", month: "short", day: "numeric", year: "numeric",
                })}
              </li>
            ))}
          </ul>
          <p className="text-xs text-neutral-400 mt-2">These are built in and cannot be reopened here.</p>
        </div>

        </div>
      )}
    </section>
  );
}

// ── Manager login ────────────────────────────────────────────────────────────
// One manager per location, with their own password (separate from the
// counter password above). Logging in with it opens Staff codes for this
// location's employees. Saved through the staff-codes setup route, which
// checks the password doesn't clash with any other login.

type ManagerInfo = {
  staff: { id: string; name: string; location: LocationKey | null }[];
  locations: { key: LocationKey; manager_staff_id: string | null; has_manager_password: boolean }[];
};

function ManagerCard({ locationKey, authHeaders }: { locationKey: LocationKey; authHeaders: Record<string, string> }) {
  const auth = authHeaders.Authorization;
  const [info, setInfo] = useState<ManagerInfo | null>(null);
  const [managerId, setManagerId] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(() => {
    fetch("/api/admin/staff-codes", { headers: { Authorization: auth } })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error ?? r.statusText);
        setInfo(data);
        const loc = (data as ManagerInfo).locations.find((l) => l.key === locationKey);
        setManagerId(loc?.manager_staff_id ?? "");
      })
      .catch((e) => setMessage(e instanceof Error ? e.message : String(e)));
  }, [auth, locationKey]);

  useEffect(() => { load(); }, [load]);

  const loc = info?.locations.find((l) => l.key === locationKey);
  const here = (info?.staff ?? []).filter((s) => s.location === locationKey);
  const changedManager = managerId !== (loc?.manager_staff_id ?? "");
  const needsPassword = !!managerId && !loc?.has_manager_password && !password;

  async function save() {
    setSaving(true);
    setMessage(null);
    const body: Record<string, unknown> = { type: "location", key: locationKey };
    if (changedManager) body.managerStaffId = managerId || null;
    if (password) body.managerPassword = password;
    const res = await fetch("/api/admin/staff-codes/setup", {
      method: "PATCH",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    setMessage(res.ok ? "Manager saved." : data.error ?? "Couldn't save.");
    if (res.ok) {
      setPassword("");
      load();
    }
  }

  return (
    <div className={cardCls}>
      <h2 className="text-base font-semibold">Manager login</h2>
      <p className="text-sm text-neutral-500 mt-1 mb-4">
        One person per studio, with their own password. They see everything the counter login does, plus Staff codes.
      </p>
      {!info ? (
        <p className={`${vulfMono.className} text-xs text-neutral-400`}>{message ?? "Loading…"}</p>
      ) : (
        <div className="space-y-3">
          <select aria-label="Manager" className={`${inputCls} w-full`} value={managerId} onChange={(e) => setManagerId(e.target.value)}>
            <option value="">No manager</option>
            {here.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          {here.length === 0 && (
            <p className="text-xs text-neutral-400">
              No employees are assigned to this location yet. Assign them on the Staff codes page.
            </p>
          )}
          {managerId && (
            <input
              type="password"
              placeholder={loc?.has_manager_password ? "Manager password (set; type to replace)" : "Manager password, 8+ characters"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              className={`${inputCls} w-full`}
            />
          )}
          <button
            onClick={save}
            disabled={saving || needsPassword || (!changedManager && !password) || (!!password && password.length < 8)}
            className={saveCls}
          >
            {saving ? "Saving…" : "Save manager"}
          </button>
          {needsPassword && <p className="text-xs text-amber-700">Set a password so the manager can log in.</p>}
          {message && <p className="text-xs text-neutral-500">{message}</p>}
        </div>
      )}
    </div>
  );
}
