import assert from "node:assert/strict";
import { test } from "node:test";
import { backendWords, calendarWords, checkedWords, keepMeridiem, parseSite, siteLead, versionWords } from "./site.ts";

test("parseSite reads the site's answer in the card's order", () => {
  const got = parseSite({
    environment: "dev",
    version: { commit: "4d0e5f7c0ffee4d0e5f7c0ffee4d0e5f7c0ffee4", committed: "2026-11-15T10:21:08Z", modified: false },
    calendars: true,
    backends: [
      { tool: "foundry", configured: false, answered: false },
      { tool: "soccer", configured: true, answered: true },
      { tool: "weather", configured: true, answered: true },
      { tool: "minecraft", configured: true, answered: false },
      { tool: "soccer", configured: false, answered: false },
    ],
  });
  assert.ok(got);
  assert.equal(got.environment, "dev");
  assert.equal(got.version.commit, "4d0e5f7c0ffee4d0e5f7c0ffee4d0e5f7c0ffee4");
  assert.equal(got.version.committed?.toISOString(), "2026-11-15T10:21:08.000Z");
  assert.equal(got.version.modified, false);
  assert.equal(got.calendars, true);
  assert.deepEqual(got.backends, [
    { tool: "soccer", configured: true, answered: true, upstreamDown: false },
    { tool: "minecraft", configured: true, answered: false, upstreamDown: false },
    { tool: "foundry", configured: false, answered: false, upstreamDown: false },
  ]);
});

test("parseSite treats what's missing as not known", () => {
  const got = parseSite({ backends: [{ tool: "soccer" }, null, "minecraft", { tool: "foundry", configured: "yes" }] });
  assert.ok(got);
  assert.equal(got.environment, "");
  assert.deepEqual(got.version, { commit: "", committed: null, modified: false });
  assert.equal(got.calendars, null);
  assert.deepEqual(got.backends, [
    { tool: "soccer", configured: null, answered: null, upstreamDown: false },
    { tool: "foundry", configured: null, answered: null, upstreamDown: false },
  ]);
  assert.deepEqual(parseSite({ version: { committed: "not a date", modified: "true" } })?.version, { commit: "", committed: null, modified: false });
  assert.deepEqual(parseSite({ backends: "soccer" })?.backends, []);
  assert.equal(parseSite(null), null);
  assert.equal(parseSite([]), null);
  assert.equal(parseSite("dev"), null);
});

test("each backend says whether it answered, isn't set up, or isn't known", () => {
  const words = (configured: boolean | null, answered: boolean | null) =>
    backendWords({ tool: "soccer", configured, answered, upstreamDown: false });
  assert.equal(words(true, true), "Answering");
  assert.equal(words(true, false), "Not answering");
  assert.equal(words(false, false), "Not set up");
  assert.equal(words(true, null), "Not known");
  assert.equal(words(null, false), "Not known");
  assert.equal(calendarWords(true), "Offered");
  assert.equal(calendarWords(false), "Not set up");
  assert.equal(calendarWords(null), "Not known");
});

// The site sends upstream_down only when the backend answered and said the
// league isn't answering it, so a league read that failed or ran out of time
// reads as a league that answers.
test("the soccer row, and Check again, say when the league's schedule service is down", () => {
  const down = "Answering, but the league’s schedule service is down";
  const site = (soccer: object) => {
    const got = parseSite({ backends: [{ tool: "soccer", configured: true, ...soccer }, { tool: "minecraft", configured: true, answered: true }] });
    assert.ok(got);
    return got;
  };
  for (const [name, soccer, row, checked] of [
    ["the league answers", { answered: true }, "Answering", "Checked just now."],
    ["the league is down", { answered: true, upstream_down: true }, down, `Checked just now. Let’s Plan Soccer: ${down}.`],
    ["the league read failed or was slow", { answered: true, upstream_down: false }, "Answering", "Checked just now."],
    ["only true counts", { answered: true, upstream_down: "true" }, "Answering", "Checked just now."],
    ["the backend didn't answer", { answered: false, upstream_down: true }, "Not answering", "Checked just now."],
  ] as const) {
    const got = site(soccer);
    assert.equal(backendWords(got.backends[0]), row, name);
    assert.equal(backendWords(got.backends[1]), "Answering", name);
    assert.equal(checkedWords(got), checked, name);
  }
  // No other Tool's row has a league behind it.
  assert.equal(backendWords({ tool: "minecraft", configured: true, answered: true, upstreamDown: true }), "Answering");
});

test("a time keeps its AM or PM on the same line", () => {
  assert.equal(keepMeridiem("Nov 15, 2026, 3:21 PM"), "Nov 15, 2026, 3:21\u00a0PM");
  // The narrow no-break space some formatters already put there.
  assert.equal(keepMeridiem("3:21\u202fAM"), "3:21\u00a0AM");
  assert.equal(keepMeridiem("15 Nov 2026, 3:21 p.m."), "15 Nov 2026, 3:21\u00a0p.m.");
  assert.equal(keepMeridiem("15 Nov 2026, 15:21"), "15 Nov 2026, 15:21");
});

test("the version is the short commit and when it was made, in the reader's time", () => {
  const committed = new Date("2026-11-15T10:21:08Z");
  const when = keepMeridiem(committed.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }));
  const commit = "4d0e5f7c0ffee4d0e5f7c0ffee4d0e5f7c0ffee4";
  assert.equal(versionWords({ commit, committed, modified: false }), `4d0e5f7, committed ${when}`);
  assert.equal(versionWords({ commit, committed, modified: true }), `4d0e5f7, committed ${when}, with local changes`);
  assert.equal(versionWords({ commit, committed: null, modified: false }), "4d0e5f7");
  assert.equal(versionWords({ commit: "", committed: null, modified: true }), "Not known");
});

test("siteLead names the site by its address and environment", () => {
  assert.equal(siteLead("lobby.example", "prod"), "This is lobby.example, the production site.");
  assert.equal(siteLead("dev.lobby.example", "dev"), "This is dev.lobby.example, the dev site.");
  assert.equal(siteLead("localhost:8080", "local"), "This is localhost:8080, running on a developer’s computer.");
  assert.equal(siteLead("example.com", ""), "This is example.com.");
});
