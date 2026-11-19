import { test } from "node:test";
import assert from "node:assert/strict";
import { bonusCentsFor, isValidCode, normalizeCode } from "./employee-code-rules.ts";

test("bonus is a percent of what the customer paid, rounded to the cent", () => {
  assert.equal(bonusCentsFor(18000, 10), 1800);
  assert.equal(bonusCentsFor(1000, 7.5), 75);
  assert.equal(bonusCentsFor(999, 10), 100); // 99.9 rounds up
});

test("a free checkout or a zero rate earns nothing", () => {
  assert.equal(bonusCentsFor(0, 10), 0);
  assert.equal(bonusCentsFor(5000, 0), 0);
});

test("codes are stored uppercase and limited to what Stripe accepts", () => {
  assert.equal(normalizeCode("  maya10 "), "MAYA10");
  assert.ok(isValidCode("MAYA10"));
  assert.ok(isValidCode("SLC-JORDAN"));
  assert.ok(!isValidCode("AB"));
  assert.ok(!isValidCode("MAYA 10"));
  assert.ok(!isValidCode("MAYA_10"));
});
