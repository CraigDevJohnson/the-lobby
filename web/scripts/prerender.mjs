import { readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const dist = here("../../internal/web/dist/");
const ssr = here("../dist-ssr/entry-server.js");

const { PAGES, PRERENDERED_NOTICES, render, renderDocument, routeHeadLinks } = await import(ssr);
const built = await readFile(dist + "index.html", "utf8");
const manifest = JSON.parse(await readFile(dist + ".vite/manifest.json", "utf8"));

// The entry names every screen's file, so a change to any screen would give it
// a new name too. It is short, so each page holds it instead of a link to it.
const entry = manifest["index.html"].file;
const entryTag = `<script type="module" crossorigin src="/${entry}"></script>`;
const code = (await readFile(dist + entry, "utf8")).trim().replace(/(["'`])\.\//g, "$1/assets/");
if (!built.includes(entryTag) || /<\/script|<!--/i.test(code)) throw new Error("the entry can't be written into the page");
const template = built.replace(entryTag, () => `<script type="module" id="entry">${code}</script>`);
await rm(dist + entry);

for (const [page, spec] of Object.entries(PAGES)) {
  const links = routeHeadLinks(manifest, "index.html", spec.module);
  let source = template;
  if (page === "minecraft" || page === "minecraft-admin") {
    const admin = manifest["src/minecraft/Admin.tsx"].file;
    source = source.replace('id="entry"', `id="entry" data-admin-file="/${admin}"`);
  }
  const html = (signedIn) => renderDocument(source, page, render(page, { signedIn }), links, signedIn);
  await writeFile(dist + spec.file, html(false));
  if (spec.memberFile) await writeFile(dist + spec.memberFile, html(true));
}

// The welcome holding each sign-in outcome's notice, which the server answers
// /lobby?signin=<outcome> with (internal/web/ui.go).
const welcomeLinks = routeHeadLinks(manifest, "index.html", PAGES.welcome.module);
for (const [outcome, notice] of Object.entries(PRERENDERED_NOTICES)) {
  const html = renderDocument(template, "welcome", render("welcome", { notice }), welcomeLinks);
  await writeFile(dist + `welcome-${outcome}.html`, html);
}

// Keeps the embed directory present in git for builds without the UI. The
// manifest has served its purpose, and the Go server embeds every file left in
// dist, dotfiles included.
await writeFile(dist + ".gitkeep", "");
await rm(dist + ".vite", { recursive: true, force: true });
await rm(here("../dist-ssr"), { recursive: true, force: true });
