import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runnerImport } from "vite";
import { PAGES, pageFor, renderDocument, routeHeadLinks, type ManifestChunk, type Page } from "./pages.ts";

test("the welcome, access check and signed-out page share the public description", () => {
  const template = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const description = "A shared place for family and friends to check schedules, share wish lists, and get into games.";
  for (const page of ["welcome", "checking", "signed-out"] as const) {
    const html = renderDocument(template, page, "", { stylesheets: [], preloads: [] });
    assert.ok(html.includes(`name="description" content="${description}"`), page);
    assert.ok(html.includes(`property="og:description" content="${description}"`), page);
  }
});

test("Minecraft, Minecraft Admin and Privacy use the Cabinet and page names", async () => {
  const template = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const { module: screens } = await runnerImport<typeof import("./entry-server.tsx")>(import.meta.dirname + "/entry-server.tsx");
  // React marks where two texts meet with an empty comment, which nobody reads.
  const sent = (page: Page) => renderDocument(template, page, screens.render(page).replaceAll("<!-- -->", ""), { stylesheets: [], preloads: [] });

  const heading = (html: string) => html.match(/<h1\b[^>]*>([^<]*)<\/h1>/)?.[1];
  for (const [page, name] of [["minecraft", "Minecraft"], ["minecraft-admin", "Minecraft Admin"]] as const) {
    const html = sent(page);
    assert.ok(html.includes(`<title>${name} · The Lobby</title>`), page);
    assert.equal(heading(html), name);
    assert.ok(html.includes(`Turn on JavaScript to use ${name}.`), page);
  }

  const privacy = sent("privacy").replace(/\s+/g, " ");
  assert.match(privacy, />Minecraft and Foundry</);
  assert.ok(privacy.includes("The Minecraft page and Foundry pass your email address to the program that runs each game server."));
  assert.ok(privacy.includes("When a Member starts or stops a server, or keeps Foundry on, that program logs their address so Craig can see who asked."));
  assert.ok(privacy.includes("The Minecraft page’s joining help remembers the device you pick, in that browser only."));
});

test("every page advertises the same Home Screen app at the site root", () => {
  const template = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const app = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(app.name, "The Lobby");
  assert.ok(app.short_name);
  for (const key of ["id", "start_url", "scope"]) assert.equal(app[key], "/", key);
  assert.equal(app.display, "standalone");
  assert.equal(app.theme_color, template.match(/name="theme-color" content="([^"]+)"/)?.[1]);
  for (const page of Object.keys(PAGES) as Page[]) {
    const html = renderDocument(template, page, "", { stylesheets: [], preloads: [] });
    const links = html.split("</head>")[0].match(/<link\b[^>]*>/g) ?? [];
    const icons = links.filter((link) => link.includes('rel="apple-touch-icon"'));
    assert.equal(icons.length, 1, page);
    assert.ok(icons[0].includes('href="/apple-touch-icon.png"'), page);
    // The page's script adds this one once everything else is in.
    assert.ok(!links.some((link) => link.includes('rel="manifest"')), page);
    assert.equal(html.split('"/manifest.webmanifest"').length, 2, page);
  }
});

test("an address that names a page opens it, whatever the marker says", () => {
  assert.equal(pageFor("/wish/shared", "welcome"), "wish-shared");
  assert.equal(pageFor("/admin", undefined), "devices");
  assert.equal(pageFor("/foundry", "<!--initial-->"), "foundry");
  assert.ok(!Object.values(PAGES).some((p) => p.path === "/foundry/admin" || p.file === "foundry-admin.html"));
  for (const page of Object.keys(PAGES) as Page[]) {
    const path = PAGES[page].path;
    if (path) assert.equal(pageFor(path, undefined), page, path);
  }
});

test("the Landing page and The VIP Lobby each have an address, and / opens the welcome under npm run dev", () => {
  assert.equal(PAGES.welcome.path, "/lobby");
  assert.equal(PAGES.checking.path, "/vip");
  // Vite sends index.html as it is written, and nothing sends / on.
  assert.equal(pageFor("/", "<!--initial-->"), "welcome");
});

test("an address with no page opens the not-found screen the server chose, and has no address of its own", () => {
  assert.equal(pageFor("/nope", "not-found"), "not-found");
  assert.equal(pageFor("/some/where/else", "not-found"), "not-found");
  assert.equal(PAGES["not-found"].path, undefined);
});

// Shaped like Vite's manifest: the entry and a screen share React and the
// fonts' chunk, and two screens share the wish chunk.
const manifest: Record<string, ManifestChunk> = {
  "index.html": { file: "assets/index.js", isEntry: true, imports: ["_react.js", "_fonts.js"], css: ["assets/index.css"] },
  "_react.js": { file: "assets/react.js" },
  "_fonts.js": { file: "assets/fonts.js", css: ["assets/fonts.css"] },
  "_robot.js": { file: "assets/robot.js", imports: ["_react.js"] },
  "_chrome.js": { file: "assets/chrome.js", imports: ["_react.js", "_robot.js"] },
  "_wish.js": { file: "assets/wish.js", imports: ["_react.js", "_fonts.js"], css: ["assets/wish.css"] },
  "src/wish/WishLists.tsx": {
    file: "assets/WishLists.js",
    imports: ["_react.js", "_chrome.js", "_wish.js"],
    css: ["assets/WishLists.css"],
  },
  "src/Privacy.tsx": { file: "assets/Privacy.js", imports: ["_react.js"] },
};

test("a screen links its own chunk and what it imports, and nothing the base page already loads", () => {
  const links = routeHeadLinks(manifest, "index.html", "src/wish/WishLists.tsx");
  assert.deepEqual(links.stylesheets, ["/assets/wish.css", "/assets/WishLists.css"]);
  assert.deepEqual(links.preloads.toSorted(), [
    "/assets/WishLists.js",
    "/assets/chrome.js",
    "/assets/robot.js",
    "/assets/wish.js",
  ]);
});

test("a screen that imports only what the base page loads links only its own chunk", () => {
  assert.deepEqual(routeHeadLinks(manifest, "index.html", "src/Privacy.tsx"), {
    stylesheets: [],
    preloads: ["/assets/Privacy.js"],
  });
});

test("a screen the entry imports by itself adds no links", () => {
  assert.deepEqual(routeHeadLinks(manifest, "index.html", PAGES.welcome.module), { stylesheets: [], preloads: [] });
});

test("a missing entry or screen stops the build", () => {
  assert.throws(() => routeHeadLinks(manifest, "index.html", "src/Missing.tsx"), Error);
  assert.throws(() => routeHeadLinks(manifest, "main.html", "src/Privacy.tsx"), Error);
  assert.throws(
    () => routeHeadLinks({ ...manifest, "src/Privacy.tsx": { file: "assets/Privacy.js", imports: ["_gone.js"] } }, "index.html", "src/Privacy.tsx"),
    Error,
  );
});

const template = `<!doctype html>
<html lang="en">
  <head>
    <meta name="description" content="<!--description-->" />
    <meta property="og:title" content="<!--title-->" />
    <meta property="og:description" content="<!--description-->" />
    <title><!--title--></title>
    <script type="module" crossorigin src="/assets/index.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index.css">
  </head>
  <body>
    <div id="root" data-initial="<!--initial-->"><!--app--></div>
  </body>
</html>
`;

test("a page's document carries its words, its markup and its marker", () => {
  const app = "<main><p>Costs $5, $& and $$ and $1</p></main>";
  const html = renderDocument(template, "wish", app, { stylesheets: [], preloads: [] });
  assert.ok(html.includes(`<div id="root" data-initial="wish">${app}</div>`), html);
  assert.ok(html.includes("<title>Wish Lists · The Lobby</title>"), html);
  assert.ok(html.includes(`<meta property="og:title" content="Wish Lists · The Lobby" />`), html);
  assert.equal(html.split(`content="Private family wish lists for invited Members."`).length, 3, html);
  assert.doesNotMatch(html, /<!--(title|description|initial|app)-->/);
});

test("the Member document marks the root for hydration and cannot silently lose the marker", () => {
  const links = { stylesheets: [], preloads: [] };
  const html = renderDocument(template, "wish", "<main></main>", links, true);
  assert.match(html, /<div id="root" data-initial="wish" data-signed-in>/);
  assert.throws(() => renderDocument(template.replace("data-initial", "other"), "wish", "", links, true), /data-initial/);
});

test("a page's own stylesheets come after the base stylesheet, so they win its ties", () => {
  const html = renderDocument(template, "wish", "<main></main>", {
    stylesheets: ["/assets/wish.css"],
    preloads: ["/assets/WishLists.js"],
  });
  const base = html.indexOf(`<link rel="stylesheet" crossorigin href="/assets/index.css">`);
  const own = html.indexOf(`<link rel="stylesheet" crossorigin href="/assets/wish.css">`);
  const preload = html.indexOf(`<link rel="modulepreload" crossorigin href="/assets/WishLists.js">`);
  const headEnd = html.indexOf("</head>");
  assert.ok(base > 0 && own > base && own < headEnd, html);
  assert.ok(preload > 0 && preload < headEnd, html);
});
