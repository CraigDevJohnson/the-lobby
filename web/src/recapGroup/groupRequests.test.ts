import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { cancelPageReads } from "../pageReads.ts";
import { ADMIN, formOf, OWNER, type AdminGroup, type Group, type Route } from "./group.ts";
import { createGroupRequests, START, type Held } from "./groupRequests.ts";

const AMY = "amy@example.test";
const BEN = "ben@example.test";
const DOT = "dot@example.test";

const group = (over: Partial<AdminGroup> = {}): AdminGroup => ({
  name: "Tuesday table",
  members: [AMY],
  writer: AMY,
  campaign: null,
  campaigns: ["Lantern Road"],
  published: true,
  draft: true,
  revision: 7,
  roster: [AMY, BEN, DOT],
  ...over,
});

const settled = () => new Promise<void>((done) => setImmediate(done));
afterEach(async () => {
  cancelPageReads();
  await settled();
  mock.restoreAll();
});

type Call = { what: string; body: unknown; answer: (status: number, body?: unknown) => Promise<void>; drop: () => Promise<void> };

// An answer is given even to a call that was given up, as a slow one can
// arrive then too.
function page<G extends Group>(route: Route<G>, { focused = false, refusable = true } = {}) {
  const calls: Call[] = [];
  mock.method(globalThis, "fetch", (_: string, init: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      calls.push({
        what: init.method ?? "GET",
        body: init.body && JSON.parse(String(init.body)),
        answer(status, body) {
          resolve(Response.json(body ?? null, { status }));
          return settled();
        },
        drop() {
          reject(new TypeError("network"));
          return settled();
        },
      });
    }),
  );
  let held: Held<G> = START;
  const lost = mock.fn();
  const requests = createGroupRequests(route, {
    show: (next) => (held = next),
    refocus: () => focused,
    lost: refusable ? lost : undefined,
  });
  return {
    requests,
    calls,
    asked: () => calls.map((c) => c.what),
    last: () => calls[calls.length - 1],
    held: () => held,
    timesLost: () => lost.mock.callCount(),
  };
}

// admin is a Foundry Admin's page with this group read.
async function admin(g = group()) {
  const p = page(ADMIN);
  void p.requests.read();
  await p.last().answer(200, g);
  p.calls.length = 0;
  return p;
}

const form = (p: { held: () => Held<AdminGroup> }) => {
  const { group: g, edits } = p.held();
  return formOf(g!, edits, ADMIN.choices(g!));
};
const NO_ACCESS = { code: "no_access", message: "" };

test("a read or a save that answers after the settings went brings nothing back", async () => {
  const reading = page(ADMIN);
  void reading.requests.read();
  reading.requests.forget();
  await reading.last().answer(200, group());
  assert.deepEqual(reading.held(), START);

  const saving = await admin();
  saving.requests.edit({ name: "Lantern crew" });
  void saving.requests.save(form(saving));
  saving.requests.forget();
  await saving.last().answer(200, group({ name: "Lantern crew", revision: 8 }));
  assert.deepEqual(saving.held(), START);
  assert.deepEqual(saving.asked(), ["POST"]);

  // A save whose answer sends the page to read again is not followed up.
  const refused = await admin();
  void refused.requests.save(form(refused));
  refused.requests.forget();
  await refused.last().answer(409, { code: "conflict" });
  assert.deepEqual(refused.asked(), ["POST"]);
  assert.deepEqual(refused.held(), START);
});

test("of two reads the newer one counts, whichever answers last", async () => {
  const p = page(ADMIN);
  void p.requests.read();
  void p.requests.read();
  await p.calls[1].answer(200, group({ name: "Lantern crew", revision: 8 }));
  await p.calls[0].answer(200, group());
  assert.equal(p.held().group?.name, "Lantern crew");
});

test("a refusal drops the group and says so to a page that can lose it", async () => {
  for (const [status, code] of [[403, "no_access"], [401, "signed_out"]] as const) {
    const reading = await admin();
    reading.requests.edit({ name: "Lantern crew" });
    void reading.requests.read();
    await reading.last().answer(status, { code });
    assert.deepEqual(reading.held(), START);
    assert.equal(reading.timesLost(), 1);

    const saving = await admin();
    void saving.requests.save(form(saving));
    await saving.last().answer(status, { code });
    assert.deepEqual(saving.held(), START);
    assert.equal(saving.timesLost(), 1);
    assert.deepEqual(saving.asked(), ["POST"]);
  }
  // Lobby Admin says that of the whole page, and here offers Check again.
  const owner = page(OWNER, { refusable: false });
  void owner.requests.read();
  await owner.last().answer(403, NO_ACCESS);
  assert.equal(owner.held().group, null);
});

test("a group that can't be read is asked for again, and says when that failed too", async () => {
  const p = page(ADMIN);
  void p.requests.read();
  await p.last().answer(503, { code: "unavailable" });
  assert.equal(p.held().group, null);
  assert.equal(p.held().stillUnread, false);
  void p.requests.again();
  void p.requests.again();
  assert.equal(p.calls.length, 2);
  await p.last().drop();
  assert.equal(p.held().stillUnread, true);
  void p.requests.again();
  assert.equal(p.held().stillUnread, false);
  await p.last().answer(200, group());
  assert.deepEqual(p.held().group, group());
});

test("a save shows the group it made, says what went with it, and ends the edits", async () => {
  const p = await admin();
  p.requests.edit({ writer: BEN });
  const sent = form(p);
  void p.requests.save(sent);
  assert.deepEqual(p.last().body, { revision: 7, ...sent });
  await p.last().answer(200, group({ writer: BEN, published: false, draft: false, revision: 8 }));
  assert.equal(p.held().group?.revision, 8);
  assert.equal(p.held().edits.writer, undefined);
  assert.deepEqual(p.held().said, { text: "Group saved. The published card came down. The draft was deleted.", focus: false, revision: 8 });
});

for (const [how, answer, why, says] of [
  ["a conflict", (c: Call) => c.answer(409, { code: "conflict" }), "conflict", /^The recap changed after this page read it/],
  ["a pick the site refused", (c: Call) => c.answer(404, { code: "not_member" }), "not_member", /^Nothing was saved\./],
  ["a lost answer", (c: Call) => c.drop(), "unsure", /^We couldn’t tell whether that change was saved/],
] as const) {
  test(`after ${how} the page reads the group before it says anything`, async () => {
    const p = await admin();
    p.requests.edit({ name: "Lantern crew" });
    const saving = p.requests.save(form(p));
    await answer(p.last());
    assert.deepEqual(p.asked(), ["POST", "GET"]);
    assert.equal(p.held().said, null);
    await p.last().answer(200, group({ name: "Wednesday table", revision: 9 }));
    assert.equal(await saving, why);
    assert.equal(p.held().group?.name, "Wednesday table");
    assert.match(p.held().said!.text, says);
    assert.equal(p.held().edits.name, undefined);
  });
}

test("a save the page still knows nothing of is said once the group can be read", async () => {
  const p = await admin();
  void p.requests.save(form(p));
  await p.last().drop();
  await p.last().drop();
  assert.equal(p.held().group, null);
  assert.equal(p.held().owed, "unsure");
  void p.requests.again();
  await p.last().answer(200, group({ revision: 8 }));
  assert.match(p.held().said!.text, /^We couldn’t tell whether that change was saved/);
  assert.equal(p.held().owed, null);
});

test("this page's own change to the draft or card moves the group on without a read", async () => {
  const p = await admin(group({ published: false }));
  p.requests.edit({ name: "Lantern crew", places: new Map([[BEN, true]]) });
  p.requests.heard({ revision: 8, published: true, draft: true }, 7);
  assert.deepEqual(p.asked(), []);
  assert.deepEqual(p.held().group, group({ revision: 8 }));
  void p.requests.save(form(p));
  assert.deepEqual(p.last().body, { revision: 8, name: "Lantern crew", members: [AMY, BEN], writer: AMY, campaign: null });
});

test("a change someone else made is read, under the edits already in the form", async () => {
  const p = await admin();
  p.requests.edit({ name: "Lantern crew" });
  // The draft's answer is over revision 8, which this page never had.
  p.requests.heard({ revision: 9, published: true, draft: true }, 8);
  assert.deepEqual(p.asked(), ["GET"]);
  await p.last().answer(200, group({ members: [AMY, BEN], revision: 9 }));
  assert.deepEqual(form(p), { name: "Lantern crew", members: [AMY, BEN], writer: AMY, campaign: null });
  p.requests.heard({ revision: 9, published: true, draft: true });
  assert.equal(p.calls.length, 1);
});

test("a group read before this page's last change is read again and never shown", async () => {
  const p = await admin(group({ published: false }));
  void p.requests.read();
  p.requests.heard({ revision: 8, published: true, draft: true }, 7);
  await p.last().answer(200, group({ published: false }));
  assert.deepEqual(p.asked(), ["GET", "GET"]);
  assert.equal(p.held().reading, true);
  await p.last().answer(200, group({ revision: 8 }));
  assert.deepEqual(p.held().group, group({ revision: 8 }));
});

test("someone who left the list loses what was chosen for them, and the rest of the form stays", async () => {
  const p = await admin();
  p.requests.edit({ name: "Lantern crew", places: new Map([[BEN, true], [DOT, true]]), writer: BEN });
  void p.requests.read();
  await p.last().answer(200, group({ roster: [AMY, DOT], revision: 8 }));
  assert.deepEqual(form(p), { name: "Lantern crew", members: [AMY, DOT], writer: AMY, campaign: null });
  // Ben can open Foundry again, and starts with no place.
  void p.requests.read();
  await p.last().answer(200, group({ revision: 9 }));
  assert.deepEqual(form(p).members, [AMY, DOT]);
  assert.equal(form(p).writer, AMY);
});
