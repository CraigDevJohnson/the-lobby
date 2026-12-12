import assert from "node:assert/strict";
import { test } from "node:test";
import { recovery } from "./denied.ts";

const foundry = { grant: "foundry", href: "/foundry", label: "Go to Foundry" };

test("a Member's address is shown", () => {
  assert.deepEqual(recovery({ role: "member", email: "sam@family.test", tools: ["wish"] }), {
    email: "sam@family.test",
    instead: null,
  });
});

test("the other Tool is offered only to a Member who holds its grant", () => {
  assert.equal(recovery({ role: "member", email: "sam@family.test", tools: ["foundry"] }, foundry).instead, foundry);
  assert.equal(recovery({ role: "member", email: "sam@family.test", tools: ["foundry-admin"] }, foundry).instead, null);
  assert.equal(recovery({ role: "member", email: "sam@family.test" }, foundry).instead, null);
});

test("a Visitor's answer, or none, adds nothing", () => {
  assert.deepEqual(recovery({ role: "visitor" }, foundry), { email: null, instead: null });
  assert.deepEqual(recovery(null, foundry), { email: null, instead: null });
});
