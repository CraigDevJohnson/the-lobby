const pagePaths = new Set([
  "/",
  "/lobby",
  "/vip",
  "/privacy",
  "/soccer",
  "/minecraft",
  "/minecraft/admin",
  "/foundry",
  "/foundry/admin",
  "/lobby/admin",
  "/wish",
  "/wish/shared",
  "/signed-out",
  "/account",
  "/admin",
  "/signin",
]);

const refusal = new TextEncoder().encode('{"message":"Service Unavailable"}');

const FAVICON_DATA_URL =
  "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PHJlY3QgeD0iNiIgeT0iMTQiIHdpZHRoPSI1MiIgaGVpZ2h0PSI0MiIgcng9IjE2IiBmaWxsPSIjRkY4NDVDIiBzdHJva2U9IiMyMzM1NTIiIHN0cm9rZS13aWR0aD0iNCIvPjxyZWN0IHg9IjE1IiB5PSIyMyIgd2lkdGg9IjM0IiBoZWlnaHQ9IjIyIiByeD0iOSIgZmlsbD0iIzIzMzU1MiIvPjxwYXRoIGQ9Ik0yMiAzNnE0LTYgOCAwTTM0IDM2cTQtNiA4IDAiIGZpbGw9Im5vbmUiIHN0cm9rZT0iIzc0Q0VCRiIgc3Ryb2tlLXdpZHRoPSIzLjUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIvPjxwYXRoIGQ9Ik0zMiAxNFY2IiBzdHJva2U9IiMyMzM1NTIiIHN0cm9rZS13aWR0aD0iNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+PC9zdmc+Cg==";

async function gatewayRefused(response) {
  if (response.status !== 503 || response.headers.has("X-Lobby-Response")) return false;
  if (response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") return false;

  const reader = response.clone().body?.getReader();
  if (!reader) return false;
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return offset === refusal.length;
      for (const byte of value) {
        if (byte !== refusal[offset++]) return false;
      }
    }
  } finally {
    // Waiting for the clone to cancel can block on the original, which the caller still needs.
    reader.cancel().catch(() => {});
  }
}

function busyHtml(isSignIn) {
  const buttonLabel = isSignIn ? "Continue signing in" : "Try again";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#74cebf" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#18263d" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${FAVICON_DATA_URL}">
<title>The Lobby is busy</title>
<style>
:root {
  color-scheme: light dark;
  --seafoam: #74cebf;
  --seafoam-light: #e2f6f1;
  --navy: #233552;
  --custard: #ffd983;
  --coral: #ff845c;
  --limb: #b9e7de;
  --field: var(--seafoam);
  --surface: #dcf4ee;
  --ink: var(--navy);
  --outline: var(--navy);
  --art-outline: var(--navy);
  --desk-top: var(--seafoam);
  --desk-front: var(--seafoam-light);
  --shadow: rgb(35 53 82 / 22%);
  --display: ui-rounded, Rubik, system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --field: #18263d;
    --surface: var(--navy);
    --ink: var(--seafoam-light);
    --outline: var(--seafoam);
    --art-outline: #132033;
    --desk-top: #3a9887;
    --desk-front: #2e4466;
    --shadow: rgb(9 15 26 / 45%);
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: min(5vw, 2rem);
  display: grid;
  place-items: center;
  min-height: 100vh;
  min-height: 100svh;
  background: var(--field);
  color: var(--ink);
  font: 1.0625rem/1.45 system-ui, sans-serif;
  overflow-wrap: anywhere;
}
main {
  width: min(100%, 34rem);
  text-align: center;
  min-width: 0;
  border: 2px solid var(--outline);
  border-radius: 1rem;
  background: var(--surface);
  padding: clamp(16px, 5vw, 2.5rem);
}
svg { display: block; width: min(13rem, 54vw); margin: 0 auto min(1.25rem, 5vw); }
h1 {
  margin: 0;
  font: 760 min(clamp(1.95rem, 4vw, 2.75rem), 13vw)/1.06 var(--display);
  letter-spacing: -0.025em;
  text-wrap: balance;
}
p { margin: 0.65em auto 1.35em; max-width: 40ch; text-wrap: balance; }
button {
  --lift: 5px;
  max-width: 100%;
  min-height: 48px;
  margin-bottom: var(--lift);
  padding: 0.65em min(1.5em, 6vw);
  border: 2.5px solid var(--navy);
  border-radius: 0.875rem;
  background: var(--custard);
  color: var(--navy);
  box-shadow: 0 var(--lift) 0 -1px var(--coral), 0 11px 14px -6px var(--shadow);
  font: 700 min(1.1875rem, 9.5vw)/1.15 var(--display);
  cursor: pointer;
}
button:is(:hover, :focus-visible) { background: #ffe29c; }
button:focus-visible { outline: 3px solid var(--ink); outline-offset: 7px; }
button:active { --lift: 2px; transform: translateY(3px); }
@media (prefers-reduced-motion: no-preference) {
  button { transition: background-color 160ms, box-shadow 100ms, transform 100ms; }
}
@media (max-width: 30em) {
  button { width: 100%; }
}
@media (max-width: 17em), (max-height: 28em) {
  svg { display: none; }
  p { line-height: 1.3; margin: 0.45em 0 0.75em; }
}
@media (forced-colors: active) {
  button { border-color: ButtonText; box-shadow: none; }
  button:focus-visible { outline-color: Highlight; }
}
</style>
</head>
<body>
<main>
<svg viewBox="0 0 220 132" aria-hidden="true" focusable="false">
  <ellipse cx="110" cy="122" rx="92" ry="7" fill="var(--shadow)"/>
  <g stroke="var(--art-outline)" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round">
    <path d="M68 25V13"/>
    <circle cx="68" cy="9" r="5" fill="var(--coral)"/>
    <circle cx="36" cy="44" r="7.5" fill="var(--custard)"/>
    <circle cx="100" cy="44" r="7.5" fill="var(--custard)"/>
    <rect x="39" y="24" width="58" height="41" rx="16" fill="var(--coral)"/>
    <rect x="48" y="33" width="40" height="23" rx="9" fill="var(--navy)"/>
    <path d="M57 47q4-6 8 0M71 47q4-6 8 0" fill="none" stroke="var(--seafoam-light)" stroke-width="3"/>
    <rect x="61" y="65" width="14" height="8" rx="2" fill="var(--navy)"/>
    <rect x="45" y="72" width="46" height="22" rx="10" fill="var(--coral)"/>
    <circle cx="68" cy="83" r="6" fill="var(--custard)"/>
    <path d="M45 78c-10 1-16-4-19-13" fill="none" stroke-width="10"/>
    <path d="M45 78c-10 1-16-4-19-13" fill="none" stroke="var(--limb)" stroke-width="4.5" stroke-dasharray="4.5 3"/>
    <circle cx="25" cy="61" r="6" fill="var(--limb)"/>
    <path d="M91 79c7 2 11 5 13 9" fill="none" stroke-width="10"/>
    <path d="M91 79c7 2 11 5 13 9" fill="none" stroke="var(--limb)" stroke-width="4.5" stroke-dasharray="4.5 3"/>
    <rect x="24" y="88" width="172" height="11" rx="4" fill="var(--desk-top)"/>
    <rect x="30" y="99" width="160" height="21" rx="4" fill="var(--desk-front)"/>
    <rect x="108" y="68" width="56" height="20" rx="6" fill="var(--navy)"/>
    <circle cx="118" cy="78" r="3.2" fill="var(--custard)" stroke="none"/>
    <circle cx="127" cy="78" r="3.2" fill="var(--custard)" stroke="none"/>
    <circle cx="136" cy="78" r="3.2" fill="var(--custard)" stroke="none"/>
    <circle cx="145" cy="78" r="3.2" fill="var(--custard)" stroke="none"/>
    <circle cx="154" cy="78" r="3.2" fill="var(--custard)" stroke="none"/>
    <path d="M192 88a10 10 0 0 0-20 0z" fill="var(--custard)"/>
    <path d="M182 78v-3M178 75h8"/>
  </g>
</svg>
<h1>The Lobby is busy</h1>
<p>The site is handling as many requests as it can, so try again in a moment.</p>
<button id="retry" type="button">${buttonLabel}</button>
</main>
<script>document.getElementById("retry").onclick = () => location.reload();</script>
</body>
</html>`;
}

function busyResponse(isSignIn, original) {
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  for (const cookie of original.getSetCookie()) headers.append("Set-Cookie", cookie);
  const retryAfter = original.get("Retry-After")?.trim();
  if (retryAfter) headers.set("Retry-After", retryAfter);
  return new Response(busyHtml(isSignIn), { status: 503, headers });
}

export function createWorker(forward) {
  return {
    async fetch(request, _env, ctx) {
      if (request.method !== "GET") return forward(request);
      const path = new URL(request.url).pathname;
      if (!pagePaths.has(path)) return forward(request);

      ctx.passThroughOnException();
      const answer = await forward(request);
      try {
        if (!(await gatewayRefused(answer))) return answer;
        const replacement = busyResponse(path === "/signin", answer.headers);
        answer.body.cancel().catch(() => {});
        return replacement;
      } catch {
        // An uncaught exception here would send the request to the origin a second time.
        return answer;
      }
    },
  };
}

export default createWorker(request => fetch(request));
