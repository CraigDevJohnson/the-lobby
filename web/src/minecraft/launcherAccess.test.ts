import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { grantCheck } from "./launcherAccess.ts";
import { adminScene, afterMe, afterMods, START, type GrantAnswer, type AdminState, type ModsAnswer } from "./mods.ts";

const member = (...tools: string[]) => ({ role: "member", email: "sam@family.test", tools });

function ownRead(t: TestContext) {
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
  let state: AdminState = START;
  const said: GrantAnswer[] = [];
  const check = grantCheck((held) => {
    launcher = held.launcher;
    said.push(held.admin);
    state = afterMe(state, held.admin);
  });
  return {
    reads,
    check: (ask = true) => void check(ask),
    launcher: () => launcher,
    said,
    scene: () => adminScene(state),
    mods: (answer: ModsAnswer) => (state = afterMods(state, answer)),
  };
}

test("a Member with Minecraft Admin's grant sees the sections before the mods answer, with the Launcher's or without", async (t) => {
  for (const tools of [["minecraft-admin"], ["minecraft", "minecraft-admin"]]) {
    const p = ownRead(t);
    p.check();
    assert.equal(p.scene(), "checking");
    await p.reads[0].answer(member(...tools));
    assert.equal(p.scene(), "mods-loading");
    t.mock.restoreAll();
  }
});

test("a Member without Minecraft Admin's grant is refused by /api/me, whatever other grants it lists", async (t) => {
  // The site leaves tools out for a Member who has none.
  for (const body of [member("minecraft"), member("minecraft", "foundry"), { role: "member", email: "sam@family.test" }]) {
    const p = ownRead(t);
    p.check();
    await p.reads[0].answer(body);
    assert.deepEqual(p.said, ["denied"], JSON.stringify(body));
    assert.equal(p.scene(), "denied");
    t.mock.restoreAll();
  }
});

test("a Visitor is asked to sign in by /api/me", async (t) => {
  const p = ownRead(t);
  p.check();
  await p.reads[0].answer({ role: "visitor" });
  assert.deepEqual(p.said, ["signed-out"]);
  assert.equal(p.scene(), "signed-out");
});

test("a return after a sign-out or a lost grant takes the page while the first reads are still on their way", async (t) => {
  for (const [body, scene] of [
    [{ role: "visitor" }, "signed-out"],
    [member("minecraft"), "denied"],
  ] as const) {
    const p = ownRead(t);
    p.check();
    await p.reads[0].answer(member("minecraft", "minecraft-admin"));
    assert.equal(p.scene(), "mods-loading");
    p.check();
    await p.reads[1].answer(body);
    assert.equal(p.scene(), scene);
    t.mock.restoreAll();
  }
});

test("an /api/me answer that fails or can't be read settles nothing", async (t) => {
  const p = ownRead(t);
  const answers = [
    [{ error: "access could not be checked" }, 503],
    // The grants count only from a 200, which is what the site sends.
    [member("minecraft-admin"), 500],
    [{ role: "visitor" }, 500],
    ["<!doctype html>", 200],
    [null, 200],
    [["minecraft-admin"], 200],
    [{}, 200],
    [{ tools: ["minecraft", "minecraft-admin"] }, 200],
    [{ role: "admin", tools: ["minecraft-admin"] }, 200],
    [{ ...member(), tools: "minecraft-admin" }, 200],
    [{ ...member(), tools: { minecraft: true } }, 200],
    [{ ...member(), tools: [["minecraft-admin"]] }, 200],
    [{ ...member(), tools: ["minecraft", "minecraft-admin", null] }, 200],
    [{ ...member(), tools: null }, 200],
    // The site leaves tools out for a Member who has none.
    [member(), 200],
    // A Member always has an address.
    [{ role: "member" }, 200],
    [{ role: "member", tools: ["minecraft"] }, 200],
    [{ role: "member", tools: ["minecraft", "minecraft-admin"] }, 200],
    [{ ...member("minecraft"), email: "" }, 200],
    [{ ...member("minecraft"), email: 42 }, 200],
    [{ ...member("minecraft"), email: null }, 200],
    // A Visitor has a role and nothing else.
    [{ role: "visitor", tools: ["minecraft-admin"] }, 200],
    [{ role: "visitor", tools: [] }, 200],
    [{ role: "visitor", email: "sam@family.test" }, 200],
    [{ role: "visitor", error: "access could not be checked" }, 200],
    [{ ...member("minecraft"), error: "access could not be checked" }, 200],
    [{ role: ["visitor"] }, 200],
    [{ role: "visitor" }, 206],
    [member("minecraft"), 206],
  ] as const;
  const settlesNothing = async (scene: string) => {
    for (const [body, status] of answers) {
      p.check();
      await p.reads.at(-1)!.answer(body, status);
      assert.equal(p.scene(), scene, JSON.stringify(body));
      assert.equal(p.launcher(), false, JSON.stringify(body));
    }
    p.check();
    await p.reads.at(-1)!.drop();
    assert.equal(p.scene(), scene);
  };
  await settlesNothing("checking");
  // Nor does it take away the grant once the site has shown it.
  p.mods({ kind: "mods", worlds: [] });
  await settlesNothing("no-worlds");
});

test("an /api/me answer that lands after the mods refused the Member changes nothing", async (t) => {
  const p = ownRead(t);
  p.check();
  p.mods({ kind: "denied" });
  p.check(false);
  await p.reads[0].answer(member("minecraft", "minecraft-admin"));
  assert.equal(p.scene(), "denied");
  assert.equal(p.launcher(), false);
});

test("losing Admin access drops the previous answer and cancels a late grant without another read", async (t) => {
  const p = ownRead(t);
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
  const p = ownRead(t);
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
  const p = ownRead(t);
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
