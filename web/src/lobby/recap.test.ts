import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { Group } from "../recapGroup/group.ts";
import { removeQuestion, type Member } from "./members.ts";
import { choicesOf, foundryAsk, mayWrite, removalEnds, takesCardDown, writerLine } from "./recap.ts";

const member = (email: string, ...tools: string[]): Member => ({ email, tools, addedAt: null, lastHere: null, devices: 0, removing: false });

const OLA = member("ola@example.test", "lobby-admin", "foundry");
const AMY = member("amy@example.test", "foundry");
const BEN = member("ben@example.test", "foundry");
const CAT = member("cat@example.test", "soccer");
const DOT = member("dot@example.test", "foundry", "foundry-admin");

const group = (over: Partial<Group> = {}): Group => ({
  name: "Tuesday table",
  members: [AMY.email, BEN.email],
  writer: AMY.email,
  campaign: null,
  campaigns: [],
  published: true,
  draft: true,
  revision: 7,
  ...over,
});

test("the group's form is offered every Member in the list's order, with what each can do", () => {
  assert.deepEqual(choicesOf({ you: OLA.email, members: [OLA, CAT, DOT] }), [
    { email: OLA.email, foundry: true, admin: false },
    { email: CAT.email, foundry: false, admin: false },
    { email: DOT.email, foundry: true, admin: true },
  ]);
  assert.equal(writerLine(false), "Writes the Foundry recap.");
  assert.equal(writerLine(true), "You write the Foundry recap.");
});

test("the group's form doesn't offer a Member who is being removed", () => {
  assert.deepEqual(choicesOf({ you: OLA.email, members: [OLA, { ...AMY, removing: true }, BEN] }), [
    { email: OLA.email, foundry: true, admin: false },
    { email: BEN.email, foundry: true, admin: false },
  ]);
});

test("only a question about someone who may write needs a fresh answer first", () => {
  assert.equal(mayWrite(group({ published: false }), AMY), true);
  assert.equal(mayWrite(group(), DOT), true);
  assert.equal(mayWrite(group(), BEN), false);
  assert.equal(mayWrite(null, BEN), true);
  for (const g of [null, group(), group({ writer: DOT.email })]) assert.equal(mayWrite(g, { ...DOT, removing: true }), false);
});

test("taking Foundry asks about the writer's published card alone, and about anyone when the group can't be read", () => {
  assert.equal(takesCardDown(group(), AMY.email), true);
  assert.equal(takesCardDown(group({ published: false }), AMY.email), false);
  assert.equal(takesCardDown(group(), BEN.email), false);
  assert.equal(takesCardDown(null, BEN.email), true);

  assert.deepEqual(foundryAsk(group(), AMY.email, false), {
    question:
      "Take Foundry from amy@example.test? They write the Foundry recap. If they published its card, the card comes down. Giving Foundry back doesn’t bring it back. The draft stays.",
    keep: "Keep Foundry",
    confirm: "Yes, take Foundry",
  });
  assert.match(
    foundryAsk(group({ writer: OLA.email }), OLA.email, true).question,
    /^Take Foundry from yourself\? You write the Foundry recap\. If you published its card, the card comes down\./,
  );
  assert.match(foundryAsk(null, BEN.email, false).question, /We couldn’t read the Foundry recap\. If they published its card, the card comes down\./);
  // The writer withdrew the card while the question was open.
  assert.equal(
    foundryAsk(group({ published: false }), AMY.email, false).question,
    "Take Foundry from amy@example.test? No recap card comes down.",
  );
});

test("Remove's question says what goes with the recap's writer, and reads as it did for a player", () => {
  const asks = (g: Group | null, m: Member) => removeQuestion(m.email, removalEnds(g, m));
  assert.equal(
    asks(group(), AMY),
    "Remove amy@example.test? This ends their access to their Cabinets and deletes their personal wish list, connected calendars, remembered teams and any Member link. They write the Foundry recap, so its draft is deleted and its group has no writer. If they published the card, it comes down. It can’t be undone.",
  );
  assert.equal(removalEnds(group({ published: false }), AMY), "They write the Foundry recap, so its draft is deleted and its group has no writer.");
  assert.equal(removalEnds(group({ draft: false }), AMY), "They write the Foundry recap, so its group has no writer. If they published the card, it comes down.");
  assert.equal(removalEnds(group({ published: false, draft: false }), AMY), "They write the Foundry recap, so its group has no writer.");
  assert.match(asks(null, BEN), /any Member link\. If they’re the Foundry group’s writer, its draft is deleted and the group has no writer\. If they published the card, it comes down\. It can’t be undone\.$/);
  // Ben has a place in the group and Cat has none.
  for (const m of [BEN, CAT]) assert.equal(asks(group(), m), removeQuestion(m.email));
});

test("removing a Foundry Admin asks about a card they may have published, and never the draft", () => {
  assert.equal(removalEnds(group(), DOT), "If they published the Foundry recap’s card, it comes down.");
  assert.equal(removalEnds(group({ published: false }), DOT), "");
  assert.match(removalEnds(null, DOT), /the group has no writer\. If they published the card, it comes down\.$/);
  assert.equal(removalEnds(group({ writer: DOT.email }), DOT), removalEnds(group(), AMY));
});

test("nothing on Lobby Admin names a route that answers a card's text", () => {
  const here = new URL("./", import.meta.url);
  const page = readdirSync(here).filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".test.ts"));
  assert.ok(page.includes("recap.ts") && page.includes("Admin.tsx"));
  for (const name of page) assert.doesNotMatch(readFileSync(new URL(name, here), "utf8"), /\/api\/foundry\//, name);
});
