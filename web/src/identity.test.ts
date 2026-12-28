import assert from "node:assert/strict";
import test from "node:test";
import { runnerImport } from "vite";

// What each page's header is named before its first answer lands, and where
// the name leads. A page that opens with a Member's header names The VIP Lobby;
// Let's Plan Soccer opens with a Visitor's, and the pages that show everyone
// the same header keep The Lobby, which leads to / for the site to pick.
const MEMBER = "The VIP Lobby at /vip";
const VISITOR = "The Lobby at /lobby";
const ANYONE = "The Lobby at /";
const OPENING_NAME: Record<string, string> = {
  welcome: VISITOR,
  checking: MEMBER,
  "not-found": ANYONE,
  privacy: ANYONE,
  soccer: VISITOR,
  minecraft: MEMBER,
  "minecraft-admin": MEMBER,
  foundry: MEMBER,
  "lobby-admin": MEMBER,
  wish: MEMBER,
  "wish-shared": ANYONE,
  "signed-out": VISITOR,
  account: MEMBER,
  devices: ANYONE,
};

const { module } = await runnerImport<typeof import("./entry-server.tsx")>(import.meta.dirname + "/entry-server.tsx");
const pages = Object.keys(module.PAGES) as (keyof typeof module.PAGES)[];

test("each page's header opens with the name and address of whoever it first assumes", () => {
  const nameIn = (html: string) => {
    const [, href, name] = html.match(/<a class="identity[^"]*" href="([^"]*)"[^>]*>(?:<!-- -->)?([^<]*)/) ?? [];
    return `${name?.trim()} at ${href}`;
  };
  const names = Object.fromEntries(pages.map((page) => [page, nameIn(module.render(page))]));
  assert.deepEqual(names, OPENING_NAME);
  // The Let's Plan Soccer the server sends a browser with a Sign-in session.
  assert.equal(nameIn(module.renderSoccerForMember()), MEMBER);
});

test("every way back to the Cabinets leads to The VIP Lobby's own address", () => {
  const back = pages.flatMap((page) =>
    [...module.render(page).matchAll(/<a [^>]*href="([^"]*)"[^>]*>Back to Cabinets</g)].map(([, href]) => `${page} ${href}`),
  );
  assert.deepEqual(
    back,
    ["minecraft", "minecraft-admin", "foundry", "lobby-admin", "wish", "account"].map((page) => `${page} /vip`),
  );
});

test("shared pages leave the choice of Lobby to the server", () => {
  for (const [page, label, count] of [
    ["privacy", "Back to The Lobby", 2],
    ["not-found", "Go to The Lobby", 1],
  ] as const) {
    const links = [...module.render(page).matchAll(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)];
    assert.deepEqual(links.filter(([, , text]) => text === label).map(([, href]) => href), Array(count).fill("/"));
  }
});
