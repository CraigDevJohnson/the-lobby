import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { holdsLauncher, launcherCheck } from "./launcherAccess.ts";

const member = (...tools: string[]) => ({ role: "member", email: "sam@family.test", tools });

test("only a Member whose grants list the Launcher's holds it", () => {
  assert.equal(holdsLauncher(member("minecraft-admin", "minecraft")), true);
  assert.equal(holdsLauncher(member("minecraft-admin")), false);
  assert.equal(holdsLauncher({ role: "member", email: "sam@family.test" }), false);
  assert.equal(holdsLauncher({ role: "visitor" }), false);
});

test("an answer that isn't an account's confirms nothing", () => {
  for (const answer of [
    null,
    "minecraft",
    ["minecraft"],
    {},
    { tools: ["minecraft"] },
    { role: "visitor", tools: ["minecraft"] },
    { role: "member", tools: "minecraft-admin" },
    { role: "member", tools: { minecraft: true } },
    { role: "member", tools: [["minecraft"]] },
    { role: "member", tools: ["minecraft", null] },
  ]) {
    assert.equal(holdsLauncher(answer), false, JSON.stringify(answer));
  }
});

function account(t: TestContext) {
  const reads: { answer: (body: unknown, status?: number) => Promise<void>; drop: () => Promise<void> }[] = [];
  const settled = () => new Promise<void>((done) => setImmediate(done));
  t.mock.method(globalThis, "fetch", (path: string) => {
    assert.equal(path, "/api/me");
    return new Promise<Response>((resolve, reject) => {
      reads.push({
        answer: (body, status = 200) => {
          resolve(new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
          return settled();
        },
        drop: () => {
          reject(new TypeError("network"));
          return settled();
        },
      });
    });
  });
  let launcher = false;
  const check = launcherCheck((now) => (launcher = now));
  return { reads, check: (admin = true) => void check(admin), launcher: () => launcher };
}

test("losing Admin access drops the previous answer and cancels a late grant without another read", async (t) => {
  const p = account(t);
  p.check(false);
  assert.equal(p.reads.length, 0);
  p.check();
  await p.reads[0].answer(member("minecraft-admin", "minecraft"));
  assert.equal(p.launcher(), true);
  p.check();
  p.check(false);
  assert.equal(p.launcher(), false);
  await p.reads[1].answer(member("minecraft-admin", "minecraft"));
  assert.equal(p.reads.length, 2);
  assert.equal(p.launcher(), false);
});

test("access lasts until the next answer, and goes when that answer fails or drops the grant", async (t) => {
  const p = account(t);
  const granted = async () => {
    p.check();
    assert.equal(p.launcher(), false);
    await p.reads.at(-1)!.answer(member("minecraft"));
    assert.equal(p.launcher(), true);
    p.check();
    assert.equal(p.launcher(), true);
    return p.reads.at(-1)!;
  };
  await (await granted()).answer(member("minecraft-admin"));
  assert.equal(p.launcher(), false);
  await (await granted()).answer({ role: "visitor" });
  assert.equal(p.launcher(), false);
  await (await granted()).answer({ error: "access could not be checked" }, 503);
  assert.equal(p.launcher(), false);
  await (await granted()).answer("<!doctype html>");
  assert.equal(p.launcher(), false);
  await (await granted()).drop();
  assert.equal(p.launcher(), false);
});

test("an older answer that lands late changes nothing", async (t) => {
  const p = account(t);
  p.check();
  p.check();
  await p.reads[1].answer(member("minecraft-admin"));
  await p.reads[0].answer(member("minecraft"));
  assert.equal(p.launcher(), false);

  p.check();
  p.check();
  await p.reads[3].answer(member("minecraft"));
  await p.reads[2].drop();
  assert.equal(p.launcher(), true);
});
