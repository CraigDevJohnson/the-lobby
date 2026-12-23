import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";
import { beginSignOut, confirmSignOut, holdDraft, watchSignOut } from "./draftGuard.ts";

// Node can't read JSX, so Vite loads the header's own form.
const { SignOut, ACCESS_LOGOUT } = (
  await runnerImport<typeof import("../SignOut.tsx")>(fileURLToPath(new URL("../SignOut.tsx", import.meta.url)), {
    configFile: false,
    logLevel: "silent",
  })
).module;

let sent: string[] = [];
let held: (() => void)[] = [];

const real = { window: globalThis.window, fetch: globalThis.fetch };

beforeEach(() => {
  sent = [];
  held = [];
  Object.assign(globalThis, { window: new EventTarget() });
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

const browserAsks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

const postsSignOut = (mayLeave?: () => boolean) => {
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

const watchQuestion = () => {
  const question = { up: true };
  held.push(watchSignOut(() => (question.up = false)));
  return question;
};

test("Sign out with a draft sends nothing until it is confirmed", () => {
  edit();
  assert.equal(postsSignOut(beginSignOut), false);
  assert.deepEqual(sent, []);
  assert.equal(browserAsks(), true, "the draft is still guarded");
  confirmSignOut();
  assert.equal(postsSignOut(beginSignOut), true);
  assert.equal(postsSignOut(beginSignOut), false, "confirmation is spent before navigation starts");
  assert.deepEqual(sent, [ACCESS_LOGOUT]);
});

test("confirmation without a sign-out submission does not allow any other departure", () => {
  edit();
  confirmSignOut();
  assert.equal(browserAsks(), true);
  assert.equal(postsSignOut(beginSignOut), false);
});

test("a confirmed sign-out leaves once without the browser asking too", () => {
  edit();
  confirmSignOut();
  postsSignOut(beginSignOut);
  assert.equal(browserAsks(), false);
  assert.equal(browserAsks(), true, "a page that stays is guarded again");
  assert.equal(postsSignOut(beginSignOut), false, "and Sign out asks again");
});

test("an earlier yes doesn't cover a draft started afterwards", () => {
  const release = edit();
  confirmSignOut();
  release();
  edit();
  assert.equal(postsSignOut(beginSignOut), false);
  assert.equal(browserAsks(), true);
});

for (const event of ["input", "pageshow"]) {
  test(`the question and an unused yes are withdrawn on ${event}`, () => {
    edit();
    const question = watchQuestion();
    confirmSignOut();
    window.dispatchEvent(new Event(event));
    assert.equal(question.up, false);
    assert.equal(postsSignOut(beginSignOut), false);
    assert.equal(browserAsks(), true);
  });
}

test("stopping a confirmed sign-out dismisses the question and leaves the draft guarded", () => {
  Object.assign(window, { navigation: new EventTarget() });
  edit();
  const question = watchQuestion();
  confirmSignOut();
  assert.equal(postsSignOut(beginSignOut), true);
  assert.equal(browserAsks(), false);
  window.navigation.dispatchEvent(new Event("navigateerror"));
  assert.equal(question.up, false);
  assert.equal(postsSignOut(beginSignOut), false);
  assert.equal(browserAsks(), true);
});

test("the question stands while any World has a draft, and goes with the last", () => {
  const survival = edit();
  const creative = edit();
  const question = watchQuestion();
  survival();
  assert.equal(question.up, true);
  creative();
  assert.equal(question.up, false);
});

test("Sign out posts at once with no draft, and on the pages that keep none", () => {
  assert.equal(postsSignOut(beginSignOut), true);
  assert.equal(postsSignOut(), true);
  assert.deepEqual(sent, [ACCESS_LOGOUT, ACCESS_LOGOUT]);
});
