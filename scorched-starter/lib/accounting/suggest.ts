// lib/accounting/suggest.ts
//
// Best-effort category suggestion for Inbox transactions that no
// categorization rule recognized. Matches free text against your own
// posting history only — no external calls, nothing auto-posts. Purely
// advisory: pre-fills the Inbox categorize form so you can accept or
// override it.

export type HistoryEntry = {
  key: string;
  tokens: Set<string>;
  template: string;
  targetAccountCode: string | null;
  targetAccountName: string | null;
};

export type Suggestion = {
  template: string;
  targetAccountCode: string | null;
  targetAccountName: string | null;
  confidence: "exact" | "fuzzy" | "plaid" | "card";
};

const STOPWORDS = new Set([
  "orig", "co", "name", "id", "descr", "date", "desc", "pymt", "payment",
  "sec", "ccd", "trace", "trn", "ind", "eed", "llc", "inc", "corp", "the",
  "and", "for", "web", "ach", "tel", "ppd", "memo", "card",
]);

// ACH descriptors bury the actual vendor behind a "who paid whom" wrapper
// with fields that change every single occurrence (TRACE#, EED, IND ID) —
// strip those before comparing, otherwise no two occurrences of the same
// vendor would ever look alike.
export function normalizeKey(name: string | null, merchantName: string | null): string {
  if (merchantName && merchantName.trim()) return normalizeText(merchantName);
  if (!name) return "";
  const origMatch = name.match(/ORIG CO NAME:\s*([A-Z0-9 &.,'/-]+?)\s*(?:ORIG ID|DESC DATE|CO ENTRY DESCR|$)/i);
  if (origMatch) return normalizeText(origMatch[1]);
  const stripped = name
    .replace(/TRACE#\S*/gi, " ")
    .replace(/TRN:?\s*\S*/gi, " ")
    .replace(/IND ID:\S*/gi, " ")
    .replace(/EED:\S*/gi, " ")
    .replace(/DESC DATE:\S*/gi, " ")
    .replace(/SEC:\S*/gi, " ")
    .replace(/\b\d{4,}\b/g, " ");
  return normalizeText(stripped);
}

function normalizeText(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

function tokensOf(key: string): Set<string> {
  return new Set(key.split(" ").filter((t) => t.length >= 3 && !STOPWORDS.has(t)));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const t of a) if (b.has(t)) intersection++;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function buildHistoryIndex(
  rows: { name: string | null; merchantName: string | null; template: string; targetAccountCode: string | null; targetAccountName: string | null }[]
): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  for (const r of rows) {
    const key = normalizeKey(r.name, r.merchantName);
    if (!key) continue;
    entries.push({ key, tokens: tokensOf(key), template: r.template, targetAccountCode: r.targetAccountCode, targetAccountName: r.targetAccountName });
  }
  return entries;
}

function majorityOutcome(entries: HistoryEntry[]): { template: string; targetAccountCode: string | null; targetAccountName: string | null } {
  const counts = new Map<string, { count: number; template: string; targetAccountCode: string | null; targetAccountName: string | null }>();
  for (const e of entries) {
    const k = `${e.template}::${e.targetAccountCode ?? ""}`;
    const existing = counts.get(k);
    if (existing) existing.count++;
    else counts.set(k, { count: 1, template: e.template, targetAccountCode: e.targetAccountCode, targetAccountName: e.targetAccountName });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0];
}

const FUZZY_THRESHOLD = 0.6;

export function suggestFor(name: string | null, merchantName: string | null, index: HistoryEntry[]): Suggestion | null {
  const key = normalizeKey(name, merchantName);
  if (!key) return null;
  const tokens = tokensOf(key);
  if (tokens.size === 0) return null;

  const exact = index.filter((e) => e.key === key);
  if (exact.length > 0) return { ...majorityOutcome(exact), confidence: "exact" };

  let bestScore = 0;
  for (const e of index) {
    const score = jaccard(tokens, e.tokens);
    if (score > bestScore) bestScore = score;
  }
  if (bestScore < FUZZY_THRESHOLD) return null;

  const cluster = index.filter((e) => jaccard(tokens, e.tokens) >= FUZZY_THRESHOLD);
  return { ...majorityOutcome(cluster), confidence: "fuzzy" };
}

// ── Fallback: Plaid's own category ──────────────────────────────────────────
// A vendor we've never posted before has no history to match, so lean on the
// personal_finance_category Plaid attaches to every transaction. Only outflows
// map cleanly to an expense account; deposits stay unguessed (revenue lines
// depend on what the money was for, which Plaid can't know).
const PLAID_DETAILED: Record<string, string> = {
  RENT_AND_UTILITIES_RENT: "6100",
  RENT_AND_UTILITIES_TELEPHONE: "6400",
  RENT_AND_UTILITIES_INTERNET_AND_CABLE: "6400",
  RENT_AND_UTILITIES_GAS_AND_ELECTRICITY: "6400",
  RENT_AND_UTILITIES_WATER: "6400",
  RENT_AND_UTILITIES_SEWAGE_AND_WASTE_MANAGEMENT: "6400",
  GENERAL_SERVICES_INSURANCE: "6700",
  GENERAL_SERVICES_ACCOUNTING_AND_FINANCIAL_PLANNING: "6800",
  GENERAL_SERVICES_CONSULTING_AND_LEGAL: "6800",
  GENERAL_SERVICES_AUTOMOTIVE: "6950",
  GENERAL_SERVICES_POSTAGE_AND_SHIPPING: "6500",
  BANK_FEES_ATM_FEES: "6900",
  BANK_FEES_OVERDRAFT_FEES: "6900",
  BANK_FEES_OTHER_BANK_FEES: "6900",
  BANK_FEES_FOREIGN_TRANSACTION_FEES: "6900",
  BANK_FEES_INTEREST_CHARGE: "6900",
};
const PLAID_PRIMARY: Record<string, string> = {
  FOOD_AND_DRINK: "6850",
  HOME_IMPROVEMENT: "6500",
  GENERAL_MERCHANDISE: "6500",
  TRANSPORTATION: "6950",
  BANK_FEES: "6900",
  RENT_AND_UTILITIES: "6400",
};

export function suggestFromPlaidCategory(
  category: { primary?: string; detailed?: string } | null | undefined,
  amount: number,
  accountNames: Map<string, string>
): Suggestion | null {
  if (!category || amount <= 0) return null; // positive = money out (Plaid convention)
  const code = (category.detailed && PLAID_DETAILED[category.detailed]) || (category.primary && PLAID_PRIMARY[category.primary]);
  if (!code || !accountNames.has(code)) return null;
  return { template: "expense", targetAccountCode: code, targetAccountName: accountNames.get(code)!, confidence: "plaid" };
}

// ── Card payments: read the answer off the card's own feed ──────────────────
// A payment to a card issuer leaves checking with the same description
// whichever of that issuer's cards it paid, so history can only guess (two
// Amex autopays were filed against the wrong Amex card that way). The card's
// feed does know: the same amount shows up there as a payment within a few
// days. Suggest a card only when exactly one card received that amount, and
// let it outrank the history guess.
export type CardFeedPayment = { date: string; amount: number; accountCode: string; accountName: string };

const CARD_PAYMENT_WINDOW_DAYS = 5;

export function suggestCardFromFeed(txn: { date: string; amount: number }, cardPayments: CardFeedPayment[]): Suggestion | null {
  if (txn.amount <= 0) return null; // positive = money out (Plaid convention)
  const cents = Math.round(txn.amount * 100);
  const day = Date.parse(`${txn.date}T00:00:00Z`);
  const cards = new Map<string, string>();
  for (const p of cardPayments) {
    if (Math.round(-p.amount * 100) !== cents) continue;
    const gapDays = Math.abs(Date.parse(`${p.date}T00:00:00Z`) - day) / 86_400_000;
    if (gapDays > CARD_PAYMENT_WINDOW_DAYS) continue;
    cards.set(p.accountCode, p.accountName);
  }
  if (cards.size !== 1) return null;
  const [[targetAccountCode, targetAccountName]] = [...cards];
  return { template: "card_payoff", targetAccountCode, targetAccountName, confidence: "card" };
}
