// lib/employee-code-rules.ts
// Pure rules for employee discount codes, kept apart from lib/employee-codes.ts
// (which talks to Stripe and Supabase) so they can be unit tested.

export type DiscountType = "percent" | "amount";

// Limits on what a manager may hand out. The full admin can go up to a
// free code; a manager is capped so one login can't give away the store.
export const DISCOUNT_LIMITS = {
  admin: { percent: 100, amountCents: 50000 },
  manager: { percent: 50, amountCents: 10000 },
} as const;

// Stripe allows letters, digits and dashes. Codes are stored uppercase;
// Stripe matches them case-insensitively at checkout anyway.
export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidCode(code: string): boolean {
  return /^[A-Z0-9-]{3,24}$/.test(code);
}

export type BonusType = "percent" | "amount";

// A bonus is either a percent of the sale or a flat dollar amount per sale.
// pct is a percent (10 for 10%); amountCents is cents. Only the field that
// matches type is used.
export type BonusRule = { type: BonusType; pct: number; amountCents: number };

// Read a rule off an employee_codes or locations row. Rows from before the
// flat-amount option have no bonus_type and are percent.
export function bonusRuleFrom(row: {
  bonus_type?: string | null;
  bonus_pct?: number | string | null;
  bonus_amount_cents?: number | string | null;
}): BonusRule {
  return {
    type: row.bonus_type === "amount" ? "amount" : "percent",
    pct: Number(row.bonus_pct ?? 0),
    amountCents: Number(row.bonus_amount_cents ?? 0),
  };
}

// Bonus for one paid checkout, rounded to the cent. A percent bonus is on
// what the customer actually paid (after the discount). A flat bonus is the
// same every sale but never more than the customer paid, so a free or
// near-free checkout can't pay out more than it brought in.
export function bonusCentsFor(amountPaidCents: number, rule: BonusRule): number {
  if (amountPaidCents <= 0) return 0;
  if (rule.type === "amount") return Math.max(0, Math.min(Math.round(rule.amountCents), amountPaidCents));
  if (rule.pct <= 0) return 0;
  return Math.round((amountPaidCents * rule.pct) / 100);
}

export function describeBonus(rule: BonusRule): string {
  return rule.type === "amount" ? `$${(rule.amountCents / 100).toFixed(2)}` : `${rule.pct}%`;
}
