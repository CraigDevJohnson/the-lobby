import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { cardOf, noteBoard, NOTHING, type NotesView } from "./noteBoard.ts";
import { NOT_SAVED, NOTE_CHANGED, READER_UNKNOWN } from "./notes.ts";

// Every Member and note here is invented.
const ANN = { role: "member", email: "ann@example.test", tools: ["minecraft"] };
const BO = { role: "member", email: "bo@example.test", tools: ["minecraft", "wish"] };
const VISITOR = { role: "visitor" };

type Kept = { revision: number; note: { changed: string; next: string; by: string } | null };
type Answer = { status: number; body: unknown };

// site stands in for The Lobby: who is signed in, and one note per World held
// to its revision. gate, when set, holds a request until it lets it go;
// instead answers one in the site's place, or fails it with null.
function site(t: TestContext, who: object = ANN) {
  const s = {
    who,
    notes: { survival: { revision: 0, note: null }, creative: { revision: 0, note: null } } as Record<string, Kept>,
    asked: [] as string[],
    posted: [] as Record<string, unknown>[],
    gate: null as ((request: string) => Promise<void> | undefined) | null,
    instead: null as ((request: string) => Answer | null | undefined) | null,
    // put is another Member's write.
    put: (world: string, changed: string | null, by = "bo@example.test") => {
      s.notes[world] = { revision: s.notes[world].revision + 1, note: changed === null ? null : { changed, next: "", by } };
    },
  };
  const entry = (world: string, reader: string) => {
    const { revision, note } = s.notes[world];
    return { world, revision, note: note && { changed: note.changed, next: note.next, written_at: "2026-12-20T20:00:00Z", mine: note.by === reader } };
  };
  const answer = (path: string, body: Record<string, unknown> | null): Answer => {
    if (path === "/api/me") return { status: 200, body: s.who };
    const { email, tools } = s.who as Partial<typeof ANN>;
    if (!email) return { status: 401, body: { code: "signed_out", message: "sign in" } };
    if (!tools?.includes("minecraft")) return { status: 403, body: { code: "no_access", message: "no access" } };
    if (!body) return { status: 200, body: { reader: email, notes: new URL(path, "https://lobby.test").searchParams.getAll("world").map((id) => entry(id, email)) } };
    if (!body.reader) return { status: 400, body: { code: "bad_request", message: "no reader" } };
    if (body.reader !== email) return { status: 409, body: { code: "reader_changed", message: "another Member" } };
    const world = body.world as string;
    if (s.notes[world].revision !== body.revision) return { status: 409, body: { code: "conflict", message: "The site says it changed." } };
    if (path.endsWith("/withdraw") && s.notes[world].note?.by !== email) return { status: 403, body: { code: "not_writer", message: "Only its writer." } };
    s.notes[world] = {
      revision: s.notes[world].revision + 1,
      note: path.endsWith("/withdraw") ? null : { changed: body.changed as string, next: body.next as string, by: email },
    };
    return { status: 200, body: entry(world, email) };
  };
  t.mock.method(globalThis, "fetch", async (path: string, init?: RequestInit) => {
    const request = `${init?.method ?? "GET"} ${path.split("?")[0]}`;
    s.asked.push(request);
    const body = init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : null;
    if (body) s.posted.push(body);
    const instead = s.instead?.(request);
    // The site reads its notes when it is asked, however late its answer is.
    const reply = instead === undefined ? answer(path, body) : instead;
    await s.gate?.(request);
    if (!reply) throw new TypeError("network");
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  });
  return s;
}

function page() {
  let view: NotesView = NOTHING;
  const lost: string[] = [];
  const board = noteBoard((next) => (view = next), (why) => lost.push(why));
  return {
    board,
    lost,
    view: () => view,
    card: (world: string) => cardOf(view.cards, world)!,
    draft: (world: string, changed: string) => {
      board.write(world);
      board.edit(world, "changed", changed);
    },
  };
}

const WORLDS = ["survival", "creative"];
const settle = () => new Promise<void>((done) => setTimeout(done, 5));

function held() {
  let release!: () => void;
  const until = new Promise<void>((done) => (release = done));
  return { until, release };
}

test("a site without the trial is asked once a visit and shows nothing", async (t) => {
  const s = site(t);
  s.instead = () => ({ status: 404, body: { code: "not_offered", message: "no" } });
  const p = page();
  await p.board.list(WORLDS);
  await p.board.reread();
  await p.board.list(["survival"]);
  assert.deepEqual(s.asked, ["GET /api/minecraft/notes"]);
  assert.deepEqual(p.view(), NOTHING);
  assert.deepEqual(p.lost, []);
});

test("a site that hasn't shown it has the trial says nothing when its read fails", async (t) => {
  const s = site(t);
  s.instead = (request) => (request === "GET /api/minecraft/notes" ? null : undefined);
  const p = page();
  await p.board.list(WORLDS);
  await p.board.reread();
  assert.deepEqual(p.view(), NOTHING);
  s.instead = () => ({ status: 404, body: { code: "not_offered", message: "no" } });
  await p.board.reread();
  assert.deepEqual(p.view(), NOTHING);
});

test("a first read answered by something other than the site shows nothing", async (t) => {
  // Neither answer is the site's own: an error page from in front of it, and
  // the 503 API Gateway gives for a busy Lambda, which is asked once more.
  for (const [status, body, reads] of [
    [502, null, 1],
    [503, { message: "Service Unavailable" }, 2],
  ] as const) {
    const s = site(t);
    s.instead = (request) => (request === "GET /api/minecraft/notes" ? { status, body } : undefined);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const p = page();
    let done = false;
    const reading = p.board.list(WORLDS).then(() => (done = true));
    while (!done) {
      await new Promise((next) => setImmediate(next));
      t.mock.timers.tick(1500);
    }
    await reading;
    assert.deepEqual(s.asked, Array(reads).fill("GET /api/minecraft/notes"));
    assert.deepEqual(p.view(), NOTHING, `${status}`);
    assert.deepEqual(p.lost, []);
    t.mock.timers.reset();
    t.mock.restoreAll();
  }
});

test("a World named like something every object has gets a card of its own", async (t) => {
  const s = site(t);
  s.notes.constructor = { revision: 0, note: null };
  const p = page();
  assert.equal(cardOf(p.view().cards, "constructor"), undefined);
  await p.board.list(["constructor"]);
  p.draft("constructor", "The hall has a floor.");
  assert.equal(await p.board.leave("constructor"), "done");
  assert.equal(p.card("constructor").entry.note?.changed, "The hall has a floor.");
});

test("an answer read for the Member before is never shown to the next", async (t) => {
  const s = site(t);
  s.put("survival", "The bridge has two pillars.", "ann@example.test");
  const p = page();
  // Ann's first read is on its way when Bo signs in from another tab.
  const slow = held();
  s.gate = (request) => (request === "GET /api/minecraft/notes" ? slow.until : undefined);
  const first = p.board.list(WORLDS);
  await settle();
  s.gate = null;
  s.who = BO;
  await p.board.reread();
  assert.equal(p.card("survival").entry.note?.mine, false);
  slow.release();
  await first;
  await settle();
  assert.equal(p.card("survival").entry.note?.mine, false);
  assert.deepEqual(p.lost, []);
});

test("a Member who signs in between the first answer and the first check gets their own cards", async (t) => {
  const s = site(t);
  s.put("survival", "Ann’s bridge.", "ann@example.test");
  s.put("creative", "Bo’s tower.");
  s.gate = (request) => {
    if (request === "GET /api/minecraft/notes") s.who = BO;
    return undefined;
  };
  const p = page();
  await p.board.list(WORLDS);
  assert.deepEqual([p.card("survival").entry.note?.mine, p.card("creative").entry.note?.mine], [false, true]);
  assert.equal(p.view().failed, false);
  assert.deepEqual(p.lost, []);
});

test("a site whose own answer says its notes or its access check are out shows the line, trial proven or not", async (t) => {
  // The site checks access only once it has found that it offers notes.
  for (const code of ["tool_unavailable", "access_unavailable"]) {
    const s = site(t);
    s.instead = (request) => (request === "GET /api/minecraft/notes" ? { status: 503, body: { code, message: "out" } } : undefined);
    const p = page();
    await p.board.list(WORLDS);
    assert.equal(p.view().failed, true, code);
    t.mock.restoreAll();
  }
});

test("a lookup after a refused save that was read for the next Member drops the Member before's cards", async (t) => {
  const s = site(t);
  const p = page();
  await p.board.list(WORLDS);
  p.draft("creative", "ANN UNSENT DRAFT");
  p.draft("survival", "The bridge has two pillars.");
  s.put("survival", "The bridge is finished.");
  // Bo signs in from another window while Ann's save is on its way.
  s.gate = (request) => {
    if (request.startsWith("POST")) s.who = BO;
    return undefined;
  };
  assert.equal(await p.board.leave("survival"), null);
  await settle();
  assert.equal(p.card("survival").entry.note?.mine, true);
  assert.equal(p.card("survival").draft, null);
  assert.equal(p.card("creative").draft, null);
  assert.deepEqual(p.lost, []);
});

test("a lookup or a read answered for the next Member drops the cards, though nobody can say who that is", async (t) => {
  const calls: Record<string, (p: ReturnType<typeof page>) => Promise<unknown>> = {
    "POST /api/minecraft/notes": (p) => p.board.leave("survival"),
    "GET /api/me": (p) => p.board.reread(),
  };
  for (const [last, call] of Object.entries(calls)) {
    const s = site(t);
    s.put("survival", "Ann’s bridge.", "ann@example.test");
    const p = page();
    await p.board.list(WORLDS);
    p.draft("creative", "ANN UNSENT DRAFT");
    p.draft("survival", "The bridge has two pillars.");
    s.put("survival", "The bridge is finished.");
    // Bo signs in once this is answered for Ann, and /api/me fails after it.
    s.gate = (request) => {
      if (request === last) {
        s.who = BO;
        s.instead = (next) => (next === "GET /api/me" ? null : undefined);
      }
      return undefined;
    };
    await call(p);
    await settle();
    assert.deepEqual(p.view(), { cards: {}, failed: true, retrying: false }, last);
    s.gate = null;
    s.instead = null;
    await p.board.retry();
    assert.equal(p.card("survival").entry.note?.mine, true, last);
    assert.equal(p.card("creative").draft, null, last);
    assert.deepEqual(p.lost, []);
    t.mock.restoreAll();
  }
});

test("cards dropped under the newest read are read again, not left empty", async (t) => {
  const s = site(t);
  const p = page();
  const first = held();
  const third = held();
  let reads = 0;
  s.gate = (request) => {
    if (request !== "GET /api/minecraft/notes") return undefined;
    reads++;
    return reads === 1 ? first.until : reads === 3 ? third.until : undefined;
  };
  const one = p.board.list(WORLDS);
  await settle();
  await p.board.reread();
  const three = p.board.reread();
  await settle();
  s.who = BO;
  first.release();
  await one;
  third.release();
  await three;
  await settle();
  assert.notEqual(cardOf(p.view().cards, "survival"), undefined);
  assert.equal(p.view().failed, false);
});

test("a read that lands while a note is being sent leaves that card to the write's answer", async (t) => {
  const s = site(t);
  const p = page();
  await p.board.list(WORLDS);
  p.draft("survival", "The bridge has two pillars.");
  s.put("survival", "The bridge is finished.");
  const slow = held();
  s.gate = (request) => (request.startsWith("POST") ? slow.until : undefined);
  const saving = p.board.leave("survival");
  await settle();
  await p.board.reread();
  assert.equal(p.card("survival").entry.revision, 0);
  slow.release();
  assert.equal(await saving, "newer");
  assert.equal(p.card("survival").entry.note?.changed, "The bridge is finished.");
  assert.equal(p.card("survival").newer, "The site says it changed.");
  assert.equal(p.card("survival").draft?.revision, 1);
});

test("a note is left on one World, and nothing of it reaches another's card", async (t) => {
  const s = site(t);
  s.put("creative", "The tower has walls.");
  const p = page();
  await p.board.list(WORLDS);
  p.draft("survival", "  The bridge\nhas two pillars. ");
  p.board.edit("survival", "next", "Build the third.");
  const creative = p.card("creative");
  const saving = p.board.leave("survival");
  assert.equal(p.card("survival").busy, "leave");
  assert.equal(await saving, "done");
  assert.deepEqual(s.posted, [{ reader: "ann@example.test", world: "survival", changed: "The bridge has two pillars.", next: "Build the third.", revision: 0 }]);
  assert.equal(p.card("survival").entry.note?.mine, true);
  assert.equal(p.card("survival").draft, null);
  assert.equal(p.card("creative"), creative);
});

test("a problem on one World stays on its card", async (t) => {
  const s = site(t);
  const p = page();
  await p.board.list(WORLDS);
  p.draft("creative", "The tower has a roof.");
  p.board.write("survival");
  assert.equal(await p.board.leave("survival"), "changed");
  assert.equal(p.card("creative").problem, null);
  assert.equal(p.card("creative").draft?.changed, "The tower has a roof.");
  assert.equal(s.posted.length, 0);
  p.board.edit("survival", "changed", "The bridge");
  assert.equal(p.card("survival").problem, null);
});

test("a newer note stays, the losing draft is kept, and only another press replaces it", async (t) => {
  const s = site(t);
  s.put("creative", "The tower has walls.");
  const p = page();
  await p.board.list(WORLDS);
  p.draft("creative", "The tower has windows.");
  s.put("creative", "The tower has a roof.");
  assert.equal(await p.board.leave("creative"), "newer");
  assert.equal(s.notes.creative.note?.changed, "The tower has a roof.");
  const card = p.card("creative");
  assert.equal(card.entry.note?.changed, "The tower has a roof.");
  assert.equal(card.draft?.changed, "The tower has windows.");
  assert.equal(card.newer, "The site says it changed.");
  p.board.edit("creative", "changed", "The roof has windows.");
  assert.equal(p.card("creative").newer, "The site says it changed.");
  assert.equal(await p.board.leave("creative"), "done");
  assert.deepEqual(s.posted.map((b) => b.revision), [1, 2]);
  assert.equal(p.card("creative").newer, null);
});

test("a note withdrawn or replaced while a draft was open is shown on the next read", async (t) => {
  const s = site(t);
  s.put("survival", "The bridge has two pillars.");
  const p = page();
  await p.board.list(WORLDS);
  p.draft("survival", "The bridge has three pillars.");
  s.put("survival", null);
  await p.board.reread();
  assert.equal(p.card("survival").entry.note, null);
  assert.equal(p.card("survival").draft?.changed, "The bridge has three pillars.");
  assert.equal(p.card("survival").newer, NOTE_CHANGED);
});

test("another Member signed in clears every note and draft before theirs are read", async (t) => {
  const s = site(t);
  s.put("survival", "Ann’s bridge.", "ann@example.test");
  const p = page();
  await p.board.list(WORLDS);
  assert.equal(p.card("survival").entry.note?.mine, true);
  p.draft("creative", "Ann’s unsent words.");
  s.who = BO;
  const { until, release } = held();
  s.gate = (request) => (request.endsWith("/notes") ? until : undefined);
  const again = p.board.reread();
  await settle();
  assert.deepEqual(p.view(), NOTHING);
  release();
  await again;
  assert.equal(p.card("survival").entry.note?.mine, false);
  assert.equal(p.card("creative").draft, null);
  assert.ok(!JSON.stringify(p.view()).includes("unsent"));
  assert.deepEqual(p.lost, []);
});

test("a draft isn't sent when the check before it finds another Member", async (t) => {
  const s = site(t);
  const p = page();
  await p.board.list(WORLDS);
  p.draft("survival", "Ann’s unsent words.");
  s.who = BO;
  assert.equal(await p.board.leave("survival"), null);
  await settle();
  assert.equal(s.posted.length, 0);
  assert.equal(p.card("survival").draft, null);
});

test("a write that another Member's sign-in overtakes is refused, and every card and draft goes", async (t) => {
  const calls: Record<string, (p: ReturnType<typeof page>) => Promise<unknown>> = {
    leave: (p) => p.board.leave("creative"),
    withdraw: (p) => p.board.withdraw("survival"),
  };
  for (const [name, call] of Object.entries(calls))
    for (const out of [false, true]) {
      const s = site(t);
      s.put("survival", "Ann’s bridge.", "ann@example.test");
      const p = page();
      await p.board.list(WORLDS);
      p.draft("creative", "Ann’s unsent words.");
      const kept = structuredClone(s.notes);
      // The check is answered for Ann. Bo signs in before the write is sent,
      // and in one round nothing after the write gets an answer.
      s.gate = (request) => {
        if (request === "GET /api/me") s.who = BO;
        if (request.startsWith("POST") && out) s.instead = () => null;
        return undefined;
      };
      assert.equal(await call(p), null, name);
      await settle();
      assert.deepEqual(s.posted.map((b) => b.reader), ["ann@example.test"], name);
      assert.deepEqual(s.notes, kept, name);
      if (out) assert.deepEqual(p.view(), { cards: {}, failed: true, retrying: false }, name);
      else assert.deepEqual([p.card("survival").entry.note?.mine, p.card("creative").draft], [false, null], name);
      assert.deepEqual(p.lost, []);
      t.mock.restoreAll();
    }
});

test("a write's answer that lands after the Member changed is dropped", async (t) => {
  const s = site(t);
  const p = page();
  await p.board.list(WORLDS);
  p.draft("survival", "Ann’s bridge.");
  const { until, release } = held();
  s.gate = (request) => (request.startsWith("POST") ? until : undefined);
  const saving = p.board.leave("survival");
  await settle();
  s.who = BO;
  await p.board.reread();
  const bo = p.view();
  assert.equal(p.card("survival").entry.note?.mine, false);
  release();
  assert.equal(await saving, null);
  assert.equal(p.view(), bo);
});

test("access lost on any call clears the notes and drafts and hands the page over once", async (t) => {
  const calls: Record<string, (p: ReturnType<typeof page>) => Promise<unknown>> = {
    reread: (p) => p.board.reread(),
    leave: (p) => p.board.leave("creative"),
    withdraw: (p) => p.board.withdraw("survival"),
  };
  for (const [who, why] of [
    [VISITOR, "signed-out"],
    [{ ...ANN, tools: ["minecraft-admin"] }, "denied"],
  ] as const)
    for (const [name, call] of Object.entries(calls))
      // The site's own answer to the note says so too, when /api/me is still
      // from a moment before.
      for (const late of [false, true]) {
        const s = site(t);
        s.put("survival", "Ann’s bridge.", "ann@example.test");
        const p = page();
        await p.board.list(WORLDS);
        p.draft("creative", "Ann’s unsent words.");
        s.who = who;
        if (late) s.instead = (request) => (request === "GET /api/me" ? { status: 200, body: ANN } : undefined);
        await call(p);
        assert.deepEqual(p.view(), NOTHING, `${name}, ${why}`);
        assert.deepEqual(p.lost, [why], name);
        // Signing in again elsewhere doesn't bring them back here.
        s.who = ANN;
        s.instead = null;
        const asked = s.asked.length;
        await p.board.reread();
        assert.deepEqual(p.view(), NOTHING);
        assert.equal(s.asked.length, asked);
        t.mock.restoreAll();
      }
});

test("coming back as the same Member keeps the draft, and so does a check that fails", async (t) => {
  const s = site(t);
  const p = page();
  await p.board.list(WORLDS);
  p.draft("survival", "The bridge has two pillars.");
  await p.board.reread();
  assert.equal(p.card("survival").draft?.changed, "The bridge has two pillars.");
  for (const broken of ["GET /api/me", "GET /api/minecraft/notes"]) {
    s.instead = (request) => (request === broken ? null : undefined);
    await p.board.reread();
    assert.equal(p.view().failed, true, broken);
    assert.equal(p.card("survival").draft?.changed, "The bridge has two pillars.");
    s.instead = null;
    const retry = p.board.retry();
    assert.equal(p.view().retrying, true);
    await retry;
    assert.deepEqual([p.view().failed, p.view().retrying], [false, false]);
  }
});

test("nothing is sent while the site can't say who is signed in", async (t) => {
  const s = site(t);
  const p = page();
  await p.board.list(WORLDS);
  p.draft("survival", "The bridge has two pillars.");
  s.instead = (request) => (request === "GET /api/me" ? null : undefined);
  assert.equal(await p.board.leave("survival"), "form");
  assert.equal(p.card("survival").problem?.message, READER_UNKNOWN);
  assert.equal(p.card("survival").draft?.changed, "The bridge has two pillars.");
  assert.equal(s.posted.length, 0);
});

test("a save with no answer is looked up: kept as a draft if it didn't land, done if it did", async (t) => {
  const s = site(t);
  const p = page();
  await p.board.list(WORLDS);
  p.draft("survival", "The bridge has two pillars.");
  s.instead = (request) => (request.startsWith("POST") ? null : undefined);
  assert.equal(await p.board.leave("survival"), "form");
  assert.equal(p.card("survival").problem?.message, NOT_SAVED);
  assert.equal(p.card("survival").draft?.changed, "The bridge has two pillars.");

  s.instead = (request) => {
    if (!request.startsWith("POST")) return undefined;
    s.put("survival", "The bridge has two pillars.", "ann@example.test");
    return null;
  };
  assert.equal(await p.board.leave("survival"), "done");
  assert.equal(p.card("survival").draft, null);
  assert.equal(p.card("survival").entry.note?.mine, true);
});

test("a read overtaken by a write doesn't bring the older note back", async (t) => {
  const s = site(t);
  const p = page();
  await p.board.list(WORLDS);
  p.draft("survival", "The bridge has two pillars.");
  const { until, release } = held();
  s.gate = (request) => (request === "GET /api/minecraft/notes" ? until : undefined);
  const reading = p.board.reread();
  await settle();
  assert.equal(await p.board.leave("survival"), "done");
  release();
  await reading;
  assert.equal(p.card("survival").entry.note?.changed, "The bridge has two pillars.");
});

test("a withdrawal takes the note away, unless it changed first", async (t) => {
  const s = site(t);
  s.put("survival", "Ann’s bridge.", "ann@example.test");
  s.put("creative", "Ann’s tower.", "ann@example.test");
  const p = page();
  await p.board.list(WORLDS);
  p.board.ask("survival", true);
  assert.equal(await p.board.withdraw("survival"), "done");
  assert.deepEqual([p.card("survival").entry.note, p.card("survival").asking], [null, false]);

  p.board.ask("creative", true);
  s.put("creative", "Bo’s roof.");
  assert.equal(await p.board.withdraw("creative"), "form");
  const card = p.card("creative");
  assert.equal(card.problem?.message, "The site says it changed.");
  assert.equal(card.entry.note?.changed, "Bo’s roof.");
  assert.equal(card.asking, false);
  assert.equal(s.notes.creative.note?.changed, "Bo’s roof.");
});
