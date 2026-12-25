// Replays the cases issue #242 asks about against the voting rule and
// prints what happened. Run it with `node prototypes/game-night/check.mjs`.
// Add `--all` for the longer exhaustive pass. It exits 1 if any expectation
// fails.

import { board, cancel, confirm, newPoll, plainPoll, tally, viewFor, vote, when } from "./rule.js";
import { INVITED, PEOPLE, SCENARIOS, SLOTS, cast, seen } from "./fixtures.js";

let failed = 0;
function expect(what, ok, detail = "") {
  if (!ok) failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? ` (${detail})` : ""}`);
}
const scenario = (id) => SCENARIOS.find((s) => s.id === id).build();
const view = (poll, who) => viewFor(poll, who, seen(poll, who));

console.log("Four votes without the host against three with the host");
{
  const poll = scenario("replay");
  const b = board(poll);
  const plain = plainPoll(poll);
  expect("an ordinary poll announces Friday", plain.winners.join() === "0" && plain.most === 4, `${plain.most} yeses`);
  expect("Friday is not playable: the host is out", !b.slots[0].playable && !b.slots[0].hostIn);
  expect("Saturday is the only playable time and the pick", b.playable.join() === "1" && b.pick === 1);
  expect("the host cannot confirm Friday", confirm(poll, "juniper", 0).reason === "host-out");
  expect("the host can confirm Saturday", confirm(poll, "juniper", 1).ok);
}

console.log("The host has not answered");
{
  const b = board(scenario("missing-host"));
  expect("no time is playable with four yeses and no host", b.playable.length === 0 && b.pick === null && b.slots[0].yes.length === 4);
}

console.log("Two playable times tie");
{
  const poll = scenario("tie");
  const b = board(poll);
  expect("nothing is picked", b.pick === null && b.tie.join() === "0,1");
  expect("the host can confirm either", confirm(poll, "juniper", 0).ok && confirm(poll, "juniper", 1).ok);
}

console.log("No playable time");
{
  const poll = scenario("none");
  const b = board(poll);
  expect("maybes do not make a time playable", b.playable.length === 0);
  expect("every confirmation is refused", SLOTS.every((_, i) => !confirm(poll, "juniper", i).ok));
  expect("the host's view offers nothing to confirm", view(poll, "juniper").can.confirm.length === 0);
}

console.log("A vote changes just before confirmation");
{
  const before = scenario("late-change");
  const hostSaw = view(before, "juniper");
  expect("the host's screen offered Saturday", hostSaw.can.confirm.join() === "1");
  const after = vote(before, "marlow", 1, "no").poll;
  const r = confirm(after, "juniper", 1);
  expect("the confirmation is refused, one short", !r.ok && r.reason === "short" && r.short === 1);
  expect("the poll stays open", after.outcome.kind === "open");
}

console.log("Only the host confirms or cancels");
{
  const poll = scenario("replay");
  expect("another participant cannot confirm", confirm(poll, "marlow", 1).reason === "only-host");
  expect("another participant cannot cancel", cancel(poll, "marlow").reason === "only-host");
  expect("someone not invited cannot vote", vote(poll, "quill", 1, "yes").reason === "not-invited");
}

console.log("A confirmed session is never moved");
{
  let poll = scenario("confirmed");
  expect("a second confirmation is refused", confirm(poll, "juniper", 2).reason === "confirmed");
  // Sunday is playable too. Two of Saturday's three now drop out.
  poll = vote(poll, "tamsin", 1, "no").poll;
  poll = vote(poll, "marlow", 1, "no").poll;
  const v = view(poll, "okon");
  expect("it stays on Saturday", poll.outcome.kind === "confirmed" && poll.outcome.slot === 1);
  expect("everyone is told it is one short", v.outcome.trouble?.short === 1);
  expect("Sunday, still playable, is not taken instead", tally(poll, 2).playable && v.outcome.slot === 1);
  const gone = cancel(poll, "juniper").poll;
  expect("the host cancels it", gone.outcome.kind === "cancelled" && gone.outcome.slot === 1);
  expect("a cancelled poll takes no confirmation", confirm(gone, "juniper", 2).reason === "cancelled");
  expect("a cancelled poll takes no votes", vote(gone, "marlow", 2, "yes").reason === "cancelled");
  expect("nobody is offered a way in", view(gone, "marlow").destination === null);
}

console.log("Who sees what");
{
  const poll = scenario("confirmed");
  expect("someone not invited sees nothing", view(poll, "quill") === null);
  const text = INVITED.map((who) => JSON.stringify(view(poll, who))).join("");
  expect("no view holds an address", !text.includes("@"));
  expect("Marlow holds Foundry and gets the way in", view(poll, "marlow").destination.href === "/foundry");
  expect("Okon is invited without Foundry and gets no way in", view(poll, "okon").destination.href === null);
  const mc = scenario("minecraft");
  expect("for Minecraft it is the other way round",
    view(mc, "okon").destination.href === "/minecraft" && view(mc, "marlow").destination.href === null);
  expect("an open poll offers no way in", view(scenario("replay"), "marlow").destination === null);
}

console.log("Two time zones, one instant");
{
  const poll = scenario("confirmed");
  const instant = poll.slots[poll.outcome.slot];
  for (const who of ["marlow", "tamsin", "okon"]) {
    console.log(`  ${PEOPLE[who].name.padEnd(8)} ${view(poll, who).outcome.when}`);
  }
  // Each label is read back from its own text, as its reader would.
  const read = (who) => {
    const [, date, time] = view(poll, who).outcome.when.split(", ");
    return Date.parse(`${date}, 2027 ${time}`);
  };
  expect("Marlow's and Tamsin's labels differ", view(poll, "marlow").outcome.when !== view(poll, "tamsin").outcome.when);
  expect("both read back to the one confirmed instant", read("marlow") === Date.parse(instant) && read("tamsin") === Date.parse(instant));
  expect("Friday evening in Boise is Saturday in London",
    when(SLOTS[0], "America/Boise").startsWith("Fri") && when(SLOTS[0], "Europe/London").startsWith("Sat"));
}

// Five people, three times. Person 0 hosts.
const five = ["h", "a", "b", "c", "d"];
function pollFrom(code, radix, minimum) {
  const answers = ["yes", "no", "maybe"];
  const votes = {};
  for (const member of five) {
    votes[member] = {};
    for (let slot = 0; slot < 3; slot++) {
      votes[member][slot] = answers[code % radix];
      code = Math.floor(code / radix);
    }
  }
  return { ...newPoll({ title: "", host: "h", tool: "foundry", minimum, slots: SLOTS, invited: five }), votes };
}

console.log("The issue's count: every yes or no pattern, host and three needed");
{
  let unique = 0, wrong = 0, tied = 0;
  for (let code = 0; code < 2 ** 15; code++) {
    const poll = pollFrom(code, 2, 3);
    const plain = plainPoll(poll);
    if (plain.winners.length !== 1) { tied++; continue; }
    unique++;
    const b = board(poll);
    if (!b.slots[plain.winners[0]].playable && b.playable.length > 0) wrong++;
  }
  console.log(`  ${2 ** 15} patterns, ${unique} with one most popular time, ${tied} tied`);
  console.log(`  ${wrong} where that time is not playable and another is`);
  expect("matches the issue: 21,798 and 828", unique === 21798 && wrong === 828);
}

// Minimum 3 takes about half a minute. `--all` runs every minimum from 1 to 5
// and takes about two and a half minutes.
const minimums = process.argv.includes("--all") ? [1, 2, 3, 4, 5] : [3];
console.log(`Every yes, maybe or no pattern, with a minimum of ${minimums.join(", ")}`);
{
  const started = Date.now();
  let polls = 0, confirmable = 0, bad = 0;
  for (const minimum of minimums) {
    for (let code = 0; code < 3 ** 15; code++) {
      const poll = pollFrom(code, 3, minimum);
      polls++;
      const b = board(poll);
      for (let slot = 0; slot < 3; slot++) {
        const yes = five.filter((m) => poll.votes[m][slot] === "yes");
        const should = yes.includes("h") && yes.length >= minimum;
        const r = confirm(poll, "h", slot);
        if (r.ok) confirmable++;
        if (r.ok !== should || b.playable.includes(slot) !== should) bad++;
        if (r.ok && r.poll.outcome.slot !== slot) bad++;
      }
      if (b.pick !== null && !b.playable.includes(b.pick)) bad++;
      if (b.pick === null && b.playable.length === 1) bad++;
    }
  }
  console.log(`  ${polls} polls, ${confirmable} confirmable times, ${Math.round((Date.now() - started) / 1000)} s`);
  expect("a time is offered, picked or confirmed only with the host and enough firm yeses", bad === 0, `${bad} wrong`);
}

console.log(failed === 0 ? "\nAll expectations held." : `\n${failed} expectation(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
