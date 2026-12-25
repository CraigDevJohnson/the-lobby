// Replays the cases issue #247 asks about against the recap rule and the
// stand-in site, and prints what happened. Run it with
// `node prototypes/foundry-recap/check.mjs`. It exits 1 if any expectation
// fails.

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
// The routes that only the writer may use.
const WRITER = [`GET ${RECAP}/draft`, `PUT ${RECAP}/draft`, `POST ${RECAP}/publish`, `POST ${RECAP}/withdraw`];
// "visitor" is nobody the site knows, so it stands for someone not signed in.
const EVERYONE = [...Object.keys(PEOPLE), "visitor"];
const name = (who) => PEOPLE[who]?.name ?? "A Visitor";

const site = (world = prepared()) => standIn(world, NOW);
const text = (answer) => JSON.stringify(answer.body);
const line = (answer) => `${answer.status} ${text(answer)}`;
const recapFor = (s, who) => s.request("GET", RECAP, { as: who });

// Three standings of the same story: never published, published with a newer
// draft (the page's own start), and withdrawn.
const unpublished = () => ({ ...prepared(), recap: save(newRecap(SELECTED), DRAFT) });
const withdrawn = () => {
  const world = prepared();
  return { ...world, recap: withdraw(world.recap, AT).recap };
};

// everyAnswer asks every route as one person, each against its own fresh
// world, and says whether that request changed the world.
function everyAnswer(build, who, body = PUBLISHED) {
  return site().paths.map((route) => {
    const s = site(build());
    const before = structuredClone(s.world);
    const [method, path] = route.split(" ");
    const answer = s.request(method, path, { as: who, body });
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
  expect("where no recap was ever written, a player gets an empty answer", never === '{"recap":null}');
  for (const who of ["bexley", "quill"]) {
    expect(`${name(who)}, with Foundry in the second group, gets that same empty answer`, text(recapFor(s, who)) === never);
  }
  console.log(`       Bexley asks for the recap: ${line(recapFor(s, "bexley"))}`);
  const okon = recapFor(s, "okon");
  expect("Okon, in Lantern Road without Foundry, is refused", okon.status === 403 && text(okon) === '{"code":"no_access"}');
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
  const started = s.request("POST", "/api/foundry/server/start", { as: "tamsin" });
  expect("Tamsin, with Foundry Admin, can", started.status === 202 && s.world.starts === 1 && s.world.host === "starting");
  const draft = site().request("GET", `${RECAP}/draft`, { as: "juniper" });
  expect("Juniper reads the draft, and it differs from what players have",
    draft.status === 200 && isDeepStrictEqual(draft.body.draft, DRAFT) && draft.body.changed === true);
}

console.log("A draft or withdrawn card returns no text to players");
{
  const story = [...Object.values(PUBLISHED), ...Object.values(DRAFT)].filter((part) => typeof part === "string");
  for (const [label, build] of [["before the first publish", unpublished], ["after withdrawal", withdrawn]]) {
    const answers = EVERYONE.map((who) => recapFor(site(build()), who));
    expect(`${label}, nobody who asks for the recap gets a word of the story`,
      answers.every((a) => !a.body.recap && story.every((part) => !text(a).includes(part))));
  }
  console.log(`       After withdrawal, Marlow asks for the recap: ${line(recapFor(site(withdrawn()), "marlow"))}`);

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

  const gone = EVERYONE.flatMap((who) => everyAnswer(withdrawn, who, DRAFT)).filter((t) => text(t.answer).includes(PUBLISHED.objective));
  expect("after withdrawal the session 11 card is in no answer to anyone, the writer included", gone.length === 0);

  const s = site({ ...prepared(), recap: publish(save(newRecap(SELECTED), PUBLISHED), AT).recap });
  s.request("POST", `${RECAP}/withdraw`, { as: "juniper" });
  const away = recapFor(s, "marlow").body.recap;
  s.request("POST", `${RECAP}/publish`, { as: "juniper" });
  expect("the writer puts a withdrawn card back with one request and no retyping",
    away === null && isDeepStrictEqual(recapFor(s, "marlow").body.recap, PUBLISHED));
}

console.log("The writer's preview is what the group gets");
{
  // The same drafts every run.
  let seed = 247;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const pick = (list) => list[Math.floor(random() * list.length)];
  const words = ["key", "lantern", "bell", "map", "chapel", "Vane", "north", " ", "\n", "\t", "“who?”", "<b>", "&amp;", "é", "🔔", "it's", '"'];
  const sentence = () => Array.from({ length: Math.floor(random() * 70) }, () => pick(words)).join(pick(["", " ", " "]));
  const two = (n) => String(n).padStart(2, "0");
  let asPreviewed = 0, refused = 0, wrong = 0;
  const RUNS = 500;
  for (let i = 0; i < RUNS; i++) {
    const s = site();
    const sent = {
      session: pick([1, 12, 999, "7", 3, 40, 0, 1000]),
      played_on: random() < 0.9 ? `2026-${two(1 + Math.floor(random() * 12))}-${two(1 + Math.floor(random() * 28))}` : pick(["2026-02-31", ""]),
      last_decision: sentence(), objective: sentence(), open_question: sentence(),
    };
    const preview = s.request("PUT", `${RECAP}/draft`, { as: "juniper", body: sent }).body.draft;
    const published = s.request("POST", `${RECAP}/publish`, { as: "juniper" });
    const got = recapFor(s, "marlow").body.recap;
    // A preview with an empty part is refused, and players keep session 11.
    if (Object.values(preview).some((part) => !part)) {
      if (published.status === 400 && isDeepStrictEqual(got, PUBLISHED)) refused++; else wrong++;
    } else if (published.status === 200 && isDeepStrictEqual(got, preview)) asPreviewed++;
    else wrong++;
  }
  expect(`${RUNS} generated drafts: each one published reaches the group exactly as previewed`, wrong === 0 && asPreviewed > 0,
    `${asPreviewed} published, ${refused} refused as incomplete`);
  expect("an incomplete draft is refused and players keep the card they had", refused > 0 && wrong === 0);
  expect("players keep session 11 while the writer's draft is on session 12",
    isDeepStrictEqual(recapFor(site(), "marlow").body.recap, PUBLISHED));
}

console.log("A published card with Foundry stopped or out of reach");
{
  for (const host of HOSTS) {
    const view = visit(site({ ...prepared(), host }), "marlow");
    expect(`Foundry ${host}: Marlow's page shows the card and Open Foundry`,
      view.state === host && view.recap.kind === "card" && isDeepStrictEqual(view.recap.card, PUBLISHED) && view.href === JOIN_URL);
  }
  console.log(`       The card is headed: ${sessionLine(PUBLISHED, TODAY)}`);
  expect("the heading gives the session, the day played and its age", sessionLine(PUBLISHED, TODAY) === "Session 11 · played Sat, Dec 12 · 12 days ago");
  expect("a year on, it reads as old", sessionLine(PUBLISHED, "2027-12-24") === "Session 11 · played Sat, Dec 12, 2026 · 12 months ago");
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
  expect("a page view only reads: no start is sent and nothing changes", bad === 0, `${visits} page views, ${requests} requests`);
}

console.log("A recap failure leaves joining as it was");
{
  const joining = (view) => JSON.stringify([view.kind, view.state, view.label, view.meaning, view.primary, view.caveat, view.href]);
  let compared = 0, same = 0;
  for (const who of EVERYONE) for (const host of HOSTS) {
    compared++;
    if (joining(visit(site({ ...prepared(), host }), who)) === joining(visit(site({ ...prepared(), host, recapBroken: true }), who))) same++;
  }
  expect("with the recap failing, the status and Open Foundry are the same for everyone", same === compared, `${compared} page views compared`);
  const view = visit(site({ ...prepared(), recapBroken: true }), "marlow");
  expect("Marlow's page says the recap could not be loaded and still offers Open Foundry", view.recap.kind === "failed" && view.href === JOIN_URL);
  expect("the failure carries no word of the story", !text(recapFor(site({ ...prepared(), recapBroken: true }), "marlow")).includes("lamplighters"));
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
    visit(page, "subject");
    if (page.asked.some((r) => r.method !== "GET") || !isDeepStrictEqual(page.world, untouched)) wrong.add("a page view changed something");

    for (const route of page.paths) {
      const s = standIn(build(c), NOW);
      const before = structuredClone(s.world);
      const [method, path] = route.split(" ");
      const answer = s.request(method, path, { as: "subject", body: marked(SENT, 13) });
      const body = text(answer);
      answers++;

      if (body.includes(UNSHOWN)) { draftSeen++; if (!writes) wrong.add("draft text reached someone who is not the writer"); }
      if (body.includes(SHOWN)) { shownSeen++; if (!(reads && standing === "published")) wrong.add("published text reached someone it should not"); }
      if (body.includes("Selected") || body.includes("Second") || body.includes("Other")) wrong.add("an answer named a group or a person");

      if (!isDeepStrictEqual(s.world.recap, before.recap) && !writes) wrong.add("someone who is not the writer changed the recap");
      if ((s.world.starts !== before.starts || s.world.host !== before.host) && !(controls && route === START)) wrong.add("Foundry was started without Foundry Admin");
      if (WRITER.includes(route) && !writes && answer.status !== 403) wrong.add("a writer route answered someone who is not the writer");
      if (route === START && !controls && answer.status !== 403) wrong.add("the start route answered someone without Foundry Admin");

      if (recapBroken) continue;
      if (route === `GET ${RECAP}`) {
        if (reads && standing === "published" && !body.includes(SHOWN)) wrong.add("a group player with Foundry did not get the published card");
        if (grants.includes("foundry") && !writes && !(reads && standing === "published") && body !== '{"recap":null}') wrong.add("an empty answer was not the same empty answer");
      }
      if (route === `GET ${RECAP}/draft` && writes && !body.includes(UNSHOWN)) wrong.add("the writer did not get the draft");
    }
  }
  console.log(`       ${combinations} combinations, ${answers} answers read`);
  console.log(`       draft text in ${draftSeen} answers, published text in ${shownSeen}`);
  expect("draft text reached the writer alone, and published text only group players with Foundry while it was published",
    wrong.size === 0 && draftSeen > 0 && shownSeen > 0, [...wrong].join("; "));
}

console.log(failed === 0 ? "\nAll expectations held." : `\n${failed} expectation(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
