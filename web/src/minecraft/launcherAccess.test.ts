import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { grantCheck, minecraftScreen, type Held } from "./launcherAccess.ts";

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
  let access: Held | undefined;
  const said: Held["admin"][] = [];
  const { check, lost } = grantCheck((held) => {
    access = held;
    said.push(held.admin);
  });
  return {
    reads, check, lost, said,
    launcher: () => !!access?.launcher,
    scene: () => minecraftScreen("admin", access),
    player: () => minecraftScreen("worlds", access),
  };
}

test("the address chooses a view only within the Member's grants", async (t) => {
  const p = ownRead(t);
  assert.equal(p.scene(), "checking");
  assert.equal(p.player(), "checking");
  for (const [body, player, admin] of [
    [member("minecraft", "minecraft-admin"), "worlds", "admin"],
    [member("minecraft"), "worlds", "worlds"],
    [member("minecraft-admin"), "denied", "admin"],
    [{ role: "member", email: "sam@family.test" }, "denied", "denied"],
    [{ role: "visitor" }, "signed-out", "signed-out"],
  ] as const) {
    void p.check();
    await p.reads.at(-1)!.answer(body);
    assert.equal(p.scene(), admin);
    assert.equal(p.player(), player);
  }
});

test("a Member without Minecraft Admin's grant is refused by /api/me, whatever other grants it lists", async (t) => {
  // The site leaves tools out for a Member who has none.
  for (const body of [member("minecraft"), member("minecraft", "foundry"), { role: "member", email: "sam@family.test" }]) {
    const p = ownRead(t);
    p.check();
    await p.reads[0].answer(body);
    assert.deepEqual(p.said, ["denied"], JSON.stringify(body));
    assert.equal(p.scene(), p.launcher() ? "worlds" : "denied");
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
    [member("minecraft"), "worlds"],
  ] as const) {
    const p = ownRead(t);
    p.check();
    await p.reads[0].answer(member("minecraft", "minecraft-admin"));
    assert.equal(p.scene(), "admin");
    p.check();
    await p.reads[1].answer(body);
    assert.equal(p.scene(), scene);
    t.mock.restoreAll();
  }
});

test("an /api/me failure offers recovery without granting access or claiming denial", async (t) => {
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
  await settlesNothing("access-failed");
  p.check();
  await p.reads.at(-1)!.answer(member("minecraft-admin"));
  assert.equal(p.scene(), "admin");
  await settlesNothing("access-failed");
});

test("a refusal during revalidation beats a late grant and keeps only the surviving access", async (t) => {
  const p = ownRead(t);
  for (const [why, expected] of [["denied", "worlds"], ["signed-out", "signed-out"]] as const) {
    p.check();
    await p.reads.at(-1)!.answer(member("minecraft", "minecraft-admin"));
    assert.equal(p.scene(), "admin");
    p.check("return");
    p.lost("admin", why);
    assert.equal(p.scene(), expected);
    await p.reads.at(-1)!.answer(member("minecraft", "minecraft-admin"));
    assert.equal(p.scene(), expected);
    assert.equal(p.player(), expected);
  }
  assert.equal(p.reads.length, 4);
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

test("an idle check can revoke Admin without refreshing the lists or discarding drafts on a network error", async (t) => {
  const p = ownRead(t);
  p.check();
  await p.reads[0].answer(member("minecraft", "minecraft-admin"));
  p.check("poll");
  await p.reads[1].drop();
  assert.equal(p.scene(), "admin");
  p.check("poll");
  await p.reads[2].answer(member("minecraft"));
  assert.equal(p.scene(), "worlds");
});

test("a background check cannot overtake the grant check that should refresh the open sections", async (t) => {
  const p = ownRead(t);
  const refresh = p.check("return");
  await p.check("poll");
  assert.equal(p.reads.length, 1);
  await p.reads[0].answer(member("minecraft-admin"));
  await refresh;
  assert.equal(p.scene(), "admin");
});
