import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import { cancelPageReads, READS_AT_ONCE } from "../pageReads.ts";
import {
  ABSENT_PARTY,
  asOfLine,
  getParty,
  initialPortrait,
  loadPortrait,
  NO_PORTRAIT,
  parseParty,
  portraitFor,
  readParty,
  UNKNOWN_PARTY,
  type Party,
  type PortraitState,
} from "./party.ts";

const { module: view } = await runnerImport(import.meta.dirname + "/PartySection.tsx");

const EXPORT = "c9491f50-391f-46e9-a955-8577665723e2";
const PORTRAIT = `/api/foundry/party/portraits/${EXPORT}/m1`;
const COMPANION_PORTRAIT = `/api/foundry/party/portraits/${EXPORT}/m1c1`;

const SAMPLE = {
  party: {
    as_of: "2026-12-26T23:15:04Z",
    members: [
      {
        name: "Brindle Oakhollow",
        summary: "Level 5 dwarf cleric",
        portrait: PORTRAIT,
        companions: [
          { name: "Pebble", portrait: COMPANION_PORTRAIT },
          { name: "Reed", portrait: null },
        ],
      },
      {
        name: "Coriander Moss",
        portrait: null,
        companions: [],
      },
    ],
  },
};

const draw = (party: Party, now?: Date, timeZone?: string) =>
  renderToStaticMarkup(createElement(view.PartySection, { party, now, timeZone }));
const drawPortrait = (state: PortraitState, size: "member" | "companion") =>
  renderToStaticMarkup(createElement(view.PortraitTile, { state, size }));

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const jpegResponse = () =>
  new Response(JPEG_BYTES, {
    status: 200,
    headers: { "Content-Type": "image/jpeg", "X-Lobby-Response": "1" },
  });
const gatewayRefusal = () => Response.json({ message: "Service Unavailable" }, { status: 503 });
const settled = () => new Promise<void>((done) => setImmediate(done));

const realFetch = globalThis.fetch;
afterEach(async () => {
  cancelPageReads();
  await settled();
  globalThis.fetch = realFetch;
  mock.timers.reset();
  mock.restoreAll();
});

test("parseParty accepts a valid party in export order with optional summary and companions", () => {
  assert.deepEqual(parseParty(SAMPLE), {
    kind: "present",
    asOf: "2026-12-26T23:15:04Z",
    members: [
      {
        name: "Brindle Oakhollow",
        summary: "Level 5 dwarf cleric",
        portrait: PORTRAIT,
        companions: [
          { name: "Pebble", portrait: COMPANION_PORTRAIT },
          { name: "Reed", portrait: null },
        ],
      },
      {
        name: "Coriander Moss",
        portrait: null,
        companions: [],
      },
    ],
  });
});

test("parseParty accepts 12 members, 4 companions and 80-character names and summaries", () => {
  const eighty = "A".repeat(80);
  const members = Array.from({ length: 12 }, (_, i) => ({
    name: eighty,
    summary: eighty,
    portrait: `/api/foundry/party/portraits/${EXPORT}/m${i + 1}`,
    companions: Array.from({ length: 4 }, (_, j) => ({
      name: eighty,
      portrait: `/api/foundry/party/portraits/${EXPORT}/m${i + 1}c${j + 1}`,
    })),
  }));
  const parsed = parseParty({ party: { as_of: "2026-12-26T23:15:04Z", members } });
  assert.equal(parsed.kind, "present");
  if (parsed.kind === "present") {
    assert.equal(parsed.members.length, 12);
    assert.equal(parsed.members[11].companions.length, 4);
  }
});

test("parseParty rejects null, empty, malformed, out-of-bounds or unsafe answers as absent", () => {
  const member = (over: Record<string, unknown> = {}) => ({
    name: "Skylark",
    summary: "Level 5 dwarf cleric",
    portrait: PORTRAIT,
    companions: [],
    ...over,
  });
  const wrap = (members: unknown[], asOf: unknown = "2026-12-26T23:15:04Z") => ({
    party: { as_of: asOf, members },
  });

  const cases: [string, unknown][] = [
    ["null body", null],
    ["array body", []],
    ["party null", { party: null }],
    ["missing party", {}],
    ["empty members", wrap([])],
    ["13 members", wrap(Array.from({ length: 13 }, () => member()))],
    ["invalid as_of", wrap([member()], "not-a-date")],
    ["calendar rollover as_of", wrap([member()], "2026-02-30T12:00:00Z")],
    ["empty name", wrap([member({ name: "" })])],
    ["whitespace name", wrap([member({ name: "   " })])],
    ["81-char name", wrap([member({ name: "A".repeat(81) })])],
    ["control char in name", wrap([member({ name: "Sky\nlark" })])],
    ["empty summary", wrap([member({ summary: "" })])],
    ["81-char summary", wrap([member({ summary: "A".repeat(81) })])],
    ["non-string summary", wrap([member({ summary: 5 })])],
    ["control char in summary", wrap([member({ summary: "Level 5\tdwarf" })])],
    ["external portrait URL", wrap([member({ portrait: "https://evil.test/a.jpg" })])],
    ["bad portrait id m0", wrap([member({ portrait: `/api/foundry/party/portraits/${EXPORT}/m0` })])],
    ["bad portrait id m13", wrap([member({ portrait: `/api/foundry/party/portraits/${EXPORT}/m13` })])],
    ["companion id on member", wrap([member({ portrait: COMPANION_PORTRAIT })])],
    ["export id too long", wrap([member({ portrait: `/api/foundry/party/portraits/${"a".repeat(41)}/m1` })])],
    ["missing companions", wrap([{ name: "Skylark", portrait: null }])],
    ["5 companions", wrap([member({ companions: Array.from({ length: 5 }, () => ({ name: "Reed", portrait: null })) })])],
    ["member id on companion", wrap([member({ companions: [{ name: "Reed", portrait: PORTRAIT }] })])],
    ["bad companion name", wrap([member({ companions: [{ name: "Reed\r", portrait: null }] })])],
  ];
  for (const [label, bad] of cases) {
    assert.deepEqual(parseParty(bad), ABSENT_PARTY, label);
  }
});

test("readParty returns absent for any non-200 status", () => {
  for (const status of [401, 403, 404, 500, 503]) {
    assert.deepEqual(readParty(status, SAMPLE), ABSENT_PARTY, String(status));
  }
  assert.equal(readParty(200, SAMPLE).kind, "present");
});

test("getParty reads /api/foundry/party and returns absent on failure or null", async () => {
  const seen: string[] = [];
  const replies: ([number, unknown] | "drop")[] = [
    [200, SAMPLE],
    [200, { party: null }],
    [403, { code: "no_access" }],
    "drop",
  ];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    const reply = replies.shift();
    if (!reply || reply === "drop") throw new TypeError("network");
    return Response.json(reply[1], { status: reply[0], headers: { "X-Lobby-Response": "1" } });
  };

  assert.equal((await getParty()).kind, "present");
  assert.deepEqual(await getParty(), ABSENT_PARTY);
  assert.deepEqual(await getParty(), ABSENT_PARTY);
  assert.deepEqual(await getParty(), ABSENT_PARTY);
  assert.deepEqual(seen, Array(4).fill("/api/foundry/party"));
});

test("asOfLine formats as_of in the reader's time zone and adds the year when it differs", () => {
  const sameYear = new Date("2026-12-28T18:00:00Z");
  assert.equal(asOfLine("2026-12-26T23:15:04Z", sameYear, "America/Boise"), "As of Sat, Dec 26");
  assert.equal(asOfLine("2026-12-26T23:15:04Z", sameYear, "Pacific/Auckland"), "As of Sun, Dec 27");
  assert.equal(asOfLine("2026-12-26T23:15:04Z", new Date("2027-01-05T12:00:00Z"), "America/Boise"), "As of Sat, Dec 26, 2026");
  assert.equal(asOfLine("2026-12-31T23:30:00Z", new Date("2027-01-01T00:00:00Z"), "Pacific/Auckland"), "As of Fri, Jan 1");
});

test("unknown and absent render nothing at all", () => {
  assert.equal(draw(UNKNOWN_PARTY), "");
  assert.equal(draw(ABSENT_PARTY), "");
});

test("present renders Your party, As of line, members in order, companions, held frames and placeholders", () => {
  const party = parseParty(SAMPLE);
  assert.equal(party.kind, "present");
  const html = draw(party, new Date("2026-12-28T18:00:00Z"), "America/Boise");
  assert.match(html, /<h2 id="party-title" class="fd-section-title">Your party<\/h2>/);
  assert.match(html, /<time dateTime="2026-12-26T23:15:04Z">As of Sat, Dec 26<\/time>/);
  assert.ok(html.indexOf("Brindle Oakhollow") < html.indexOf("Coriander Moss"));
  assert.match(html, /<p class="fd-party-summary">Level 5 dwarf cleric<\/p>/);
  // Portraits wait in the page's queue rather than rendering native API URLs.
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /\/api\/foundry\/party\/portraits\//);
  assert.match(html, /aria-label="Brindle Oakhollow’s companions"/);
  assert.equal((html.match(/class="fd-party-frame /g) ?? []).length, 4);
  assert.equal((html.match(/class="fd-party-placeholder"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /<button|<a /);
});

test("PortraitTile draws solely from the four portrait states with fixed dimensions and empty alt", () => {
  const none = drawPortrait(NO_PORTRAIT, "member");
  assert.match(none, /class="fd-party-frame fd-party-frame-member"/);
  assert.match(none, /class="fd-party-placeholder"/);
  assert.doesNotMatch(none, /<img/);

  const loading = drawPortrait({ kind: "loading", src: PORTRAIT }, "member");
  assert.equal(loading, '<span class="fd-party-frame fd-party-frame-member"></span>');

  const shownMember = drawPortrait({ kind: "shown", src: PORTRAIT, url: "blob:https://example.test/member" }, "member");
  assert.match(
    shownMember,
    /<img class="fd-party-portrait" src="blob:https:\/\/example\.test\/member" alt="" width="72" height="72" decoding="async"\/>/,
  );
  assert.doesNotMatch(shownMember, /fd-party-placeholder/);

  const shownCompanion = drawPortrait(
    { kind: "shown", src: COMPANION_PORTRAIT, url: "blob:https://example.test/companion" },
    "companion",
  );
  assert.match(
    shownCompanion,
    /<img class="fd-party-portrait" src="blob:https:\/\/example\.test\/companion" alt="" width="36" height="36" decoding="async"\/>/,
  );

  const failed = drawPortrait({ kind: "failed", src: PORTRAIT }, "companion");
  assert.match(failed, /class="fd-party-frame fd-party-frame-companion"/);
  assert.match(failed, /class="fd-party-placeholder"/);
  assert.doesNotMatch(failed, /<img/);

  assert.deepEqual(initialPortrait(null), NO_PORTRAIT);
  assert.deepEqual(initialPortrait(PORTRAIT), { kind: "loading", src: PORTRAIT });
  assert.deepEqual(portraitFor(COMPANION_PORTRAIT, { kind: "shown", src: PORTRAIT, url: "blob:old" }), {
    kind: "loading",
    src: COMPANION_PORTRAIT,
  });
  assert.deepEqual(portraitFor(null, { kind: "shown", src: PORTRAIT, url: "blob:old" }), NO_PORTRAIT);
});

test("a party of 12 members with 4 companions each never exceeds READS_AT_ONCE requests in flight", async () => {
  const members = Array.from({ length: 12 }, (_, i) => ({
    name: `Member ${i + 1}`,
    summary: "Level 5 adventurer",
    portrait: `/api/foundry/party/portraits/${EXPORT}/m${i + 1}`,
    companions: Array.from({ length: 4 }, (_, j) => ({
      name: `Companion ${i + 1}-${j + 1}`,
      portrait: `/api/foundry/party/portraits/${EXPORT}/m${i + 1}c${j + 1}`,
    })),
  }));
  const party = parseParty({ party: { as_of: "2026-12-26T23:15:04Z", members } });
  assert.equal(party.kind, "present");

  const portraitPaths = party.members.flatMap((m) => [m.portrait!, ...m.companions.map((c) => c.portrait!)]);
  assert.equal(portraitPaths.length, 60);

  let active = 0;
  let peak = 0;
  const sent: { url: string; method: string; accept: string | null; body: unknown }[] = [];
  const pending: (() => void)[] = [];
  globalThis.fetch = (url, init) => {
    const headers = new Headers(init?.headers);
    sent.push({
      url: String(url),
      method: init?.method ?? "GET",
      accept: headers.get("Accept"),
      body: init?.body,
    });
    peak = Math.max(peak, ++active);
    return new Promise<Response>((resolve) => {
      pending.push(() => {
        active--;
        resolve(jpegResponse());
      });
    });
  };

  const states = new Map<string, PortraitState>();
  const handles = portraitPaths.map((src) => loadPortrait(src, (state) => states.set(src, state)));
  await settled();
  assert.equal(sent.length, READS_AT_ONCE);
  assert.equal(peak, READS_AT_ONCE);

  while (pending.length) {
    pending.shift()!();
    await settled();
    assert.ok(active <= READS_AT_ONCE, `saw ${active} concurrent requests`);
  }

  assert.equal(peak, READS_AT_ONCE);
  assert.equal(sent.length, 60);
  assert.ok(sent.every((req) => req.method === "GET" && req.accept === "image/jpeg" && req.body === undefined));
  for (const src of portraitPaths) {
    const state = states.get(src);
    assert.equal(state?.kind, "shown", src);
    assert.match(state.url, /^blob:/);
  }
  for (const handle of handles) handle.stop();
});

test("a refused portrait is asked for again and then shown, and its object URL is revoked when stopped", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const sent: string[] = [];
  const revoked: string[] = [];
  const realRevoke = URL.revokeObjectURL;
  mock.method(URL, "revokeObjectURL", (url: string) => {
    revoked.push(url);
    realRevoke(url);
  });

  globalThis.fetch = async (url) => {
    sent.push(String(url));
    if (sent.length <= 2) return gatewayRefusal();
    return jpegResponse();
  };

  const history: PortraitState[] = [];
  const handle = loadPortrait(PORTRAIT, (state) => history.push(state));
  await settled();
  assert.deepEqual(sent, [PORTRAIT]);
  assert.deepEqual(history, [{ kind: "loading", src: PORTRAIT }]);

  mock.timers.tick(1500);
  await settled();
  assert.equal(sent.length, 2);
  assert.equal(history.length, 1);

  mock.timers.tick(1500);
  await settled();
  assert.equal(sent.length, 3);
  const shown = history.at(-1);
  assert.equal(shown?.kind, "shown");
  assert.match(shown.url, /^blob:/);
  assert.match(drawPortrait(shown, "member"), new RegExp(`src="${shown.url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));

  handle.stop();
  assert.deepEqual(revoked, [shown.url]);
});

test("a 404 portrait, a site 503, and a non-JPEG 200 each show the placeholder and are not asked for again", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const cases: [string, () => Response][] = [
    ["404", () => Response.json({ code: "no_portrait" }, { status: 404, headers: { "X-Lobby-Response": "1" } })],
    [
      "site 503",
      () => Response.json({ message: "Service Unavailable" }, { status: 503, headers: { "X-Lobby-Response": "1" } }),
    ],
    ["text/html 200", () => new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html" } })],
    ["image/png 200", () => new Response(JPEG_BYTES, { status: 200, headers: { "Content-Type": "image/png" } })],
    ["empty image/jpeg 200", () => new Response(new Uint8Array(), { status: 200, headers: { "Content-Type": "image/jpeg" } })],
  ];

  for (const [label, respond] of cases) {
    const sent: string[] = [];
    globalThis.fetch = async (url) => {
      sent.push(String(url));
      return respond();
    };
    let current: PortraitState = { kind: "loading", src: PORTRAIT };
    const handle = loadPortrait(PORTRAIT, (state) => (current = state));
    await settled();
    mock.timers.tick(60_000);
    await settled();
    assert.deepEqual(sent, [PORTRAIT], label);
    assert.deepEqual(current, { kind: "failed", src: PORTRAIT }, label);
    assert.match(drawPortrait(current, "member"), /class="fd-party-placeholder"/, label);
    handle.stop();
  }
});

test("decode failure revokes the object URL and shows the placeholder", async () => {
  const revoked: string[] = [];
  const realRevoke = URL.revokeObjectURL;
  mock.method(URL, "revokeObjectURL", (url: string) => {
    revoked.push(url);
    realRevoke(url);
  });
  globalThis.fetch = async () => jpegResponse();

  let current: PortraitState = { kind: "loading", src: PORTRAIT };
  const handle = loadPortrait(PORTRAIT, (state) => (current = state));
  await settled();
  assert.equal(current.kind, "shown");
  const shownUrl = current.url;

  handle.fail();
  assert.deepEqual(current, { kind: "failed", src: PORTRAIT });
  assert.deepEqual(revoked, [shownUrl]);
  assert.match(drawPortrait(current, "member"), /class="fd-party-placeholder"/);

  handle.stop();
  assert.deepEqual(revoked, [shownUrl]);
});

test("leaving the page cancels waiting portrait reads and frees active slots", async () => {
  const sent: string[] = [];
  const signals: AbortSignal[] = [];
  globalThis.fetch = (url, init) => {
    sent.push(String(url));
    signals.push(init!.signal!);
    return new Promise<Response>((_, reject) => {
      init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true });
    });
  };

  const paths = Array.from({ length: 12 }, (_, i) => `/api/foundry/party/portraits/${EXPORT}/m${i + 1}`);
  const states = new Map<string, PortraitState>();
  const handles = paths.map((src) => loadPortrait(src, (state) => states.set(src, state)));
  await settled();
  assert.equal(sent.length, READS_AT_ONCE);

  cancelPageReads();
  await settled();
  assert.equal(sent.length, READS_AT_ONCE);
  assert.ok(signals.every((signal) => signal.aborted));

  // Slots are free for the next page's reads.
  globalThis.fetch = async (url) => {
    sent.push(String(url));
    return jpegResponse();
  };
  let fresh: PortraitState = { kind: "loading", src: PORTRAIT };
  const next = loadPortrait(PORTRAIT, (state) => (fresh = state));
  await settled();
  assert.equal(sent.length, READS_AT_ONCE + 1);
  assert.equal(fresh.kind, "shown");

  next.stop();
  for (const handle of handles) handle.stop();
});

test("stopping a portrait while in flight frees its slot and never creates an object URL", async () => {
  let created = 0;
  const realCreate = URL.createObjectURL;
  mock.method(URL, "createObjectURL", (blob: Blob) => {
    created++;
    return realCreate(blob);
  });

  const sent: string[] = [];
  const releases: (() => void)[] = [];
  globalThis.fetch = (url, init) => {
    sent.push(String(url));
    return new Promise<Response>((resolve, reject) => {
      init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true });
      releases.push(() => resolve(jpegResponse()));
    });
  };

  const paths = Array.from({ length: 5 }, (_, i) => `/api/foundry/party/portraits/${EXPORT}/m${i + 1}`);
  const handles = paths.map((src) => loadPortrait(src, () => {}));
  await settled();
  assert.equal(sent.length, READS_AT_ONCE);

  // Stop the first active read; the 5th queued portrait takes its slot at once.
  handles[0].stop();
  await settled();
  assert.equal(sent.length, 5);
  assert.equal(created, 0);

  for (const handle of handles) handle.stop();
});

test("the prerendered Foundry page holds no party text and no portrait address", async () => {
  const noStyles = {
    name: "no-styles",
    enforce: "pre" as const,
    resolveId: (id: string) => (id.endsWith(".css") ? "\0no-styles" : null),
    load: (id: string) => (id === "\0no-styles" ? "export {}" : null),
  };
  const { module: site } = await runnerImport(import.meta.dirname + "/../entry-server.tsx", { plugins: [noStyles] });
  const html = site.render("foundry");
  assert.doesNotMatch(html, /Your party|fd-party|\/api\/foundry\/party|portraits/i);
});
