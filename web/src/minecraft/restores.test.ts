import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import { madeAt, parseArchives, type Lost, type World } from "./adminTools.ts";
import {
  parseChecked,
  parseRecorded,
  receiptWords,
  refusalWords,
  createRestoreRequests,
  restoreOf,
  restoreQuestion,
  restoreView,
  sentWords,
  unsureWords,
  waitingWords,
  type LastRestore,
  type Outcome,
  type Refusal,
  type Restores,
} from "./restores.ts";

const NEWER = "20261222T173000Z.tar.gz";
const OLDER = "20261129T120000Z.tar.gz";
const [newer, older] = parseArchives({ archives: [{ name: NEWER }, { name: OLDER }] })!.backups;
const receipt = (outcome: Outcome, accepted_at = "2026-12-23T10:00:00Z", archive = OLDER) => ({ archive, accepted_at, outcome });
const LAST_WEEK = receipt("restored", "2026-12-16T10:00:00Z");

const realFetch = globalThis.fetch;
// The page has four reads on their way at most, so one a test leaves unanswered
// would hold up the next test's.
const unanswered: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (unanswered.length) await unanswered.pop()!();
  globalThis.fetch = realFetch;
});

function page() {
  type Call = { what: string; body: unknown; answer: (status: number, body?: unknown) => Promise<void>; drop: () => Promise<void> };
  const calls: Call[] = [];
  const settled = () => new Promise<void>((done) => setImmediate(done));
  globalThis.fetch = ((url: string, init: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const { pathname, search } = new URL(url, "https://lobby.test");
      assert.equal(pathname, "/api/minecraft/admin/restore");
      calls.push({
        what: `${init.method} ${search}`,
        body: init.body && JSON.parse(String(init.body)),
        answer: (status, body) => {
          resolve(new Response(typeof body === "string" ? body : JSON.stringify(body ?? null), { status }));
          return settled();
        },
        drop: () => {
          reject(new TypeError("network"));
          return settled();
        },
      });
      unanswered.push(calls[calls.length - 1].drop);
    })) as typeof fetch;
  let restores: Restores = new Map();
  const lost: Lost[] = [];
  const requests = createRestoreRequests((r) => (restores = r), (code) => lost.push(code));
  return {
    requests,
    calls,
    lost,
    all: () => restores,
    world: (id = "survival") => restoreOf(restores, id),
    view: (id = "survival") => restoreView(restoreOf(restores, id)),
    posts: () => calls.filter((c) => c.what.startsWith("POST")),
    last: () => calls[calls.length - 1],
  };
}

const recorded = (r: unknown, world = "survival") => ({ world, receipt: r });
const checked = (eligible: unknown, r: unknown = null) => ({ ...recorded(r), eligible });

async function sending(backup = older, known: unknown = null) {
  const p = page();
  void p.requests.review("survival", backup);
  await p.last().answer(200, checked(true, known));
  void p.requests.restore("survival");
  return { ...p, post: p.last() };
}

test("a receipt is read whole or not at all", () => {
  for (const outcome of ["accepted", "restored", "failed", "unconfirmed"] as const) {
    assert.deepEqual(parseRecorded(recorded(receipt(outcome)), "survival"), {
      receipt: { backup: { name: OLDER, made: older.made }, acceptedAt: "2026-12-23T10:00:00Z", outcome },
    });
  }
  assert.deepEqual(parseRecorded(recorded(null), "survival"), { receipt: null });
  const kept = parseRecorded(recorded(receipt("restored", undefined, `keep/${OLDER}`)), "survival");
  assert.deepEqual(kept?.receipt?.backup, { name: `keep/${OLDER}`, made: older.made });
  for (const unreadable of [
    null,
    "<!doctype html>",
    {},
    { world: "survival" },
    { world: "creative", receipt: null },
    recorded("accepted"),
    recorded({}),
    recorded({ ...receipt("accepted"), outcome: "ready" }),
    recorded({ ...receipt("accepted"), accepted_at: "yesterday" }),
    recorded({ ...receipt("accepted"), accepted_at: "2026-13-41T10:00:00Z" }),
    recorded({ ...receipt("accepted"), accepted_at: "2026-02-30T09:00:00Z" }),
    recorded({ ...receipt("accepted"), accepted_at: "2026-02-28T24:00:00Z" }),
    recorded({ ...receipt("accepted"), archive: "20261341T250000Z.tar.gz" }),
    recorded({ ...receipt("accepted"), archive: `keep/keep/${OLDER}` }),
  ]) {
    assert.equal(parseRecorded(unreadable, "survival"), null, JSON.stringify(unreadable));
  }
});

test("only a clear yes or no says whether a world may be restored", () => {
  assert.deepEqual(parseChecked(checked(true), "survival"), { receipt: null, eligible: true });
  assert.equal(parseChecked(checked(false, receipt("failed")), "survival")?.eligible, false);
  for (const unclear of [recorded(null), checked("true"), checked(1), checked(null), checked(true, "accepted"), { eligible: true }]) {
    assert.equal(parseChecked(unclear, "survival"), null, JSON.stringify(unclear));
  }
});

test("Review restore asks the server each time and opens its question only on a yes", async () => {
  const p = page();
  void p.requests.review("survival", older);
  assert.equal(p.last().what, "GET ?world=survival&check=1");
  assert.equal(p.world().review.step, "checking");
  void p.requests.review("survival", newer);
  assert.equal(p.calls.length, 1);
  await p.last().answer(200, checked(true));
  assert.deepEqual(p.world().review, { step: "asking", backup: older });
  assert.equal(p.world("creative").review.step, "idle");
  p.requests.close("survival");
  void p.requests.review("survival", older);
  assert.equal(p.calls.length, 2);
  assert.equal(p.world().review.step, "checking");
});

test("a refused, failed or unreadable check never leads to a restore", async () => {
  const cases: [string, (p: ReturnType<typeof page>) => Promise<void>, string][] = [
    ["running", (p) => p.last().answer(200, checked(false, LAST_WEEK)), "not_stopped"],
    ["still restoring", (p) => p.last().answer(200, checked(false, receipt("accepted"))), "unfinished"],
    ["world gone", (p) => p.last().answer(409, { code: "unknown_world" }), "unknown_world"],
    ["server unsure", (p) => p.last().answer(502, { code: "restore_unconfirmed" }), "unchecked"],
    ["site without the route", (p) => p.last().answer(405), "unchecked"],
    ["backend without the route", (p) => p.last().answer(404, { code: "not_found" }), "unchecked"],
    ["another page's answer", (p) => p.last().answer(200, "<!doctype html>"), "unchecked"],
    ["wrong success status", (p) => p.last().answer(202, checked(true)), "unchecked"],
    ["check left out", (p) => p.last().answer(200, recorded(null)), "unchecked"],
    ["no connection", (p) => p.last().drop(), "unchecked"],
  ];
  for (const [name, answer, why] of cases) {
    const p = page();
    void p.requests.review("survival", older);
    await answer(p);
    assert.deepEqual(p.world().review, { step: "refused", backup: older, why }, name);
    await p.requests.restore("survival");
    assert.deepEqual(p.posts(), [], name);
    assert.equal(p.view().held, why === "unfinished", name);
    p.requests.close("survival");
    assert.equal(p.world().review.step, "idle", name);
  }
});

test("a check that answers after its list closed opens nothing but still brings the receipt", async () => {
  const p = page();
  void p.requests.review("survival", older);
  const first = p.last();
  p.requests.close("survival");
  void p.requests.review("survival", older);
  const second = p.last();
  await first.answer(200, checked(true, LAST_WEEK));
  assert.equal(p.world().review.step, "checking");
  assert.equal(p.view().last?.outcome, "restored");
  await second.answer(200, checked(false));
  assert.equal(p.world().review.step, "refused");
});

test("a check on its way when its World's section goes comes to nothing, and the next one counts", async () => {
  const p = page();
  const check = p.requests.read("survival");
  const failing = p.requests.read("survival");
  const elsewhere = p.requests.read("creative");
  p.requests.leave("survival");
  const before = p.all();
  await p.calls[0].answer(200, recorded(receipt("restored")));
  await p.calls[1].answer(503, { code: "tool_unavailable" });
  assert.deepEqual([await check, await failing], ["superseded", "superseded"]);
  assert.equal(p.all(), before);
  await p.calls[2].answer(200, recorded(LAST_WEEK, "creative"));
  assert.equal(await elsewhere, "loaded");

  const next = p.requests.read("survival");
  await p.last().answer(200, recorded(receipt("restored")));
  assert.equal(await next, "loaded");
  assert.equal(p.view().last?.outcome, "restored");
});

test("a review on its way when its World's section goes opens nothing on the next visit", async () => {
  const p = page();
  void p.requests.review("survival", older);
  p.requests.leave("survival");
  await p.last().answer(200, checked(true, LAST_WEEK));
  assert.equal(p.world().review.step, "idle");
  assert.equal(p.view().last, null);
});

test("a restore on its way when access ends still holds its World once access comes back", async () => {
  const p = await sending();
  p.requests.leave("survival");
  assert.equal(p.world().review.step, "restoring");
  await p.post.answer(202);
  assert.equal(p.view().held, true);
  assert.equal(p.calls.length, 2, "no follow-up read without the grant");
  void p.requests.review("survival", newer);
  assert.equal(p.calls.filter((c) => c.what.endsWith("&check=1")).length, 1);
});

test("leaving Admin drops an earlier receipt and ignores an old restore refusal after re-entry", async () => {
  const p = await sending(newer, LAST_WEEK);
  assert.equal(p.view().last?.backup.name, OLDER);
  p.requests.leave("survival");
  assert.equal(p.view().last, null);
  void p.requests.read("survival");
  await p.last().answer(200, recorded(null));
  await p.post.answer(403, { code: "no_access" });
  assert.deepEqual(p.lost, []);
  assert.equal(p.world().review.step, "idle");
  assert.equal(p.view().last, null);
});

test("an accepted restore shows its backup at once, then the server's receipt", async () => {
  const p = await sending(older, LAST_WEEK);
  assert.deepEqual(p.post.body, { world: "survival", archive: OLDER });
  void p.requests.restore("survival");
  p.requests.close("survival");
  assert.equal(p.posts().length, 1);
  assert.equal(p.world().review.step, "restoring");
  await p.post.answer(202, { world: "survival" });
  assert.deepEqual(p.view(), { last: { backup: older, acceptedAt: null, outcome: "accepted" }, unsure: null, held: true });
  assert.equal(p.last().what, "GET ?world=survival");
  await p.last().answer(200, recorded(receipt("accepted")));
  assert.deepEqual(p.view().last?.acceptedAt, "2026-12-23T10:00:00Z");
  assert.equal(p.calls.length, 3);
});

test("a read that is late or behind never takes away a newer acceptance", async () => {
  const p = page();
  void p.requests.read("survival");
  const early = p.last();
  void p.requests.review("survival", older);
  await p.last().answer(200, checked(true, LAST_WEEK));
  void p.requests.restore("survival");
  await p.last().answer(202, {});
  const followUp = p.last();
  const accepted = { backup: older, acceptedAt: null, outcome: "accepted" };
  await early.answer(200, recorded(null));
  assert.deepEqual(p.view().last, accepted);
  await followUp.answer(200, recorded(LAST_WEEK));
  assert.deepEqual(p.view().last, accepted);
  void p.requests.read("survival");
  await p.last().answer(502, { code: "restore_unconfirmed" });
  assert.deepEqual(p.view(), { last: accepted, unsure: null, held: true });
  assert.equal(p.world().read.failed, true);
  void p.requests.read("survival");
  const slow = p.last();
  void p.requests.read("survival");
  await p.last().answer(200, recorded(receipt("restored")));
  await slow.answer(200, recorded(receipt("accepted")));
  assert.equal(p.view().last?.outcome, "restored");
  assert.equal(p.world().read.failed, false);
});

test("this page's restore holds back another until the server has a result", async () => {
  for (const outcome of ["restored", "failed", "unconfirmed"] as const) {
    const p = await sending();
    await p.post.answer(202, {});
    await p.last().answer(200, recorded(receipt("accepted")));
    const sent = p.calls.length;
    void p.requests.review("survival", newer);
    assert.equal(p.calls.length, sent);
    void p.requests.read("survival");
    await p.last().answer(200, recorded(receipt(outcome)));
    void p.requests.review("survival", newer);
    assert.equal(p.last().what, "GET ?world=survival&check=1");
    await p.last().answer(200, checked(true, receipt(outcome)));
    void p.requests.restore("survival");
    await p.last().answer(202, {});
    assert.deepEqual(p.view().last?.backup, newer);
    assert.equal(p.posts().length, 2);
  }
});

test("a restore in progress holds the world on another visit until its outcome is known", async () => {
  for (const outcome of ["restored", "failed", "unconfirmed"] as const) {
    const p = page();
    void p.requests.read("survival");
    await p.last().answer(200, recorded(receipt("accepted")));
    assert.equal(p.view().held, true);
    void p.requests.review("survival", older);
    await p.requests.restore("survival");
    assert.equal(p.calls.length, 1);
    void p.requests.read("survival");
    await p.last().answer(200, recorded(receipt(outcome)));
    assert.equal(p.view().held, false);
    void p.requests.review("survival", older);
    await p.last().answer(200, checked(true, receipt(outcome)));
    assert.equal(p.world().review.step, "asking");
  }
});

test("returning to a newer request withdraws an open confirmation", async () => {
  const p = page();
  void p.requests.review("survival", older);
  await p.last().answer(200, checked(true, LAST_WEEK));
  assert.equal(p.world().review.step, "asking");
  void p.requests.read("survival");
  await p.last().answer(200, recorded(receipt("accepted")));
  assert.equal(p.world().review.step, "refused");
  await p.requests.restore("survival");
  assert.deepEqual(p.posts(), []);
});

test("a completed receipt clears the earlier wait message", async () => {
  const p = page();
  void p.requests.review("survival", newer);
  await p.last().answer(200, checked(false, receipt("accepted")));
  assert.equal(p.world().review.step, "refused");
  void p.requests.read("survival");
  await p.last().drop();
  assert.deepEqual(p.world().review, { step: "refused", why: "unfinished", backup: newer });
  assert.equal(p.view().held, true);
  void p.requests.read("survival");
  await p.last().answer(200, recorded(receipt("restored")));
  assert.equal(p.world().review.step, "idle");
  assert.equal(p.view().last?.outcome, "restored");
  assert.equal(p.view().held, false);
});

test("a competing restore replaces the advice to stop the world", async () => {
  const p = await sending(newer, LAST_WEEK);
  await p.post.answer(409, { code: "not_stopped" });
  await p.last().answer(200, recorded(receipt("accepted")));
  assert.deepEqual(p.world().review, { step: "refused", why: "changed", backup: newer });
  assert.equal(p.view().held, true);
  assert.equal(p.posts().length, 1);
});

test("a receipt can arrive before the refusal of a second restore", async () => {
  const p = await sending(newer, LAST_WEEK);
  void p.requests.read("survival");
  await p.last().answer(200, recorded(receipt("accepted")));
  await p.post.answer(409, { code: "not_stopped" });
  await p.last().drop();
  assert.deepEqual(p.world().review, { step: "refused", why: "changed", backup: newer });
  assert.equal(p.view().held, true);
});

test("a pending receipt takes priority over a failed or superseded eligibility check", async () => {
  for (const order of ["check failed first", "check failed last", "old check succeeded last"]) {
    const p = page();
    void p.requests.review("survival", older);
    const slowCheck = p.last();
    if (order === "check failed first") {
      await slowCheck.drop();
      assert.deepEqual(p.world().review, { step: "refused", backup: older, why: "unchecked" });
    }
    void p.requests.read("survival");
    await p.last().answer(200, recorded(receipt("accepted")));
    if (order === "check failed last") await slowCheck.drop();
    if (order === "old check succeeded last") await slowCheck.answer(200, checked(true));
    assert.deepEqual(p.world().review, { step: "refused", backup: older, why: "unfinished" }, order);
    await p.requests.restore("survival");
    assert.deepEqual(p.posts(), []);
    assert.equal(p.view().last?.outcome, "accepted");
    void p.requests.read("survival");
    await p.last().answer(200, recorded(receipt("failed")));
    assert.equal(p.world().review.step, "idle");
  }
});

test("the same backup can be restored twice, and old answers never undo a confirmed result", async () => {
  const tick = "2026-12-23T10:00:00.000000001Z";
  const p = await sending(older, receipt("failed"));
  await p.post.answer(202, { accepted: true });
  await p.last().answer(200, recorded(receipt("restored", tick)));
  assert.equal(p.view().last?.acceptedAt, tick);
  assert.equal(p.view().held, false);
  for (const stale of [receipt("accepted", tick), receipt("failed"), null]) {
    void p.requests.read("survival");
    await p.last().answer(200, recorded(stale));
    assert.equal(p.world().read.failed, true);
    assert.equal(p.view().last?.outcome, "restored");
  }
});

test("a restore with no clear answer is never sent again, and the receipt can settle it", async () => {
  const answers: [string, (p: Awaited<ReturnType<typeof sending>>) => Promise<void>][] = [
    ["no connection", (p) => p.post.drop()],
    ["unavailable", (p) => p.post.answer(503, { code: "unavailable" })],
    ["another page's answer", (p) => p.post.answer(200, "<!doctype html>")],
  ];
  for (const [name, answer] of answers) {
    const p = await sending(newer, LAST_WEEK);
    await answer(p);
    const { last, unsure, held } = p.view();
    assert.deepEqual([last?.outcome, unsure, held], ["restored", { name: NEWER, made: newer.made, size: 0 }, false], name);
    await p.last().answer(200, recorded(LAST_WEEK));
    assert.ok(p.view().unsure, name);
    void p.requests.read("survival");
    await p.last().answer(200, recorded(receipt("accepted", undefined, NEWER)));
    assert.deepEqual([p.view().unsure, p.view().last?.backup.name, p.view().held], [null, NEWER, true], name);
    assert.equal(p.posts().length, 1, name);
  }
});

test("trying again after an unclear answer starts from a new check", async () => {
  const p = await sending();
  await p.post.drop();
  await p.last().answer(200, recorded(null));
  void p.requests.review("survival", older);
  await p.last().answer(200, checked(false));
  assert.ok(p.view().unsure);
  void p.requests.review("survival", older);
  await p.last().answer(200, checked(true));
  assert.equal(p.view().unsure, null);
  assert.equal(p.posts().length, 1);
});

test("a restore the server refuses changes nothing it recorded", async () => {
  for (const [status, code, why] of [
    [409, "not_stopped", "not_stopped"],
    [409, "unknown_world", "unknown_world"],
    [404, "archive_not_found", "bad_backup"],
    [409, "archive_incomplete", "bad_backup"],
  ] as const) {
    const p = await sending(newer, LAST_WEEK);
    await p.post.answer(status, { code });
    assert.deepEqual(p.world().review, { step: "refused", backup: newer, why });
    const { last, unsure, held } = p.view();
    assert.deepEqual([last?.backup.name, last?.outcome, unsure, held], [OLDER, "restored", null, false]);
  }
});

test("losing access ends the step and is the page's to say", async () => {
  for (const [status, code] of [[401, "signed_out"], [403, "no_access"]] as const) {
    const read = page();
    void read.requests.read("survival");
    await read.last().answer(status, { code });
    assert.deepEqual([read.lost, read.world().read.failed], [[code], false]);

    const check = page();
    void check.requests.review("survival", older);
    await check.last().answer(status, { code });
    assert.deepEqual([check.lost, check.world().review.step], [[code], "idle"]);

    const post = await sending();
    await post.post.answer(status, { code });
    assert.deepEqual([post.lost, post.world().review.step, post.view().unsure], [[code], "idle", null]);
    assert.equal(post.calls.length, 2);
  }
});

const launcherLinks = (html: string) => [...html.matchAll(/<a[^>]*href="\/minecraft"[^>]*>(.*?)<\/a>/g)].map(([, words]) => words);
const receiptRows = (html: string) => [...html.matchAll(/<div class="mcx-record">(.*?)<\/div>/g)].map(([, record]) => record);
const recheckSurvival = /<button[^>]*>Check for a result<span class="visually-hidden"> of Survival’s restore<\/span><\/button>/;

async function drawRestores(restores: Restores, requests: ReturnType<typeof createRestoreRequests>, launcher: boolean, worlds: World[]) {
  const { module: { AdminTools } } = await runnerImport(import.meta.dirname + "/AdminToolsPanel.tsx");
  return renderToStaticMarkup(
    createElement(AdminTools, {
      worlds,
      launcher,
      ledger: { nextStart: "unknown", revealSwitch() {} },
      onLost() {},
      restores,
      requests,
      say() {},
    }),
  );
}

test("each world keeps its own dated receipt beside a closed list, apart from its status lines", async () => {
  const p = page();
  const answers: [string, unknown][] = [
    ["survival", receipt("accepted")],
    ["creative", receipt("restored", "2026-12-01T10:00:00Z", `keep/${NEWER}`)],
    ["constructor", null],
  ];
  let restores: Restores = new Map();
  const requests = createRestoreRequests((r) => (restores = r), () => {});
  for (const [world, r] of answers) {
    void requests.read(world);
    await p.last().answer(200, recorded(r, world));
  }
  const worlds = [{ id: "survival", name: "Survival" }, { id: "creative", name: "Creative" }, { id: "constructor", name: "Skyblock" }];
  const html = await drawRestores(restores, requests, true, worlds);
  const records = receiptRows(html);
  assert.equal(records.length, 2);
  assert.match(records[0], /^<p[^>]*><strong[^>]*>Waiting<\/strong> Restore accepted/);
  assert.match(records[1], /^<p[^>]*><strong[^>]*>Restored<\/strong> Creative/);
  assert.ok(records[0].includes(`Restore accepted for Survival with the backup from ${madeAt(older.made)}.`));
  assert.ok(records[0].includes(`Accepted ${madeAt(new Date("2026-12-23T10:00:00Z"))}.`));
  assert.match(records[0], /Check progress on the Worlds tab/);
  assert.ok(records[1].includes(`Creative’s last restore put the backup from ${madeAt(newer.made)} in place.`));
  for (const record of records) assert.doesNotMatch(record, /role="(status|alert)"/);
  assert.deepEqual([...html.matchAll(/>Check ([A-Z]\w+) on the Worlds tab</g)].map(([, name]) => name), ["Creative", "Skyblock"]);

  const denied = await drawRestores(restores, requests, false, worlds);
  assert.deepEqual(launcherLinks(denied), []);
  const [pending] = receiptRows(denied);
  assert.match(pending, /Restore accepted for Survival/);
  assert.match(pending, recheckSurvival);
});

test("an uncertain restore links to the Worlds tab only with Minecraft access", async () => {
  const p = await sending();
  await p.post.drop();
  const draw = (launcher: boolean) => drawRestores(p.all(), p.requests, launcher, [{ id: "survival", name: "Survival" }]);

  const granted = await draw(true);
  assert.deepEqual(launcherLinks(granted), ["Open the Worlds tab"]);
  assert.match(granted, /Check Survival on the Worlds tab before trying again\./);
  assert.doesNotMatch(granted, /someone with Minecraft access/);

  const denied = await draw(false);
  assert.deepEqual(launcherLinks(denied), []);
  assert.match(denied, /Ask someone with Minecraft access to check Survival before trying again\./);
  assert.match(denied, recheckSurvival);
});

test("a refusal to restore a world that isn't stopped links to the Worlds tab only with Minecraft access", async () => {
  const { module: { ReviewRefusal } } = await runnerImport(import.meta.dirname + "/RestoreRecord.tsx");
  const draw = (launcher: boolean, why: Refusal) =>
    renderToStaticMarkup(createElement(ReviewRefusal, { world: "Creative", review: { step: "refused", backup: older, why }, launcher }));
  assert.deepEqual(launcherLinks(draw(true, "not_stopped")), ["Open the Worlds tab"]);
  assert.deepEqual(launcherLinks(draw(true, "bad_backup")), []);
  assert.deepEqual(launcherLinks(draw(false, "not_stopped")), []);
  assert.match(
    draw(false, "not_stopped"),
    /^<p[^>]*>Creative has to be stopped first\. Ask someone with Minecraft access to stop Creative, then try again\. Stopping saves a backup\.<\/p>$/,
  );
});

test("the restore question tells two backups apart and says what changes", () => {
  const { question, notes } = restoreQuestion("Survival", madeAt(newer.made));
  assert.equal(question, `Replace Survival with the backup from ${madeAt(newer.made)}?`);
  assert.notEqual(question, restoreQuestion("Survival", madeAt(older.made)).question);
  const said = notes.map(({ lead, detail }) => `${lead} ${detail}`).join(" ");
  assert.match(said, /checks again when you confirm/);
  assert.match(said, /You’ll lose changes since this backup\..*starts again automatically/);
});

test("no receipt says more than the server confirmed", () => {
  const words = (outcome: Outcome) => {
    const { lead, notes } = receiptWords("Survival", { backup: older, acceptedAt: "2026-12-23T10:00:00Z", outcome });
    return [lead, ...notes].join(" ");
  };
  assert.match(words("accepted"), /hasn’t confirmed that the backup is in place/);
  assert.match(words("restored"), /in place\..*doesn’t show whether Survival started/);
  assert.match(words("failed"), /can’t tell whether Survival changed/);
  assert.match(words("unconfirmed"), /can’t tell whether Survival’s last restore finished/);
  for (const outcome of ["accepted", "restored", "failed", "unconfirmed"] as const) {
    assert.doesNotMatch(words(outcome), /is running|is ready|has started/);
    assert.ok(words(outcome).includes(madeAt(older.made)));
  }
  assert.match(words("accepted"), /can’t restore Survival again until/);
});

test("every receipt leads with its state, and an unclear answer never reads as accepted", async () => {
  const accepted = { backup: older, acceptedAt: "2026-12-23T10:00:00Z" };
  const shown = (["accepted", "restored", "failed", "unconfirmed"] as const).map((outcome) => {
    const { label, problem } = receiptWords("Survival", { ...accepted, outcome });
    return [outcome, label, problem];
  });
  assert.deepEqual(shown, [
    ["accepted", "Waiting", false],
    ["restored", "Restored", false],
    ["failed", "Failed", true],
    ["unconfirmed", "Unconfirmed", true],
  ]);

  const unsure = unsureWords("Survival", older);
  assert.deepEqual([unsure.label, unsure.problem], ["Unconfirmed", true]);
  assert.match(unsure.lead, /couldn’t tell whether the server accepted/);
  assert.doesNotMatch([unsure.lead, ...unsure.notes].join(" "), /Restore accepted|Accepted /);

  for (const [status, said] of [[202, /^Waiting\. Restore accepted for Survival/], [502, /^Unconfirmed\. We couldn’t tell whether the server accepted/]] as const) {
    const p = await sending();
    await p.post.answer(status, {});
    const sent = p.world().sent;
    assert.ok(sent);
    assert.match(sentWords("Survival", sent), said);
  }
});

test("a refusal says what to do with Minecraft access, and what else can be done", () => {
  assert.equal(
    refusalWords("Creative", "not_stopped", true),
    "Creative has to be stopped first. Stop it on the Worlds tab, then try again. Stopping saves a backup.",
  );
  assert.match(refusalWords("Survival", "unchecked"), /nothing was restored.*Review restore/);
  assert.doesNotMatch(refusalWords("Survival", "unknown_world"), /ask someone/);
});

test("checking again is offered only while a result could still come", () => {
  const view = (outcome: Outcome): { last: LastRestore; unsure: null; held: false } =>
    ({ last: { backup: older, acceptedAt: null, outcome }, unsure: null, held: false });
  assert.match(waitingWords("Survival", view("accepted")), /no result yet/);
  assert.match(waitingWords("Survival", view("unconfirmed")), /still no result/);
  assert.match(waitingWords("Survival", { ...view("restored"), unsure: older }), /no new restore of Survival/);
  for (const outcome of ["restored", "failed"] as const) assert.equal(waitingWords("Survival", view(outcome)), "");
  assert.equal(waitingWords("Survival", { last: null, unsure: null, held: false }), "");
});

test("a refusal from before a World's section went doesn't end the access that came back", async () => {
  const p = page();
  const stale = p.requests.read("survival");
  void p.requests.review("creative", older);
  p.requests.leave("survival");
  p.requests.leave("creative");
  const fresh = p.requests.read("survival");
  await p.last().answer(200, recorded(receipt("restored")));
  assert.equal(await fresh, "loaded");

  await p.calls[0].answer(401, { code: "signed_out" });
  await p.calls[1].answer(403, { code: "no_access" });
  assert.deepEqual([await stale, p.lost], ["superseded", []]);
});
