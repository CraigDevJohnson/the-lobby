"use strict";

// A fixture is a state the site cannot make in a run: one it no longer makes,
// or one that takes another day, as a wish added before today does. It is
// written straight into the run's table stand-in, so it proves nothing about
// how the state came to be. Only what the site then does with it counts.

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

// WHEN for a wish's date: an RFC 3339 instant, as Unix seconds, or null for
// the word none. The store keeps 0 for no date, so the instant must be later.
function addedAt(when) {
  if (when === "none") return null;
  const parts = /^(\d{4})-(\d\d)-(\d\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/i.exec(when);
  const day = parts && new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])));
  const real = day && day.getUTCMonth() === Number(parts[2]) - 1 && day.getUTCDate() === Number(parts[3]);
  const seconds = real ? Math.floor(Date.parse(when) / 1000) : NaN;
  if (!(seconds > 0)) fail(`WHEN must be an RFC 3339 instant after 1970, such as 2025-06-15T12:00:00Z, or the word none, not ${when}`);
  return seconds;
}

// Sets added_at on the wish titled title on a Member's own list (wishKey and
// wishItem in internal/store/dynamo.go) to seconds, or removes it for null.
// Nothing else in the item changes, its revision included.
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

module.exports = { addMemberLink, addedAt, setWishAdded };
