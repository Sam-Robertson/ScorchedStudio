// lib/accounting/rules.test.ts
// Run with: node --test lib/accounting/rules.test.ts

import test from "node:test";
import assert from "node:assert/strict";
import { classify, directionOf, matchRule, ruleMatchesTransaction, type CategorizationRule, type MatchableTransaction } from "./rules.ts";

function rule(overrides: Partial<CategorizationRule>): CategorizationRule {
  return {
    id: overrides.id ?? "rule-1",
    priority: 100,
    matchField: "name",
    matchRegex: ".*",
    bankAccountId: null,
    amountMin: null,
    amountMax: null,
    direction: null,
    template: "expense",
    targetAccountId: null,
    loanId: null,
    locationId: null,
    active: true,
    ...overrides,
  };
}

function txn(overrides: Partial<MatchableTransaction>): MatchableTransaction {
  return {
    bankAccountId: "acct-1",
    name: "AMAZON.COM*1234",
    merchantName: "Amazon",
    amount: 42.5,
    ...overrides,
  };
}

test("directionOf: positive is debit, negative is credit", () => {
  assert.equal(directionOf(10), "debit");
  assert.equal(directionOf(-10), "credit");
});

test("matches on name field by regex", () => {
  const r = rule({ matchRegex: "AMAZON" });
  assert.ok(ruleMatchesTransaction(r, txn({})));
});

test("does not match when regex misses", () => {
  const r = rule({ matchRegex: "COSTCO" });
  assert.ok(!ruleMatchesTransaction(r, txn({})));
});

test("matches on merchant_name field when specified", () => {
  const r = rule({ matchField: "merchant_name", matchRegex: "^Amazon$" });
  assert.ok(ruleMatchesTransaction(r, txn({ merchantName: "Amazon", name: "something else" })));
});

test("inactive rule never matches", () => {
  const r = rule({ matchRegex: "AMAZON", active: false });
  assert.ok(!ruleMatchesTransaction(r, txn({})));
});

test("bankAccountId constraint restricts to that account", () => {
  const r = rule({ matchRegex: "AMAZON", bankAccountId: "acct-2" });
  assert.ok(!ruleMatchesTransaction(r, txn({ bankAccountId: "acct-1" })));
  assert.ok(ruleMatchesTransaction(r, txn({ bankAccountId: "acct-2" })));
});

test("direction constraint checks the sign, not the account kind", () => {
  const debitOnly = rule({ matchRegex: "AMAZON", direction: "debit" });
  assert.ok(ruleMatchesTransaction(debitOnly, txn({ amount: 42.5 })));
  assert.ok(!ruleMatchesTransaction(debitOnly, txn({ amount: -42.5 })));
});

test("amount range constraint uses absolute value", () => {
  const r = rule({ matchRegex: "AMAZON", amountMin: 1000 });
  assert.ok(!ruleMatchesTransaction(r, txn({ amount: -50 })));
  assert.ok(ruleMatchesTransaction(r, txn({ amount: -1500 })));
});

test("a transaction with no name/merchant never matches a name/merchant_name rule", () => {
  const r = rule({ matchRegex: ".*" });
  assert.ok(!ruleMatchesTransaction(r, txn({ name: null })));
});

test("a malformed regex fails closed instead of throwing", () => {
  const r = rule({ matchRegex: "(unterminated" });
  assert.doesNotThrow(() => ruleMatchesTransaction(r, txn({})));
  assert.ok(!ruleMatchesTransaction(r, txn({})));
});

test("matchRule picks the lowest-priority match, ignoring order given", () => {
  const low = rule({ id: "low", priority: 10, matchRegex: "AMAZON" });
  const high = rule({ id: "high", priority: 90, matchRegex: "AMAZON" });
  const matched = matchRule(txn({}), [high, low]);
  assert.equal(matched?.id, "low");
});

test("classify: no match -> review", () => {
  const outcome = classify(txn({ name: "SOMETHING UNRECOGNIZED" }), [rule({ matchRegex: "AMAZON" })]);
  assert.deepEqual(outcome, { action: "review", rule: null });
});

test("classify: template 'ignore' -> ignore", () => {
  const r = rule({ matchRegex: "AMAZON", template: "ignore" });
  const outcome = classify(txn({}), [r]);
  assert.equal(outcome.action, "ignore");
});

test("classify: template 'inbox' -> flag (recorded but left unreviewed)", () => {
  const r = rule({ matchRegex: "Online Transfer To Main", template: "inbox" });
  const outcome = classify(txn({ name: "Online Transfer To Main ###3762" }), [r]);
  assert.equal(outcome.action, "flag");
  assert.equal(outcome.rule?.id, r.id);
});

test("classify: any other template -> post", () => {
  const r = rule({ matchRegex: "AMAZON", template: "expense" });
  const outcome = classify(txn({}), [r]);
  assert.equal(outcome.action, "post");
});

// ── ruleRegexFromName ───────────────────────────────────────────────────────
const AMEX_1 = "ORIG CO NAME:AMERICAN EXPRESS ORIG ID:9493560001 DESC DATE:261113 CO ENTRY DESCR:ACH PMT SEC:CCD TRACE#:021000020207479 EED:261113 IND ID:A9884 IND NAME:SCORCHED STUDIO LLC AM TRN: 3170207479TC";
const AMEX_2 = "ORIG CO NAME:AMERICAN EXPRESS ORIG ID:9493560001 DESC DATE:261125 CO ENTRY DESCR:ACH PMT SEC:CCD TRACE#:021000025257150 EED:261125 IND ID:A3322 IND NAME:SCORCHED STUDIO LLC AM TRN: 3295257150TC";
const SQ_PAYROLL = "ORIG CO NAME:Square Inc ORIG ID:1465614445 DESC DATE:261207 CO ENTRY DESCR:PAYROLL SEC:CCD TRACE#:1 EED:261207 IND ID: IND NAME:SCORCHED STUDIO LLC TRN: 3412521753TC";
const SQ_DEPOSIT = "ORIG CO NAME:Square Inc CO ENTRY DESCR:SQ261211 SEC:PPD ORIG ID:9424300002";

test("ruleRegexFromName matches the next payment to the same vendor, not just this one", async () => {
  const { ruleRegexFromName } = await import("./rules.ts");
  const re = new RegExp(ruleRegexFromName(AMEX_1), "i");
  assert.ok(re.test(AMEX_1));
  assert.ok(re.test(AMEX_2));
  assert.ok(!re.test(SQ_PAYROLL));
});

test("ruleRegexFromName keeps the kind of ACH payment apart when it is named", async () => {
  const { ruleRegexFromName } = await import("./rules.ts");
  const payroll = new RegExp(ruleRegexFromName(SQ_PAYROLL), "i");
  assert.ok(payroll.test(SQ_PAYROLL));
  assert.ok(!payroll.test(SQ_DEPOSIT));
  // A dated description ("SQ261211") is dropped, so the rule is vendor-wide.
  assert.equal(ruleRegexFromName(SQ_DEPOSIT), "ORIG CO NAME:\\s*Square\\s+Inc(?!\\w)");
});

test("ruleRegexFromName lets the numbers in a card or transfer description vary", async () => {
  const { ruleRegexFromName } = await import("./rules.ts");
  const rent = new RegExp(ruleRegexFromName("Online ACH Payment 11236533312 To UPParkway (_#####3510)"), "i");
  assert.ok(rent.test("Online ACH Payment 11244344495 To UPParkway (_#####3510)"));
  assert.ok(!rent.test("Online ACH Payment 11244344495 To SomeoneElse (_#####3510)"));
  assert.ok(new RegExp(ruleRegexFromName("LOWES.COM 1-800-445-6937"), "i").test("LOWES.COM 1-800-445-6937"));
});
