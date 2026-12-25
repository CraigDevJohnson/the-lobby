import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build, type Rolldown } from "vite";
import { PAGES } from "./pages.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

// The scripts a build makes, by name, after an edit to one source file. Nothing is written.
async function scripts(edited?: string): Promise<Map<string, Rolldown.OutputChunk>> {
  const edit = {
    name: "edit",
    transform: (code: string, id: string) => (id === root + edited ? `${code}\nglobalThis.edited = "a word";` : undefined),
  };
  const { output } = (await build({ root, logLevel: "error", build: { write: false }, plugins: [edit] })) as Rolldown.RolldownOutput;
  return new Map(output.flatMap((file) => (file.type === "chunk" ? [[file.fileName, file]] : [])));
}

test("an edit to one page leaves every other page's scripts in the browser's cache", async () => {
  const before = await scripts();
  for (const module of new Set(Object.values(PAGES).flatMap((page) => page.module ?? []))) {
    const after = await scripts(module);
    // Each page holds the entry, which has no file of its own (scripts/prerender.mjs).
    const renamed = [...after.values()].filter((file) => !before.has(file.fileName) && !file.isEntry);
    assert.deepEqual(renamed.map((file) => file.facadeModuleId), [root + module]);
  }
});
