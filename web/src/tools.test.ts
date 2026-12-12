import assert from "node:assert/strict";
import { test } from "node:test";
import { collectionFor, type ToolEntry } from "./tools.ts";

const ids = (tools: ToolEntry[]) => tools.map((t) => t.id);

test("a Member with no grants is told apart from one given Let’s Plan Soccer", () => {
  const none = collectionFor([]);
  const soccer = collectionFor(["soccer"]);
  // Both see only the public Tool.
  assert.deepEqual(ids(none.yours), ["soccer"]);
  assert.deepEqual(ids(soccer.yours), ["soccer"]);
  assert.equal(none.noGrants, true);
  assert.equal(soccer.noGrants, false);
});

test("a grant the page has no ready Tool for is still a grant", () => {
  const c = collectionFor(["retired"]);
  assert.deepEqual(ids(c.yours), ["soccer"]);
  assert.equal(c.noGrants, false);
});
