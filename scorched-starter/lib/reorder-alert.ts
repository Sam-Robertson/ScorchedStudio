// lib/reorder-alert.ts — server-only
//
// Sends the reorder email, once a night from the daily-report cron. It goes
// out only when something is newly due: each product and supply remembers that
// it has been emailed, and forgets once it no longer needs ordering.
import { Resend } from "resend";
import { getSupabase } from "@/lib/supabase";
import { getInventory } from "@/lib/inventory";
import { addDaysYmd, daysLeft, DEFAULT_COVER_MONTHS, suggestedOrder } from "@/lib/inventory-rules";
import { getOpenSupplies } from "@/lib/supplies";
import { reorderEmail } from "@/lib/reorder-email";
import { todayInDenverYmd } from "@/lib/timezone";

const PLACE = { orem: "Orem", slc: "Salt Lake City" };
const day = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export async function sendReorderEmail(): Promise<{ sent: boolean; subject?: string }> {
  const sb = getSupabase();
  const [{ items }, supplies, flags] = await Promise.all([
    getInventory(),
    getOpenSupplies(),
    sb.from("inventory_items").select("id, order_alerted_at").not("order_alerted_at", "is", null),
  ]);
  if (flags.error) throw flags.error;
  const alerted = new Set((flags.data ?? []).map((f) => f.id as string));

  const due = items.filter((i) => i.active && i.status === "order")
    .sort((a, b) => (daysLeft(a.onHand, a.rate) ?? Infinity) - (daysLeft(b.onHand, b.rate) ?? Infinity));
  const settled = items.filter((i) => alerted.has(i.id) && !due.includes(i)).map((i) => i.id);
  if (settled.length) {
    const { error } = await sb.from("inventory_items").update({ order_alerted_at: null }).in("id", settled);
    if (error) throw error;
  }

  const today = todayInDenverYmd();
  const email = reorderEmail(
    due.map((i) => {
      const left = daysLeft(i.onHand, i.rate);
      return { name: i.name, left: i.onHand ?? 0, runsOut: left == null ? null : day(addDaysYmd(today, left)), order: suggestedOrder(i, DEFAULT_COVER_MONTHS), isNew: !alerted.has(i.id) };
    }),
    supplies.map((s) => ({ name: s.name, place: PLACE[s.location], level: s.level, isNew: !s.alertedAt })),
    "https://www.scorchedstudio.com",
  );
  if (!email) return { sent: false };

  const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: "Scorched Studio <bookings@scorchedstudio.com>",
    to: "contact@scorchedstudio.com",
    ...email,
  });
  if (error) throw new Error(error.message);

  // Marked only after it has gone out: a failure means it is sent again
  // tomorrow, not that it is lost.
  const now = new Date().toISOString();
  const newItems = due.filter((i) => !alerted.has(i.id)).map((i) => i.id);
  const newSupplies = supplies.filter((s) => !s.alertedAt).map((s) => s.reportId);
  const marks = await Promise.all([
    ...(newItems.length ? [sb.from("inventory_items").update({ order_alerted_at: now }).in("id", newItems)] : []),
    ...(newSupplies.length ? [sb.from("equipment_reports").update({ alerted_at: now }).in("id", newSupplies)] : []),
  ]);
  for (const m of marks) if (m.error) throw m.error;
  return { sent: true, subject: email.subject };
}
