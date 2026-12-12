import { readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const dist = here("../../internal/web/dist/");
const ssr = here("../dist-ssr/entry-server.js");

const { PAGES, PRERENDERED_NOTICES, render, renderDocument, routeHeadLinks } = await import(ssr);
const template = await readFile(dist + "index.html", "utf8");
const manifest = JSON.parse(await readFile(dist + ".vite/manifest.json", "utf8"));

for (const [page, spec] of Object.entries(PAGES)) {
  const links = routeHeadLinks(manifest, "index.html", spec.module);
  await writeFile(dist + spec.file, renderDocument(template, page, render(page), links));
}

// The welcome holding each sign-in outcome's notice, which the server answers
// /?signin=<outcome> with (internal/web/ui.go).
const welcomeLinks = routeHeadLinks(manifest, "index.html", PAGES.welcome.module);
for (const [outcome, notice] of Object.entries(PRERENDERED_NOTICES)) {
  const html = renderDocument(template, "welcome", render("welcome", notice), welcomeLinks);
  await writeFile(dist + `welcome-${outcome}.html`, html);
}

// Keeps the embed directory present in git for builds without the UI. The
// manifest has served its purpose, and the Go server embeds every file left in
// dist, dotfiles included.
await writeFile(dist + ".gitkeep", "");
await rm(dist + ".vite", { recursive: true, force: true });
await rm(here("../dist-ssr"), { recursive: true, force: true });
