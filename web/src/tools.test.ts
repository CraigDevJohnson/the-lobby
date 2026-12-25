import assert from "node:assert/strict";
import { test } from "node:test";
import { collectionFor, includedBy, SECTIONS, TOOLS, withIncluded, type ToolEntry } from "./tools.ts";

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

test("each section lists its Tools from A to Z, for a few Tools and for all of them", () => {
  assert.deepEqual(ids(collectionFor(["soccer", "foundry"]).yours), ["foundry", "soccer"]);
  const all = collectionFor(TOOLS.map((t) => t.id).reverse());
  assert.deepEqual(ids(all.yours), ["foundry", "soccer", "minecraft", "wish"]);
  assert.deepEqual(ids(all.admin), ["foundry-admin", "lobby-admin", "minecraft-admin"]);
});

test("the catalog keeps each section A to Z by the name a Member reads", () => {
  for (const { section, title } of SECTIONS) {
    const names = TOOLS.filter((t) => t.section === section).map((t) => t.name);
    assert.deepEqual(names, names.toSorted((a, b) => a.localeCompare(b, "en")), title);
  }
});

test("a grant the page has no ready Tool for is still a grant", () => {
  const c = collectionFor(["retired"]);
  assert.deepEqual(ids(c.yours), ["soccer"]);
  assert.equal(c.noGrants, false);
});

test("Next games is offered only to a Member who holds the Let’s Plan Soccer grant", () => {
  // Every Member sees the tile, so the tile alone says nothing about the grant.
  for (const grants of [[], ["minecraft"], ["wish", "foundry", "lobby-admin"], ["retired"], ["Soccer"], ["soccer-admin"]]) {
    const c = collectionFor(grants);
    assert.deepEqual(ids(c.yours).includes("soccer"), true);
    assert.equal(c.nextGames, false, grants.join(" "));
  }
  assert.equal(collectionFor(["soccer"]).nextGames, true);
  assert.equal(collectionFor(["minecraft", "soccer", "wish"]).nextGames, true);
});

test("an admin Tool brings the Tool it runs, never the reverse", () => {
  for (const [admin, tool] of [["minecraft-admin", "minecraft"], ["foundry-admin", "foundry"]]) {
    assert.deepEqual(withIncluded([admin]), [admin, tool]);
    assert.deepEqual(withIncluded([tool, admin]), [tool, admin]);
    assert.deepEqual(withIncluded([tool]), [tool]);
    assert.equal(includedBy(tool, [tool, admin])?.id, admin);
    assert.equal(includedBy(tool, [tool]), undefined);
    assert.equal(includedBy(admin, [tool, admin]), undefined);
  }
  assert.deepEqual(withIncluded(["lobby-admin", "wish"]), ["lobby-admin", "wish"]);
});
