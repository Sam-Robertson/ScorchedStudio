// lib/reporting/members.ts (server-only)
//
// The Members & courses report: memberships, course cohorts and gift cards.
// Aggregates only; no member or student names, emails or phones leave here.
//
// What each number can and cannot say:
// - Memberships are the Stripe subscriptions mirrored in `memberships`. Stripe
//   payouts reach the ledger as one daily settlement (lib/stripe-revenue.ts)
//   that does not split memberships from bookings and courses, so there is no
//   record of what each member was actually charged. Monthly value is
//   therefore list price (annual plans as a twelfth), and coupons such as the
//   half-price first month (lib/membership-offer.ts) make real charges lower.
// - A cancellation is dated by cancel_at when Stripe set one, otherwise by the
//   row's last update, which is close to but not exactly the cancel date.
// - Gift cards: Square reports gift card sales and redemptions in each daily
//   settlement (revenue_settlements); the outstanding balance is ledger
//   account 2200 on the balance sheet.
import { NextRequest } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { GET as balanceGET } from "@/app/api/admin/accounting/reports/balance-sheet/route";
import { callRoute, monthsEnding, round2, todayInDenverYmd, denverDateKey } from "@/lib/reporting/common";

export type MembersReport = {
  asOf: string;
  months: string[]; // the trailing months the per-month series cover, oldest first
  memberships: {
    plans: { key: string; name: string; monthlyCents: number; annualCents: number; entrances: number }[];
    counts: { plan: string; interval: string; active: number; pastDue: number; canceled: number }[];
    active: number;
    pastDue: number;
    listMonthlyValue: number; // dollars, active + past due, list price
    byMonth: { month: string; started: number; canceled: number; canceledApprox: number }[];
    entrancesUsedByMonth: { month: string; used: number }[];
    totalEver: number;
  };
  courses: {
    cohorts: {
      course: string;
      cohort: string;
      location: string;
      start: string | null;
      end: string | null;
      status: string;
      upcoming: boolean;
      capacity: number;
      enrolled: number;
      revenue: number; // dollars, confirmed enrollments
      refunded: number;
      cancelled: number;
      waitlist: number;
      priceCents: number;
    }[];
    enrollmentsByMonth: { month: string; enrolled: number; revenue: number }[];
  };
  giftCards: {
    outstanding: number | null; // account 2200 today
    byMonth: { month: string; sold: number; redeemed: number }[];
  };
};

type BalanceRows = { rows: { code: string; name: string; type: string; balance: number }[] };

export async function buildMembersReport(req: NextRequest, monthCount: number): Promise<MembersReport> {
  const today = todayInDenverYmd();
  const months = monthsEnding(today.slice(0, 7), monthCount);
  const first = months[0];
  const sb = getSupabase();

  const [plansRes, membersRes, ledgerRes, cohortsRes, enrollRes, waitRes, giftRes, balance] = await Promise.all([
    sb.from("membership_plans").select("key, name, price_monthly_cents, price_annual_cents, entrances_per_period"),
    sb.from("memberships").select("plan_key, billing_interval, status, created_at, cancel_at, updated_at"),
    sb.from("membership_entrance_ledger").select("delta, created_at").lt("delta", 0).gte("created_at", `${first}-01`),
    sb.from("course_cohorts").select("id, label, location, capacity, status, price_cents, courses(name), course_sessions(session_date)"),
    sb.from("course_enrollments").select("cohort_id, status, amount_paid_cents, created_at"),
    sb.from("course_waitlist").select("cohort_id"),
    sb.from("revenue_settlements").select("settle_date, gift_card_sales, gift_card_redeemed").gte("settle_date", `${first}-01`),
    callRoute<BalanceRows>(req, balanceGET, `/api/admin/accounting/reports/balance-sheet?asOf=${today}`).catch(() => null),
  ]);
  for (const r of [plansRes, membersRes, ledgerRes, cohortsRes, enrollRes, waitRes, giftRes]) if (r.error) throw r.error;

  // ── Memberships ───────────────────────────────────────────────────────────
  const plans = (plansRes.data ?? []).map((p) => ({ key: p.key, name: p.name, monthlyCents: p.price_monthly_cents, annualCents: p.price_annual_cents, entrances: p.entrances_per_period }));
  const planByKey = new Map(plans.map((p) => [p.key, p]));
  const members = membersRes.data ?? [];
  const countKey = (p: string, i: string) => `${p}|${i}`;
  const counts = new Map<string, { plan: string; interval: string; active: number; pastDue: number; canceled: number }>();
  let listMonthlyCents = 0;
  const byMonth = new Map(months.map((m) => [m, { month: m, started: 0, canceled: 0, canceledApprox: 0 }]));
  for (const m of members) {
    const k = countKey(m.plan_key, m.billing_interval);
    const c = counts.get(k) ?? { plan: planByKey.get(m.plan_key)?.name ?? m.plan_key, interval: m.billing_interval, active: 0, pastDue: 0, canceled: 0 };
    if (m.status === "active") c.active += 1;
    else if (m.status === "past_due") c.pastDue += 1;
    else if (m.status === "canceled") c.canceled += 1;
    counts.set(k, c);
    if (m.status === "active" || m.status === "past_due") {
      const plan = planByKey.get(m.plan_key);
      if (plan) listMonthlyCents += m.billing_interval === "annual" ? plan.annualCents / 12 : plan.monthlyCents;
    }
    if (m.status === "incomplete") continue;
    const started = byMonth.get(denverDateKey(m.created_at).slice(0, 7));
    if (started) started.started += 1;
    if (m.status === "canceled") {
      const at = m.cancel_at ?? m.updated_at;
      const row = byMonth.get(denverDateKey(at).slice(0, 7));
      if (row) { row.canceled += 1; if (!m.cancel_at) row.canceledApprox += 1; }
    }
  }
  const used = new Map(months.map((m) => [m, 0]));
  for (const l of ledgerRes.data ?? []) {
    const k = denverDateKey(l.created_at).slice(0, 7);
    if (used.has(k)) used.set(k, (used.get(k) ?? 0) - l.delta);
  }
  const countRows = [...counts.values()];

  // ── Courses ───────────────────────────────────────────────────────────────
  type CohortRow = { id: string; label: string; location: string; capacity: number; status: string; price_cents: number; courses: { name: string } | { name: string }[] | null; course_sessions: { session_date: string }[] | null };
  const enrollments = enrollRes.data ?? [];
  const waitByCohort = new Map<string, number>();
  for (const w of waitRes.data ?? []) waitByCohort.set(w.cohort_id, (waitByCohort.get(w.cohort_id) ?? 0) + 1);
  const cohorts = ((cohortsRes.data ?? []) as CohortRow[]).map((c) => {
    const dates = (c.course_sessions ?? []).map((s) => s.session_date).sort();
    const mine = enrollments.filter((e) => e.cohort_id === c.id);
    const confirmed = mine.filter((e) => e.status === "confirmed");
    const course = Array.isArray(c.courses) ? c.courses[0]?.name : c.courses?.name;
    const end = dates[dates.length - 1] ?? null;
    return {
      course: course ?? "Course",
      cohort: c.label,
      location: c.location,
      start: dates[0] ?? null,
      end,
      status: c.status,
      upcoming: c.status !== "cancelled" && c.status !== "completed" && (end == null || end >= today),
      capacity: c.capacity,
      enrolled: confirmed.length,
      revenue: round2(confirmed.reduce((s, e) => s + e.amount_paid_cents, 0) / 100),
      refunded: mine.filter((e) => e.status === "refunded").length,
      cancelled: mine.filter((e) => e.status === "cancelled").length,
      waitlist: waitByCohort.get(c.id) ?? 0,
      priceCents: c.price_cents,
    };
  }).sort((a, b) => (a.start ?? "9999").localeCompare(b.start ?? "9999"));
  const enrollByMonth = new Map(months.map((m) => [m, { month: m, enrolled: 0, revenue: 0 }]));
  for (const e of enrollments) {
    if (e.status !== "confirmed") continue;
    const row = enrollByMonth.get(denverDateKey(e.created_at).slice(0, 7));
    if (row) { row.enrolled += 1; row.revenue = round2(row.revenue + e.amount_paid_cents / 100); }
  }

  // ── Gift cards ────────────────────────────────────────────────────────────
  const gift = new Map(months.map((m) => [m, { month: m, sold: 0, redeemed: 0 }]));
  for (const r of giftRes.data ?? []) {
    const row = gift.get(String(r.settle_date).slice(0, 7));
    if (row) { row.sold = round2(row.sold + Number(r.gift_card_sales)); row.redeemed = round2(row.redeemed + Number(r.gift_card_redeemed)); }
  }
  const giftRow = balance?.rows.find((r) => String(r.code) === "2200");

  return {
    asOf: today,
    months,
    memberships: {
      plans,
      counts: countRows,
      active: countRows.reduce((s, c) => s + c.active, 0),
      pastDue: countRows.reduce((s, c) => s + c.pastDue, 0),
      listMonthlyValue: round2(listMonthlyCents / 100),
      byMonth: [...byMonth.values()],
      entrancesUsedByMonth: [...used].map(([month, n]) => ({ month, used: n })),
      totalEver: members.filter((m) => m.status !== "incomplete").length,
    },
    courses: { cohorts, enrollmentsByMonth: [...enrollByMonth.values()] },
    giftCards: { outstanding: giftRow ? round2(Number(giftRow.balance)) : null, byMonth: [...gift.values()] },
  };
}
