import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import type { Group } from "../recapGroup/group.ts";
import { TOOLS, type ToolEntry } from "../tools.ts";
import type { Asking, Said } from "./MemberList.tsx";
import {
  accessLine,
  ADDED,
  addOutcome,
  asksForPlayer,
  checkedNote,
  doubtNote,
  listFailedNote,
  emailProblem,
  comesAlong,
  grantOutcome,
  invitedWithoutPlayer,
  inviteOutcome,
  inviteText,
  isListed,
  lastHereLine,
  lobbyAdminLine,
  normalEmail,
  offersAllowlist,
  offersBoxes,
  offersInvite,
  offersSignOut,
  openedBy,
  outcomeSaid,
  otherGrants,
  parseRoster,
  playerLabel,
  playerMayStay,
  PUBLIC_NOTE,
  readAnswer,
  removable,
  removeOutcome,
  removeQuestion,
  removingLine,
  rowState,
  rowsOf,
  seenIn,
  selectedAfter,
  signOutAsk,
  signOutOutcome,
  staysInDoubt,
  staysTicked,
  stillSaid,
  toolGroups,
  unsureNote,
  type Member,
  type Pending,
  type Roster,
  type RowNews,
  type Waiting,
} from "./members.ts";

const member = (over: Partial<Member>): Member => ({
  email: "kid@example.com",
  tools: [],
  addedAt: null,
  lastHere: null,
  devices: 0,
  removing: false,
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

test("parseRoster reads a Member as being removed only where the site says true", () => {
  const removing = (said: object) => parseRoster({ you: "owner@example.test", members: [{ email: "kid@example.test", ...said }] })?.members[0].removing;
  assert.equal(removing({ removing: true }), true);
  for (const said of [{}, { removing: false }, { removing: null }, { removing: 1 }, { removing: "true" }]) {
    assert.equal(removing(said), false, JSON.stringify(said));
  }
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

test("the page offers to email an invite only where the site says it can", () => {
  const roster = { you: "a@b.co", members: [] };
  assert.equal(parseRoster({ ...roster, sends_email: true })?.sendsEmail, true);
  for (const sends_email of [undefined, false, "yes"]) assert.equal(parseRoster({ ...roster, sends_email })?.sendsEmail, false);
  assert.deepEqual(readAnswer(409, { code: "no_email" }), { kind: "refused", code: "no_email" });
});

test("inviteOutcome says whether the invite went again, and what to do when it didn't", () => {
  const kid = "kid@example.com";
  assert.equal(inviteOutcome(kid, "", true, "sent"), "The invite to kid@example.com is on its way by email.");
  assert.equal(
    inviteOutcome(kid, "", true, "failed"),
    "The email to kid@example.com didn’t send. Try again, or copy the invite and send it yourself.",
  );
  assert.match(inviteOutcome(kid, "not_member", false), /isn’t a Member any more, so no email was sent/);
  assert.match(inviteOutcome(kid, "not_member", true), /^No email was sent: /);
  assert.match(inviteOutcome(kid, "no_email", true), /doesn’t send email/);
  // An answer that never came may still have sent it, and the list can't tell.
  const unsure = "We couldn’t tell whether the invite to kid@example.com was sent.";
  const p: Pending = { kind: "invite", email: kid, added: false };
  assert.equal(inviteOutcome(kid, "unavailable", true), `${unsure} If you email it again, they may get it twice.`);
  assert.equal(doubtNote(p), unsure);
  assert.equal(checkedNote(p), `${unsure} If you email it again, they may get it twice.`);
  assert.equal(
    doubtNote({ kind: "remove", email: kid }),
    "We couldn’t tell whether kid@example.com was removed. Retry to see what the site has.",
  );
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
  assert.equal(grantOutcome("kid@example.com", "foundry", true, "", true), "kid@example.com can open Foundry now.");
  assert.equal(grantOutcome("kid@example.com", "foundry", false, "", true), "kid@example.com can’t open Foundry any more.");
  assert.match(grantOutcome("kid@example.com", "foundry", true, "unavailable", true), /couldn’t tell/);
  assert.equal(removeOutcome("kid@example.com", "", false), "kid@example.com is no longer a Member and is signed out everywhere.");
  assert.equal(signOutOutcome("owner@example.com", true, "", true, false), "Your other devices are signed out.");
  assert.match(signOutOutcome("kid@example.com", false, "", true, false), /can sign in again/);
  assert.equal(signOutOutcome("kid@example.com", false, "", true, true), "kid@example.com is signed out everywhere.");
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

test("a list that can't be read names the change in doubt, and never says nothing was changed", () => {
  // A change the site confirmed leaves nothing in doubt, and the read after
  // it can still fail: the panel then mustn't deny the change.
  assert.doesNotMatch(listFailedNote(""), /nothing (has been|was) changed/i);
  assert.equal(listFailedNote(""), "Anything already saved is kept.");
  assert.equal(listFailedNote("We couldn’t tell whether kid@example.com was removed."), "We couldn’t tell whether kid@example.com was removed.");
});

test("the note for a change nobody could confirm names it, and doesn't claim the list was read", () => {
  for (const p of CHANGES) {
    assert.match(unsureNote(p), /^We couldn’t tell whether /);
    assert.doesNotMatch(unsureNote(p), /read again|shows what the site has/);
  }
  assert.equal(unsureNote(CHANGES[0]), "We couldn’t tell whether kid@example.com can open Foundry now.");
  assert.equal(unsureNote(CHANGES[1]), "We couldn’t tell whether kid@example.com can still open Foundry.");
  assert.equal(
    unsureNote({ kind: "grant", email: "kid@example.com", tool: "soccer", granted: true }),
    "We couldn’t tell whether kid@example.com can use remembered teams and a connected calendar in Let’s Plan Soccer now.",
  );
  assert.equal(
    unsureNote({ kind: "grant", email: "kid@example.com", tool: "soccer", granted: false }),
    "We couldn’t tell whether kid@example.com can still use remembered teams and a connected calendar in Let’s Plan Soccer.",
  );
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

test("the boxes keep catalog order within each group and leave out Lobby Admin", () => {
  const page = { ready: true, href: "/play", privacyTopic: "Signing in", apiPrefix: null } as const;
  const chess: ToolEntry = { ...page, id: "chess", name: "Chess", kind: "cabinet", glyph: "cube" };
  const dice: ToolEntry = { ...chess, id: "dice", name: "Dice" };
  const judge: ToolEntry = { ...page, id: "judge", name: "Referee", kind: "admin" };
  const owner: ToolEntry = { ...judge, id: "lobby-admin", name: "Lobby Admin" };
  assert.deepEqual(toolGroups([judge, dice, owner, chess]), [
    { title: "Cabinets", tools: [dice, chess] },
    { title: "Admin access", tools: [judge] },
  ]);
  assert.deepEqual(toolGroups([judge]), [{ title: "Admin access", tools: [judge] }]);
  assert.deepEqual(toolGroups([owner]), []);
});

test("every current grant except Lobby Admin gets one box", () => {
  const groups = toolGroups(TOOLS).map(({ title, tools }) => ({ title, ids: tools.map((t) => t.id) }));
  assert.deepEqual(groups, [
    { title: "Cabinets", ids: ["foundry", "soccer", "minecraft", "wish"] },
    { title: "Admin access", ids: ["foundry-admin", "minecraft-admin"] },
  ]);
  const ids = groups.flatMap((group) => group.ids);
  assert.deepEqual([...ids, "lobby-admin"].sort(), TOOLS.map((tool) => tool.id).sort());
});

test("a row's summary names what the Member can open, in the boxes' order, and leaves out Lobby Admin", () => {
  const LINES: [string[], string][] = [
    [[], "No Cabinets."],
    [["wish"], "Cabinets: Wish Lists."],
    [["wish", "foundry"], "Cabinets: Foundry and Wish Lists."],
    [["wish", "minecraft", "foundry"], "Cabinets: Foundry, Minecraft and Wish Lists."],
    [["soccer"], "Cabinets: Let’s Plan Soccer."],
    [["foundry-admin", "foundry"], "Cabinets: Foundry. Admin access: Foundry Admin."],
    [
      ["minecraft-admin", "foundry-admin", "minecraft", "foundry", "wish"],
      "Cabinets: Foundry, Minecraft and Wish Lists. Admin access: Foundry Admin and Minecraft Admin.",
    ],
    // A record from before admin access brought its Cabinet (#356).
    [["minecraft-admin"], "No Cabinets. Admin access: Minecraft Admin."],
    [["lobby-admin", "wish"], "Cabinets: Wish Lists."],
    [["lobby-admin", "pinball"], "No Cabinets."],
  ];
  for (const [tools, line] of LINES) assert.equal(accessLine(member({ tools })), line);
});

const QUIET: RowNews = { pending: null, asking: null, said: null, selected: null };
const NOBODY: ReadonlySet<string> = new Set();

test("a row is closed until the Owner opens it or it has something to say, and can't close while it asks or its own change is on its way", () => {
  const state = (news: Partial<RowNews>, opened = NOBODY) => rowState(KID, opened, { ...QUIET, ...news });
  assert.equal(state({}), "closed");
  assert.equal(state({}, new Set([KID])), "open");
  assert.equal(state({ said: { email: KID } }), "open");
  assert.equal(state({ selected: KID }), "open");
  assert.equal(state({ asking: { email: KID } }), "locked");

  const own: Waiting[] = [
    { kind: "grant", email: KID, tool: "wish", granted: true },
    { kind: "remove", email: KID },
    { kind: "sign-out", email: KID, self: false },
    { kind: "allowlist", email: KID },
    { kind: "invite", email: KID, added: false },
    { kind: "look", email: KID, tool: "foundry" },
  ];
  for (const pending of own) assert.equal(state({ pending }), "locked", pending.kind);

  // What is about another Member, or about no row, leaves this one as it was.
  const other = "ada@example.com";
  const elsewhere: Partial<RowNews>[] = [
    { pending: { kind: "remove", email: other } },
    { pending: { kind: "recap" } },
    { pending: { kind: "stale" } },
    { asking: { email: other } },
    { said: { email: other } },
    { selected: other },
    { selected: ADDED },
    // Invite a Member's own changes: an add, and an invite emailed from the
    // add's result, whether or not that result still shows.
    { pending: { kind: "add", email: KID } },
    { pending: { kind: "invite", email: KID, added: true } },
  ];
  for (const news of elsewhere) {
    assert.equal(state(news), "closed");
    assert.equal(state(news, new Set([KID])), "open");
  }
});

test("a row that something opened stays open after that ends, until the Owner closes it", () => {
  const roster: Roster = { you: "owner@example.com", members: [member({ email: "owner@example.com" }), member({})], sendsEmail: false };
  const news: Partial<RowNews>[] = [{ asking: { email: KID } }, { said: { email: KID } }, { selected: KID }, { pending: { kind: "invite", email: KID, added: false } }];
  for (const each of news) {
    const opened = openedBy(NOBODY, roster, { ...QUIET, ...each });
    const after = openedBy(opened, roster, QUIET);
    assert.equal(rowState(KID, after, QUIET), "open");
    assert.equal(rowState("owner@example.com", after, QUIET), "closed");
  }
  assert.equal(openedBy(NOBODY, roster, QUIET), NOBODY);
  // An invite emailed from the add's result opens no row while it is on its way.
  assert.equal(openedBy(NOBODY, roster, { ...QUIET, pending: { kind: "invite", email: KID, added: true } }), NOBODY);

  // Invited again after they were removed, or while that removal is being
  // finished, they come back closed.
  const both = new Set(["owner@example.com", KID]);
  const gone = { ...roster, members: roster.members.slice(0, 1) };
  const removing = { ...roster, members: [roster.members[0]!, member({ removing: true })] };
  for (const without of [gone, removing]) {
    const back = openedBy(openedBy(both, without, QUIET), roster, QUIET);
    assert.equal(rowState(KID, back, QUIET), "closed");
    assert.equal(rowState("owner@example.com", back, QUIET), "open");
  }
});

test("an address already listed is found as the site would read it", () => {
  const roster = { you: "owner@example.com", members: [member({ email: "owner@example.com" }), member({ email: KID })] };
  assert.equal(normalEmail("  Kid@Example.COM "), KID);
  assert.equal(isListed(roster, normalEmail("  Kid@Example.COM ")), true);
  assert.equal(isListed(roster, "new@example.com"), false);
});

test("the list's rows change when a Member comes or goes, not when their grants do", () => {
  const before = { you: KID, members: [member({ email: KID })] };
  assert.equal(rowsOf(before), rowsOf({ you: KID, members: [member({ email: KID, tools: ["wish"] })] }));
  assert.notEqual(rowsOf(before), rowsOf({ you: KID, members: [member({ email: KID }), member({ email: "new@example.com" })] }));
  assert.notEqual(rowsOf(before), rowsOf({ you: KID, members: [] }));
});

test("Remove asks first and names everything the removal ends and deletes", () => {
  const q = removeQuestion(KID);
  assert.match(q, /^Remove kid@example\.com\? /);
  for (const deleted of ["access to their Cabinets", "personal wish list", "connected calendars", "remembered teams", "Member link"]) {
    assert.ok(q.includes(deleted), `${deleted} in: ${q}`);
  }
  assert.match(q, /can’t be undone/);
});

test("Remove's question says what goes from the recap, and nothing more for a Member it doesn't touch", () => {
  const privately = "This ends their access to their Cabinets and deletes their personal wish list, connected calendars, remembered teams and any Member link.";
  assert.equal(removeQuestion(KID), `Remove kid@example.com? ${privately} It can’t be undone.`);
  assert.equal(removeQuestion(KID, "Their card comes down."), `Remove kid@example.com? ${privately} Their card comes down. It can’t be undone.`);
});

test("signing out asks first, naming whose devices go and what stays", () => {
  const other = signOutAsk("kid@example.com", false);
  assert.match(other.question, /^Sign out kid@example\.com everywhere\?/);
  const own = signOutAsk("owner@example.com", true);
  assert.match(own.question, /^Sign out your other devices\? This one stays signed in\.$/);
  for (const words of [other, own]) {
    assert.match(words.keep, /^Keep /);
    assert.equal(words.confirm, "Yes, sign out");
  }
});

test("a player may stay on the allowlist after their Minecraft ends, when they held it or the asker can change the allowlist", () => {
  const remove: Pending = { kind: "remove", email: KID };
  const untick: Pending = { kind: "grant", email: KID, tool: "minecraft", granted: false };
  const player = member({ tools: ["minecraft", "wish"] });
  const none = member({ tools: ["wish"] });
  for (const p of [remove, untick]) {
    assert.equal(playerMayStay(p, player, false, ""), true);
    assert.equal(playerMayStay(p, player, true, ""), true);
    // Minecraft Admin may have put a Member's player there without Minecraft.
    assert.equal(playerMayStay(p, none, true, ""), true);
    assert.equal(playerMayStay(p, none, false, ""), false);
    // A change that didn't go through left them as they were.
    assert.equal(playerMayStay(p, player, true, "unavailable"), false);
  }
  // Nothing else ends their Minecraft.
  for (const p of CHANGES.filter((c) => c.kind !== "remove" && c.kind !== "grant")) assert.equal(playerMayStay(p, player, true, ""), false);
  assert.equal(playerMayStay({ kind: "grant", email: KID, tool: "minecraft", granted: true }, player, true, ""), false);
  assert.equal(playerMayStay({ kind: "grant", email: KID, tool: "wish", granted: false }, player, true, ""), false);
});

test("an invite with Minecraft and no player reminds the asker who can add one", () => {
  const p = { edition: "java" as const, name: "Steve" };
  assert.equal(invitedWithoutPlayer(["minecraft"], undefined, true, ""), true);
  assert.equal(invitedWithoutPlayer(["minecraft"], p, true, ""), false);
  assert.equal(invitedWithoutPlayer(["wish"], undefined, true, ""), false);
  assert.equal(invitedWithoutPlayer(["minecraft"], undefined, false, ""), false);
  assert.equal(invitedWithoutPlayer(["minecraft"], undefined, true, "already_member"), false);
});

test("Lobby Admin, and a Member who holds it, are changed only by the Owner command, and the page says so", () => {
  assert.equal(lobbyAdminLine(false), "Holds Lobby Admin. Only the Owner command gives or takes it, or removes them.");
  assert.equal(lobbyAdminLine(true), "You hold Lobby Admin. Only the Owner command gives or takes it.");
  assert.equal(removeOutcome(KID, "owner_command", true), "kid@example.com holds Lobby Admin, so only the Owner command removes them.");
  assert.equal(grantOutcome(KID, "lobby-admin", true, "owner_command", true), "Lobby Admin is given and taken only with the Owner command.");
  assert.equal(addOutcome(KID, "owner_command"), "Lobby Admin is given only with the Owner command. Nobody was added.");
});

test("a change the site didn't confirm is held until a list shows what it did, unless the person can't see the Members any more", () => {
  // The change's own answer left it unconfirmed, and the read after it
  // showed no list: the Members, or access, couldn't be read.
  assert.equal(staysInDoubt("unavailable", "unavailable"), true);
  assert.equal(staysInDoubt("unavailable", "access-failed"), true);
  // The list read after it shows what the site has.
  assert.equal(staysInDoubt("unavailable", "roster"), false);
  // Signed out, or without Lobby Admin now: the page says nothing about the Members.
  assert.equal(staysInDoubt("unavailable", "signed-out"), false);
  assert.equal(staysInDoubt("unavailable", "denied"), false);
  // A refusal said the change wasn't made.
  for (const code of ["not_member", "owner_command", "self", "already_member"]) assert.equal(staysInDoubt(code, "unavailable"), false);
});

test("a change says its own outcome only while the page shows the Members and the change isn't held in doubt", () => {
  // The list it answered with, or read after it.
  assert.equal(outcomeSaid("", "roster"), true);
  assert.equal(outcomeSaid("unavailable", "roster"), true);
  assert.equal(outcomeSaid("not_member", "roster"), true);
  // Held in doubt: the problem panel names it, and the next list says what it was.
  assert.equal(outcomeSaid("unavailable", "access-failed"), false);
  assert.equal(outcomeSaid("unavailable", "unavailable"), false);
  // A refusal is known whatever the read after it found.
  assert.equal(outcomeSaid("not_member", "access-failed"), true);
  // Signed out, or without Lobby Admin, from the change or the read after
  // it: the page says nothing about the Members.
  for (const code of ["", "unavailable", "not_member", "signed-out", "denied"]) {
    assert.equal(outcomeSaid(code, "signed-out"), false);
    assert.equal(outcomeSaid(code, "denied"), false);
  }
});

test("Let's Plan Soccer's grant is said as what it gives, since the Tool stays open to everyone", () => {
  assert.equal(
    grantOutcome(KID, "soccer", true, "", true),
    "kid@example.com can use remembered teams and a connected calendar in Let’s Plan Soccer now.",
  );
  assert.equal(
    grantOutcome(KID, "soccer", false, "", true),
    "kid@example.com can’t use remembered teams or a connected calendar in Let’s Plan Soccer any more. Everyone can still open it.",
  );
  // A change that didn't go through is said as any other Tool's.
  assert.match(grantOutcome(KID, "soccer", false, "unavailable", true), /^We couldn’t tell whether that change was saved\./);
});

test("a Remove nobody could confirm says to press it again if they're still listed", () => {
  const said = "We couldn’t tell whether kid@example.com was removed. If they’re still listed, press Remove again to finish.";
  assert.equal(removeOutcome(KID, "unavailable", true), said);
  assert.equal(removeOutcome(KID, "unavailable", false), said);
  // The other changes still say the list was read again.
  assert.match(signOutOutcome(KID, false, "unavailable", true, false), /The list has been read again/);
});

test("a tick that gives Minecraft asks for the player", () => {
  assert.equal(asksForPlayer("minecraft", true, undefined, true, ""), true);
  assert.equal(asksForPlayer("minecraft-admin", true, "minecraft", true, ""), true);
  // They had Minecraft already, so nothing new came with its admin access.
  assert.equal(asksForPlayer("minecraft-admin", true, undefined, true, ""), false);
  assert.equal(asksForPlayer("minecraft", false, undefined, true, ""), false);
  assert.equal(asksForPlayer("minecraft-admin", false, "minecraft", true, ""), false);
  assert.equal(asksForPlayer("wish", true, undefined, true, ""), false);
  assert.equal(asksForPlayer("minecraft", true, undefined, false, ""), false);
  assert.equal(asksForPlayer("minecraft", true, undefined, true, "unavailable"), false);
});

test("only the place whose invite line is selected says so", () => {
  const amy = "amy@example.com";
  let selected = selectedAfter(null, KID, "failed");
  assert.equal(selected, KID);
  // Pressing elsewhere leaves it until that copy comes to something.
  selected = selectedAfter(selected, ADDED, "pressed");
  assert.equal(selected, KID);
  // A later failed copy, in the add's result or a row, takes the selection.
  selected = selectedAfter(selected, ADDED, "failed");
  assert.equal(selected, ADDED);
  selected = selectedAfter(selected, amy, "failed");
  assert.equal(selected, amy);
  // A copy that works ends every place's message, its own or another's.
  assert.equal(selectedAfter(selected, amy, "copied"), null);
  assert.equal(selectedAfter(selected, KID, "copied"), null);
  // Pressing again where it failed ends it, so a second failure is said again.
  assert.equal(selectedAfter(selected, amy, "pressed"), null);
});

test("a change refused because the Member is gone says so under the list, and something true in a row the list has for the address again", () => {
  const owner = member({ email: "owner@example.com" });
  const without = { you: owner.email, members: [owner] };
  const again = { you: owner.email, members: [owner, member({ email: KID, tools: [] })] };
  // No row has the address: said under the list, that they aren't a Member.
  assert.equal(isListed(without, KID), false);
  const gone = "kid@example.com isn’t a Member any more.";
  assert.equal(grantOutcome(KID, "foundry", true, "not_member", isListed(without, KID)), gone);
  assert.equal(removeOutcome(KID, "not_member", isListed(without, KID)), gone);
  assert.equal(signOutOutcome(KID, false, "not_member", isListed(without, KID), false), gone);
  // The list read after it has a row for the address: said in that row,
  // which shows them as they are now, and not that they aren't a Member.
  assert.equal(isListed(again, KID), true);
  const instead =
    "That change wasn’t made: kid@example.com was removed and invited again, or is being removed. The list shows them as they are now.";
  assert.equal(grantOutcome(KID, "foundry", true, "not_member", isListed(again, KID)), instead);
  assert.equal(removeOutcome(KID, "not_member", isListed(again, KID)), instead);
  assert.equal(signOutOutcome(KID, false, "not_member", isListed(again, KID), false), instead);
});

test("Remove is offered for a listed Member who isn't the asker and doesn't hold Lobby Admin", () => {
  const roster = {
    you: "owner@example.com",
    members: [
      member({ email: "owner@example.com", tools: ["lobby-admin"] }),
      member({ email: KID, tools: ["wish"] }),
      member({ email: "deputy@example.com", tools: ["wish", "lobby-admin"] }),
    ],
  };
  assert.equal(removable(roster, KID), true);
  assert.equal(removable(roster, "owner@example.com"), false);
  // Only the Owner command removes a Lobby Admin, or finishes their removal.
  assert.equal(removable(roster, "deputy@example.com"), false);
  assert.equal(removable(roster, "gone@example.com"), false);
});

test("a sign-out is offered while the row has something to sign out, a Lobby Admin's included", () => {
  const roster = (owner: number, kid: number) => ({
    you: "owner@example.com",
    members: [
      member({ email: "owner@example.com", tools: ["lobby-admin"], devices: owner }),
      member({ email: KID, tools: ["lobby-admin"], devices: kid }),
    ],
  });
  // Someone else's row: any device. The asker's own: a device besides this one.
  assert.equal(offersSignOut(roster(1, 1), KID), true);
  assert.equal(offersSignOut(roster(1, 0), KID), false);
  assert.equal(offersSignOut(roster(2, 0), "owner@example.com"), true);
  assert.equal(offersSignOut(roster(1, 0), "owner@example.com"), false);
  assert.equal(offersSignOut(roster(2, 2), "gone@example.com"), false);
});

test("Copy invite is offered for someone else signed in on no device, and says nothing of their history", () => {
  const roster = (kid: Partial<Member> | null, owner: Partial<Member> = {}) => ({
    you: "owner@example.com",
    members: [member({ email: "owner@example.com", tools: ["lobby-admin"], ...owner }), ...(kid ? [member({ email: KID, ...kid })] : [])],
  });
  assert.equal(offersInvite(roster({ devices: 0 }), KID), true);
  // A Member who signed in once and has since signed out, or been signed out, is offered it too.
  assert.equal(offersInvite(roster({ devices: 0, lastHere: new Date("2026-12-01T00:00:00Z") }), KID), true);
  assert.equal(offersInvite(roster({ devices: 1 }), KID), false);
  assert.equal(offersInvite(roster({ devices: 3 }), KID), false);
  // The Owner has no invite to send themselves, however many devices they are on.
  assert.equal(offersInvite(roster(null, { devices: 0 }), "owner@example.com"), false);
  assert.equal(offersInvite(roster(null, { devices: 2 }), "owner@example.com"), false);
  // A removed Member, or one the list never had, has no row.
  assert.equal(offersInvite(roster(null), KID), false);
  assert.equal(offersInvite(roster({ devices: 0 }), "gone@example.com"), false);
});

test("a Member being removed keeps Remove, unless they hold Lobby Admin, and nothing else", () => {
  const roster = (kid: Partial<Member>) => ({
    you: "owner@example.com",
    members: [member({ email: "owner@example.com", tools: ["lobby-admin"] }), member({ email: KID, ...kid })],
  });
  const offered = (kid: Partial<Member>) =>
    Object.entries({ removable, offersBoxes, offersSignOut, offersInvite })
      .filter(([, offers]) => offers(roster(kid), KID))
      .map(([name]) => name);
  // The same Member before the removal, with a device and without one.
  assert.deepEqual(offered({ devices: 2 }), ["removable", "offersBoxes", "offersSignOut"]);
  assert.deepEqual(offered({ devices: 0 }), ["removable", "offersBoxes", "offersInvite"]);
  for (const devices of [0, 2]) {
    assert.deepEqual(offered({ devices, removing: true }), ["removable"]);
    assert.deepEqual(offered({ devices, removing: true, tools: ["lobby-admin"] }), []);
  }
  assert.equal(offersBoxes(roster({}), "gone@example.com"), false);
});

test("an outcome stays while the Member's row is as the change left it", () => {
  const roster = (kid: Partial<Member> | null, other: Partial<Member> = {}) => ({
    you: "owner@example.com",
    members: [member({ email: "owner@example.com", ...other }), ...(kid ? [member({ email: KID, ...kid })] : [])],
  });
  const granted = { email: KID, text: "kid can open Foundry now.", seen: seenIn(roster({ tools: ["foundry"], devices: 1 }), KID) };
  // The same list again, or one where only someone else changed, keeps it, as it is.
  assert.equal(stillSaid(granted, roster({ tools: ["foundry"], devices: 1 })), granted);
  assert.equal(stillSaid(granted, roster({ tools: ["foundry"], devices: 1 }, { tools: ["wish"], devices: 3 })), granted);
  // Their Tools, or their devices, changed since: it no longer holds.
  assert.equal(stillSaid(granted, roster({ tools: [], devices: 1 })), null);
  assert.equal(stillSaid(granted, roster({ tools: ["foundry", "wish"], devices: 1 })), null);
  assert.equal(stillSaid(granted, roster({ tools: ["foundry"], devices: 0 })), null);
  assert.equal(stillSaid(granted, roster(null)), null);

  // A removal's outcome is about a row that is gone, while it stays gone.
  const removed = { email: KID, seen: seenIn(roster(null), KID) };
  assert.equal(removed.seen, null);
  assert.equal(stillSaid(removed, roster(null)), removed);
  assert.equal(stillSaid(removed, roster({ tools: ["wish"] })), null);

  // The row became that of a Member being removed.
  assert.equal(stillSaid(granted, roster({ tools: ["foundry"], devices: 1, removing: true })), null);
  const refused = { email: KID, seen: seenIn(roster({ removing: true }), KID) };
  assert.equal(stillSaid(refused, roster({ removing: true })), refused);
  assert.equal(stillSaid(refused, roster({})), null);

  // Tools are a set: the same ones in another order are the same row.
  const both = { email: KID, seen: seenIn(roster({ tools: ["foundry", "wish"] }), KID) };
  assert.equal(stillSaid(both, roster({ tools: ["wish", "foundry"] })), both);
  assert.equal(stillSaid(null, roster(null)), null);
});

test("a change to admin access also says what came with it, or what stays", () => {
  for (const [admin, tool, name] of [
    ["minecraft-admin", "minecraft", "Minecraft"],
    ["foundry-admin", "foundry", "Foundry"],
  ]) {
    assert.equal(comesAlong(member({ tools: ["wish"] }), admin, true), tool);
    // They had it already, so only the admin Tool is new.
    assert.equal(comesAlong(member({ tools: [tool] }), admin, true), undefined);
    assert.equal(comesAlong(member({ tools: [tool, admin] }), admin, false), tool);
    assert.equal(comesAlong(member({ tools: [admin] }), admin, false), undefined);
    assert.equal(comesAlong(member({ tools: [] }), tool, true), undefined);
    assert.equal(grantOutcome(KID, "Its Admin", true, "", true, name), `${KID} can open Its Admin and ${name} now.`);
    assert.equal(grantOutcome(KID, "Its Admin", false, "", true, name), `${KID} can’t open Its Admin any more. They can still open ${name}.`);
  }
});

test("the Minecraft box explains why it stays ticked with Minecraft Admin", async () => {
  const { module: { ToolBoxes } } = await runnerImport<typeof import("./parts.tsx")>(import.meta.dirname + "/parts.tsx");
  const html = renderToStaticMarkup(
    createElement(ToolBoxes, {
      checked: (id) => id === "minecraft" || id === "minecraft-admin",
      busy: false,
      onToggle() {},
    }),
  );
  assert.match(html, />Minecraft comes with Minecraft Admin, so it stays ticked\.</);
});

test("a refused change names the admin access to take away first", () => {
  assert.deepEqual(readAnswer(409, { code: "included" }), { kind: "refused", code: "included" });
  const why = "Foundry comes with Foundry Admin, which they hold. Take that away first.";
  assert.equal(staysTicked("Foundry", "Foundry Admin"), why);
  assert.equal(grantOutcome(KID, "foundry", false, "included", true), why);
  assert.equal(
    grantOutcome(KID, "minecraft", false, "included", true),
    "Minecraft comes with Minecraft Admin, which they hold. Take that away first.",
  );
});

const load = async <T>(file: string) => (await runnerImport<T>(import.meta.dirname + file)).module;

test("Copy invite says the line is selected only in the place the page names", async () => {
  const { CopyInvite } = await load<typeof import("./CopyInvite.tsx")>("/CopyInvite.tsx");
  const html = (selected: boolean) =>
    renderToStaticMarkup(createElement(CopyInvite, { text: "The invite line.", selected, onCopy() {} }));
  assert.match(html(true), />The invite line\.<[\s\S]*role="status">Copying didn’t work here\. The invite is selected above/);
  assert.doesNotMatch(html(false), /The invite line\.|Copying didn’t work/);
});

test("Invite a Member is drawn from the draft the page holds", async () => {
  const { Invite } = await load<typeof import("./Invite.tsx")>("/Invite.tsx");
  const html = renderToStaticMarkup(
    createElement(Invite, {
      roster: { you: "owner@example.com", members: [], sendsEmail: false },
      pending: null,
      draft: { email: "new@example.com", ticked: ["minecraft"], edition: "bedrock", name: "Steve" },
      added: null,
      allowlist: true,
      selected: false,
      result: { current: null },
      onDraft() {},
      onAdd: async () => false,
      onTyped() {},
      onEmail() {},
      onCopy() {},
    }),
  );
  assert.match(html, /type="email"[^>]*value="new@example\.com"/);
  assert.match(html, /<input type="checkbox" checked=""[^>]*\/>Minecraft<\/label>/);
  assert.match(html, /Bedrock gamertag \(optional\)[\s\S]*value="Steve"/);
});

// The Members card as the page draws it for these rows.
type Drawn = { asking?: Asking | null; said?: Said; recap?: Group | null };
const membersCard = async () => {
  const { Members } = await load<typeof import("./MemberList.tsx")>("/MemberList.tsx");
  return (roster: Roster, { asking = null, said = null, recap = null }: Drawn = {}) =>
    renderToStaticMarkup(
      createElement(Members, {
        roster,
        now: new Date(2026, 10, 15),
        pending: null,
        asking,
        recap,
        said,
        invited: undefined,
        selected: null,
        listLine: { current: null },
        rowLines: new Map(),
        inviters: new Map(),
        question: { current: null },
        onGrant() {},
        onAsk: () => true,
        onRecap: async () => null,
        onRemove() {},
        onSignOut() {},
        onAllowlist() {},
        onEmail() {},
        onCopy() {},
        onClose() {},
      }),
    );
};

// What the last change said, which opens the row it is about.
const saidOf = (email: string): Said => ({ email, text: "Said.", focus: false, seen: null });

// The markup's texts, in the order they are read.
const textsIn = (html: string) => html.split(/<[^>]*>/).filter(Boolean);

// Each box by its whole name, with the texts that describe it to assistive
// technology. An id that a box names must be in the markup once.
const boxesIn = (html: string) =>
  [...html.matchAll(/<label[^>]*><input type="checkbox"([^>]*)\/>([^<]*)<\/label>/g)].map(([, attributes, name]) => {
    const ids = /aria-describedby="([^"]*)"/.exec(attributes!)?.[1]!.split(" ") ?? [];
    const texts = ids.map((id) => {
      const [, after, ...again] = html.split(` id="${id}"`);
      assert.ok(after && again.length === 0, `${name} names ${id}, which is there once`);
      return textsIn(`<${after}`)[0];
    });
    return [name, ...texts];
  });

test("a note under the Let's Plan Soccer box says what it adds, in the invite and in an open row", async () => {
  assert.equal(PUBLIC_NOTE, "Everyone can open it. This adds remembered teams and a connected calendar.");
  const { Invite } = await load<typeof import("./Invite.tsx")>("/Invite.tsx");
  const invite = renderToStaticMarkup(
    createElement(Invite, {
      roster: { you: "owner@example.com", members: [], sendsEmail: false },
      pending: null,
      draft: { email: "", ticked: [], edition: "java", name: "" },
      added: null,
      allowlist: false,
      selected: false,
      result: { current: null },
      onDraft() {},
      onAdd: async () => false,
      onTyped() {},
      onEmail() {},
      onCopy() {},
    }),
  );
  const card = await membersCard();
  const roster = { you: "owner@example.com", members: [member({ email: KID, tools: ["soccer"], devices: 1 })], sendsEmail: false };
  for (const html of [invite, card(roster, { said: saidOf(KID) })]) {
    const texts = textsIn(html);
    const at = texts.indexOf(PUBLIC_NOTE);
    assert.deepEqual(texts.slice(at - 1, at + 2), ["Let’s Plan Soccer", PUBLIC_NOTE, "Minecraft"]);
    assert.equal(texts.lastIndexOf(PUBLIC_NOTE), at);
    // Outside every label, so the box keeps its name.
    assert.ok(html.replace(/<label[\s\S]*?<\/label>/g, "").includes(PUBLIC_NOTE));
    assert.match(html, />Let’s Plan Soccer<\/label>/);
  }

  const closed = textsIn(card(roster));
  assert.ok(!closed.includes(PUBLIC_NOTE));
  assert.ok(closed.includes("Cabinets: Let’s Plan Soccer."));
});

test("the note describes the Let's Plan Soccer box alone, and a locked box keeps its own", async () => {
  const { ToolBoxes } = await load<typeof import("./parts.tsx")>("/parts.tsx");
  const boxes = (held: string[]) =>
    boxesIn(renderToStaticMarkup(createElement(ToolBoxes, { checked: (id) => held.includes(id), busy: false, onToggle() {} })));
  const soccer = ["Let’s Plan Soccer", PUBLIC_NOTE];
  const admin = [["Foundry Admin"], ["Minecraft Admin"]];
  assert.deepEqual(boxes([]), [["Foundry"], soccer, ["Minecraft"], ["Wish Lists"], ...admin]);
  assert.deepEqual(boxes(["soccer", "minecraft", "minecraft-admin"]), [
    ["Foundry"],
    soccer,
    ["Minecraft", "Minecraft comes with Minecraft Admin, so it stays ticked."],
    ["Wish Lists"],
    ...admin,
  ]);
});

test("each open row's Let's Plan Soccer box has a note of its own", async () => {
  const card = await membersCard();
  const members = [member({ email: "owner@example.com", devices: 2 }), member({ email: KID, devices: 1 })];
  const html = card(
    { you: "owner@example.com", members, sendsEmail: false },
    { said: saidOf(KID), asking: { kind: "sign-out", email: "owner@example.com" } },
  );
  const soccer = ["Let’s Plan Soccer", PUBLIC_NOTE];
  assert.deepEqual(boxesIn(html).filter(([name]) => name === soccer[0]), [soccer, soccer]);
  assert.equal(textsIn(html).filter((text) => text === PUBLIC_NOTE).length, 2);
});

test("a closed row says what the Member can open and what they hold, and its one control is Change access", async () => {
  const card = await membersCard();
  const members = [
    member({ email: "owner@example.com", tools: ["wish", "lobby-admin"] }),
    member({ email: KID, tools: ["soccer", "foundry", "foundry-admin", "pinball"], devices: 1 }),
  ];
  const roster = { you: "owner@example.com", members, sendsEmail: false };
  const recap: Group = { name: "", members: [], writer: KID, published: false, draft: false, revision: 1, campaign: null, campaigns: [] };
  const rows = (drawn?: Drawn) => card(roster, { recap, ...drawn }).split("<li ").slice(1);
  const notes = (row: string) => [...row.matchAll(/<p class="la-note">(.*?)<\/p>/g)].map((m) => m[1]);
  const controls = (row: string) => [...row.matchAll(/<(button|input|a) [^>]*>/g)].length;

  const [owner, kid] = rows();
  assert.deepEqual(notes(owner!), ["Cabinets: Wish Lists.", "You hold Lobby Admin. Only the Owner command gives or takes it."]);
  const about = [
    "Cabinets: Foundry and Let’s Plan Soccer. Admin access: Foundry Admin.",
    "Writes the Foundry recap.",
    "Also holds pinball, which this page doesn’t offer.",
  ];
  assert.deepEqual(notes(kid!), about);
  assert.match(kid!, /<button [^>]*aria-expanded="false"[^>]*>.*?Change access<span class="visually-hidden"> for kid@example\.com<\/span><\/button>/);
  assert.deepEqual([controls(owner!), controls(kid!)], [1, 1]);

  // Open, it says the same and has the rest under it, in the order on screen.
  const open = rows({ said: saidOf(KID) })[1]!;
  assert.deepEqual(notes(open).slice(0, 3), about);
  assert.match(open, /aria-expanded="true"[\s\S]*type="checkbox"[\s\S]*>Sign out everywhere<[\s\S]*>Remove<[\s\S]*>Said\.</);
  assert.doesNotMatch(open, /aria-expanded="true" aria-disabled/);
});

test("a row that asks a question puts its actions out of reach and can't be closed, and says so when the question is for the player", async () => {
  const card = await membersCard();
  const roster = {
    you: "owner@example.com",
    members: [member({ email: "owner@example.com" }), member({ email: KID, devices: 1 })],
    sendsEmail: false,
  };
  const html = (asking: Asking | null, said: Said = null) => card(roster, { asking, said });
  assert.match(html(null, saidOf(KID)), /<div class="la-acts">/);
  const asked = html({ kind: "remove", email: KID });
  assert.match(asked, /aria-expanded="true" aria-disabled="true"[\s\S]*<div class="la-acts" data-asking="true">[\s\S]*Remove<span[\s\S]*class="la-asking"/);

  // The tick that opens the player question says that it follows, for as
  // long as the question is open.
  const given: Said = { email: KID, text: "Given.", focus: false, seen: null, asks: true };
  const follows = /role="status">Given\.<span class="visually-hidden"> A question about their player name follows\.<\/span>/;
  assert.match(html({ kind: "allowlist", email: KID, edition: "java", name: "", problem: "" }, given), follows);
  assert.doesNotMatch(html(null, given), /A question about their player name follows/);
});

test("the row of a Member being removed says so in place of its boxes, and offers only Remove", async (t) => {
  const card = await membersCard();
  // The invite's line names the address the page is at.
  Object.assign(globalThis, { window: { location: { origin: "https://lobby.example.com" } } });
  t.after(() => Reflect.deleteProperty(globalThis, "window"));
  const row = (kid: Partial<Member>, drawn?: Drawn) => {
    const members = [member({ email: "owner@example.com", tools: ["lobby-admin"] }), member({ email: KID, tools: ["soccer", "foundry"], ...kid })];
    return card({ you: "owner@example.com", members, sendsEmail: true }, drawn).split("<li ")[2];
  };
  const CONTROLS = { change: />Change access</, box: /type="checkbox"/, copy: />Copy invite/, email: />Email invite/, signOut: />Sign out everywhere/, remove: />Remove</ };
  const controls = (html: string) => Object.entries(CONTROLS).filter(([, control]) => control.test(html)).map(([name]) => name);

  // The same Member before the removal, with their row open.
  const open = { said: saidOf(KID) };
  assert.deepEqual(controls(row({ devices: 0 }, open)), ["change", "box", "copy", "email", "remove"]);
  assert.deepEqual(controls(row({ devices: 1 }, open)), ["change", "box", "signOut", "remove"]);
  assert.doesNotMatch(row({}), /Being removed/);

  const line = "Being removed. They can’t sign in. Press Remove again to finish.";
  assert.equal(removingLine(member({ removing: true })), line);
  const removing = row({ removing: true });
  assert.deepEqual(controls(removing), ["remove"]);
  assert.ok(removing.includes(`<p class="la-note">${line}</p>`), removing);

  // What they could open goes, and a grant the page has no box for with it.
  assert.match(row({}), /Cabinets: Foundry and Let’s Plan Soccer\./);
  assert.doesNotMatch(removing, /Cabinets:/);
  assert.match(row({ tools: ["pinball"] }), /Also holds pinball/);
  assert.doesNotMatch(row({ tools: ["pinball"], removing: true }), /Also holds/);

  // Someone else is the group's writer as the site has it, which never names
  // a Member being removed, so the question can only say "if".
  const recap: Group = { name: "", members: [], writer: "ada@example.com", published: true, draft: true, revision: 1, campaign: null, campaigns: [] };
  const asked = { asking: { kind: "remove", email: KID } as const, recap };
  const conditional =
    "If they’re the Foundry group’s writer, its draft is deleted and the group has no writer. If they published the card, it comes down.";
  assert.ok(row({ removing: true }, asked).includes(conditional));
  assert.ok(!row({}, asked).includes("Foundry group’s writer"));

  // One who holds Lobby Admin is the Owner command's to finish.
  const held = { tools: ["foundry", "lobby-admin"] };
  const commandLine = "Being removed. They can’t sign in. Only the Owner command can finish removing them.";
  assert.equal(removingLine(member({ ...held, removing: true })), commandLine);
  assert.deepEqual(controls(row(held, open)), ["change", "box", "copy", "email"]);
  const deputy = row({ ...held, removing: true });
  assert.deepEqual(controls(deputy), []);
  assert.ok(deputy.includes(`<p class="la-note">${commandLine}</p>`), deputy);
  assert.doesNotMatch(deputy, /Holds Lobby Admin/);
});
