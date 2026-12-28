import assert from "node:assert/strict";
import { test } from "node:test";
import { collectionFor, includedBy, TOOLS, withIncluded, type ToolEntry } from "./tools.ts";

const ids = (tools: ToolEntry[]) => tools.map((t) => t.id);

test("a Member with no grants is told apart from one given Let’s Plan Soccer", () => {
  const none = collectionFor([]);
  const soccer = collectionFor(["soccer"]);
  // Both see only the public Tool.
  assert.deepEqual(ids(none.tiles), ["soccer"]);
  assert.deepEqual(ids(soccer.tiles), ["soccer"]);
  assert.equal(none.noGrants, true);
  assert.equal(none.manageLobby, false);
  assert.equal(soccer.noGrants, false);
});

test("only the four destinations have tiles, in name order, whatever the order of the grants", () => {
  const players = ["minecraft", "foundry"];
  const both = [...players, "minecraft-admin", "foundry-admin"];
  for (const grants of [players, both]) {
    const collection = collectionFor(grants);
    assert.deepEqual(ids(collection.tiles), ["foundry", "soccer", "minecraft"]);
    assert.equal(collection.manageLobby, false);
  }
  const all = collectionFor(TOOLS.map((t) => t.id).reverse());
  assert.deepEqual(ids(all.tiles), ["foundry", "soccer", "minecraft", "wish"]);
  assert.equal(all.manageLobby, true);
});

test("Lobby Admin alone gives Manage Lobby and counts as a grant", () => {
  const c = collectionFor(["lobby-admin"]);
  assert.deepEqual(ids(c.tiles), ["soccer"]);
  assert.equal(c.manageLobby, true);
  assert.equal(c.noGrants, false);
});

test("old admin grants without their player grants add neither a tile nor Manage Lobby", () => {
  for (const grants of [["minecraft-admin"], ["foundry-admin"], ["minecraft-admin", "foundry-admin"]]) {
    const c = collectionFor(grants);
    assert.deepEqual(ids(c.tiles), ["soccer"]);
    assert.equal(c.manageLobby, false);
    assert.equal(c.noGrants, false);
  }
});

test("the catalog keeps both kinds of grant A to Z by the name a Member reads", () => {
  for (const kind of ["cabinet", "admin"]) {
    const names = TOOLS.filter((t) => t.kind === kind).map((t) => t.name);
    assert.deepEqual(names, names.toSorted((a, b) => a.localeCompare(b, "en")), kind);
  }
});

test("a grant the page has no ready Tool for is still a grant", () => {
  const c = collectionFor(["retired"]);
  assert.deepEqual(ids(c.tiles), ["soccer"]);
  assert.equal(c.noGrants, false);
});

test("Next games is offered only to a Member who holds the Let’s Plan Soccer grant", () => {
  // Every Member sees the tile, so the tile alone says nothing about the grant.
  for (const grants of [[], ["minecraft"], ["wish", "foundry", "lobby-admin"], ["retired"], ["Soccer"], ["soccer-admin"]]) {
    const c = collectionFor(grants);
    assert.deepEqual(ids(c.tiles).includes("soccer"), true);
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
