---
status: accepted
date: 2026-10-05
---

# A React app served by the site's own Go server

The site's screens are a React and TypeScript single-page app, built by Vite into static files that the site's Go server serves beside its API. The landing page's HTML is generated at build time, so it renders before any script loads and shared links get a real preview. Craig wanted React on show, not pages rendered by Go, and this shape gives React a live server behind it while keeping all server logic in the language he knows.

## Considered options

- Pages rendered by Go with htmx for the interactive parts. Cheapest and simplest (one language, no JavaScript build), but Craig did not want Go-rendered pages.
- A server-rendered React framework such as Next.js. Rejected: sign-in and Sign-in sessions would then be written in TypeScript, and a Node runtime would have to be hosted on Lambda through a community-maintained adapter with no official OpenTofu module.
- A static landing page with small plain-JavaScript widgets per Tool. Rejected: too little for the Minecraft screens to come.

## Consequences

- TypeScript is confined to the screens. Sign-in sessions, access checks and calls to Tool backends are Go.
- The app files are the same for everyone and are cached by Cloudflare; the reactivity runs in the browser. The browser is never trusted for access: it shows Member sections because the server told it the role, and the server checks the Sign-in session again on every Member action.
- The site answers five requests at once, and a request past them gets a 503 from API Gateway. So no page may wait for more than five files at once. What one screen uses is in that screen's file. What several screens use is in one file for their Tool, or else in one for the whole site, with React. There is one stylesheet, made of the ones `main.tsx` imports, in that order. A page asks for up to three scripts and the stylesheet, then for two fonts once the stylesheet is in. The page adds its manifest link after it has loaded, because Cloudflare never caches the manifest. Firefox asks for the two icons beside the fonts, so with the API's first answers it can have six requests at once. The page opens then too, but one font or one answer may be refused.
- `main.tsx` names every screen's file, so it would get a new name with each change to any screen, and so would each file that imports it. Each page's HTML holds it instead, which adds 0.6 KB compressed to every view. After an edit to a page that has a file of its own, a returning Member downloads that file and no other: 25 KB for Minecraft Admin, where every page cost 67 to 93 KB before. The welcome page has none. It is in the shared file, so an edit to it costs what an edit to shared code costs. An edit to the stylesheet costs 30 KB, which was 92 KB. An edit to code that the whole site shares costs 77 to 114 KB, which was 67 to 93 KB, because React is in that file. In a file of its own it would be a sixth.
- A script in each page's head (`web/index.html`) asks again for a file that was refused, for about eight seconds. A stylesheet that comes goes into the page in place of its link. Safari never asks again for a script it was refused, even after a reload. So for a script the page gets all its scripts and starts from copies of them, at `blob:` addresses that import each other. The page isn't loaded again, so a link pressed meanwhile still leads where it says. Text typed before React starts is lost, as on any page that is slow to start. A file from another address is left alone. When a file doesn't come, the page says that it didn't finish loading and offers a button, which waits until the site answers before it reloads the page. A refused font isn't asked for again, so that view keeps the fallback letters. The page's HTML has no such help: when that is refused, the browser shows API Gateway's answer. The site sends no Content-Security-Policy. One would have to allow the scripts in the HTML and `blob:` scripts.
- verify-lobby's `guards` hold the limit and the recovery. They count the files each page asks for, open every page on a first view behind a limit of five, and refuse its files. `web/src/build.test.ts` holds that an edit to a page with a file of its own renames only that file.
