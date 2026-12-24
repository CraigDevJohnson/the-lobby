import assert from "node:assert/strict";
import test from "node:test";
import { runnerImport } from "vite";

// What each page's header is named before its first answer lands. A page that
// opens with a Member's header names The VIP Lobby; Let's Plan Soccer opens
// with a Visitor's, and the pages that show everyone the same header keep The
// Lobby.
const OPENING_NAME: Record<string, string> = {
  welcome: "The Lobby",
  checking: "The VIP Lobby",
  "not-found": "The Lobby",
  privacy: "The Lobby",
  soccer: "The Lobby",
  minecraft: "The VIP Lobby",
  "minecraft-admin": "The VIP Lobby",
  foundry: "The VIP Lobby",
  "foundry-admin": "The VIP Lobby",
  "lobby-admin": "The VIP Lobby",
  wish: "The VIP Lobby",
  "wish-shared": "The Lobby",
  "signed-out": "The Lobby",
  account: "The VIP Lobby",
  devices: "The Lobby",
};

test("each page's header opens with the name of whoever it first assumes", async () => {
  // The stylesheets play no part in the markup, and the runner can't load them.
  const noStyles = {
    name: "no-styles",
    enforce: "pre" as const,
    resolveId: (id: string) => (id.endsWith(".css") ? "\0no-styles" : null),
    load: (id: string) => (id === "\0no-styles" ? "export {}" : null),
  };
  const { module } = await runnerImport(import.meta.dirname + "/entry-server.tsx", { plugins: [noStyles] });
  const nameIn = (html: string) => html.match(/<a class="identity[^"]*"[^>]*>(?:<!-- -->)?([^<]*)/)?.[1]?.trim();
  const names = Object.fromEntries(Object.keys(module.PAGES).map((page) => [page, nameIn(module.render(page))]));
  assert.deepEqual(names, OPENING_NAME);
  // The Let's Plan Soccer the server sends a browser with a Sign-in session.
  assert.equal(nameIn(module.renderSoccerForMember()), "The VIP Lobby");
});
