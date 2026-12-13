import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import test, { type TestContext } from "node:test";
import { getGoogle, getICloud, type CalendarStatus } from "./api.ts";
import { checkCalendar, retryAnnouncement, shownStatus, watchCalendar, type CalendarControls } from "./calendarRead.ts";

async function localSite(t: TestContext, respond: (req: IncomingMessage, res: ServerResponse) => void) {
  const sent: string[] = [];
  const abandoned: string[] = [];
  const server = createServer((req, res) => {
    sent.push(`${req.method} ${req.url}`);
    res.on("close", () => {
      if (!res.writableFinished) abandoned.push(`${req.method} ${req.url}`);
    });
    respond(req, res);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (path: string, init?: RequestInit) => fetch(origin + path, init));
  const deadlines: { ms: number; controller: AbortController }[] = [];
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    const controller = new AbortController();
    deadlines.push({ ms, controller });
    return controller.signal;
  });
  return { sent, abandoned, deadlines };
}

const json = (res: ServerResponse, status: number, body: unknown) =>
  res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));

const connected: CalendarStatus = {
  available: true,
  connected: true,
  account: "player@example.test",
  calendars: [{ id: "games", name: "Games", primary: true }],
  calendar_id: "games",
};

const providers = [
  { name: "Google Calendar", path: "/api/soccer/google", read: getGoogle },
  { name: "iCloud Calendar", path: "/api/soccer/icloud", read: getICloud },
];

for (const p of providers) {
  for (const stall of ["headers", "body"]) {
    test(`${p.name}: a check stalled on its ${stall} fails at its 12-second deadline`, { timeout: 5000 }, async (t) => {
      const stalled = Promise.withResolvers<void>();
      const { sent, abandoned, deadlines } = await localSite(t, (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (stall === "body") res.write("{");
        stalled.resolve();
      });
      const check = checkCalendar(p.read, new AbortController().signal);
      await stalled.promise;
      assert.deepEqual(deadlines.map(({ ms }) => ms), [12_000]);
      deadlines[0].controller.abort(new DOMException("Timed out", "TimeoutError"));
      assert.deepEqual(await check, { kind: "failed" });
      assert.deepEqual(sent, [`GET ${p.path}`]);
      await t.waitFor(() => assert.deepEqual(abandoned, [`GET ${p.path}`]));
    });
  }

  test(`${p.name}: an error answer, an error page, a dropped connection and an unreadable answer each fail the check`, { timeout: 5000 }, async (t) => {
    const answers = [
      (res: ServerResponse) => json(res, 503, { code: "google_unavailable" }),
      (res: ServerResponse) => res.writeHead(502, { "Content-Type": "text/html" }).end("<h1>Error 502</h1>"),
      (res: ServerResponse) => res.socket?.destroy(),
      (res: ServerResponse) => res.writeHead(200, { "Content-Type": "application/json" }).end("not json"),
      (res: ServerResponse) => json(res, 200, null),
      (res: ServerResponse) => json(res, 200, {}),
      (res: ServerResponse) => json(res, 200, { available: "false", connected: false }),
      (res: ServerResponse) => json(res, 200, { ...connected, calendars: [null] }),
    ];
    let n = 0;
    await localSite(t, (_req, res) => answers[n++](res));
    for (let i = 0; i < answers.length; i++) {
      assert.deepEqual(await checkCalendar(p.read, new AbortController().signal), { kind: "failed" }, `answer ${i}`);
    }
  });

  test(`${p.name}: a provider that is turned off has answered, and offers no retry`, { timeout: 5000 }, async (t) => {
    await localSite(t, (_req, res) => json(res, 200, { available: false, connected: false }));
    const read = await checkCalendar(p.read, new AbortController().signal);
    assert.deepEqual(read, { kind: "answered", status: { available: false, connected: false } });
    assert.ok(read);
    assert.deepEqual(shownStatus(read), { available: false, connected: false });
    assert.equal(retryAnnouncement(p.name, read), `${p.name} isn’t offered right now.`);
  });

  test(`${p.name}: a superseded check is dropped and its request is stopped`, { timeout: 5000 }, async (t) => {
    const asked = Promise.withResolvers<ServerResponse>();
    const { abandoned } = await localSite(t, (_req, res) => asked.resolve(res));
    const stop = new AbortController();
    const check = checkCalendar(p.read, stop.signal);
    const res = await asked.promise;
    stop.abort();
    assert.deepEqual(await check, { kind: "superseded" });
    await t.waitFor(() => assert.deepEqual(abandoned, [`GET ${p.path}`]));
    json(res, 200, connected);
  });

  test(`${p.name}: a retry after a failure gets its own deadline and restores the calendar`, { timeout: 5000 }, async (t) => {
    let first = true;
    const { sent, deadlines } = await localSite(t, (_req, res) => {
      if (first) {
        first = false;
        json(res, 503, { code: "unavailable" });
      } else {
        json(res, 200, connected);
      }
    });
    const failed = await checkCalendar(p.read, new AbortController().signal);
    assert.deepEqual(failed, { kind: "failed" });
    assert.ok(failed);
    assert.deepEqual(shownStatus(failed), { available: false, connected: false });
    const retried = await checkCalendar(p.read, new AbortController().signal);
    assert.deepEqual(retried, { kind: "answered", status: connected });
    assert.ok(retried);
    assert.deepEqual(shownStatus(retried), connected);
    assert.equal(retryAnnouncement(p.name, retried), `${p.name} is connected.`);
    assert.equal(retryAnnouncement(p.name, failed), `${p.name} still isn’t answering.`);
    assert.deepEqual(sent, [`GET ${p.path}`, `GET ${p.path}`]);
    assert.deepEqual(deadlines.map(({ ms }) => ms), [12_000, 12_000]);
  });
}

test("a check still on its way shows no status, so the page waits rather than hiding the provider", () => {
  assert.equal(shownStatus({ kind: "retrying" }), null);
  assert.equal(retryAnnouncement("Google Calendar", { kind: "retrying" }), null);
  assert.equal(
    retryAnnouncement("iCloud Calendar", { kind: "answered", status: { available: true, connected: false } }),
    "iCloud Calendar is ready to connect.",
  );
});

test("a late disconnect from the previous Member cannot replace the new Member's calendar", async (t) => {
  const seen: CalendarControls[] = [];
  const publish = (calendar: CalendarControls) => seen.push(calendar);
  const leave = watchCalendar(async () => connected, publish);
  await t.waitFor(() => assert.equal(seen.at(-1)?.read.kind, "answered"));
  const old = seen.at(-1)!;
  leave();

  const fresh = Promise.withResolvers<CalendarStatus>();
  const stop = watchCalendar(() => fresh.promise, publish);
  t.after(stop);
  old.onStatusChange({ available: true, connected: false });
  old.retry();
  const second = { ...connected, account: "second@example.test" };
  fresh.resolve(second);
  await t.waitFor(() => assert.deepEqual(seen.at(-1)?.read, { kind: "answered", status: second }));
  assert.deepEqual(seen.map((c) => c.read.kind), ["checking", "answered", "checking", "answered"]);
});

test("a second press while retrying does not start another read, and leaving cancels the retry", async (t) => {
  const calls: AbortSignal[] = [];
  const seen: CalendarControls[] = [];
  const late = Promise.withResolvers<CalendarStatus>();
  const leave = watchCalendar((signal) => {
    calls.push(signal);
    return calls.length === 1 ? Promise.reject(new Error("offline")) : late.promise;
  }, (calendar) => seen.push(calendar));
  await t.waitFor(() => assert.equal(seen.at(-1)?.read.kind, "failed"));
  const retry = seen.at(-1)!.retry;
  retry();
  retry();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].aborted, false);
  leave();
  assert.equal(calls[1].aborted, true);
  late.resolve(connected);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(seen.map((c) => c.read.kind), ["checking", "failed", "retrying"]);
});

test("an explicit calendar change wins over an older read", async (t) => {
  const late = Promise.withResolvers<CalendarStatus>();
  const seen: CalendarControls[] = [];
  const leave = watchCalendar(() => late.promise, (calendar) => seen.push(calendar));
  t.after(leave);
  seen[0].onStatusChange(connected);
  late.resolve({ available: true, connected: false });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(seen.map((c) => c.read), [{ kind: "checking" }, { kind: "answered", status: connected }]);
});
