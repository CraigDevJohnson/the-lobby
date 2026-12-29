import assert from "node:assert/strict";
import test from "node:test";
import { runnerImport } from "vite";

const MEMBER = "The VIP Lobby at /vip";
const VISITOR = "The Lobby at /lobby";
const ANYONE = "The Lobby at /";
const OPENING_NAME: Record<string, string> = {
  welcome: VISITOR,
  checking: MEMBER,
  "not-found": ANYONE,
  privacy: ANYONE,
  soccer: VISITOR,
  minecraft: VISITOR,
  "minecraft-admin": VISITOR,
  foundry: VISITOR,
  "lobby-admin": VISITOR,
  wish: VISITOR,
  "wish-shared": ANYONE,
  "signed-out": VISITOR,
  account: VISITOR,
  devices: ANYONE,
};

const { module } = await runnerImport<typeof import("./entry-server.tsx")>(import.meta.dirname + "/entry-server.tsx");
const pages = Object.keys(module.PAGES) as (keyof typeof module.PAGES)[];

function nameIn(html: string) {
  const [, href, name] = html.match(/<a class="identity[^"]*" href="([^"]*)"[^>]*>(?:<!-- -->)?([^<]*)/) ?? [];
  return `${name?.trim()} at ${href}`;
}

test("each page opens with the right Lobby name and address without a session cookie", () => {
  const names = Object.fromEntries(pages.map((page) => [page, nameIn(module.render(page))]));
  assert.deepEqual(names, OPENING_NAME);
});

const openings = ["account", "foundry", "lobby-admin", "minecraft", "minecraft-admin", "soccer", "wish"] as const;

test("only pages with a changing header have a second file", () => {
  assert.deepEqual(pages.filter((page) => module.PAGES[page].memberFile).sort(), openings);
  for (const page of openings) assert.equal(module.PAGES[page].memberFile, `${page}-member.html`);
});

for (const page of openings) {
  test(`${page} opens with account controls only for a browser that sent a session cookie`, () => {
    const header = /<header class="page-header">.*?<\/header>/s;
    const visitor = module.render(page);
    const member = module.render(page, { signedIn: true });
    if (page === "soccer") {
      assert.match(visitor, /Boise · No sign-in needed/);
      assert.equal(member.replace(header, ""), visitor.replace(header, "").replace("Boise · No sign-in needed", "Boise · Signed in"));
    } else {
      assert.match(visitor, /<main [^>]*aria-busy="true"/);
      assert.equal(member.replace(header, ""), visitor.replace(header, ""));
    }

    const plain = visitor.match(header)?.[0] ?? "";
    assert.equal(nameIn(plain), VISITOR);
    assert.doesNotMatch(plain, /<nav|Back to Cabinets|Your devices|Sign out|action="\/signout"/);
    if (page === "soccer") assert.match(plain, /href="\/signin\?next=%2Fsoccer">Sign in</);

    const links = member.match(header)?.[0] ?? "";
    assert.equal(nameIn(links), MEMBER);
    assert.equal(links.includes('href="/vip">Back to Cabinets</a>'), page !== "soccer");
    assert.equal(links.includes('href="/account">Your devices</a>'), page !== "account");
    assert.match(links, /<form [^>]*action="\/signout".*?>Sign out<\/button>/s);
  });
}

test("shared pages leave the choice of Lobby to the server", () => {
  for (const [page, label, count] of [
    ["privacy", "Back to The Lobby", 2],
    ["not-found", "Go to The Lobby", 1],
  ] as const) {
    const links = [...module.render(page).matchAll(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)];
    assert.deepEqual(links.filter(([, , text]) => text === label).map(([, href]) => href), Array(count).fill("/"));
  }
});
