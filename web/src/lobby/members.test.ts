import assert from "node:assert/strict";
import { test } from "node:test";
import { TOOLS, type ToolEntry } from "../tools.ts";
import {
  addOutcome,
  checkedNote,
  emailProblem,
  grantOutcome,
  invitedWithoutPlayer,
  inviteText,
  lastHereLine,
  leavesPlayerOnAllowlist,
  listedAs,
  lobbyAdminLine,
  offersAllowlist,
  otherGrants,
  parseRoster,
  placeFor,
  playerLabel,
  readAnswer,
  removeOutcome,
  removeQuestion,
  rowsOf,
  signOutOutcome,
  toolGroups,
  unsureNote,
  type Member,
  type Pending,
} from "./members.ts";

const member = (over: Partial<Member>): Member => ({
  email: "kid@example.com",
  tools: [],
  addedAt: null,
  lastHere: null,
  devices: 0,
  ...over,
});

test("parseRoster keeps each readable Member once, the asker first, the rest A to Z", () => {
  const got = parseRoster({
    you: "owner@example.com",
    members: [
      { email: "zed@example.com", tools: ["soccer", 7], added_at: "2026-11-06T00:00:00Z", devices: 2, last_here: "2026-11-14T10:00:00Z" },
      { email: "amy@example.com", tools: "soccer", last_here: "not a date" },
      { email: "zed@example.com", tools: [] },
      { email: "no-at-sign", tools: [] },
      { email: "owner@example.com", tools: ["lobby-admin"] },
      null,
    ],
  });
  assert.ok(got);
  assert.equal(got.you, "owner@example.com");
  assert.deepEqual(
    got.members.map((m) => [m.email, m.tools, m.devices, m.lastHere?.toISOString() ?? null]),
    [
      ["owner@example.com", ["lobby-admin"], 0, null],
      ["amy@example.com", [], 0, null],
      ["zed@example.com", ["soccer"], 2, "2026-11-14T10:00:00.000Z"],
    ],
  );
  assert.equal(got.members[2].addedAt?.toISOString(), "2026-11-06T00:00:00.000Z");
  assert.equal(parseRoster({ members: [] }), null);
  assert.equal(parseRoster({ you: "a@b.co" }), null);
  assert.equal(parseRoster(null), null);
});

test("readAnswer tells the list, a refusal and each problem apart", () => {
  assert.equal(readAnswer(200, { you: "a@b.co", members: [] }).kind, "roster");
  assert.equal(readAnswer(200, { members: [] }).kind, "unavailable");
  assert.equal(readAnswer(401, { code: "signed_out" }).kind, "signed-out");
  assert.equal(readAnswer(403, { code: "no_access" }).kind, "denied");
  assert.equal(readAnswer(503, { code: "access_unavailable" }).kind, "access-failed");
  assert.equal(readAnswer(503, { code: "unavailable" }).kind, "unavailable");
  assert.deepEqual(readAnswer(409, { code: "already_member" }), { kind: "refused", code: "already_member" });
  assert.deepEqual(readAnswer(409, { code: "self" }), { kind: "refused", code: "self" });
  assert.deepEqual(readAnswer(403, { code: "owner_command" }), { kind: "refused", code: "owner_command" });
  assert.deepEqual(readAnswer(404, { code: "not_member" }), { kind: "refused", code: "not_member" });
  // A refusal the page can't explain, or another site's page, is trouble.
  assert.equal(readAnswer(403, { code: "cross_site" }).kind, "unavailable");
  assert.equal(readAnswer(502, null).kind, "unavailable");
});

test("readAnswer reads whether an add's invite email went", () => {
  const roster = { you: "a@b.co", members: [] };
  for (const invite of ["sent", "failed"] as const) {
    const answer = readAnswer(200, { ...roster, invite });
    assert.ok(answer.kind === "roster");
    assert.equal(answer.invite, invite);
  }
  for (const body of [roster, { ...roster, invite: "queued" }, { ...roster, invite: true }]) {
    const answer = readAnswer(200, body);
    assert.ok(answer.kind === "roster");
    assert.equal(answer.invite, undefined);
  }
});

test("addOutcome says whether the invite went by email", () => {
  assert.equal(
    addOutcome("new@example.com", "", "sent"),
    "new@example.com is a Member. Their invite is on its way by email. To send it another way too:",
  );
  assert.equal(addOutcome("new@example.com", "", "failed"), "new@example.com is added, but the email didn’t send. Send them this:");
  assert.equal(addOutcome("new@example.com", ""), "new@example.com is a Member. Send them this:");
  // A refused add says why, whatever the answer said about email.
  assert.equal(addOutcome("kid@example.com", "already_member", "sent"), "kid@example.com is already a Member.");
});

test("lastHereLine counts whole days of the reader's calendar", () => {
  const now = new Date(2026, 10, 15, 9, 0);
  assert.equal(lastHereLine(member({}), now), "Not signed in anywhere");
  assert.equal(
    lastHereLine(member({ lastHere: new Date(2026, 10, 15, 1, 0), devices: 1 }), now),
    "Last here today, signed in on 1 device",
  );
  assert.equal(
    lastHereLine(member({ lastHere: new Date(2026, 10, 14, 23, 0), devices: 2 }), now),
    "Last here yesterday, signed in on 2 devices",
  );
  assert.equal(
    lastHereLine(member({ lastHere: new Date(2026, 10, 12, 12, 0), devices: 1 }), now),
    "Last here 3 days ago, signed in on 1 device",
  );
  assert.match(lastHereLine(member({ lastHere: new Date(2026, 9, 1), devices: 1 }), now), /^Last here on .+, signed in on 1 device$/);
});

test("emailProblem follows the site's rule for an address", () => {
  assert.equal(emailProblem("  "), "Type their email address.");
  for (const ok of ["kid@example.com", " Kid@Example.COM "]) assert.equal(emailProblem(ok), "");
  for (const bad of ["kid", "@example.com", "kid@example", "kid@ex ample.com", "a@b@example.com", "kid@.com."]) {
    assert.equal(emailProblem(bad), "That doesn’t look like an email address.", bad);
  }
});

test("offersAllowlist needs minecraft-admin on the page user's own row", () => {
  const you = "owner@example.com";
  const roster = (members: Member[]) => ({ you, members });
  assert.equal(offersAllowlist(roster([member({ email: you, tools: ["lobby-admin", "minecraft-admin"] })])), true);
  assert.equal(offersAllowlist(roster([member({ email: you, tools: ["lobby-admin", "minecraft"] })])), false);
  // Someone else's grant doesn't count, nor does a list without the user.
  assert.equal(
    offersAllowlist(roster([member({ email: you, tools: ["lobby-admin"] }), member({ tools: ["minecraft-admin"] })])),
    false,
  );
  assert.equal(offersAllowlist(roster([member({ tools: ["minecraft-admin"] })])), false);
});

test("playerLabel names the field for each edition", () => {
  assert.equal(playerLabel("java", true), "Java account name (optional)");
  assert.equal(playerLabel("bedrock", true), "Bedrock gamertag (optional)");
  assert.equal(playerLabel("java", false), "Java account name");
  assert.equal(playerLabel("bedrock", false), "Bedrock gamertag");
});

test("otherGrants keeps the grants the page has no box for", () => {
  assert.deepEqual(otherGrants(member({ tools: ["soccer", "retired-tool"] }), ["soccer", "foundry"]), ["retired-tool"]);
});

test("each change says what happened, and what to do when it didn't", () => {
  assert.equal(grantOutcome("kid@example.com", "Foundry", true, ""), "kid@example.com can open Foundry now.");
  assert.equal(grantOutcome("kid@example.com", "Foundry", false, ""), "kid@example.com can’t open Foundry any more.");
  assert.equal(
    grantOutcome("owner@example.com", "Lobby Admin", false, "owner_command"),
    "Lobby Admin is given and taken only with the Owner command.",
  );
  assert.equal(addOutcome("new@example.com", "owner_command"), "Lobby Admin is given only with the Owner command. Nobody was added.");
  assert.match(grantOutcome("kid@example.com", "Foundry", true, "unavailable"), /couldn’t tell/);
  assert.equal(addOutcome("new@example.com", ""), "new@example.com is a Member. Send them this:");
  assert.match(addOutcome("kid@example.com", "already_member"), /already a Member/);
  assert.equal(removeOutcome("kid@example.com", ""), "kid@example.com is no longer a Member and is signed out everywhere.");
  assert.equal(signOutOutcome("owner@example.com", true, ""), "Your other devices are signed out.");
  assert.match(signOutOutcome("kid@example.com", false, ""), /can sign in again/);
  assert.equal(
    inviteText("https://next.example", "new@example.com"),
    "You’re invited to The Lobby. Go to https://next.example, choose Sign in and enter new@example.com. You’ll get a code by email to finish signing in.",
  );
});

const KID = "kid@example.com";
const CHANGES: Pending[] = [
  { kind: "grant", email: KID, tool: "foundry", granted: true },
  { kind: "grant", email: KID, tool: "foundry", granted: false },
  { kind: "remove", email: KID },
  { kind: "sign-out", email: KID, self: false },
  { kind: "add", email: KID },
  { kind: "allowlist", email: KID },
];

test("the note for a change nobody could confirm names it, and doesn't claim the list was read", () => {
  for (const p of CHANGES) {
    assert.match(unsureNote(p), /^We couldn’t tell whether /);
    assert.doesNotMatch(unsureNote(p), /read again|shows what the site has/);
  }
  assert.equal(unsureNote(CHANGES[0]), "We couldn’t tell whether kid@example.com can open Foundry now.");
  assert.equal(unsureNote(CHANGES[1]), "We couldn’t tell whether kid@example.com can still open Foundry.");
  assert.equal(unsureNote(CHANGES[2]), "We couldn’t tell whether kid@example.com was removed.");
  assert.equal(unsureNote(CHANGES[3]), "We couldn’t tell whether kid@example.com was signed out everywhere.");
  assert.equal(unsureNote(CHANGES[4]), "We couldn’t tell whether kid@example.com was added.");
  assert.equal(
    unsureNote({ kind: "sign-out", email: "owner@example.com", self: true }),
    "We couldn’t tell whether your other devices were signed out.",
  );
  // Once the list is back, the same change, and that the list shows the outcome.
  assert.equal(
    checkedNote(CHANGES[2]),
    "We couldn’t tell whether kid@example.com was removed. The list now shows what the site has.",
  );
});

test("an outcome is said in its Member's row while the list shows one, and under the list once it doesn't", () => {
  const roster = { you: "owner@example.com", members: [member({ email: "owner@example.com" }), member({ email: KID })] };
  assert.deepEqual(placeFor(roster, KID), { kind: "row", email: KID });
  assert.deepEqual(placeFor(roster, "gone@example.com"), { kind: "list" });
  assert.deepEqual(placeFor(null, KID), { kind: "list" });
});

test("the boxes come from The VIP Lobby's Tools in its two sections, without Lobby Admin", () => {
  const groups = toolGroups(TOOLS);
  assert.deepEqual(
    groups.map((g) => [g.title, g.tools.map((t) => t.name)]),
    [
      ["Your Tools", ["Let’s Plan Soccer", "Minecraft Launcher", "Foundry", "Wish Lists"]],
      ["Admin Tools", ["Minecraft Admin", "Foundry Admin"]],
    ],
  );
  // A Tool added to the list gets its box in its section; an empty section has no group.
  const more: ToolEntry = { ...TOOLS[0], id: "chess", name: "Chess", section: "admin" };
  assert.deepEqual(toolGroups([more]).map((g) => [g.title, g.tools.map((t) => t.id)]), [["Admin Tools", ["chess"]]]);
});

test("an address already listed is found as the site would read it", () => {
  const roster = { you: "owner@example.com", members: [member({ email: "owner@example.com" }), member({ email: KID })] };
  assert.equal(listedAs(roster, "  Kid@Example.COM "), KID);
  assert.equal(listedAs(roster, "new@example.com"), null);
});

test("the list's rows change when a Member comes or goes, not when their Tools do", () => {
  const before = { you: KID, members: [member({ email: KID })] };
  assert.equal(rowsOf(before), rowsOf({ you: KID, members: [member({ email: KID, tools: ["wish"] })] }));
  assert.notEqual(rowsOf(before), rowsOf({ you: KID, members: [member({ email: KID }), member({ email: "new@example.com" })] }));
  assert.notEqual(rowsOf(before), rowsOf({ you: KID, members: [] }));
});

test("Remove asks first and names everything the removal deletes", () => {
  const q = removeQuestion(KID);
  assert.match(q, /^Remove kid@example\.com\? /);
  for (const deleted of ["Tools", "personal wish list", "Google and iCloud calendar connections", "remembered teams", "Member link"]) {
    assert.ok(q.includes(deleted), `${deleted} in: ${q}`);
  }
  assert.match(q, /can’t be undone/);
});

test("a removed or Launcher-less Member's player is said to stay on the allowlist", () => {
  const player = member({ tools: ["minecraft", "wish"] });
  assert.equal(leavesPlayerOnAllowlist(player, ""), true);
  assert.equal(leavesPlayerOnAllowlist(member({ tools: ["wish"] }), ""), false);
  // A removal that didn't go through left them as they were.
  assert.equal(leavesPlayerOnAllowlist(player, "unavailable"), false);
});

test("an invite with Minecraft Launcher and no player reminds the asker who can add one", () => {
  const p = { edition: "java" as const, name: "Steve" };
  assert.equal(invitedWithoutPlayer(["minecraft"], undefined, true, ""), true);
  assert.equal(invitedWithoutPlayer(["minecraft"], p, true, ""), false);
  assert.equal(invitedWithoutPlayer(["wish"], undefined, true, ""), false);
  assert.equal(invitedWithoutPlayer(["minecraft"], undefined, false, ""), false);
  assert.equal(invitedWithoutPlayer(["minecraft"], undefined, true, "already_member"), false);
});

test("a Member who holds Lobby Admin is told where it's changed", () => {
  assert.equal(lobbyAdminLine(false), "Holds Lobby Admin, which only the Owner command gives or takes.");
  assert.equal(lobbyAdminLine(true), "You hold Lobby Admin, which only the Owner command gives or takes.");
});
