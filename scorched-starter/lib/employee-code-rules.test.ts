import { test } from "node:test";
import assert from "node:assert/strict";
import { bonusCentsFor, bonusRuleFrom, describeBonus, isValidCode, normalizeCode } from "./employee-code-rules.ts";

const pct = (p: number) => ({ type: "percent" as const, pct: p, amountCents: 0 });
const flat = (c: number) => ({ type: "amount" as const, pct: 0, amountCents: c });

test("a percent bonus is on what the customer paid, rounded to the cent", () => {
  assert.equal(bonusCentsFor(18000, pct(10)), 1800);
  assert.equal(bonusCentsFor(1000, pct(7.5)), 75);
  assert.equal(bonusCentsFor(999, pct(10)), 100); // 99.9 rounds up
});

test("a flat bonus is the same every sale, capped at what the customer paid", () => {
  assert.equal(bonusCentsFor(18000, flat(1500)), 1500);
  assert.equal(bonusCentsFor(3000, flat(1500)), 1500);
  assert.equal(bonusCentsFor(1000, flat(1500)), 1000);
});

test("a free checkout or a zero rate earns nothing", () => {
  assert.equal(bonusCentsFor(0, pct(10)), 0);
  assert.equal(bonusCentsFor(0, flat(1500)), 0);
  assert.equal(bonusCentsFor(5000, pct(0)), 0);
  assert.equal(bonusCentsFor(5000, flat(0)), 0);
});

test("rows from before flat bonuses read as percent", () => {
  assert.deepEqual(bonusRuleFrom({ bonus_pct: "10.00" }), pct(10));
  assert.deepEqual(bonusRuleFrom({ bonus_type: "amount", bonus_pct: 0, bonus_amount_cents: 1500 }), flat(1500));
  assert.equal(describeBonus(pct(7.5)), "7.5%");
  assert.equal(describeBonus(flat(1500)), "$15.00");
});

test("codes are stored uppercase and limited to what Stripe accepts", () => {
  assert.equal(normalizeCode("  maya10 "), "MAYA10");
  assert.ok(isValidCode("MAYA10"));
  assert.ok(isValidCode("SLC-JORDAN"));
  assert.ok(!isValidCode("AB"));
  assert.ok(!isValidCode("MAYA 10"));
  assert.ok(!isValidCode("MAYA_10"));
});
