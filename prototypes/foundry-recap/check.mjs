// Replays the cases issue #247 asks about against the recap rule and the
// stand-in site, and prints what happened. Run it with
// `node prototypes/foundry-recap/check.mjs`. It exits 1 if any expectation
// fails. It never loads index.html, so it says nothing about how the page is
// drawn.

import { isDeepStrictEqual } from "node:util";
import { newRecap, publish, save, withdraw } from "./rule.js";
import { JOIN_URL, standIn } from "./site.js";
import { sessionLine, visit } from "./page.js";
import { DRAFT, HELD_BACK, PEOPLE, PUBLISHED, SELECTED, prepared } from "./fixtures.js";

let failed = 0;
function expect(what, ok, detail = "") {
  if (!ok) failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? ` (${detail})` : ""}`);
}

const NOW = () => new Date("2026-12-24T19:00:00Z");
const AT = NOW().toISOString();
const TODAY = "2026-12-24";
const HOSTS = ["stopped", "starting", "ready", "unavailable"];
const RECAP = "/api/foundry/recap";
const START = "POST /api/foundry/server/start";
const SAVE = `PUT ${RECAP}/draft`;
const PUBLISH = `POST ${RECAP}/publish`;
const WITHDRAW = `POST ${RECAP}/withdraw`;
// The routes that only the writer may use.
const WRITER = [`GET ${RECAP}/draft`, SAVE, PUBLISH, WITHDRAW];
// What a Foundry player gets where there is no card for them.
const EMPTY = '{"recap":null}';
const FAILURE = '500 {"code":"internal"}';
// "visitor" is nobody the site knows, so it stands for someone not signed in.
const EVERYONE = [...Object.keys(PEOPLE), "visitor"];
const name = (who) => PEOPLE[who]?.name ?? "A Visitor";

const site = (world = prepared()) => standIn(world, NOW);
const text = (answer) => JSON.stringify(answer.body);
const line = (answer) => `${answer.status} ${text(answer)}`;
const ask = (s, route, options) => s.request(...route.split(" "), options);
const recapFor = (s, who) => s.request("GET", RECAP, { as: who });
const sentences = (card) => [card.last_decision, card.objective, card.open_question];

// The same numbers every run.
function seeded(seed) {
  const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  return { random, pick: (list) => list[Math.floor(random() * list.length)] };
}

// Four standings of the same story: never published, published with a newer
// draft (the page's own start), withdrawn with that newer draft, and
// withdrawn before the draft was edited.
const unpublished = () => ({ ...prepared(), recap: save(newRecap(SELECTED), DRAFT) });
const withdrawn = () => {
  const world = prepared();
  return { ...world, recap: withdraw(world.recap, AT).recap };
};
const withdrawnUnedited = () => ({ ...prepared(), recap: withdraw(publish(save(newRecap(SELECTED), PUBLISHED), AT).recap, AT).recap });

// everyAnswer asks every route as one person, each against its own fresh
// world, and says whether that request changed the world.
function everyAnswer(build, who, body = PUBLISHED) {
  return site().paths.map((route) => {
    const s = site(build());
    const before = structuredClone(s.world);
    const answer = ask(s, route, { as: who, body });
    return { route, answer, changed: !isDeepStrictEqual(s.world, before) };
  });
}

console.log("Who gets the published card");
{
  const s = site();
  for (const who of ["marlow", "tamsin", "juniper"]) {
    expect(`${name(who)}, in Lantern Road with Foundry, gets session 11`, isDeepStrictEqual(recapFor(s, who).body.recap, PUBLISHED));
  }
  const never = text(recapFor(site({ ...prepared(), recap: newRecap(SELECTED) }), "marlow"));
  expect("where no recap was ever written, a player gets an empty answer", never === EMPTY);
  for (const who of ["bexley", "quill"]) {
    expect(`${name(who)}, with Foundry in the second group, gets that same empty answer`, text(recapFor(s, who)) === never);
  }
  console.log(`       Bexley asks for the recap: ${line(recapFor(s, "bexley"))}`);
  const okon = recapFor(s, "okon");
  expect("Okon, in Lantern Road without Foundry, is refused", line(okon) === '403 {"code":"no_access"}');
  expect("someone not signed in is refused, whatever name they give", ["visitor", "constructor", "__proto__"].every((who) => recapFor(s, who).status === 401));
}

console.log("Writing is apart from server control");
{
  const roles = {
    tamsin: "Foundry Admin in Lantern Road",
    quill: "Foundry Admin in the second group",
    bexley: "the second group's writer",
    marlow: "a Lantern Road player",
  };
  for (const [who, role] of Object.entries(roles)) {
    const tries = everyAnswer(prepared, who).filter((t) => WRITER.includes(t.route));
    expect(`${name(who)}, ${role}, cannot read the draft, save, publish or withdraw`,
      tries.length === 4 && tries.every((t) => t.answer.status === 403 && !t.changed));
  }
  const refused = everyAnswer(prepared, "juniper").find((t) => t.route === START);
  expect("Juniper, the writer, cannot start Foundry", refused.answer.status === 403 && !refused.changed);
  const s = site();
  const started = ask(s, START, { as: "tamsin" });
  expect("Tamsin, with Foundry Admin, can", started.status === 202 && s.world.starts === 1 && s.world.host === "starting");
  const draft = site().request("GET", `${RECAP}/draft`, { as: "juniper" });
  expect("Juniper reads the draft, and it differs from what players have",
    draft.status === 200 && isDeepStrictEqual(draft.body.draft, DRAFT) && draft.body.changed === true);
  const first = site(unpublished()).request("GET", `${RECAP}/draft`, { as: "juniper" }).body;
  const sent = ask(site(), PUBLISH, { as: "juniper" }).body;
  const taken = ask(site(), WITHDRAW, { as: "juniper" }).body;
  expect("the writer's answer says where the card stands, since when, and that a card just published is the draft",
    isDeepStrictEqual(first.standing, { kind: "draft", at: null }) && first.changed === false
    && isDeepStrictEqual(sent.standing, { kind: "published", at: AT }) && sent.changed === false
    && isDeepStrictEqual(taken.standing, { kind: "withdrawn", at: AT }) && taken.changed === false);
}

console.log("A draft or withdrawn card returns no text to players");
{
  const story = [...Object.values(PUBLISHED), ...Object.values(DRAFT)].filter((part) => typeof part === "string");
  for (const [label, build] of [["before the first publish", unpublished], ["after withdrawal", withdrawn]]) {
    const answers = EVERYONE.map((who) => recapFor(site(build()), who));
    expect(`${label}, nobody who asks for the recap gets a word of the story`,
      answers.every((a) => !a.body.recap && story.every((part) => !text(a).includes(part))));
  }

  let searched = 0;
  const held = [];
  for (const build of [prepared, unpublished, withdrawn]) {
    for (const who of EVERYONE) {
      for (const t of everyAnswer(build, who)) {
        searched++;
        if (text(t.answer).includes(HELD_BACK)) held.push(who);
      }
    }
  }
  expect(`"${HELD_BACK}", the detail held back in the draft, reaches the writer alone`,
    held.length > 0 && held.every((who) => who === "juniper"), `${searched} answers searched, ${held.length} held it`);

  // The same player before and after the withdrawal.
  const s = site();
  const had = recapFor(s, "marlow").body.recap;
  ask(s, WITHDRAW, { as: "juniper" });
  const left = recapFor(s, "marlow");
  expect("Marlow reads the card, the writer withdraws it, and Marlow's next read is empty", isDeepStrictEqual(had, PUBLISHED) && text(left) === EMPTY);
  console.log(`       After withdrawal, Marlow asks for the recap: ${line(left)}`);

  // Withdrawing drops the published copy. Its words are then wherever the
  // draft still has them, and the draft goes to the writer alone.
  const carried = (build) => EVERYONE.flatMap((who) => everyAnswer(build, who, DRAFT)
    .filter((t) => sentences(PUBLISHED).some((part) => text(t.answer).includes(part))).map(() => who));
  expect("withdrawn with the draft already on session 12, the session 11 card is in no answer to anyone", carried(withdrawn).length === 0);
  const kept = carried(withdrawnUnedited);
  expect("withdrawn before its draft was edited, its words stay in the writer's draft and reach nobody else",
    kept.length > 0 && kept.every((who) => who === "juniper"));

  // Publishing after a withdrawal sends the draft, whichever card that is.
  const same = site(withdrawnUnedited());
  ask(same, PUBLISH, { as: "juniper" });
  expect("that unedited card goes back with one request and no retyping", isDeepStrictEqual(recapFor(same, "marlow").body.recap, PUBLISHED));
  const newer = site(withdrawn());
  ask(newer, PUBLISH, { as: "juniper" });
  expect("with a newer draft, publishing after a withdrawal sends that draft, and session 11 does not come back",
    isDeepStrictEqual(recapFor(newer, "marlow").body.recap, DRAFT));
}

console.log("The writer's preview is what the group gets");
{
  const { random, pick } = seeded(247);
  const words = ["key", "lantern", "bell", "map", "chapel", "Vane", "north", " ", "\n", "\t", "“who?”", "<b>", "&amp;", "é", "🔔", "it's", '"'];
  const sentence = () => Array.from({ length: Math.floor(random() * 70) }, () => pick(words)).join(pick(["", " ", " "]));
  const two = (n) => String(n).padStart(2, "0");
  let asPreviewed = 0, refused = 0, wrong = 0, early = 0;
  const RUNS = 500;
  for (let i = 0; i < RUNS; i++) {
    const s = site();
    const sent = {
      session: pick([1, 12, 999, "7", 3, 40, 0, 1000]),
      played_on: random() < 0.9 ? `2026-${two(1 + Math.floor(random() * 12))}-${two(1 + Math.floor(random() * 28))}` : pick(["2026-02-31", ""]),
      last_decision: sentence(), objective: sentence(), open_question: sentence(),
    };
    const preview = ask(s, SAVE, { as: "juniper", body: sent }).body.draft;
    // Saved and not yet published: players still have session 11.
    if (!isDeepStrictEqual(recapFor(s, "marlow").body.recap, PUBLISHED)) early++;
    const published = ask(s, PUBLISH, { as: "juniper" });
    const got = recapFor(s, "marlow").body.recap;
    // A preview with an empty part is refused, and players keep session 11.
    if (Object.values(preview).some((part) => !part)) {
      if (published.status === 400 && isDeepStrictEqual(got, PUBLISHED)) refused++; else wrong++;
    } else if (published.status === 200 && isDeepStrictEqual(got, preview)) asPreviewed++;
    else wrong++;
  }
  expect(`${RUNS} generated drafts: saving one changes nothing players get until it is published`, early === 0);
  expect("each one published reaches the group exactly as previewed", wrong === 0 && asPreviewed > 0,
    `${asPreviewed} published, ${refused} refused as incomplete`);
  expect("an incomplete draft is refused and players keep the card they had", refused > 0 && wrong === 0);

  const read = (part, value) => ask(site(), SAVE, { as: "juniper", body: { ...DRAFT, [part]: value } }).body.draft[part];
  expect("a session is a whole number from 1 to 999, and a day is a real day",
    [0, 1000, 7.5, "twelve"].every((value) => read("session", value) === null) && [1, 999, "7"].every((value) => read("session", value) === Number(value))
    && ["2026-02-31", "12/19/2026", ""].every((value) => read("played_on", value) === "") && read("played_on", "2028-02-29") === "2028-02-29");
  expect("a text is cut at 240 characters and its spaces are tidied", read("objective", "x".repeat(300)) === "x".repeat(240) && read("objective", "  a \n b  ") === "a b");
}

console.log("A published card with Foundry stopped or out of reach");
{
  for (const host of HOSTS) {
    const view = visit(site({ ...prepared(), host }), "marlow");
    expect(`Foundry ${host}: a visit as Marlow is given the card and the join address`,
      view.state === host && view.recap.kind === "card" && isDeepStrictEqual(view.recap.card, PUBLISHED) && view.href === JOIN_URL
      && view.checkedAt === (host === "unavailable" ? null : AT));
  }
  const out = site({ ...prepared(), host: "unavailable" }).request("GET", "/api/foundry/server", { as: "marlow" });
  expect("out of reach, the status answer is the site's 503 with the join address", line(out) === `503 {"code":"tool_unavailable","join_url":"${JOIN_URL}"}`);
  console.log(`       The card is headed: ${sessionLine(PUBLISHED, TODAY)}`);
  expect("the heading gives the session, the day played and its age", sessionLine(PUBLISHED, TODAY) === "Session 11 · played Sat, Dec 12 · 12 days ago");
  expect("a year on, it reads as old", sessionLine(PUBLISHED, "2027-12-24") === "Session 11 · played Sat, Dec 12, 2026 · 12 months ago");
  const ages = [
    ["2026-12-12", "today"], ["2026-12-13", "yesterday"], ["2026-12-25", "13 days ago"], ["2026-12-26", "2 weeks ago"],
    ["2027-02-09", "8 weeks ago"], ["2027-02-10", "2 months ago"],
  ];
  expect("in between it says today, yesterday, weeks and months", ages.every(([today, age]) => sessionLine(PUBLISHED, today).endsWith(` · ${age}`)));
}

console.log("No page view starts a server");
{
  let visits = 0, requests = 0, bad = 0;
  for (const who of EVERYONE) for (const host of HOSTS) for (const build of [prepared, unpublished, withdrawn]) for (const recapBroken of [false, true]) {
    const s = site({ ...build(), host, recapBroken });
    const before = structuredClone(s.world);
    visit(s, who);
    visits++;
    requests += s.asked.length;
    if (s.asked.some((r) => r.method !== "GET") || s.world.starts !== 0 || !isDeepStrictEqual(s.world, before)) bad++;
  }
  expect("the requests of a page view only read: no start is sent and nothing changes", bad === 0, `${visits} page views, ${requests} requests`);
}

console.log("A recap failure leaves joining as it was");
{
  const joining = (view) => JSON.stringify([view.state, view.label, view.meaning, view.primary, view.caveat, view.href]);
  let compared = 0, same = 0, refused = 0;
  for (const who of EVERYONE) for (const host of HOSTS) {
    const fine = visit(site({ ...prepared(), host }), who);
    const failing = visit(site({ ...prepared(), host, recapBroken: true }), who);
    // Okon and a Visitor have no status and no join address to compare.
    if (fine.kind !== "foundry") {
      if (failing.kind === fine.kind) refused++;
      continue;
    }
    compared++;
    if (failing.kind === "foundry" && failing.href === JOIN_URL && joining(failing) === joining(fine)) same++;
  }
  expect("with the recap failing, the status and the join address are the same for everyone who has them", compared === 20 && same === compared, `${compared} page views compared`);
  expect("Okon and a Visitor are refused the page as before", refused === 8);
  const view = visit(site({ ...prepared(), recapBroken: true }), "marlow");
  expect("a visit as Marlow is told the recap could not be loaded and keeps the join address", view.recap.kind === "failed" && view.href === JOIN_URL);
  const failure = recapFor(site({ ...prepared(), recapBroken: true }), "marlow");
  console.log(`       With the recap failing, Marlow asks for it: ${line(failure)}`);
  expect("the failure carries no word of the story", line(failure) === FAILURE);
}

// Requests in a seeded order, by the writer and by everyone else. After each
// one, everyone asks for the recap. What they should be given is kept in
// draft and given below, apart from rule.js: a save changes the draft, and
// only the writer's publish or withdrawal changes what players get.
console.log("Any order of requests, with everyone asking after each one");
{
  const { random, pick } = seeded(2470);
  // Card text is marked, so an answer that carries any can be told. A card
  // that is not whole has no objective.
  const walked = (n, whole = true) => ({
    session: 1 + (n % 999), played_on: "2026-12-12",
    last_decision: `walk-${n} decision`, objective: whole ? `walk-${n} objective` : "", open_question: `walk-${n} question`,
  });
  const PLAYERS = ["juniper", "marlow", "tamsin"];
  const OTHERS = { bexley: `200 ${EMPTY}`, quill: `200 ${EMPTY}`, okon: '403 {"code":"no_access"}', visitor: '401 {"code":"signed_out"}' };
  const WALKS = 300, STEPS = 12;
  let n = 2, requests = 0, reads = 0, saves = 0, publishes = 0, refusals = 0, withdrawals = 0;
  const wrong = new Set();
  for (let walk = 0; walk < WALKS; walk++) {
    let recap = save(newRecap(SELECTED), walked(0));
    let given = null;
    const from = pick(["draft", "published", "withdrawn"]);
    if (from !== "draft") {
      recap = publish(recap, AT).recap;
      given = walked(0);
    }
    if (from === "withdrawn") {
      recap = withdraw(recap, AT).recap;
      given = null;
    }
    let draft = walked(1);
    const s = site({ ...prepared(), recap: save(recap, draft) });

    for (let step = 0; step < STEPS; step++) {
      // The writer asks more often than anyone else, so the card keeps changing.
      const who = pick(["juniper", "juniper", "juniper", ...EVERYONE]);
      const route = pick(s.paths);
      const sent = walked(n++, random() < 0.8);
      const answer = ask(s, route, { as: who, body: sent });
      requests++;
      if (who !== "juniper") {
        if (route !== `GET ${RECAP}` && text(answer).includes("walk-")) wrong.add("an answer to someone who is not the writer carried card text");
      } else if (route === SAVE) {
        draft = sent;
        saves++;
      } else if (route === PUBLISH) {
        if (draft.objective) {
          given = draft;
          publishes++;
        } else {
          refusals++;
          if (line(answer) !== '400 {"code":"incomplete","missing":["objective"]}') wrong.add("an incomplete draft was not refused as incomplete");
        }
      } else if (route === WITHDRAW) {
        if (given) {
          given = null;
          withdrawals++;
        } else if (line(answer) !== '409 {"code":"not_published"}') wrong.add("a withdrawal with nothing published was not refused");
      }

      for (const reader of EVERYONE) {
        const got = recapFor(s, reader);
        reads++;
        const right = PLAYERS.includes(reader) ? got.status === 200 && isDeepStrictEqual(got.body.recap, given) : line(got) === OTHERS[reader];
        if (!right) wrong.add(`${name(reader)} was given something other than the rule says`);
      }
      const { standing } = s.world.recap;
      if (standing.kind !== "published" && JSON.stringify(standing).includes("walk-")) wrong.add("a card that is not published was kept beside the draft");
    }
  }
  console.log(`       ${WALKS} orders of ${STEPS} requests: ${requests} requests, ${reads} reads of the recap`);
  console.log(`       the writer saved ${saves} drafts, published ${publishes}, was refused ${refusals} incomplete ones and withdrew ${withdrawals}`);
  expect("after every request, each person was given exactly what the rule says",
    wrong.size === 0 && saves > 0 && publishes > 0 && refusals > 0 && withdrawals > 0, [...wrong].join("; "));
}

// One invented person for every mix of grants, groups and writer, against
// every standing, host state and recap failure. The text is marked, so any
// answer that carries it can be counted. What should happen is restated here
// from the issue, apart from rule.js.
console.log("Every combination of grants, group, writer, standing, host and failure");
{
  const SHOWN = "shown-7f3a", UNSHOWN = "draft-91c2", SENT = "sent-0d5e";
  const marked = (mark, session) => ({
    session, played_on: "2026-12-12", last_decision: `${mark} decision`, objective: `${mark} objective`, open_question: `${mark} question`,
  });
  const build = ({ grants, inSelected, inSecond, designated, standing, host, recapBroken }) => {
    const people = { subject: { id: "subject", name: "Subject", grants }, other: { id: "other", name: "Other", grants: ["foundry"] } };
    const groups = {
      selected: { name: "Selected", members: inSelected ? ["subject", "other"] : ["other"], writer: designated ? "subject" : "other" },
      second: { name: "Second", members: inSecond ? ["subject"] : [], writer: "other" },
    };
    let recap = newRecap("selected");
    if (standing !== "draft") recap = publish(save(recap, marked(SHOWN, 11)), AT).recap;
    if (standing === "withdrawn") recap = withdraw(recap, AT).recap;
    return { people, groups, recap: save(recap, marked(UNSHOWN, 12)), host, starts: 0, recapBroken };
  };

  let combinations = 0, answers = 0, draftSeen = 0, shownSeen = 0;
  const wrong = new Set();
  for (const grants of [[], ["foundry"], ["foundry-admin"], ["foundry", "foundry-admin"]])
  for (const inSelected of [false, true]) for (const inSecond of [false, true]) for (const designated of [false, true])
  for (const standing of ["draft", "published", "withdrawn"]) for (const host of HOSTS) for (const recapBroken of [false, true]) {
    const c = { grants, inSelected, inSecond, designated, standing, host, recapBroken };
    const reads = inSelected && grants.includes("foundry");
    const writes = designated && reads;
    const controls = grants.includes("foundry-admin");
    combinations++;

    const page = standIn(build(c), NOW);
    const untouched = structuredClone(page.world);
    const view = visit(page, "subject");
    if (page.asked.some((r) => r.method !== "GET") || !isDeepStrictEqual(page.world, untouched)) wrong.add("a page view changed something");
    // Either Foundry grant opens the page. The card is for group players with
    // Foundry, the failure note for anyone with the Foundry grant, and the
    // writer's part for the writer.
    const wanted = grants.length === 0 ? "no-access"
      : recapBroken && grants.includes("foundry") ? "failed"
      : reads && standing === "published" ? "card" : "none";
    if ((view.kind === "foundry" ? view.recap.kind : view.kind) !== wanted) wrong.add("a page view was given the wrong recap");
    if (wanted === "card" && !JSON.stringify(view.recap.card).includes(SHOWN)) wrong.add("a page view's card was not the published card");
    if (Boolean(view.writing) !== (writes && !recapBroken)) wrong.add("the writer's part went to the wrong page view");

    for (const route of page.paths) {
      const s = standIn(build(c), NOW);
      const before = structuredClone(s.world);
      const answer = ask(s, route, { as: "subject", body: marked(SENT, 13) });
      const body = text(answer);
      answers++;

      if (body.includes(UNSHOWN)) { draftSeen++; if (!writes) wrong.add("draft text reached someone who is not the writer"); }
      if (body.includes(SHOWN)) { shownSeen++; if (!(reads && standing === "published")) wrong.add("published text reached someone it should not"); }
      if (body.includes("Selected") || body.includes("Second") || body.includes("Other")) wrong.add("an answer named a group or a person");

      if (!isDeepStrictEqual(s.world.recap, before.recap) && !writes) wrong.add("someone who is not the writer changed the recap");
      if ((s.world.starts !== before.starts || s.world.host !== before.host) && !(controls && route === START)) wrong.add("Foundry was started without Foundry Admin");
      if (WRITER.includes(route) && !writes && answer.status !== 403) wrong.add("a writer route answered someone who is not the writer");
      if (route === START && !controls && answer.status !== 403) wrong.add("the start route answered someone without Foundry Admin");
      if (recapBroken && route.includes(RECAP) && answer.status !== 403 && line(answer) !== FAILURE) wrong.add("a failing recap answered with more than the failure");

      // Then a group player with Foundry asks. Only the writer's publish or
      // withdrawal changes what that player gets, and saved text never shows.
      const next = text(recapFor(s, "other"));
      const changes = writes && !recapBroken;
      const stillShown = standing === "published" && !recapBroken && !(changes && (route === PUBLISH || route === WITHDRAW));
      if (next.includes(SENT)) wrong.add("saved text reached a player without being published");
      if (next.includes(UNSHOWN) !== (changes && route === PUBLISH)) wrong.add("a player got the draft, or did not get it once published");
      if (next.includes(SHOWN) !== stillShown) wrong.add("a player lost or kept the published card when they should not");

      if (recapBroken) continue;
      if (route === `GET ${RECAP}`) {
        if (reads && standing === "published" && !body.includes(SHOWN)) wrong.add("a group player with Foundry did not get the published card");
        if (grants.includes("foundry") && !writes && !(reads && standing === "published") && body !== EMPTY) wrong.add("an empty answer was not the same empty answer");
      }
      if (route === `GET ${RECAP}/draft` && writes && !body.includes(UNSHOWN)) wrong.add("the writer did not get the draft");
    }
  }
  console.log(`       ${combinations} combinations, ${answers} answers read, each followed by a group player's read`);
  console.log(`       draft text in ${draftSeen} answers, published text in ${shownSeen}`);
  expect("draft text reached the writer alone, and published text only group players with Foundry while it was published",
    wrong.size === 0 && draftSeen > 0 && shownSeen > 0, [...wrong].join("; "));
}

console.log(failed === 0 ? "\nAll expectations held." : `\n${failed} expectation(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
