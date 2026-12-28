import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { cancelPageReads } from "../pageReads.ts";
import { draftOf, PUBLISHED, SESSION_11, SESSION_12, wire, WITHDRAWN } from "./recap.fixtures.ts";
import { canPublish, START, type Desk, type Draft, type Recap } from "./recap.ts";
import { createRecapRequests } from "./recapRequests.ts";

type Call = {
  what: string;
  body: unknown;
  signal: AbortSignal;
  answer: (status: number, body?: unknown) => Promise<void>;
  drop: () => Promise<void>;
};

const settled = () => new Promise<void>((done) => setImmediate(done));

beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-24T18:00:00Z") }));
afterEach(async () => {
  // Some scenarios end with a reconciliation read still on its way.
  cancelPageReads();
  await settled();
  mock.timers.reset();
  mock.restoreAll();
});

function page() {
  const calls: Call[] = [];
  mock.method(globalThis, "fetch", (url: string, init: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const drop = () => {
        reject(new TypeError("network"));
        return settled();
      };
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      calls.push({
        what: `${init.method ?? "GET"} ${url.replace("/api/foundry/recap", "") || "/"}`,
        body: init.body && JSON.parse(String(init.body)),
        signal: init.signal!,
        answer: (status, body) => {
          resolve(typeof body === "string" ? new Response(body, { status }) : Response.json(body ?? null, { status }));
          return settled();
        },
        drop,
      });
    }),
  );
  let recap: Recap = START;
  const requests = createRecapRequests((next) => (recap = next));
  return {
    requests,
    calls,
    asked: () => calls.map((c) => c.what),
    last: () => calls[calls.length - 1],
    recap: () => recap,
    desk: () => {
      assert.equal(recap.writer.kind, "open");
      return recap.writer as Desk;
    },
  };
}

// writer is a page whose Member is the writer, with this draft read.
async function writer(draft: Draft, card: typeof SESSION_11 | null = null) {
  const p = page();
  void p.requests.read();
  await p.last().answer(200, { recap: card, writer: true });
  await p.last().answer(200, wire(draft));
  p.calls.length = 0;
  return p;
}

const pause = async (ms: number) => {
  mock.timers.tick(ms);
  await settled();
};

const refusal = (code: string) => ({ code, message: "Not for the page to show." });
const objective = (text: string) => ({ ...SESSION_12, objective: text });

test("only the writer's page asks for the draft, and only after the recap says so", async () => {
  const player = page();
  void player.requests.read();
  await player.last().answer(200, { recap: SESSION_11 });
  assert.deepEqual(player.asked(), ["GET /"]);
  assert.deepEqual(player.recap(), { players: { kind: "card", card: SESSION_11 }, writer: { kind: "none" }, said: "" });

  const p = page();
  void p.requests.read();
  assert.deepEqual(p.asked(), ["GET /"]);
  await p.last().answer(200, { recap: null, writer: true });
  assert.deepEqual(p.asked(), ["GET /", "GET /draft"]);
  await p.last().answer(200, wire(draftOf(SESSION_12, 3)));
  assert.equal(p.desk().form.session, "12");
});

test("without a confirmed identity even the writer can read the card without loading the draft", async () => {
  const p = page();
  void p.requests.readPlayers();
  await p.last().answer(200, { recap: SESSION_11, writer: true });
  assert.deepEqual(p.asked(), ["GET /"]);
  assert.deepEqual(p.recap(), { players: { kind: "card", card: SESSION_11 }, writer: { kind: "none" }, said: "" });
});

test("a read that never answers ends in the note after 12 seconds, and a change after 15", async () => {
  const deadlines: { ms: number; over: AbortController }[] = [];
  mock.method(AbortSignal, "timeout", (ms: number) => {
    const over = new AbortController();
    deadlines.push({ ms, over });
    return over.signal;
  });
  const p = page();
  void p.requests.read();
  assert.deepEqual(deadlines.map((d) => d.ms), [12_000]);
  assert.equal(p.recap(), START);
  deadlines[0].over.abort();
  await settled();
  assert.deepEqual(p.recap().players, { kind: "failed" });

  const w = await writer(draftOf(SESSION_12, 3));
  deadlines.length = 0;
  void w.requests.publish();
  assert.deepEqual(deadlines.map((d) => d.ms), [15_000]);
  deadlines[0].over.abort();
  await settled();
  assert.deepEqual(w.asked(), ["POST /publish", "GET /draft"]);
  assert.equal(deadlines[1].ms, 12_000);
});

test("the newest answer wins, and a failure leaves the card", async () => {
  const p = page();
  void p.requests.read();
  void p.requests.read();
  await p.calls[1].answer(200, { recap: SESSION_12 });
  await p.calls[0].answer(200, { recap: SESSION_11 });
  assert.deepEqual(p.recap().players, { kind: "card", card: SESSION_12 });
  void p.requests.read();
  await p.last().drop();
  assert.deepEqual(p.recap().players, { kind: "card", card: SESSION_12 });
});

test("a draft is saved 800 ms after the last keystroke, with the revision", async () => {
  const p = await writer(draftOf(SESSION_12, 3));
  p.requests.edit("objective", "Find");
  await pause(700);
  p.requests.edit("objective", "Find  the chapel. ");
  await pause(799);
  assert.deepEqual(p.asked(), []);
  await pause(1);
  assert.deepEqual(p.asked(), ["PUT /draft"]);
  assert.deepEqual(p.last().body, { revision: 3, draft: objective("Find the chapel.") });
  await p.last().answer(200, wire(draftOf(objective("Find the chapel."), 4)));
  assert.equal(p.desk().save.kind, "kept");
  await pause(5000);
  assert.equal(p.calls.length, 1);
});

test("one save is on its way at a time, and the next one takes what was typed meanwhile", async () => {
  const p = await writer(draftOf(SESSION_12, 3));
  p.requests.edit("objective", "Find");
  await pause(800);
  p.requests.edit("objective", "Find the chapel.");
  await pause(2000);
  assert.deepEqual(p.asked(), ["PUT /draft"]);
  assert.ok(!canPublish(p.desk()));
  await p.requests.publish();
  assert.deepEqual(p.asked(), ["PUT /draft"]);

  await p.last().answer(200, wire(draftOf(objective("Find"), 4)));
  await pause(0);
  assert.deepEqual(p.asked(), ["PUT /draft", "PUT /draft"]);
  assert.deepEqual(p.last().body, { revision: 4, draft: objective("Find the chapel.") });
});

test("Publish sends the revision the preview was drawn from", async () => {
  const p = await writer(draftOf(SESSION_12, 3));
  p.requests.edit("objective", "Find the chapel.");
  await p.requests.publish();
  assert.deepEqual(p.asked(), []);
  await pause(800);
  await p.last().answer(200, wire(draftOf(objective("Find the chapel."), 8)));
  void p.requests.publish();
  void p.requests.publish();
  assert.deepEqual(p.asked(), ["PUT /draft", "POST /publish"]);
  assert.deepEqual(p.last().body, { revision: 8 });
  assert.equal(p.desk().draft.revision, 8);
  await p.last().answer(200, wire(draftOf(objective("Find the chapel."), 9, PUBLISHED)));
  assert.deepEqual(p.recap().players, { kind: "card", card: objective("Find the chapel.") });
});

test("a card read before a publish landed never comes back over it", async () => {
  const p = await writer(draftOf(SESSION_12, 3, PUBLISHED, true), SESSION_11);
  void p.requests.publish();
  void p.requests.read();
  const [publish, before] = p.calls;
  await publish.answer(200, wire(draftOf(SESSION_12, 4, PUBLISHED)));
  await before.answer(200, { recap: SESSION_11, writer: true });
  assert.deepEqual(p.recap().players, { kind: "card", card: SESSION_12 });
});

test("words typed while a publish is on its way are saved after it", async () => {
  const p = await writer(draftOf(SESSION_12, 3));
  void p.requests.publish();
  p.requests.edit("objective", "Find the chapel.");
  await pause(3000);
  assert.deepEqual(p.asked(), ["POST /publish"]);
  await p.last().answer(200, wire(draftOf(SESSION_12, 4, PUBLISHED)));
  await pause(0);
  assert.deepEqual(p.last().body, { revision: 4, draft: objective("Find the chapel.") });
});

test("a conflict reads the draft again before the page says anything", async () => {
  const p = await writer(draftOf(SESSION_12, 3));
  p.requests.edit("objective", "Find the chapel.");
  await pause(800);
  await p.last().answer(409, refusal("conflict"));
  assert.deepEqual(p.asked(), ["PUT /draft", "GET /draft"]);
  assert.equal(p.desk().save.kind, "saving");
  await p.last().answer(200, wire(draftOf(objective("Ask the ferryman."), 6)));
  assert.equal(p.desk().save.kind, "conflict");
  assert.equal(p.desk().form.objective, "Find the chapel.");
  await pause(5000);
  assert.ok(!p.asked().slice(1).includes("PUT /draft"));

  p.requests.keepForm();
  await pause(0);
  assert.equal(p.last().what, "PUT /draft");
  assert.deepEqual(p.last().body, { revision: 6, draft: objective("Find the chapel.") });
});

test("a revision moved on by something else sends the same words again, with no question", async () => {
  const p = await writer(draftOf(SESSION_12, 3));
  p.requests.edit("objective", "Find the chapel.");
  await pause(800);
  await p.last().answer(409, refusal("conflict"));
  await p.last().answer(200, wire(draftOf(SESSION_12, 4)));
  await pause(0);
  const saves = p.calls.filter((c) => c.what === "PUT /draft");
  assert.deepEqual(saves.map((c) => c.body), [
    { revision: 3, draft: objective("Find the chapel.") },
    { revision: 4, draft: objective("Find the chapel.") },
  ]);
});

for (const [how, lose] of [
  ["no answer", (c: Call) => c.drop()],
  ["an unreadable answer", (c: Call) => c.answer(200, "<html>")],
  ["503 unavailable", (c: Call) => c.answer(503, refusal("unavailable"))],
] as const) {
  test(`after ${how} the page reads where the card stands before it says`, async () => {
    const p = await writer(draftOf(SESSION_12, 3));
    void p.requests.publish();
    await lose(p.last());
    assert.deepEqual(p.asked(), ["POST /publish", "GET /draft"]);
    assert.deepEqual(p.desk().step, { kind: "sending", of: "publish" });
    await p.last().answer(200, wire(draftOf(SESSION_12, 4, PUBLISHED)));
    assert.deepEqual(p.desk().step, { kind: "idle" });
    assert.deepEqual(p.recap().players, { kind: "card", card: SESSION_12 });
  });
}

test("a withdrawal the page lost track of is offered again only once it knows", async () => {
  const p = await writer(draftOf(SESSION_12, 3, PUBLISHED), SESSION_12);
  void p.requests.withdraw();
  await p.last().drop();
  await p.last().drop();
  assert.deepEqual(p.desk().step, { kind: "lost", checking: false });
  p.calls.length = 0;
  await p.requests.withdraw();
  assert.deepEqual(p.asked(), []);
  void p.requests.check();
  await p.last().answer(200, wire(draftOf(SESSION_12, 4, WITHDRAWN)));
  assert.deepEqual(p.desk().step, { kind: "idle" });
  assert.deepEqual(p.recap().players, { kind: "none" });
});

test("a tab shown again takes the newer card and draft", async () => {
  const p = await writer(draftOf(SESSION_12, 3));
  void p.requests.read();
  await p.last().answer(200, { recap: SESSION_12, writer: true });
  await p.last().answer(200, wire(draftOf(objective("Ask the ferryman."), 6, PUBLISHED, true)));
  assert.deepEqual(p.recap().players, { kind: "card", card: SESSION_12 });
  assert.equal(p.desk().form.objective, "Ask the ferryman.");
});

test("a draft read that a save overtook is dropped", async () => {
  const p = await writer(draftOf(SESSION_12, 3));
  p.requests.edit("objective", "Find the chapel.");
  void p.requests.read();
  await p.last().answer(200, { recap: null, writer: true });
  const older = p.last();
  await pause(800);
  await p.last().answer(200, wire(draftOf(objective("Find the chapel."), 4)));
  await older.answer(200, wire(draftOf(SESSION_12, 3)));
  assert.equal(p.desk().draft.revision, 4);
  assert.equal(p.desk().form.objective, "Find the chapel.");
});

test("a page left behind sends nothing more", async () => {
  const p = await writer(draftOf(SESSION_12, 3));
  p.requests.edit("objective", "Find the chapel.");
  p.requests.stop();
  await pause(5000);
  assert.deepEqual(p.asked(), []);
});

test("losing the writer role discards a draft that arrives late", async () => {
  const p = page();
  void p.requests.read();
  await p.last().answer(200, { recap: null, writer: true });
  const draft = p.last();
  assert.equal(draft.what, "GET /draft");
  void p.requests.read();
  await p.last().answer(200, { recap: null, writer: false });
  await draft.answer(200, wire(draftOf(SESSION_12, 3)));
  assert.equal(p.recap().writer.kind, "none");
  assert.equal(draft.signal.aborted, true);
});

test("a refusal waiting to retry cannot fetch a draft after the writer role is gone", async () => {
  const p = page();
  void p.requests.read();
  await p.last().answer(200, { recap: null, writer: true });
  await p.last().answer(503, { message: "Service Unavailable" });
  void p.requests.read();
  await p.last().answer(200, { recap: null, writer: false });
  await pause(5000);
  assert.deepEqual(p.asked(), ["GET /", "GET /draft", "GET /"]);
  assert.equal(p.recap().writer.kind, "none");
});
