import { test } from "node:test";
import assert from "node:assert/strict";
import { isPaidAttribution, isSocialLink } from "./attribution.ts";

test("isSocialLink counts any Instagram, Facebook or TikTok link, paid or not", () => {
  assert.equal(isSocialLink({ utm_source: "ig", utm_medium: "social", utm_content: "link_in_bio", click_id_kind: "meta" }), true);
  assert.equal(isSocialLink({ utm_source: "tiktok", utm_medium: "paid_social" }), true);
  assert.equal(isSocialLink({ click_id_kind: "meta" }), true);
  assert.equal(isSocialLink({ utm_source: "chatgpt.com" }), false);
  assert.equal(isSocialLink({ click_id_kind: "google" }), false);
  assert.equal(isSocialLink({}), false);
  assert.equal(isSocialLink(null), false);
});

test("isPaidAttribution leaves the bio link out and needs a paid medium", () => {
  assert.equal(isPaidAttribution({ utm_medium: "social", utm_content: "link_in_bio", click_id_kind: "meta" }), false);
  assert.equal(isPaidAttribution({ utm_medium: "paid_social" }), true);
  assert.equal(isPaidAttribution({ utm_medium: "social", click_id_kind: "meta" }), false);
});
