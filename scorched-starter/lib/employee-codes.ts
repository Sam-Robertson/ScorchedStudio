// lib/employee-codes.ts — server-only
//
// Employee discount codes. Each code is a real Stripe promotion code (backed
// by a one-off coupon with duration "once", so a membership is discounted on
// its first payment only) tied to one employee in the `staff` table. When a
// course or membership checkout completes with one of these codes, the
// Stripe webhook calls recordEmployeeCodeUse(), which writes a bonus row.
//
// Square has no API for adding pay to a payroll run, so bonuses stop here:
// the pay-period report in app/admin/staff-codes totals them per employee,
// and whoever runs payroll types each total into the "Additional" column in
// Square Payroll, then marks the rows paid.
import Stripe from "stripe";
import { getSupabase } from "@/lib/supabase";
import { getEnrollmentByCheckoutSession } from "@/lib/courses";
import type { LocationKey } from "@/lib/admin-session";
import { bonusCentsFor, bonusRuleFrom, type BonusRule, type BonusType, type DiscountType } from "@/lib/employee-code-rules";

export { DISCOUNT_LIMITS, isValidCode, normalizeCode } from "@/lib/employee-code-rules";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export type UseStatus = "unpaid" | "paid" | "void";

export type EmployeeCodeRecord = {
  id: string;
  staff_id: string;
  location: LocationKey;
  code: string;
  discount_type: DiscountType;
  discount_value: number;
  bonus_pct: number;
  // Missing until supabase-employee-code-flat-bonus.sql has run.
  bonus_type?: BonusType;
  bonus_amount_cents?: number;
  stripe_coupon_id: string;
  stripe_promotion_code_id: string;
  active: boolean;
  created_by: string;
  created_at: string;
};

export type EmployeeCodeUseRecord = {
  id: string;
  code_id: string;
  staff_id: string;
  location: LocationKey;
  kind: "course" | "membership";
  stripe_checkout_session_id: string;
  customer_email: string | null;
  amount_paid_cents: number;
  discount_cents: number;
  bonus_cents: number;
  status: UseStatus;
  paid_at: string | null;
  created_at: string;
};

function idOf(ref: string | { id: string } | null | undefined): string | null {
  if (!ref) return null;
  return typeof ref === "string" ? ref : ref.id;
}

export class CodeTakenError extends Error {}

export async function createEmployeeCode(input: {
  staffId: string;
  staffName: string;
  location: LocationKey;
  code: string;
  discountType: DiscountType;
  discountValue: number;
  bonus: BonusRule;
  createdBy: string;
}): Promise<EmployeeCodeRecord> {
  const supabase = getSupabase();

  // Codes must be unique across the whole Stripe account (Dashboard-made
  // course codes included), so ask Stripe rather than only our table.
  const existing = await stripe.promotionCodes.list({ code: input.code, active: true, limit: 1 });
  if (existing.data.length > 0) throw new CodeTakenError(`${input.code} is already in use.`);

  const coupon = await stripe.coupons.create({
    name: `${input.code} (${input.staffName})`.slice(0, 40),
    duration: "once",
    ...(input.discountType === "percent"
      ? { percent_off: input.discountValue }
      : { amount_off: input.discountValue, currency: "usd" }),
    metadata: { employee_code: "true", staff_id: input.staffId, location: input.location },
  });

  let promo: Stripe.PromotionCode;
  try {
    promo = await stripe.promotionCodes.create({
      promotion: { type: "coupon", coupon: coupon.id },
      code: input.code,
      metadata: { employee_code: "true", staff_id: input.staffId, location: input.location },
    });
  } catch (err) {
    await stripe.coupons.del(coupon.id).catch(() => {});
    if (err instanceof Stripe.errors.StripeError && /already exists/i.test(err.message)) {
      throw new CodeTakenError(`${input.code} is already in use.`);
    }
    throw err;
  }

  const { data, error } = await supabase
    .from("employee_codes")
    .insert({
      staff_id: input.staffId,
      location: input.location,
      code: input.code,
      discount_type: input.discountType,
      discount_value: input.discountValue,
      bonus_type: input.bonus.type,
      bonus_pct: input.bonus.type === "percent" ? input.bonus.pct : 0,
      bonus_amount_cents: input.bonus.type === "amount" ? input.bonus.amountCents : 0,
      stripe_coupon_id: coupon.id,
      stripe_promotion_code_id: promo.id,
      created_by: input.createdBy,
    })
    .select("*")
    .single();

  if (error) {
    // Don't leave a live code in Stripe that nothing here knows about.
    await stripe.promotionCodes.update(promo.id, { active: false }).catch(() => {});
    throw error;
  }
  return data as EmployeeCodeRecord;
}

export async function setEmployeeCodeActive(code: EmployeeCodeRecord, active: boolean): Promise<void> {
  await stripe.promotionCodes.update(code.stripe_promotion_code_id, { active });
  const { error } = await getSupabase().from("employee_codes").update({ active }).eq("id", code.id);
  if (error) throw error;
}

export async function getEmployeeCode(id: string): Promise<EmployeeCodeRecord | null> {
  const { data, error } = await getSupabase().from("employee_codes").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data as EmployeeCodeRecord | null;
}

export async function findEmployeeCodeByPromotionId(promotionCodeId: string): Promise<EmployeeCodeRecord | null> {
  const { data, error } = await getSupabase()
    .from("employee_codes")
    .select("*")
    .eq("stripe_promotion_code_id", promotionCodeId)
    .maybeSingle();
  if (error) throw error;
  return data as EmployeeCodeRecord | null;
}

// Called from the Stripe webhook after the course and membership handlers
// have run. Matches the checkout to an employee code two ways:
//   1. the promotion code Stripe applied (typed on our membership form, or
//      into Stripe's own box on course checkout), or
//   2. metadata.employee_code_id, set by membership checkout when a running
//      offer gave the customer a bigger discount than the code, so the
//      employee still gets credit for the sale.
// Idempotent: the unique checkout session id makes a webhook retry a no-op.
export async function recordEmployeeCodeUse(session: Stripe.Checkout.Session): Promise<void> {
  const kind: "course" | "membership" | null =
    session.mode === "subscription" ? "membership" : session.mode === "payment" && session.metadata?.cohort_id ? "course" : null;
  if (!kind) return;
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") return;

  let code: EmployeeCodeRecord | null = null;
  for (const d of session.discounts ?? []) {
    const promoId = idOf(d.promotion_code);
    if (!promoId) continue;
    code = await findEmployeeCodeByPromotionId(promoId);
    if (code) break;
  }
  if (!code && session.metadata?.employee_code_id) {
    code = await getEmployeeCode(session.metadata.employee_code_id);
  }
  if (!code) return;

  // An oversold course seat is refunded by the course handler and never
  // becomes an enrollment; that sale shouldn't earn a bonus.
  if (kind === "course" && !(await getEnrollmentByCheckoutSession(session.id))) return;

  const amountPaid = session.amount_total ?? 0;
  const { error } = await getSupabase()
    .from("employee_code_uses")
    .upsert(
      {
        code_id: code.id,
        staff_id: code.staff_id,
        location: code.location,
        kind,
        stripe_checkout_session_id: session.id,
        customer_email: (session.customer_details?.email ?? session.customer_email ?? null)?.toLowerCase() ?? null,
        amount_paid_cents: amountPaid,
        discount_cents: session.total_details?.amount_discount ?? 0,
        bonus_cents: bonusCentsFor(amountPaid, bonusRuleFrom(code)),
      },
      { onConflict: "stripe_checkout_session_id", ignoreDuplicates: true }
    );
  if (error) throw error;
}
