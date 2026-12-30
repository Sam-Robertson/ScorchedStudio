import { test } from "node:test";
import assert from "node:assert/strict";
import { reorderEmail } from "./reorder-email.ts";

const cup = { name: "Cup", left: 29, runsOut: "Feb 27", order: 55, isNew: true };
const wax = { name: "Wax", place: "Orem", level: "out" as const, isNew: true };
const url = "https://example.test";

test("no email when nothing is new, even with items still waiting", () => {
  assert.equal(reorderEmail([], [], url), null);
  assert.equal(reorderEmail([{ ...cup, isNew: false }], [{ ...wax, isNew: false }], url), null);
});

test("one new thing sends the whole list, and the subject names only what is new", () => {
  const e = reorderEmail([{ ...cup, isNew: false }], [wax], url)!;
  assert.equal(e.subject, "Time to order: Wax");
  assert.match(e.text, /Cup: 29 left, gone around Feb 27\. Order 55\n/);
  assert.match(e.text, /Wax: Out at Orem \(new\)/);
});

test("a long subject is cut short and one supply at two locations is named once", () => {
  const p = (name: string) => ({ ...cup, name });
  assert.equal(reorderEmail([p("A"), p("B"), p("C"), p("D")], [], url)!.subject, "Time to order: A, B and 2 more");
  assert.equal(reorderEmail([], [wax, { ...wax, place: "Salt Lake City" }], url)!.subject, "Time to order: Wax");
});

test("names are escaped in the HTML", () => {
  assert.match(reorderEmail([{ ...cup, name: "<b>Cup</b>" }], [], url)!.html, /&lt;b&gt;Cup/);
});
