import { defineConfig, type Rolldown } from "vite";
import react from "@vitejs/plugin-react";

// The screens that use a module, and the entry when it does. main.tsx imports
// each screen by itself.
function usersOf(id: string, build: Rolldown.ChunkingContext, seen = new Set<string>()): Rolldown.ModuleInfo[] {
  const module = build.getModuleInfo(id);
  if (!module || seen.has(id)) return [];
  seen.add(id);
  const users = module.importers.flatMap((each) => usersOf(each, build, seen));
  return module.isEntry || module.dynamicImporters.length > 0 ? [module, ...users] : users;
}

// The site answers five requests at once and refuses the rest, so a page has
// to ask for few files (ADR 0003). What one screen uses stays in that screen's
// file. What several use goes in one file for their Tool, or else in one for
// the site, with React.
function fileFor(id: string, build: Rolldown.ChunkingContext): string | null {
  // The entry names every screen's file, so it stays out of the file that they
  // share. A change to one screen would give that a new name.
  if (/\/(index\.html|src\/main\.tsx)$|\.css/.test(id)) return null;
  const users = usersOf(id, build);
  if (users.length === 1 && !users[0]!.isEntry) return null;
  // Every Tool uses this one, wherever it is kept.
  if (id.endsWith("/minecraft/focusNext.ts")) return "index";
  // Foundry and Lobby Admin use both of these folders, and two files would be
  // one too many. Files are made in the order of their names, each with all it
  // imports, so a name before "index" would take React out of that one.
  if (/\/web\/src\/(minecraft|recapGroup)\//.test(id)) return "manage";
  return /\/web\/src\/(\w+)\//.exec(id)?.[1] ?? "index";
}

// The built files go where the Go server embeds them (internal/web/dist).
// During `npm run dev`, the Go server on :8080 answers the API and sign-in.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "../internal/web/dist",
    emptyOutDir: true,
    manifest: true,
    // Each page's HTML links its own files already (web/scripts/prerender.mjs).
    modulePreload: { resolveDependencies: (_file, files, { hostType }) => (hostType === "html" ? files : []) },
  },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: { codeSplitting: { groups: [{ name: fileFor, debugName: "shared code" }] } },
        },
      },
    },
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8080",
      "/signin": "http://127.0.0.1:8080",
      "/signout": "http://127.0.0.1:8080",
      "/soccer/link": "http://127.0.0.1:8080",
      "/admin/profiles": "http://127.0.0.1:8080",
    },
  },
});
