import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import { shareOpeningReads } from "../minecraftFirstView.ts";
import { getStatus } from "./api.ts";
import { grantCheck, type Held } from "./launcherAccess.ts";

const settled = () => new Promise<void>((done) => setImmediate(done));
const member = (...tools: string[]) => ({ role: "member", email: "sam@family.test", tools });
const worlds = { worlds: [{ id: "survival", name: "Survival", state: "stopped" }] };

function site(t: TestContext) {
  const sent: { path: string; signal: AbortSignal; answer: (body: unknown, status?: number) => Promise<void> }[] = [];
  t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
      sent.push({
        path,
        signal: init.signal!,
        answer: (body, status = 200) => {
          resolve(typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status }));
          return settled();
        },
      });
    }),
  );
  return { sent, paths: () => sent.map(({ path }) => path) };
}

const aborted = (sent: { signal: AbortSignal }[]) => sent.map(({ signal }) => signal.aborted);

test("recovering a refused screen file in the same document shares both opening reads", async (t) => {
  const { sent, paths } = site(t);
  const page = new EventTarget();
  const first = shareOpeningReads(page);
  const recovered = shareOpeningReads(page);
  assert.deepEqual(paths(), ["/api/me", "/api/minecraft/server"]);
  assert.ok(recovered());
  assert.equal(first(), undefined);
  page.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(aborted(sent), [false, false]);
  await sent[0].answer(member("minecraft"));
  await sent[1].answer(worlds);
});

test("leaving the page before the screen loads drops both early reads", async (t) => {
  const { sent } = site(t);
  const page = new EventTarget();
  const first = shareOpeningReads(page);
  page.dispatchEvent(new Event("visibilitychange"));
  assert.deepEqual(aborted(sent), [true, true]);
  assert.equal(first(), undefined);
  await settled();
});

function openScreen(t: TestContext) {
  const calls = site(t);
  const shown: Held[] = [];
  const access = grantCheck((held) => shown.push(held), shareOpeningReads(new EventTarget()));
  return { ...access, ...calls, shown };
}

const names = async (reading: ReturnType<typeof getStatus>) => {
  const answer = await reading;
  return answer.kind === "worlds" ? answer.worlds.map(({ name }) => name) : answer.kind;
};

test("the early status is shown once the same early answer grants it, whichever comes first", async (t) => {
  for (const order of [[0, 1], [1, 0]]) {
    const p = openScreen(t);
    void p.check();
    for (const read of order) {
      if (read === 0) assert.equal(p.takeStatus(), undefined);
      if (read === 0) assert.equal(p.shown.length, 0);
      await p.sent[read]!.answer([member("minecraft"), worlds][read]);
    }
    assert.equal(p.shown.length, 1);
    const first = p.takeStatus();
    assert.deepEqual(await names(getStatus(undefined, first)), ["Survival"]);
    assert.deepEqual(p.paths(), ["/api/me", "/api/minecraft/server"]);
    assert.equal(p.takeStatus(), undefined);
    const later = getStatus();
    assert.equal(p.paths().length, 3);
    await p.sent[2]!.answer({ worlds: [{ id: "fresh", name: "Fresh", state: "ready" }] });
    assert.deepEqual(await names(later), ["Fresh"]);
    t.mock.restoreAll();
  }
});

test("an early status that arrived is never handed on without the grant", async (t) => {
  for (const [body, status, admin] of [
    [{ role: "visitor" }, 200, "signed-out"],
    [member("minecraft-admin"), 200, "granted"],
    [member("foundry"), 200, "denied"],
    [{ role: "member", email: "sam@family.test" }, 200, "denied"],
    [{ message: "busy" }, 500, null],
    ["<!doctype html>", 200, null],
  ] as const) {
    const p = openScreen(t);
    void p.check();
    await p.sent[1]!.answer(worlds);
    await p.sent[0]!.answer(body, status);
    assert.equal(p.shown.length, 1);
    assert.equal(p.shown[0]!.admin, admin);
    assert.equal(p.shown[0]!.launcher, false);
    assert.equal(p.takeStatus(), undefined);

    void p.check();
    assert.deepEqual(p.paths(), ["/api/me", "/api/minecraft/server", "/api/me"]);
    await p.sent[2]!.answer(member("minecraft"));
    assert.equal(p.shown[1]!.launcher, true);
    assert.equal(p.takeStatus(), undefined);
    t.mock.restoreAll();
  }
});

test("a check that React replays shares the early answer", async (t) => {
  const p = openScreen(t);
  void p.check();
  void p.check();
  await p.sent[0]!.answer(member("minecraft"));
  assert.equal(p.paths().length, 2);
  assert.equal(p.shown.length, 1);
  assert.ok(p.takeStatus());
  await p.sent[1]!.answer(worlds);
});

test("coming back before the early answer drops both reads and asks as whoever is signed in now", async (t) => {
  const p = openScreen(t);
  void p.check();
  void p.check("return");
  assert.deepEqual(aborted(p.sent), [true, true, false]);
  await p.sent[0]!.answer(member("minecraft"));
  await p.sent[1]!.answer(worlds);
  assert.equal(p.shown.length, 0);
  await p.sent[2]!.answer({ ...member("minecraft"), email: "alex@family.test" });
  assert.equal(p.shown.length, 1);
  assert.equal(p.shown[0]!.email, "alex@family.test");
  assert.equal(p.takeStatus(), undefined);
});

test("a Member who is refused and then let in again under the same address gets a fresh status", async (t) => {
  const p = openScreen(t);
  void p.check();
  await p.sent[0]!.answer(member("minecraft"));
  p.lost("worlds", "denied");
  void p.check("return");
  await p.sent[2]!.answer(member("minecraft"));
  assert.deepEqual(p.shown.map(({ launcher }) => launcher), [true, false, true]);
  assert.equal(p.takeStatus(), undefined);
});

test("a Launcher that closes cancels the early status it was reading", async (t) => {
  const p = openScreen(t);
  void p.check();
  await p.sent[0]!.answer(member("minecraft"));
  const closing = new AbortController();
  const reading = getStatus(closing.signal, p.takeStatus());
  closing.abort();
  assert.equal(p.sent[1]!.signal.aborted, true);
  assert.equal(await names(reading), "unavailable");
});

test("the refused panel names the address from the answer that refused it, and never from an older one", async (t) => {
  const { module } = await runnerImport<typeof import("../DeniedHelp.tsx")>(import.meta.dirname + "/../DeniedHelp.tsx");
  const panel = (held: Held) => renderToStaticMarkup(createElement(module.DeniedHelp, { pageIdentity: held.me }));
  const p = openScreen(t);
  void p.check();
  await p.sent[1]!.answer(worlds);
  await p.sent[0]!.answer(member("foundry"));
  assert.match(panel(p.shown[0]!), /sam@family\.test/);

  for (const view of ["worlds", "admin"] as const) {
    void p.check("return");
    await p.sent.at(-1)!.answer(member("minecraft", "minecraft-admin"));
    p.lost(view, "denied");
    assert.doesNotMatch(panel(p.shown.at(-1)!), /family\.test/);
  }
});
