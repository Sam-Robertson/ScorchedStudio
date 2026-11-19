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

// Bonus on what the customer actually paid (after the discount), rounded to
// the cent. bonusPct is a percent, e.g. 10 for 10%.
export function bonusCentsFor(amountPaidCents: number, bonusPct: number): number {
  if (amountPaidCents <= 0 || bonusPct <= 0) return 0;
  return Math.round((amountPaidCents * bonusPct) / 100);
}
