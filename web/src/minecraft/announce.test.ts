import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { announcer } from "./announce.ts";

function page(t: TestContext) {
  const frames = new Map<number, () => void>();
  let id = 0;
  let line = "";
  const before = { requestAnimationFrame: globalThis.requestAnimationFrame, cancelAnimationFrame: globalThis.cancelAnimationFrame };
  t.after(() => Object.assign(globalThis, before));
  Object.assign(globalThis, {
    requestAnimationFrame: (run: () => void) => (frames.set(++id, run), id),
    cancelAnimationFrame: (frame: number) => frames.delete(frame),
  });
  const nextFrame = () => {
    const due = [...frames.values()];
    frames.clear();
    for (const run of due) run();
  };
  return { ...announcer((text) => (line = text)), nextFrame, line: () => line };
}

test("the same words empty the line first, so they are read out again", (t) => {
  const { say, nextFrame, line } = page(t);
  say("Listed.");
  nextFrame();
  assert.equal(line(), "Listed.");
  say("Listed.");
  assert.equal(line(), "");
  nextFrame();
  assert.equal(line(), "Listed.");
});

test("clearing drops the words shown and any still waiting", (t) => {
  const { say, clear, nextFrame, line } = page(t);
  say("Listed.");
  nextFrame();
  clear();
  assert.equal(line(), "");
  say("Switched.");
  clear();
  nextFrame();
  assert.equal(line(), "");
});

test("only the newest words are said", (t) => {
  const { say, nextFrame, line } = page(t);
  say("Older.");
  say("Newer.");
  nextFrame();
  assert.equal(line(), "Newer.");
});

test("losing Minecraft access clears its guidance without silencing a restore result", (t) => {
  const { say, clear, nextFrame, line } = page(t);
  say("Open the Worlds tab.", "launcher");
  clear("launcher");
  nextFrame();
  assert.equal(line(), "");
  say("Open the Worlds tab.", "launcher");
  nextFrame();
  clear("launcher");
  assert.equal(line(), "");
  say("Open the Worlds tab.", "launcher");
  say("Restored.");
  clear("launcher");
  nextFrame();
  assert.equal(line(), "Restored.");
  clear("launcher");
  assert.equal(line(), "Restored.");
  clear();
  assert.equal(line(), "");
});
