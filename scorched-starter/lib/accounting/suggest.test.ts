import { test } from "node:test";
import assert from "node:assert/strict";
import { suggestCardFromFeed } from "./suggest.ts";

const feed = [
  { date: "2026-11-13", amount: -877.89, accountCode: "2020", accountName: "Amex Blue Business Cash" },
  { date: "2026-11-25", amount: -2408.23, accountCode: "2010", accountName: "Amex Blue Business Plus" },
];

test("suggestCardFromFeed picks the card whose feed shows the same payment", () => {
  assert.deepEqual(suggestCardFromFeed({ date: "2026-11-13", amount: 877.89 }, feed), {
    template: "card_payoff", targetAccountCode: "2020", targetAccountName: "Amex Blue Business Cash", confidence: "card",
  });
  // The card side can post a day or two apart from checking.
  assert.equal(suggestCardFromFeed({ date: "2026-11-27", amount: 2408.23 }, feed)?.targetAccountCode, "2010");
});

test("suggestCardFromFeed stays quiet without one clear match", () => {
  assert.equal(suggestCardFromFeed({ date: "2026-11-13", amount: 500 }, feed), null); // no such payment
  assert.equal(suggestCardFromFeed({ date: "2026-12-13", amount: 877.89 }, feed), null); // too far apart
  assert.equal(suggestCardFromFeed({ date: "2026-11-13", amount: -877.89 }, feed), null); // a deposit
  const twoCards = [...feed, { date: "2026-11-14", amount: -877.89, accountCode: "2010", accountName: "Amex Blue Business Plus" }];
  assert.equal(suggestCardFromFeed({ date: "2026-11-13", amount: 877.89 }, twoCards), null); // ambiguous
});
