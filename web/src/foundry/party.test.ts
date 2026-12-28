import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import { cancelPageReads } from "../pageReads.ts";
import {
  ABSENT_PARTY,
  asOfLine,
  getParty,
  parseParty,
  readParty,
  UNKNOWN_PARTY,
  type Party,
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

const realFetch = globalThis.fetch;
afterEach(() => {
  cancelPageReads();
  globalThis.fetch = realFetch;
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

test("present renders Your party, As of line, members in order, companions and placeholders", () => {
  const party = parseParty(SAMPLE);
  assert.equal(party.kind, "present");
  const html = draw(party, new Date("2026-12-28T18:00:00Z"), "America/Boise");
  assert.match(html, /<h2 id="party-title" class="fd-section-title">Your party<\/h2>/);
  assert.match(html, /<time dateTime="2026-12-26T23:15:04Z">As of Sat, Dec 26<\/time>/);
  assert.ok(html.indexOf("Brindle Oakhollow") < html.indexOf("Coriander Moss"));
  assert.match(html, /<p class="fd-party-summary">Level 5 dwarf cleric<\/p>/);
  assert.match(html, new RegExp(`<img class="fd-party-portrait" src="${PORTRAIT}" alt="" width="72" height="72" loading="lazy" decoding="async"`));
  assert.match(html, new RegExp(`<img class="fd-party-portrait" src="${COMPANION_PORTRAIT}" alt="" width="36" height="36" loading="lazy" decoding="async"`));
  assert.match(html, /aria-label="Brindle Oakhollow’s companions"/);
  assert.equal((html.match(/class="fd-party-placeholder"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /<button|<a /);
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
