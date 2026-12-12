import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { canDownload, checkReadiness } from "./deviceStatus.ts";

const both = { profiles: [{ device: "kids" }, { device: "adult" }] };

test("a fresh check must find both profiles to enable the downloads", async () => {
  const ready = await checkReadiness(async (url, init) => {
    assert.equal(url, "/api/devices/profiles");
    assert.equal(init?.cache, "no-store");
    return Response.json(both);
  });
  assert.equal(ready.kind, "ready");
  assert.equal(canDownload(ready), true);
});

test("a sign-in page or an incomplete list can't stand in for both profiles", async () => {
  for (const body of ["<html>Sign in</html>", "null", '{"profiles":[null]}', '{"profiles":[{"device":"kids"}]}']) {
    const result = await checkReadiness(async () => new Response(body));
    assert.equal(result.kind, "unknown", body);
    assert.equal(canDownload(result), false);
  }
});

test("only an explicit not_configured answer means Craig needs to configure the profiles", async () => {
  const check = (code: string) => checkReadiness(async () => Response.json({ code }, { status: 503 }));
  const missing = await check("not_configured");
  assert.equal(missing.kind, "not-configured");
  assert.equal(canDownload(missing), false);
  assert.equal((await check("access_not_configured")).kind, "unknown");
});

test("a network failure or a reply after the timeout leaves readiness unknown", async () => {
  const offline: typeof fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  const slow: typeof fetch = (_url, init) => delay(1_000, Response.json(both), { signal: init?.signal ?? undefined });
  assert.equal((await checkReadiness(offline)).kind, "unknown");
  assert.equal((await checkReadiness(slow, 20)).kind, "unknown");
});

test("plain links work without JavaScript but stay disabled during checks and retries", () => {
  assert.equal(canDownload({ kind: "prerendered" }), true);
  assert.equal(canDownload({ kind: "checking", again: false }), false);
  assert.equal(canDownload({ kind: "checking", again: true }), false);
});
