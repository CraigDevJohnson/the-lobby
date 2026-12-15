import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { runnerImport } from "vite";
import { PRERENDERED_NOTICES } from "./signin.ts";

test("the welcome renders one guidance line for each of the prerendered and Home Screen views", async () => {
  const { module } = await runnerImport(import.meta.dirname + "/Welcome.tsx");
  const ordinary = "Access is by invitation. Sign\u00a0in with a code we email you.";
  const hint =
    "This Home Screen app keeps its own sign-in. Sign in here once, and type the code from the email instead of tapping its link.";
  for (const notice of [undefined, ...Object.values(PRERENDERED_NOTICES)]) {
    const page = renderToStaticMarkup(createElement(module.WelcomePage, { notice }));
    const app = renderToStaticMarkup(createElement(module.Welcome, { notice, standalone: true }));
    assert.equal(page.split(ordinary).length, 2);
    assert.ok(!page.includes(hint));
    assert.equal(app.split(hint).length, 2);
    assert.ok(!app.includes(ordinary));
  }
});

test("the welcome mentions Google only when Access has a Google identity provider", async () => {
  const bootstrap = new URL("../../infra/bootstrap/", import.meta.url);
  const provider = /^resource\s+"cloudflare_zero_trust_access_identity_provider"\s+"[^"]+"\s*\{.*?^\}/gms;
  const providers = readdirSync(bootstrap)
    .filter((file) => file.endsWith(".tf"))
    .flatMap((file) => {
      const tf = readFileSync(new URL(file, bootstrap), "utf8");
      return tf.replace(/^\s*\/\*.*?\*\//gms, "").match(provider) ?? [];
    });
  const types = providers.map((block) => block.match(/^  type\s*=\s*"([^"]+)"/m)?.[1]);
  assert.ok(types.some(Boolean), "Expected to find the Access provider types in infra/bootstrap");
  if (types.includes("google")) return;

  const { module } = await runnerImport(import.meta.dirname + "/Welcome.tsx");
  const notices = [
    undefined,
    ...Object.values(PRERENDERED_NOTICES),
    { kind: "not-invited" },
    { kind: "signed-out" },
    { kind: "signed-out-held" },
    { kind: "signed-out-ready" },
  ];
  for (const notice of notices) {
    const html = renderToStaticMarkup(createElement(module.Welcome, { notice }));
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    assert.doesNotMatch(text, /\bGoogle\b/i, `Unexpected Google sign-in on ${notice?.kind ?? "the Landing page"}`);
  }
});
