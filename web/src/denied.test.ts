import assert from "node:assert/strict";
import { test } from "node:test";
import { recovery } from "./denied.ts";
import { BACK_TO_ADMIN } from "./minecraft/adminNav.ts";

test("a Member's address is shown", () => {
  assert.deepEqual(recovery({ role: "member", email: "sam@family.test", tools: ["wish"] }), {
    email: "sam@family.test",
    instead: null,
  });
});

test("the other Tool is offered only to a Member who holds its grant", () => {
  assert.equal(recovery({ role: "member", email: "sam@family.test", tools: ["minecraft-admin"] }, BACK_TO_ADMIN).instead, BACK_TO_ADMIN);
  assert.equal(recovery({ role: "member", email: "sam@family.test", tools: ["minecraft"] }, BACK_TO_ADMIN).instead, null);
  assert.equal(recovery({ role: "member", email: "sam@family.test" }, BACK_TO_ADMIN).instead, null);
});

test("a Visitor's answer, or none, adds nothing", () => {
  assert.deepEqual(recovery({ role: "visitor" }, BACK_TO_ADMIN), { email: null, instead: null });
  assert.deepEqual(recovery(null, BACK_TO_ADMIN), { email: null, instead: null });
});
