// app/api/admin/accounting/inbox/route.ts
// GET lists unreviewed bank transactions (the safety net — nothing posts to
// the P&L without a rule or a human, build spec §6). POST categorizes one:
// posts a journal entry via the same template engine the rules cron uses,
// and optionally creates a categorization rule from the override so the
// same merchant auto-posts next time. After every POST, also runs the same
// categorization sweep the daily cron runs — otherwise a newly created (or
// already-existing but never-applied) rule only affects other matching
// inbox items on tomorrow's cron run instead of immediately.
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin-session";
import { getSupabase } from "@/lib/supabase";
import { buildLinesForBankRule } from "@/lib/accounting/posting";
import { classifyUnreviewed } from "@/lib/accounting/classify-job";
import { directionOf, ruleRegexFromName, type CategorizationRule } from "@/lib/accounting/rules";
import { buildHistoryIndex, suggestCardFromFeed, suggestFor, suggestFromPlaidCategory, type CardFeedPayment } from "@/lib/accounting/suggest";

const CAPEX_SUGGESTION_THRESHOLD = 1000;

export async function GET(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const sb = getSupabase();
    const { data, error } = await sb
      .from("bank_transactions")
      .select("*, bank_accounts(name, mask, kind, accounts(code,name)), locations(key,name), categorization_rules(id,template,match_regex)")
      .eq("status", "unreviewed")
      .order("date", { ascending: false })
      .limit(200);
    if (error) {
      console.error("ACCOUNTING_INBOX_GET_ERROR", error);
      return Response.json({ error: "Failed to fetch inbox" }, { status: 500 });
    }

    // No rule recognized these, so the only free signal left is "have we
    // categorized something that reads like this before" — match against
    // our own posting history (see lib/accounting/suggest.ts) and pre-fill
    // a best guess. Purely advisory: it fills the form, it never posts.
    // History = every posted transaction, read from its journal entry so
    // manual Inbox posts (no rule) teach the guesser too, not just rule hits.
    // Paged because Supabase caps a single select at 1,000 rows.
    type HistoryRow = {
      name: string | null;
      merchant_name: string | null;
      bank_accounts: { accounts: { code: string } | null } | null;
      journal_entries: { template: string | null; journal_lines: { amount: number; accounts: { code: string; name: string; active: boolean } | null }[] } | null;
    };
    const history: HistoryRow[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data: page, error: historyErr } = await sb
        .from("bank_transactions")
        .select("name, merchant_name, bank_accounts(accounts(code)), journal_entries!inner(template, journal_lines(amount, accounts(code, name, active)))")
        .eq("status", "posted")
        .order("date", { ascending: false })
        .range(from, from + 999);
      if (historyErr) { console.error("ACCOUNTING_INBOX_HISTORY_ERROR", historyErr); break; }
      history.push(...((page ?? []) as unknown as HistoryRow[]));
      if (!page || page.length < 1000) break;
    }

    const historyIndex = buildHistoryIndex(
      history.flatMap((h) => {
        const je = h.journal_entries;
        if (!je?.template || je.template === "inbox" || je.template === "ignore") return [];
        // The target is whichever line isn't the bank account the money moved through.
        const srcCode = h.bank_accounts?.accounts?.code;
        const other = je.journal_lines.find((l) => l.accounts && l.accounts.code !== srcCode)?.accounts ?? null;
        const needsTarget = ["expense", "card_payoff", "transfer", "loan_proceeds"].includes(je.template);
        if (needsTarget && other && !other.active) return [];
        return [{
          name: h.name,
          merchantName: h.merchant_name,
          template: je.template,
          targetAccountCode: needsTarget ? other?.code ?? null : null,
          targetAccountName: needsTarget ? other?.name ?? null : null,
        }];
      })
    );

    const { data: accts } = await sb.from("accounts").select("code, name").eq("active", true);
    const accountNames = new Map((accts ?? []).map((a) => [a.code as string, a.name as string]));

    // Payments received on the card feeds around the dates in the inbox, so a
    // checking payment to a card issuer can be matched to the card it paid
    // (see suggestCardFromFeed). Card-side payment rows are usually ignored,
    // so status is not filtered.
    const cardPayments: CardFeedPayment[] = [];
    const outflowDates = (data ?? []).filter((t) => t.bank_accounts?.kind === "depository" && t.amount > 0).map((t) => t.date as string).sort();
    if (outflowDates.length > 0) {
      const shift = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
      const { data: feed, error: feedErr } = await sb
        .from("bank_transactions")
        .select("date, amount, bank_accounts!inner(kind, accounts(code, name))")
        .eq("bank_accounts.kind", "credit")
        .lt("amount", 0)
        .eq("pending", false)
        .ilike("name", "%payment%")
        .gte("date", shift(outflowDates[0], -7))
        .lte("date", shift(outflowDates[outflowDates.length - 1], 7))
        .limit(1000);
      if (feedErr) console.error("ACCOUNTING_INBOX_CARD_FEED_ERROR", feedErr);
      for (const f of (feed ?? []) as unknown as { date: string; amount: number; bank_accounts: { accounts: { code: string; name: string } | null } | null }[]) {
        const account = f.bank_accounts?.accounts;
        if (account) cardPayments.push({ date: f.date, amount: Number(f.amount), accountCode: account.code, accountName: account.name });
      }
    }

    // §6 priority-90 heuristic: any large debit at a merchant no rule
    // recognized is a candidate fixed-asset purchase worth a second look —
    // this is a UI hint, not an auto-applied template (fixed_assets register
    // creation for `capex` lands in Phase 4).
    const withHints = (data ?? []).map((t) => {
      // An "inbox" rule only says "a human decides"; still offer a guess for those.
      const guessable = !t.categorization_rules || t.categorization_rules.template === "inbox";
      const plaidCategory = (t.raw as { personal_finance_category?: { primary?: string; detailed?: string } } | null)?.personal_finance_category;
      const cardSuggestion = guessable && t.bank_accounts?.kind === "depository" ? suggestCardFromFeed({ date: t.date, amount: t.amount }, cardPayments) : null;
      const historySuggestion = guessable
        ? cardSuggestion ?? suggestFor(t.name, t.merchant_name, historyIndex) ?? suggestFromPlaidCategory(plaidCategory, t.amount, accountNames)
        : null;
      return {
        ...t,
        // A vendor we've already posted the same way before isn't a mystery
        // equipment purchase, so drop the hint when history recognises it.
        suggestCapex: !t.categorization_rules && t.amount >= CAPEX_SUGGESTION_THRESHOLD && historySuggestion?.confidence !== "exact",
        historySuggestion,
      };
    });

    return Response.json({ transactions: withHints });
  } catch (err) {
    console.error("ACCOUNTING_INBOX_GET_ERROR", err);
    return Response.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!requireAdmin(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await req.json();
    const transactionId: unknown = body.transactionId;
    const template: unknown = body.template;
    const targetAccountCode: unknown = body.targetAccountCode ?? null;
    const memo: unknown = body.memo;
    const createRule: unknown = body.createRule; // boolean

    if (typeof transactionId !== "string" || typeof template !== "string") {
      return Response.json({ error: "transactionId and template are required" }, { status: 400 });
    }

    const sb = getSupabase();
    const { data: txn, error: txnErr } = await sb
      .from("bank_transactions")
      .select("*, bank_accounts(accounts(code))")
      .eq("id", transactionId)
      .single();
    if (txnErr || !txn) return Response.json({ error: "Transaction not found" }, { status: 404 });
    if (txn.status !== "unreviewed") return Response.json({ error: `Transaction is already ${txn.status}` }, { status: 400 });
    // Plaid replaces a pending transaction with a new posted one (new id, often
    // a different date or amount) and removes the pending row. Anything posted
    // against the pending row is then orphaned and the posted twin gets
    // categorised again, double-counting the charge. Wait for it to settle.
    if (txn.pending && template !== "ignore") {
      return Response.json({ error: "This transaction is still pending at the bank. It will be replaced by the settled version within a day or two; categorize that one." }, { status: 400 });
    }

    const srcAccountCode = (txn.bank_accounts as unknown as { accounts: { code: string } | null } | null)?.accounts?.code;
    if (!srcAccountCode) return Response.json({ error: "This transaction's bank account has no ledger mapping" }, { status: 400 });

    if (template === "ignore") {
      await sb.from("bank_transactions").update({ status: "ignored" }).eq("id", transactionId);
      const sweep = await classifyUnreviewed(sb);
      return Response.json({ ok: true, status: "ignored", sweep });
    }

    const matchable = { bankAccountId: txn.bank_account_id, name: txn.name, merchantName: txn.merchant_name, amount: txn.amount };
    const fakeRule: CategorizationRule = {
      id: "manual", priority: 0, matchField: "name", matchRegex: ".*", bankAccountId: null,
      amountMin: null, amountMax: null, direction: null, template,
      targetAccountId: null, loanId: null, locationId: txn.location_id, active: true,
    };

    const result = buildLinesForBankRule(fakeRule, matchable, {
      srcAccountCode,
      targetAccountCode: typeof targetAccountCode === "string" ? targetAccountCode : null,
    }, typeof memo === "string" && memo ? memo : txn.name ?? undefined);

    if (!result.ok) return Response.json({ error: result.reason }, { status: 400 });

    const { data: entryId, error: postErr } = await sb.rpc("post_journal_entry", {
      p_entry_date: txn.date,
      p_memo: typeof memo === "string" && memo ? memo : txn.name,
      p_source: "bank",
      p_source_id: txn.id,
      p_template: template,
      p_location_id: txn.location_id,
      p_created_by: "admin",
      p_lines: result.lines.map((l) => ({ account_code: l.accountCode, amount: l.amount, memo: l.memo ?? null })),
    });
    if (postErr) {
      console.error("ACCOUNTING_INBOX_POST_ERROR", postErr);
      return Response.json({ error: postErr.message }, { status: 400 });
    }

    let ruleId: string | null = null;
    // No rule for a card payment: the same description pays whichever card,
    // so a rule would file every later payment against this one.
    if (createRule && txn.name && template !== "card_payoff") {
      let targetAccountId: string | null = null;
      if (typeof targetAccountCode === "string") {
        const { data: acc } = await sb.from("accounts").select("id").eq("code", targetAccountCode).single();
        targetAccountId = acc?.id ?? null;
      }
      const { data: newRule, error: ruleErr } = await sb
        .from("categorization_rules")
        .insert({
          priority: 100,
          match_field: "name",
          match_regex: ruleRegexFromName(txn.name),
          // Money in and money out at the same vendor are different things
          // (a Square deposit and a Square payroll debit).
          direction: directionOf(txn.amount),
          template,
          target_account_id: targetAccountId,
          location_id: txn.location_id,
          created_from_override: true,
          hit_count: 1,
        })
        .select("id")
        .single();
      if (ruleErr) console.error("ACCOUNTING_INBOX_CREATE_RULE_ERROR", ruleErr);
      else ruleId = newRule.id;
    }

    await sb.from("bank_transactions").update({ status: "posted", journal_entry_id: entryId, rule_id: ruleId }).eq("id", transactionId);

    // Sweep the rest of the inbox against current rules (including the one
    // just created) so other matching transactions post immediately instead
    // of waiting for tomorrow's cron run. Excludes the transaction just
    // posted above, which classifyUnreviewed's own status filter handles.
    const sweep = await classifyUnreviewed(sb);

    return Response.json({ ok: true, journalEntryId: entryId, ruleId, sweep });
  } catch (err) {
    console.error("ACCOUNTING_INBOX_POST_ERROR", err);
    return Response.json({ error: "Server error" }, { status: 500 });
  }
}
