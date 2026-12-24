"use strict";

// What is said about a backend the caller named, at launch, by doctor and in
// the evidence.
const namedBackend = (tool, url) =>
  `NAMED BACKEND ${tool} at ${url}: whatever it can reach, this run can change. Use it only if it holds no credentials and is not a way to another computer.`;

// What stands in for what in a run, in words. doctor prints it and the run
// keeps it as stand-ins.txt, so a report can name every stand-in that answered.

function standIns(run) {
  const lines = [];
  const say = (what, replaces, proves) => lines.push(`${what} replaces ${replaces}. It proves nothing about ${proves}.`);
  if (run.options.signIn) {
    say("scripts/access-stand-in.js", "Cloudflare in front of the site and Cloudflare Access on /signin and /admin", "Cloudflare, its sign-in page, its emailed code, its policies or the limit of the site's real Lambda");
    say("scripts/table-stand-in.js", "the site's DynamoDB table, and refuses calls to every other AWS service", "DynamoDB, AWS or the site role's permissions");
  } else {
    say("the memory store", "the site's DynamoDB table", "the site's DynamoDB code, DynamoDB or AWS");
  }
  if (run.soccer.kind === "stand-in") say("scripts/soccer-stand-in.js", "the soccer repo's backend", "that backend or the league");
  if (run.minecraft.kind === "stand-in") say("scripts/minecraft-stand-in.js", "the minecraft repo's Launcher", "that Launcher, Crafty Controller or any game");
  if (run.foundry.kind === "stand-in") say("scripts/foundry-stand-in.js", "the foundry repo's controller", "that controller or the Foundry host");
  // A program the caller named is not a stand-in: what it can reach, this run can change.
  for (const tool of ["soccer", "minecraft", "foundry"]) if (run[tool].kind === "given") lines.push(namedBackend(tool, run[tool].url));
  if (run.options.profiles) say("a set of invented device settings, with a throwaway certificate,", "the family's Gateway settings", "the real filter or a real device");
  return lines;
}

module.exports = { standIns, namedBackend };
