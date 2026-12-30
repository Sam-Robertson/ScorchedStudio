import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeByDate, summarizeSquareOrders } from "./settlement-summary.ts";

test("summarizeSquareOrders counts completed orders, skips gift cards, and spots admissions", () => {
  const s = summarizeSquareOrders([
    { state: "COMPLETED", line_items: [
      { name: "General Admission", quantity: "3", gross_sales_money: { amount: 9000 } },
      { name: "Gift Card", item_type: "GIFT_CARD", quantity: "1", gross_sales_money: { amount: 5000 } },
      { note: "private session", quantity: "1", gross_sales_money: { amount: 12000 } },
    ] },
    { state: "COMPLETED", line_items: [{ name: "Candle", quantity: "2", gross_sales_money: { amount: 4000 } }] },
    { state: "CANCELED", line_items: [{ name: "Candle", quantity: "1", gross_sales_money: { amount: 2000 } }] },
  ]);
  assert.equal(s.orders, 2);
  assert.equal(s.items, 6);
  assert.equal(s.grossCents, 25000);
  assert.deepEqual(s.itemRevenueCents, { "General Admission": 9000, "private session": 12000, Candle: 4000 });
  assert.equal(s.admissionOrders, 1);
  assert.equal(s.admissionSeats, 3);
});

test("paidOutsideSquare is true only when every tender is OTHER", async () => {
  const { paidOutsideSquare } = await import("./settlement-summary.ts");
  assert.equal(paidOutsideSquare({ tenders: [{ type: "OTHER" }] }), true); // invoice marked paid by wire or check
  assert.equal(paidOutsideSquare({ tenders: [{ type: "CARD" }] }), false);
  assert.equal(paidOutsideSquare({ tenders: [{ type: "CASH" }] }), false);
  assert.equal(paidOutsideSquare({ tenders: [{ type: "OTHER" }, { type: "CARD" }] }), false);
  assert.equal(paidOutsideSquare({ tenders: [] }), false); // $0 orders carry no tender
  assert.equal(paidOutsideSquare({}), false);
});

test("mergeByDate adds two locations on the same day and leaves other days alone", () => {
  const day = (name: string, quantity: string, amount: number) => summarizeSquareOrders([{ state: "COMPLETED", line_items: [{ name, quantity, gross_sales_money: { amount } }] }]);
  const rows = mergeByDate([
    { settle_date: "2027-01-02", net_sales: 10.1, summary: day("Cup", "1", 1010) },
    { settle_date: "2027-01-02", net_sales: 20.2, summary: day("Cup", "2", 2020) },
    { settle_date: "2027-01-03", net_sales: 5, summary: day("Plate", "1", 500) },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].net_sales, 30.3);
  assert.equal(rows[0].summary.orders, 2);
  assert.deepEqual(rows[0].summary.itemQty, { Cup: 3 });
  assert.deepEqual(rows[1].summary.itemQty, { Plate: 1 });
});
