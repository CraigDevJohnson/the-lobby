import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build, type Rolldown } from "vite";

const root = fileURLToPath(new URL("../..", import.meta.url));
const { output } = (await build({ root, logLevel: "error", build: { write: false } })) as Rolldown.RolldownOutput;
const files = output.filter((file) => file.type === "chunk");
const holding = (module: string) => files.find((file) => file.moduleIds.includes(`${root}src/minecraft/${module}`))!;

test("a player's page downloads no Admin code", () => {
  const screen = holding("Minecraft.tsx");
  const admin = holding("Admin.tsx");
  const players = [screen, ...screen.imports.map((name) => files.find((file) => file.fileName === name)!)];
  assert.ok(screen.dynamicImports.includes(admin.fileName));
  assert.ok(admin.imports.every((file) => screen.imports.includes(file)), "Admin uses the page's shared scripts");
  assert.ok(!players.includes(admin));
  for (const module of ["AdminGoals.tsx", "AdminToolsPanel.tsx", "goalForm.ts", "restores.ts"]) {
    assert.equal(holding(module), admin, module);
  }
});
