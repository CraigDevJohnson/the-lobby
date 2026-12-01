"use strict";

// A fixture is a state the site itself can no longer make. It is written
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

module.exports = { addMemberLink };
