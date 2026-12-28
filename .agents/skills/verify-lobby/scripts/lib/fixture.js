"use strict";

// A fixture is a state the site cannot make in a run. It is written
// straight into the run's table stand-in, so it proves nothing about how the
// state came to be. Only what the site then does with it counts.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { fail, evidenceDir } = require("./run");

async function call(run, operation, input) {
  const res = await fetch(run.table.url, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-amz-json-1.0", "X-Amz-Target": `DynamoDB_20120810.${operation}` },
    body: JSON.stringify({ TableName: run.table.name, ...input }),
  });
  const answer = await res.json();
  if (res.status !== 200) fail(`the table stand-in refused the fixture: ${answer.message}`);
  return answer;
}

// The two items a Member link from before 2026-11-25 has: the link's secret on
// the Member's calendar, and the look-up from the secret to the Member
// (soccerItem and soccerLinkItem in internal/store/dynamo.go). The Member must
// already remember a Team.
// With an ended Session's Team ID, the Member's one Remembered team becomes
// that Team, as it was before its Session ended.
async function addMemberLink(run, email, endedTeam) {
  const key = { id: { S: `soccer#${email}` } };
  const { Item: calendar } = await call(run, "GetItem", { Key: key, ConsistentRead: true });
  if (!calendar || !calendar.teams.L.length) fail(`${email} remembers no Team yet. Remember one on /soccer first`);
  if (endedTeam) {
    const [team] = calendar.teams.L;
    const ids = Object.keys(team.M).find((name) => Array.isArray(team.M[name].L));
    team.M[ids].L = [{ S: endedTeam }];
    calendar.teams.L = [team];
  }
  const secret = crypto.randomBytes(32).toString("base64url");
  await call(run, "PutItem", { Item: { ...calendar, secret: { S: secret } } });
  await call(run, "PutItem", { Item: { id: { S: `soccerlink#${secret}` }, kind: { S: "soccerlink" }, email: { S: email } } });
  const route = `/soccer/link/member/${secret}.ics`;
  fs.writeFileSync(path.join(evidenceDir(run), "member-link.route"), `${route}\n`);
  return { route };
}

function addedAt(when) {
  if (when === "none") return null;
  const parts = /^(\d{4})-(\d\d)-(\d\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/i.exec(when);
  const day = parts && new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])));
  const real = day && day.getUTCMonth() === Number(parts[2]) - 1 && day.getUTCDate() === Number(parts[3]);
  const seconds = real ? Math.floor(Date.parse(when) / 1000) : NaN;
  if (!(seconds > 0)) fail(`WHEN must be an RFC 3339 instant after 1970, such as 2025-06-15T12:00:00Z, or the word none, not ${when}`);
  return seconds;
}

async function setWishAdded(run, email, title, seconds) {
  const { Item: member } = await call(run, "GetItem", { Key: { id: { S: `member#${email}` } }, ConsistentRead: true });
  if (!member) fail(`${email} is not a Member of this run`);
  const generation = member.generation ? member.generation.S : "";
  const { Item: list } = await call(run, "GetItem", { Key: { id: { S: `wish#personal#${generation}#${email}` } }, ConsistentRead: true });
  if (!list) fail(`${email} has no Wish list yet. Start one on /wish first`);
  const found = list.wishes.L.filter((wish) => wish.M.title.S === title);
  if (found.length !== 1) fail(`${email}'s list has ${found.length} wishes titled "${title}", and the fixture needs exactly one`);
  if (seconds === null) delete found[0].M.added_at;
  else found[0].M.added_at = { N: String(seconds) };
  await call(run, "PutItem", { Item: list });
}

// A hold's end moved to a time in the past, as the day it was made for going by
// would. The holds item is wishholds# and the digest of the list's key
// (wishHoldsKey in internal/store/dynamo.go). The run cannot wait a day, and
// its table stand-in removes nothing by time, so the item stays, as it does
// until the table gets to it.
async function setHoldEnds(run, email, title, seconds) {
  const { Item: member } = await call(run, "GetItem", { Key: { id: { S: `member#${email}` } }, ConsistentRead: true });
  if (!member) fail(`${email} is not a Member of this run`);
  const generation = member.generation ? member.generation.S : "";
  const listKey = `wish#personal#${generation}#${email}`;
  const { Item: list } = await call(run, "GetItem", { Key: { id: { S: listKey } }, ConsistentRead: true });
  if (!list) fail(`${email} has no Wish list yet. Start one on /wish first`);
  const found = list.wishes.L.filter((wish) => wish.M.title.S === title);
  if (found.length !== 1) fail(`${email}'s list has ${found.length} wishes titled "${title}", and the fixture needs exactly one`);
  const holdsKey = `wishholds#${crypto.createHash("sha256").update(listKey).digest("hex")}`;
  const { Item: holds } = await call(run, "GetItem", { Key: { id: { S: holdsKey } }, ConsistentRead: true });
  const own = holds && holds.holds.M[found[0].M.id.S];
  if (!own) fail(`"${title}" on ${email}'s list has no hold. Hold it from another Member's /wish first`);
  for (const buyer of Object.keys(own.M)) own.M[buyer] = { N: String(seconds) };
  holds.expires_at = { N: String(Math.max(...Object.values(holds.holds.M).flatMap((each) => Object.values(each.M).map((end) => Number(end.N))))) };
  await call(run, "PutItem", { Item: holds });
}

// A Member's record as it was saved before 2026-12-25 (#356), when an admin
// Tool didn't bring the Tool it runs: that Tool is taken off the record. The
// pairs are `includes` in web/src/tools.ts.
const BRINGS = { "minecraft-admin": "minecraft", "foundry-admin": "foundry" };

async function takeBrought(run, email) {
  const { Item: member } = await call(run, "GetItem", { Key: { id: { S: `member#${email}` } }, ConsistentRead: true });
  if (!member) fail(`${email} is not a Member of this run`);
  const held = member.tools.L.map((tool) => tool.S);
  const brought = held.filter((tool) => held.some((admin) => BRINGS[admin] === tool));
  if (!brought.length) fail(`${email} has no Cabinet grant included with admin access. Give them minecraft-admin or foundry-admin first`);
  const tools = held.filter((tool) => !brought.includes(tool));
  await call(run, "PutItem", { Item: { ...member, tools: { L: tools.map((S) => ({ S })) } } });
  return tools;
}

module.exports = { addMemberLink, addedAt, takeBrought, setHoldEnds, setWishAdded };
