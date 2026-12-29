import assert from "node:assert/strict";
import { test } from "node:test";
import { PAGES } from "./pages.ts";
import { TOOLS } from "./tools.ts";
import worker from "../../edge/busy-page/worker.js";
import bypass from "../../edge/busy-page/bypass.json" with { type: "json" };

const message = '{"message":"Service Unavailable"}';
const site = "https://lobby.example.test";
const refusal = (body: BodyInit | null = message, type = "application/json") =>
  new Response(body, { status: 503, headers: { "Content-Type": type } });

async function request(path: string, origin: Response, method = "GET") {
  const original = new Request(site + path, { method, redirect: "manual", headers: { "X-Check": "unchanged" } });
  const requests: unknown[][] = [];
  const fetch = globalThis.fetch;
  let armed = false;
  globalThis.fetch = async (...args) => {
    requests.push(args);
    return origin;
  };
  let response;
  try {
    response = await worker.fetch(original, {}, { passThroughOnException() { armed = true; } });
  } finally {
    globalThis.fetch = fetch;
  }
  assert.equal(requests.length, 1, path);
  assert.equal(requests[0].length, 1);
  assert.equal(requests[0][0], original);
  assert.deepEqual([...original.headers], [["x-check", "unchanged"]]);
  if (method === "GET" && path === "/privacy") assert.ok(armed);
  return response;
}

async function unchanged(path: string, answer: Response, method = "GET") {
  const response = await request(path, answer, method);
  assert.equal(response, answer, path);
  assert.equal(response.bodyUsed, false, path);
  return response;
}

test("every public page, sign-in and old Cabinet address recovers even with a query", async () => {
  const paths = ["/", "/signin", ...Object.values(PAGES).flatMap(p => p.path ?? []), ...TOOLS.filter(t => t.opens).map(t => t.href)];
  for (const path of paths) {
    assert.ok(!bypass.some(prefix => path.startsWith(prefix)), path + " bypasses the Worker");
    const response = await request(path + "?private=marker429", refusal());
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8", path);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("retry-after"), null);
    const html = await response.text();
    assert.ok(html.includes("<title>The Lobby is busy</title>"));
    assert.ok(html.includes(path === "/signin" ? "Continue signing in" : "Try again"));
    assert.ok(!html.includes("marker429"));
  }
});

test("a refused non-page or a variant that Go redirects stays a refusal", async () => {
  for (const path of [
    "/api/me", "/api/wish/shared", "/assets/app.js", "/assets/app.css", "/favicon.svg",
    "/manifest.webmanifest", "/apple-touch-icon.png", "/icon-192.png", "/icon-512.png",
    "/icon-maskable-512.png", "/admin/profiles/example.mobileconfig", "/healthz", "/signout",
    "/soccer/link/example.ics", "/soccer/link/member/example.ics", "/soccer/google/callback",
    "/cdn-cgi/access/login", "/nope", "/vip/", "/Lobby", "/lobby/child", "/privacy/", "/Privacy", "/soccer/child", "/wish/shared/",
    "/signin/", "/foundry/admin/more", "/wishlist",
  ]) {
    await unchanged(path + "?test=1", refusal());
  }
});

test("passes through other methods, statuses, redirects and cookies", async () => {
  for (const method of ["HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]) {
    await unchanged("/privacy", refusal(method === "HEAD" ? null : message), method);
  }
  for (const status of [200, 404, 502, 504]) {
    const body = new Uint8Array([0, 255, 31]);
    const response = await unchanged("/privacy", new Response(body, { status }));
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), body);
  }
  for (const [method, from, to] of [["GET", "/foundry/admin", "/foundry"], ["GET", "/signin", "/wish"], ["POST", "/signout", "/signed-out"]]) {
    const headers = new Headers({ Location: to });
    headers.append("Set-Cookie", "one=1; HttpOnly");
    headers.append("Set-Cookie", "two=2; HttpOnly");
    const response = await unchanged(from, new Response(null, { status: 303, headers }), method);
    assert.equal(response.headers.get("location"), to);
    assert.deepEqual(response.headers.getSetCookie(), headers.getSetCookie());
  }
});

test("matches only exact, unmarked gateway JSON across body chunks", async () => {
  const marked = refusal();
  marked.headers.set("X-Lobby-Response", "1");
  await unchanged("/privacy", marked);
  for (const type of ["", "text/plain", "text/html", "application/problem+json", "application/json, text/plain"]) {
    await unchanged("/privacy", refusal(message, type));
  }
  for (const body of [message + "\n", "\uFEFF" + message, message.replace(":", ": "), '{"error":"busy"}', message + "x", "", null]) {
    const original = refusal(body);
    const bytes = await original.clone().arrayBuffer();
    const response = await unchanged("/privacy", original);
    assert.deepEqual(await response.arrayBuffer(), bytes);
  }
  const bytes = new TextEncoder().encode(message);
  const parts = new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 9)); c.enqueue(bytes.slice(9)); c.close(); } });
  const response = await request("/privacy", refusal(parts, 'APPLICATION/JSON ; charset="UTF-8"'));
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
});

test("keeps Retry-After and each Set-Cookie on a gateway refusal", async () => {
  for (const delay of ["12", "Mon, 28 Dec 2026 20:00:00 GMT"]) {
    const answer = refusal();
    answer.headers.set("Retry-After", delay);
    answer.headers.append("Set-Cookie", "one=1; Path=/");
    answer.headers.append("Set-Cookie", "two=2; HttpOnly");
    const changed = await request("/privacy", answer);
    assert.notEqual(changed, answer);
    assert.equal(changed.headers.get("retry-after"), delay);
    assert.deepEqual(changed.headers.getSetCookie(), answer.headers.getSetCookie());
  }
});

test("an inspection exception returns the original readable response with one origin request", async () => {
  const original = refusal();
  original.clone = () => { throw new Error("could not inspect body"); };
  const response = await unchanged("/privacy", original);
  assert.equal(await response.text(), message);
});

test("the document never includes a request address or asks the browser to reload on its own", async t => {
  const logs = (["log", "warn", "error", "info", "debug"] as const).map(k => t.mock.method(console, k, () => {}));
  for (const path of ["/wish/shared", "/signin"]) {
    const html = await (await request(path + "?private=marker429", refusal())).text();
    assert.doesNotMatch(html, /lobby\.example\.test|\/wish\/shared|\/signin|private=|marker429/i);
    assert.doesNotMatch(html, /http-equiv\s*=\s*["']?refresh|\b(?:setTimeout|setInterval)\b/i);
  }
  for (const log of logs) assert.equal(log.mock.callCount(), 0);
});
