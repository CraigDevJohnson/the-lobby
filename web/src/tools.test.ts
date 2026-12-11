import assert from "node:assert/strict";
import { test } from "node:test";
import { collectionFor, TOOLS, type ToolEntry } from "./tools.ts";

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

test("a grant for a Tool that is not ready is still a grant", () => {
  const later: ToolEntry = { id: "later", name: "Later", href: "/later", section: "yours", glyph: "cube", ready: false };
  const c = collectionFor(["later"], [...TOOLS, later]);
  assert.deepEqual(ids(c.yours), ["soccer"]);
  assert.equal(c.noGrants, false);
});
