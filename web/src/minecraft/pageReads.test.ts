import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { changePlayer, getArchives, getOperators, getPlayers } from "./adminTools.ts";
import { clearGoal, getSettings, saveGoal } from "./goalsApi.ts";
import { grantCheck } from "./launcherAccess.ts";
import { getMods, switchMod } from "./mods.ts";
import { createPageReads } from "./pageReads.ts";
import { createRestoreRequests } from "./restores.ts";

const REFUSED = { message: "Service Unavailable" };
const settled = () => new Promise<void>((done) => setImmediate(done));

// The site, answering when the test says, with the page's own clock stopped.
function site(t: TestContext) {
  type Sent = {
    what: string;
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
        done: false,
        answer: (status, body = {}) => end(() => resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }))),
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
  const read = createPageReads();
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
    const read = createPageReads();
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
  const read = createPageReads();
  for (const path of ["/1", "/2", "/3", "/4", "/5"]) void read(path);
  const finish = await sent[0].begin(200);
  assert.equal(sent.length, 4);
  await finish();
  assert.equal(paths().at(-1), "/5");
});

test("two reads of one address are two requests", (t) => {
  const { paths } = site(t);
  const read = createPageReads();
  void read("/players");
  void read("/players");
  assert.deepEqual(paths(), ["/players", "/players"]);
});

for (const [name, body] of [["API Gateway's JSON", REFUSED], ["a page", "<!doctype html>"]] as const) {
  test(`a read refused with ${name} is sent once more, about a second later, and recovers`, async (t) => {
    const { sent, paths, wait } = site(t);
    const read = follow(createPageReads()("/mods"));
    await sent[0].answer(503, body);
    await wait(999);
    assert.equal(sent.length, 1);
    await wait(501);
    assert.deepEqual(paths(), ["/mods", "/mods"]);
    assert.equal(read.answer, undefined);
    await sent[1].answer(200, { worlds: [] });
    assert.deepEqual(read.answer, { status: 200, body: { worlds: [] } });
  });
}

test("a read refused twice fails, and is not sent a third time", async (t) => {
  const { sent, wait } = site(t);
  const read = follow(createPageReads()("/mods"));
  await sent[0].answer(503, REFUSED);
  await wait(1500);
  await sent[1].answer(503, REFUSED);
  assert.deepEqual(read.answer, { status: 503, body: REFUSED });
  await wait(60_000);
  assert.equal(sent.length, 2);
});

test("a refused read gives up its slot while it waits, and then takes its turn", async (t) => {
  const { sent, paths, wait } = site(t);
  const read = createPageReads();
  for (const path of ["/1", "/2", "/3", "/4", "/5", "/6"]) void read(path);
  await sent[0].answer(503, REFUSED);
  assert.equal(paths().at(-1), "/5");
  await wait(1500);
  assert.equal(sent.length, 5);
  await sent[1].answer(200);
  assert.equal(paths().at(-1), "/6");
  await sent[2].answer(200);
  assert.equal(paths().at(-1), "/1");
});

test("only a refusal is sent again: not the site's own answers, another status, a lost connection or a time limit", async (t) => {
  const { sent, wait } = site(t);
  const read = createPageReads();
  const endings: ((n: number) => Promise<void>)[] = [
    (n) => sent[n].answer(503, { code: "tool_unavailable", message: "the Launcher isn't answering" }),
    (n) => sent[n].answer(503, { error: "access could not be checked" }),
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
  const read = createPageReads();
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

const goal = { world: "survival", counter: "crafted", target: 300, endDate: "2027-01-31", leaderboard: false, revision: 0, restartEnded: false } as const;
const player = { edition: "java", name: "VerifyPlayer" } as const;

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
  void grantCheck((held) => launcher.push(held.launcher))(true);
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
    await sent.find((s) => !s.done)!.answer(200, { role: "member", tools: ["minecraft"] });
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
