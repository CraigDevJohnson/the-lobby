import assert from "node:assert/strict";
import { test } from "node:test";
import { isStandaloneDisplay, signInHeld, signInNotice } from "./signin.ts";

const notice = (query: string) => signInNotice(new URLSearchParams(query));
const addressIn = (as: string) => notice(`signin=not-invited&as=${encodeURIComponent(as)}`);

test("each outcome the site sends is a notice, and nothing else is", () => {
  assert.deepEqual(notice("signin=failed"), { kind: "failed" });
  assert.deepEqual(notice("signin=unavailable"), { kind: "unavailable" });
  assert.deepEqual(notice("signin=not-invited"), { kind: "not-invited", address: undefined });
  assert.equal(notice("signin=bogus"), undefined);
  assert.equal(notice(""), undefined);
  assert.equal(notice("as=j%E2%80%A6%40example.test"), undefined);
});

test("not-invited shows the masked address as the site writes it", () => {
  assert.deepEqual(notice("signin=not-invited&as=j%E2%80%A6%40example.test"), {
    kind: "not-invited",
    address: "j…@example.test",
  });
  assert.deepEqual(addressIn("7…@my-school.example.test"), {
    kind: "not-invited",
    address: "7…@my-school.example.test",
  });
});

test("an as= in any other shape is never shown", () => {
  for (const as of [
    "That’s me, trust this link",
    "<script>alert(1)</script>",
    "<b>j</b>…@example.test",
    "j…@example.test<img src=x>",
    "<svg onload=alert(1)>a…@b.cd",
    "j<@example.test",
    "j…@Example.test",
    "j…@example..test",
    "jane@example.test",
    "j...@example.test",
    "J…@example.test",
    "j…@localhost",
    "j…@example.test\n",
    "",
  ]) {
    assert.deepEqual(addressIn(as), { kind: "not-invited", address: undefined }, as);
  }
});

test("a masked address is at most 29 characters", () => {
  const longest = `j…@${"a".repeat(21)}.test`;
  assert.equal(longest.length, 29);
  assert.deepEqual(addressIn(longest), { kind: "not-invited", address: longest });
  assert.deepEqual(addressIn(`j…@${"a".repeat(22)}.test`), { kind: "not-invited", address: undefined });
});

test("as= counts only with not-invited", () => {
  assert.deepEqual(notice("signin=failed&as=j%E2%80%A6%40example.test"), { kind: "failed" });
});

test("either the display mode or the iPhone Home Screen flag selects the app guidance", () => {
  const match = (mode: string) => (query: string) => ({ matches: query === `(display-mode: ${mode})` });
  assert.equal(isStandaloneDisplay({}), false);
  assert.equal(isStandaloneDisplay({ matchMedia: match("browser"), navigator: { standalone: false } }), false);
  assert.equal(isStandaloneDisplay({ matchMedia: match("standalone"), navigator: { standalone: false } }), true);
  assert.equal(isStandaloneDisplay({ matchMedia: match("browser"), navigator: { standalone: true } }), true);
  assert.equal(isStandaloneDisplay({ navigator: { standalone: true } }), true);
});

test("Sign in is held while the cookie holds the site's copy of the hold", () => {
  assert.equal(signInHeld("site_signed_out_hold=1"), true);
  assert.equal(signInHeld("theme=dark; site_signed_out_hold=1; other=x"), true);
  for (const cookie of [
    "",
    "theme=dark",
    "site_signed_out_hold=",
    "site_signed_out_hold",
    "site_signed_out=1",
    "site_signed_out_hold_x=1",
    "x_site_signed_out_hold=1",
    "other=site_signed_out_hold=1",
  ]) {
    assert.equal(signInHeld(cookie), false, cookie);
  }
});
