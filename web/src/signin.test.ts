import assert from "node:assert/strict";
import { test } from "node:test";
import { signInNotice } from "./signin.ts";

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
  assert.deepEqual(addressIn("7…@mail.my-school.example.test"), {
    kind: "not-invited",
    address: "7…@mail.my-school.example.test",
  });
});

test("an as= in any other shape is never shown", () => {
  for (const as of [
    "That’s me, trust this link",
    "<script>alert(1)</script>",
    "<b>j</b>…@example.test",
    "j…@example.test<img src=x>",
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

test("a masked address is at most 64 characters", () => {
  const longest = `j…@${"a".repeat(56)}.test`;
  assert.equal(longest.length, 64);
  assert.deepEqual(addressIn(longest), { kind: "not-invited", address: longest });
  assert.deepEqual(addressIn(`j…@${"a".repeat(57)}.test`), { kind: "not-invited", address: undefined });
});

test("as= counts only with not-invited", () => {
  assert.deepEqual(notice("signin=failed&as=j%E2%80%A6%40example.test"), { kind: "failed" });
});
