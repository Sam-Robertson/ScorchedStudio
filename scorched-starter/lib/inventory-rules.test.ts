import { test } from "node:test";
import assert from "node:assert/strict";
import { averageLeadDays, dailyRate, daysLeft, orderPoint, salesCountFrom, soldFrom, stockStatus, suggestedOrder, totalStock } from "./inventory-rules.ts";

test("a morning count comes before that day's sales, an evening count after", () => {
  assert.equal(salesCountFrom("2026-08-24", 9), "2026-08-24");
  assert.equal(salesCountFrom("2026-08-24", 21), "2026-08-25");
  assert.equal(salesCountFrom("2026-12-31", 12), "2027-01-01");
});

test("soldFrom includes the start day", () => {
  assert.equal(soldFrom([{ date: "2026-08-24", qty: 3 }, { date: "2026-08-25", qty: 2 }, { date: "2026-09-01", qty: 4 }], "2026-08-25"), 6);
});

test("dailyRate takes the faster of 28 and 90 days", () => {
  const through = "2026-12-28";
  assert.equal(dailyRate([{ date: "2026-12-01", qty: 28 }], through), 1); // first day of the 28
  assert.equal(dailyRate([{ date: "2026-11-01", qty: 90 }], through), 1); // only inside the 90
  assert.equal(dailyRate([{ date: "2026-01-01", qty: 500 }], through), 0);
  assert.equal(dailyRate([], through), 0);
});

test("averageLeadDays ignores orders still on the way", () => {
  assert.equal(averageLeadDays([{ order_date: "2025-06-10", arrival_date: "2025-08-09" }, { order_date: "2026-01-01", arrival_date: null }]), 60);
  assert.equal(averageLeadDays([{ order_date: "2026-01-01", arrival_date: null }]), null);
});

test("stockStatus: order at the order point, soon within 30 days of it, stock on the way counts", () => {
  const base = { needsCount: false, incoming: 0, rate: 2, leadDays: 60, safety: 7 };
  assert.equal(orderPoint(2, 60, 7), 127);
  assert.equal(stockStatus({ ...base, onHand: 127 }), "order");
  assert.equal(stockStatus({ ...base, onHand: 187 }), "soon");
  assert.equal(stockStatus({ ...base, onHand: 188 }), "ok");
  assert.equal(stockStatus({ ...base, onHand: 50, incoming: 300 }), "ok");
});

test("stockStatus: a wrong or missing count asks for a count instead of guessing", () => {
  const base = { incoming: 0, leadDays: 60, safety: 7 };
  const status = (places: { onHand: number | null; rate: number }[]) => stockStatus({ ...base, ...totalStock(places) });
  assert.equal(status([{ rate: 1, onHand: -9 }]), "count");
  assert.equal(status([{ rate: 1, onHand: 500 }, { rate: 1, onHand: null }]), "count");
  assert.equal(status([{ rate: 1, onHand: 500 }, { rate: 0, onHand: null }]), "ok");
  assert.equal(status([{ rate: 0, onHand: null }]), "idle");
});

test("totalStock adds the locations and never lets a bad count cancel a good one", () => {
  assert.deepEqual(totalStock([{ onHand: 100, rate: 2 }, { onHand: 40, rate: 1 }]), { onHand: 140, rate: 3, needsCount: false });
  assert.deepEqual(totalStock([{ onHand: 100, rate: 2 }, { onHand: -9, rate: 1 }]), { onHand: 100, rate: 3, needsCount: true });
});

test("suggestedOrder covers the wait plus the months asked for, less stock and orders", () => {
  const i = { onHand: 124, incoming: 0, rate: 2, leadDays: 60, safety: 7 };
  assert.equal(suggestedOrder(i, 3), 185); // 300 + 7 - 124 = 183
  assert.equal(suggestedOrder({ ...i, incoming: 200 }, 3), 0);
});

test("daysLeft", () => {
  assert.equal(daysLeft(124, 2.5), 49);
  assert.equal(daysLeft(-3, 1), 0);
  assert.equal(daysLeft(10, 0), null);
});
