import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";
import { holdDraft, maySignOut } from "./draftGuard.ts";

// Node can't read JSX, so Vite loads the header's own form.
const { SignOut, ACCESS_LOGOUT } = (
  await runnerImport<typeof import("../SignOut.tsx")>(fileURLToPath(new URL("../SignOut.tsx", import.meta.url)), {
    configFile: false,
    logLevel: "silent",
  })
).module;

let questions = 0;
let answer = false;
let sent: string[] = [];
let held: (() => void)[] = [];

const real = { window: globalThis.window, fetch: globalThis.fetch };

beforeEach(() => {
  questions = 0;
  answer = false;
  sent = [];
  held = [];
  const page = Object.assign(new EventTarget(), {
    confirm: () => {
      questions++;
      return answer;
    },
  });
  globalThis.window = page as unknown as typeof window;
  globalThis.fetch = async (url) => {
    sent.push(String(url));
    return new Response();
  };
});

afterEach(() => {
  for (const release of held) release();
  Object.assign(globalThis, real);
});

const edit = () => {
  const release = holdDraft();
  held.push(release);
  return () => {
    held.splice(held.indexOf(release), 1);
    release();
  };
};

// Whether the browser would ask before leaving or reloading.
const browserAsks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

// Presses Sign out, and says whether the form is posted.
const signOut = (mayLeave?: () => boolean) => {
  const press = new Event("submit", { cancelable: true });
  SignOut({ mayLeave }).props.onSubmit(press);
  return !press.defaultPrevented;
};

test("the browser asks before leaving only while a World has a draft", () => {
  assert.equal(browserAsks(), false);
  const survival = edit();
  const creative = edit();
  assert.equal(browserAsks(), true);
  survival();
  assert.equal(browserAsks(), true, "Creative still has a draft");
  creative();
  assert.equal(browserAsks(), false);
  edit();
  assert.equal(browserAsks(), true, "a later draft is guarded too");
});

test("keeping a draft at Sign out sends nothing and leaves it guarded", () => {
  edit();
  assert.equal(signOut(maySignOut), false);
  assert.equal(questions, 1);
  assert.deepEqual(sent, []);
  assert.equal(browserAsks(), true);
});

test("agreeing at Sign out asks once, for that departure alone", () => {
  edit();
  answer = true;
  assert.equal(signOut(maySignOut), true);
  assert.deepEqual(sent, [ACCESS_LOGOUT]);
  assert.equal(browserAsks(), false);
  assert.equal(questions, 1);
  assert.equal(browserAsks(), true, "a page that stays is guarded again");
});

test("an earlier yes doesn't cover a draft started afterwards", () => {
  const release = edit();
  answer = true;
  signOut(maySignOut);
  release();
  edit();
  assert.equal(browserAsks(), true);
});

test("Sign out asks nothing with no draft, and on the pages that keep none", () => {
  assert.equal(signOut(maySignOut), true);
  assert.equal(signOut(), true);
  assert.equal(questions, 0);
  assert.deepEqual(sent, [ACCESS_LOGOUT, ACCESS_LOGOUT]);
});
