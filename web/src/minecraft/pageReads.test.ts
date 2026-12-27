import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { changePlayer, getArchives, getOperators, getPlayers } from "./adminTools.ts";
import { clearGoal, getSettings, saveGoal } from "./goalsApi.ts";
import { grantCheck } from "./launcherAccess.ts";
import { getMods, switchMod } from "./mods.ts";
import { createPageReads } from "../pageReads.ts";
import { createRestoreRequests } from "./restores.ts";

const REFUSED = { message: "Service Unavailable" };
const settled = () => new Promise<void>((done) => setImmediate(done));

// The site, answering when the test says, with the page's own clock stopped.
function site(t: TestContext) {
  type Sent = {
    what: string;
    cache?: RequestCache;
    done: boolean;
    answer: (status: number, body?: unknown) => Promise<void>;
    begin: (status: number) => Promise<() => Promise<void>>;
    drop: () => Promise<void>;
    expire: () => Promise<void>;
  };
  const sent: Sent[] = [];
  const limits: AbortController[] = [];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(AbortSignal, "timeout", () => {
    const limit = new AbortController();
    limits.push(limit);
    return limit.signal;
  });
  t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) => {
    const limit = limits.at(-1);
    return new Promise<Response>((resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(init.signal!.reason));
      const end = (settle: () => void) => {
        one.done = true;
        settle();
        return settled();
      };
      const one: Sent = {
        what: `${init.method ?? "GET"} ${path}`,
        cache: init.cache,
        done: false,
        answer: (status, body = {}) => end(() => resolve(typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status }))),
        begin: async (status) => {
          let rest!: ReadableStreamDefaultController;
          resolve(new Response(new ReadableStream({ start: (c) => void (rest = c) }), { status }));
          await settled();
          return () => end(() => rest.close());
        },
        drop: () => end(() => reject(new TypeError("network"))),
        expire: () => end(() => limit!.abort(new DOMException("timed out", "TimeoutError"))),
      };
      sent.push(one);
    });
  });
  const wait = async (ms: number) => {
    t.mock.timers.tick(ms);
    await settled();
  };
  return { sent, limits, wait, paths: () => sent.map((s) => s.what.replace("GET ", "")), open: () => sent.filter((s) => !s.done).length };
}

// What a read came to, once it has.
function follow<T>(read: Promise<T>) {
  const seen: { answer?: T } = {};
  void read.then((answer) => (seen.answer = answer));
  return seen;
}

test("four reads are on their way at most, and the rest start in the order they were asked for", async (t) => {
  const { sent, paths, open } = site(t);
  const { read } = createPageReads();
  const asked = ["/1", "/2", "/3", "/4", "/5", "/6", "/7"];
  const answers = asked.map((path) => follow(read(path)));
  assert.deepEqual(paths(), ["/1", "/2", "/3", "/4"]);

  await sent[2].answer(200, { n: 3 });
  assert.deepEqual(answers[2].answer, { status: 200, body: { n: 3 } });
  assert.deepEqual(paths(), ["/1", "/2", "/3", "/4", "/5"]);
  await sent[0].drop();
  assert.equal(answers[0].answer, null);
  assert.deepEqual(paths(), ["/1", "/2", "/3", "/4", "/5", "/6"]);
  assert.equal(open(), 4);

  while (open()) await sent.find((s) => !s.done)!.answer(200);
  assert.deepEqual(paths(), asked);
  void read("/8");
  assert.equal(paths().at(-1), "/8");
});

test("a waiting read starts before one asked for later, whenever two slots free together", async (t) => {
  const { sent, paths } = site(t);
  for (let ticks = 0; ticks < 20; ticks++) {
    const { read } = createPageReads();
    const from = sent.length;
    for (const n of [1, 2, 3, 4, 5]) void read(`/${ticks}/${n}`);
    void sent[from].drop();
    void sent[from + 1].drop();
    for (let i = 0; i < ticks; i++) await Promise.resolve();
    void read(`/${ticks}/6`);
    await settled();
    assert.deepEqual(paths().slice(from + 4), [`/${ticks}/5`, `/${ticks}/6`]);
  }
});

test("a read keeps its slot until its whole answer has arrived", async (t) => {
  const { sent, paths } = site(t);
  const { read } = createPageReads();
  for (const path of ["/1", "/2", "/3", "/4", "/5"]) void read(path);
  const finish = await sent[0].begin(200);
  assert.equal(sent.length, 4);
  await finish();
  assert.equal(paths().at(-1), "/5");
});

test("cancelling a body still arriving does not start a fifth request", async (t) => {
  const { sent, paths } = site(t);
  const { read } = createPageReads();
  const stop = new AbortController();
  const first = follow(read("/1", { signal: stop.signal }));
  for (const path of ["/2", "/3", "/4", "/5"]) void read(path);
  const finish = await sent[0].begin(200);
  stop.abort();
  await settled();
  assert.equal(sent.length, 4);
  await finish();
  assert.equal(first.answer, null);
  assert.equal(paths().at(-1), "/5");
});

test("a body that ignores its deadline releases the slot and cannot finish the read twice", async (t) => {
  const { sent, paths } = site(t);
  const { read } = createPageReads();
  const first = follow(read("/1"));
  for (const path of ["/2", "/3", "/4", "/5", "/6"]) void read(path);
  const finish = await sent[0].begin(200);
  await sent[0].expire();
  assert.equal(first.answer, null);
  assert.equal(paths().at(-1), "/5");
  await finish();
  assert.equal(paths().at(-1), "/5");
  await sent[1].answer(200);
  assert.equal(paths().at(-1), "/6");
});

test("two reads of one address are two requests, and the browser holds neither for the other", (t) => {
  const { sent, paths } = site(t);
  const { read } = createPageReads();
  void read("/players");
  void read("/players");
  assert.deepEqual(paths(), ["/players", "/players"]);
  assert.deepEqual(sent.map((s) => s.cache), ["no-store", "no-store"]);
});

test("a gateway refusal keeps its slot through both pauses, then the next read starts", async (t) => {
  const { sent, paths, wait } = site(t);
  const { read } = createPageReads();
  const first = follow(read("/1"));
  for (const path of ["/2", "/3", "/4", "/5"]) void read(path);
  await sent[0].answer(503, REFUSED);
  await wait(999);
  assert.deepEqual(paths(), ["/1", "/2", "/3", "/4"]);
  await wait(501);
  assert.equal(paths().at(-1), "/1");
  await sent[4].answer(503, REFUSED);
  await wait(1500);
  assert.deepEqual(paths(), ["/1", "/2", "/3", "/4", "/1", "/1"]);
  await sent[5].answer(200, { worlds: [] });
  assert.deepEqual(first.answer, { status: 200, body: { worlds: [] } });
  assert.equal(paths().at(-1), "/5");
});

test("three refusals leave the last answer for the section's manual retry", async (t) => {
  const { sent, wait } = site(t);
  const read = follow(createPageReads().read("/mods"));
  for (let i = 0; i < 3; i++) {
    await sent[i].answer(503, REFUSED);
    await wait(1500);
  }
  assert.deepEqual(read.answer, { status: 503, body: REFUSED });
  await wait(60_000);
  assert.equal(sent.length, 3);
});

test("only a refusal is sent again: not the site's own answers, another status, a lost connection or a time limit", async (t) => {
  const { sent, wait } = site(t);
  const { read } = createPageReads();
  const endings: ((n: number) => Promise<void>)[] = [
    (n) => sent[n].answer(503, { code: "tool_unavailable", message: "the Launcher isn't answering" }),
    (n) => sent[n].answer(503, { error: "access could not be checked" }),
    (n) => sent[n].answer(503, "<!doctype html>"),
    (n) => sent[n].answer(503, {}),
    (n) => sent[n].answer(503, { ...REFUSED, code: "not_configured" }),
    (n) => sent[n].answer(503, { ...REFUSED, error: null }),
    (n) => sent[n].answer(503, { ...REFUSED, detail: "unrecognized" }),
    (n) => sent[n].answer(401, REFUSED),
    (n) => sent[n].answer(403, REFUSED),
    (n) => sent[n].answer(500, REFUSED),
    (n) => sent[n].answer(502, "<!doctype html>"),
    (n) => sent[n].answer(429, REFUSED),
    (n) => sent[n].answer(200, "<!doctype html>"),
    (n) => sent[n].drop(),
    (n) => sent[n].expire(),
  ];
  for (const [n, end] of endings.entries()) {
    const seen = follow(read(`/${n}`));
    await end(n);
    assert.notEqual(seen.answer, undefined, `ending ${n}`);
  }
  await wait(60_000);
  assert.equal(sent.length, endings.length);
});

test("a read's time limit starts when it is sent, for each try, and frees the slot when it ends", async (t) => {
  const { sent, limits, paths, wait } = site(t);
  const { read } = createPageReads();
  const answers = ["/1", "/2", "/3", "/4", "/5"].map((path) => follow(read(path)));
  assert.equal(limits.length, 4);
  await sent[0].expire();
  assert.equal(answers[0].answer, null);
  assert.equal(paths().at(-1), "/5");
  assert.equal(limits.length, 5);
  assert.equal(limits[4].signal.aborted, false);

  await sent[4].answer(503, REFUSED);
  assert.equal(limits.length, 5);
  await wait(1500);
  assert.equal(paths().at(-1), "/5");
  assert.equal(limits.length, 6);
});

// The four slots taken and one read waiting, as when the page comes back
// while its reads are still on their way. check says whether it settled the
// Member's access.
function busy(t: TestContext) {
  const page = site(t);
  const reads = createPageReads();
  const answers = ["/1", "/2", "/3", "/4", "/5"].map((path) => follow(reads.read(path)));
  const order: string[] = [];
  const check = (settles: boolean, name = "/check") =>
    reads.check(name, () => {
      order.push(name);
      return settles;
    });
  return { ...page, reads, answers, order, check, known: () => answers.map((a) => a.answer !== undefined) };
}

test("an access check goes before the reads that wait, and takes no fifth slot", async (t) => {
  const { sent, paths, open, check } = busy(t);
  void check(true);
  assert.equal(open(), 4);
  await sent[2].answer(200);
  assert.deepEqual(paths().slice(4), ["/check"]);
  await sent[0].answer(200);
  assert.deepEqual(paths().slice(4), ["/check"]);
  assert.equal(open(), 3);
  await sent[4].answer(200);
  assert.deepEqual(paths().slice(4), ["/check", "/5"]);
});

test("answers sent for before an access check wait until the page has taken the check's", async (t) => {
  const { sent, answers, order, check, known } = busy(t);
  void check(true).then(() => order.push("taken"));
  await sent[0].answer(200, { n: 1 });
  await sent[1].answer(401, { code: "signed_out" });
  assert.deepEqual(known(), [false, false, false, false, false]);
  await sent[4].answer(200);
  assert.deepEqual(order, ["/check", "taken"]);
  assert.deepEqual(known(), [true, true, false, false, false]);
  assert.deepEqual(answers[0].answer, { status: 200, body: { n: 1 } });
  assert.deepEqual(answers[1].answer, { status: 401, body: { code: "signed_out" } });
  // The read that was still waiting was sent after the check was asked for.
  await sent[5].answer(200);
  assert.deepEqual(known(), [true, true, false, false, true]);
});

test("reads from before a check that settled nothing are sent again, once each and in turn", async (t) => {
  const { sent, paths, open, answers, check, known } = busy(t);
  void check(false);
  await sent[0].answer(200, { from: "before" });
  await sent[4].answer(503, { error: "access could not be checked" });
  await sent[1].answer(200, { from: "before" });
  assert.equal(open(), 4);
  while (open()) await sent.find((s) => !s.done)!.answer(200, { from: "after" });
  assert.deepEqual(paths().sort(), ["/1", "/1", "/2", "/2", "/3", "/3", "/4", "/4", "/5", "/check"]);
  assert.deepEqual(known(), [true, true, true, true, true]);
  for (const { answer } of answers) assert.deepEqual(answer, { status: 200, body: { from: "after" } });
});

test("the newest of two access checks decides, and an unsettled older one sends nothing again", async (t) => {
  const { sent, paths, check, known } = busy(t);
  void check(false, "/check/1");
  await sent[0].answer(200);
  void check(true, "/check/2");
  await sent[1].answer(200);
  assert.deepEqual(paths().slice(4), ["/check/1", "/check/2"]);
  await sent[4].answer(200);
  assert.deepEqual(known(), [false, false, false, false, false]);
  await sent[5].answer(200);
  assert.deepEqual(known(), [true, true, false, false, false]);
  assert.equal(paths().filter((path) => path === "/1").length, 1);
});

test("a check the site refuses is sent once more before the reads that wait, and the answers wait for it", async (t) => {
  const { sent, paths, check, known, wait } = busy(t);
  void check(true);
  await sent[0].answer(200);
  await sent[4].answer(503, REFUSED);
  assert.equal(sent.length, 5);
  await wait(1500);
  assert.equal(paths().at(-1), "/check");
  await sent[1].answer(200);
  assert.equal(paths().at(-1), "/check");
  assert.deepEqual(known(), [false, false, false, false, false]);
  await sent[5].answer(200);
  assert.equal(paths().at(-1), "/5");
  assert.deepEqual(known(), [true, true, false, false, false]);
});

const goal = { world: "survival", counter: "crafted", target: 300, endDate: "2027-01-31", leaderboard: false, revision: 0, restartEnded: false } as const;
const player = { edition: "java", name: "VerifyPlayer" } as const;

const mine = { role: "member", email: "sam@family.test", tools: ["minecraft-admin"] };

// What the page hears, in order: each list's answer and what /api/me says.
function hearing() {
  const heard: string[] = [];
  const lists = [
    ["mods", getMods],
    ["players", getPlayers],
    ["operators", getOperators],
    ["backups", () => getArchives("survival")],
    ["goal", () => getSettings("survival")],
  ] as const;
  return {
    heard,
    ask: () => lists.forEach(([name, get]) => void get().then(() => heard.push(name))),
    check: grantCheck((held) => heard.push(`access ${held.admin}`)).check,
  };
}

test("back on the page with every slot taken, no list from before is heard until /api/me is", async (t) => {
  for (const [body, says] of [[{ role: "visitor" }, "signed-out"], [mine, "granted"]] as const) {
    const { sent, paths, open } = site(t);
    const { heard, ask, check } = hearing();
    ask();
    void check("return");
    await sent[0].answer(200, { worlds: [] });
    assert.equal(paths().at(-1), "/api/me");
    await sent[1].answer(200, { players: [] });
    await sent[2].answer(200, { worlds: [] });
    assert.deepEqual(heard, []);
    await sent[4].answer(200, body);
    assert.deepEqual(heard, [`access ${says}`, "mods", "players", "operators"]);
    while (open()) await sent.find((s) => !s.done)!.answer(401, { code: "signed_out" });
    assert.equal(sent.length, 6);
    t.mock.restoreAll();
    t.mock.timers.reset();
  }
});

test("an access loss cancels queued and late admin reads before another visit", async (t) => {
  const { sent, paths, open } = site(t);
  const access = grantCheck(() => {});
  await Promise.all([access.check(), sent[0].answer(200, mine)]);
  const mods = getMods();
  const { ask } = hearing();
  ask();
  assert.equal(open(), 4);
  void access.check("return");
  await sent[2].answer(200, { worlds: [] });
  assert.equal(paths().at(-1), "/api/me");
  await sent.at(-1)!.answer(200, { role: "visitor" });
  assert.equal((await mods).kind, "unavailable");
  assert.ok(!paths().some((path) => /archives|goal/.test(path)));
  const reopened = access.check("return");
  await sent.at(-1)!.answer(200, mine);
  await reopened;
  const fresh = getMods();
  await sent.at(-1)!.answer(200, { worlds: [] });
  assert.equal((await fresh).kind, "mods");
});

test("the page's reads share the four slots, and its changes wait for none", async (t) => {
  const { sent, open, wait } = site(t);
  const restores = createRestoreRequests(() => {}, () => {});
  const launcher: boolean[] = [];
  void getMods();
  for (const world of ["survival", "creative"]) {
    void getSettings(world);
    void restores.read(world);
    void getArchives(world);
  }
  void getPlayers();
  void getOperators();
  void grantCheck((held) => launcher.push(held.launcher)).check();
  assert.equal(sent.length, 4);

  const changes = [changePlayer("add", player), switchMod("survival", "sit", true), saveGoal(goal), clearGoal("survival", 1)];
  assert.equal(sent.length, 8);
  for (const change of sent.slice(4)) {
    assert.match(change.what, /^POST /);
    await change.answer(503, REFUSED);
  }
  await Promise.all(changes);

  for (let most = open(); open(); most = Math.max(most, open())) {
    assert.ok(most <= 4, `${most} at once`);
    await sent.find((s) => !s.done)!.answer(200, { role: "member", email: "sam@family.test", tools: ["minecraft"] });
  }
  await wait(60_000);
  assert.deepEqual(sent.map((s) => s.what).sort(), [
    "GET /api/me",
    "GET /api/minecraft/admin/archives?world=creative",
    "GET /api/minecraft/admin/archives?world=survival",
    "GET /api/minecraft/admin/goal?world=creative",
    "GET /api/minecraft/admin/goal?world=survival",
    "GET /api/minecraft/admin/operators",
    "GET /api/minecraft/admin/players",
    "GET /api/minecraft/admin/restore?world=creative",
    "GET /api/minecraft/admin/restore?world=survival",
    "GET /api/minecraft/mods",
    "POST /api/minecraft/admin/goal",
    "POST /api/minecraft/admin/goal/clear",
    "POST /api/minecraft/admin/players",
    "POST /api/minecraft/mods",
  ]);
  assert.deepEqual(launcher, [true]);
});
