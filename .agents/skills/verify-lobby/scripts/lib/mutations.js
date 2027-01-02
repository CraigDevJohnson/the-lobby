"use strict";

// The guards `lobby-verify guards --mutate` breaks, one at a time, in a
// scratch copy of the scripts, or of the site's source for a file in web/: the
// file, the text as it stands there, what it becomes, and the check that must
// then fail. The check's name begins with the section that is run
// (lib/checks.js). The text must be in the file once.
// No mutation can send anything off this computer. That holds in two places.
// The stand-ins: the checks aim one only at this computer or at an address that
// leads nowhere, and refuse anything else before it starts (harmless in
// closed.js, which they take from the checkout and never from the copy that is
// broken). A stand-in dials 127.0.0.1 whatever its target names, no mutation
// breaks that and the check of a target together, and nothing is sent through
// one that took a wrong target.
// The site the checks start: whatever a broken stand-in answers it, it has no
// settings for email, and a request it makes of another computer ends at a
// server of the checks' own (site in checks.js, which no mutation breaks).

const LOCAL = "lib/local.js";
const ACCESS = "access-stand-in.js";
const TABLE = "table-stand-in.js";
const SOCCER = "soccer-stand-in.js";
const MINECRAFT = "minecraft-stand-in.js";
const FOUNDRY = "foundry-stand-in.js";
const CLOSED = "lib/closed.js";
const RUN = "lib/run.js";
const EVIDENCE = "lib/evidence.js";
const STYLES = "web/src/styles.css";
const PAGE = "web/src/minecraft";
const LOBBY = "web/src/lobby";
const GROUP = "web/src/recapGroup";
const GROUPS = "web/vite.config.ts";
const SHELL = "web/index.html";
const FIRST = "lib/first.js";
const WEBKIT = "lib/webkit.js";
const SWIFT = "lib/webkit.swift";
const WORKER = "edge/busy-page/worker.js";

// Behavior-based mutations applied at the Access stand-in's HTTP boundary for
// front-page routing, notices and stale-session checks without coupling to Go
// or React source text.
const FORWARD_PATH = "path: req.url, headers, agent: false";
const FORWARD_SECRET = '  if (secrets.originSecret) headers["x-origin-secret"] = secrets.originSecret;';
const FORWARD_SEND = "  res.writeHead(result.status, headers);";
const mutateResponse = (code) =>
  `  let status = result.status;
  const h = headers;
  ${code}
  res.writeHead(status, h);`;
const mutateHtml = (match, change) =>
  `  if (result.status === 200 && (${match})) {
    const body = (await result.text())${change};
    headers["content-length"] = String(Buffer.byteLength(body));
    res.writeHead(200, headers);
    res.end(body);
    return;
  }
${FORWARD_SEND}`;
// The same for an answer of any status, whose status stays.
const mutateBody = (match, change) =>
  `  if (${match}) {
    const body = (await result.text())${change};
    headers["content-length"] = String(Buffer.byteLength(body));
    res.writeHead(result.status, headers);
    res.end(body);
    return;
  }
${FORWARD_SEND}`;
const KEEP_ON_PRESS = 'req.url === "/api/foundry/server/keep-on"';

// A screen that asks for six more files as it starts, once the page has loaded.
const SIX_MORE = `if (typeof window !== "undefined") {
  if (document.readyState !== "complete") await new Promise((done) => addEventListener("load", done));
  await Promise.all([import("../App"), import("../NotFound"), import("../Privacy"), import("../SignedOut"), import("../Account"), import("../Devices")]);
}

`;

// A page that starts from copies of its files no more than once a minute.
const ONCE = 'if (starting || marked("started")) return;';
const ONCE_A_MINUTE = `${ONCE}
          if (Date.now() - sessionStorage.again < 60000) throw new Error("again");
          sessionStorage.again = Date.now();`;

const ALIKE = "store: both stores answer the same calls alike";

// What the four stand-ins that share lib/local.js must each notice.
const shared = ["table", "soccer", "minecraft", "foundry"].flatMap((name) => [
  [LOCAL, "!own.includes(req.headers.host)", "false", `${name}: refuses a request made to another name`],
  [LOCAL, "req.headers.origin !== undefined", "false", `${name}: refuses a request a page sent`],
  [LOCAL, 'server.listen(port, "127.0.0.1")', 'server.listen(port, "0.0.0.0")', `${name}: listens on 127.0.0.1 only`],
  [LOCAL, "const why = stranger(req, own)", 'if (req.url === "//") process.exit(1);\n      const why = stranger(req, own)', `${name}: an odd request does not end it`],
]);

const MUTATIONS = [
  // ---- the screens. Each is built and opened, which takes longest, so they go first.
  ["web/src/pageReads.ts", "const READS_AT_ONCE = 4;", "const READS_AT_ONCE = 5;", "reads: soccer ten Teams Member asks for at most four reads at once"],
  ["web/src/pageReads.ts", "attempt === 3", "attempt === 2", "reads: account Member recovers after two refusals"],
  ["web/src/foundry/party.ts", "pageReadImage(src, { signal: controller.signal })", '(void pageReadImage, fetch(src, { signal: controller.signal }).then(async (r) => ({ status: r.status, blob: r.ok ? await r.blob() : null })))', "reads: foundry Member recovers after two refusals"],
  ["web/src/foundry/api.ts", 'holds("foundry-admin")', 'holds("foundry")', "reads: foundry player recovers after two refusals"],
  ["web/src/foundry/recapRequests.ts", '&& read.admin && (reason === "visit" || !had)', '&& !read.admin && (reason === "visit" || !had)', "reads: foundry Member recovers after two refusals"],
  ["web/src/foundry/logic.ts", 'httpStatus === 403 ? { kind: "admin-lost" }', 'httpStatus === 418 ? { kind: "admin-lost" }', "controls: refusing Start keeps the player card and announces the loss once"],
  ["web/src/foundry/Foundry.tsx", '    setSaid("");', '    if (!text) return;\n    setSaid("");', "controls: the next automatic answer clears the loss from the live region"],
  ["web/src/foundry/Foundry.tsx", " && !lastRun) return null;", ") return null;", "controls: a stopped card tells an admin about the last run, and announces only the status"],
  ["web/src/ToolWorlds.css", ".fd-status:has(.fd-start) .fd-host-times", ".fd-status:has(.fd-stop) .fd-host-times", "controls: Start Foundry fits the first screen with the last run at 320 by 568"],
  ["web/src/foundry/Foundry.tsx", "key={visit.recapFor}", "key={visit.held?.email}", "controls: the same writer can save the original words after an inconclusive check"],
  ["web/src/foundry/recap.ts", "const writer = body.writer === true;", "const writer = body.admin === true;", "controls: the named writer keeps the editor without admin access"],
  ["web/src/foundry/Foundry.tsx", 'className="quiet-button fd-keep-button"', 'className="tactile fd-keep-button"', "keepon: Keep it on is offered beside the idle stop's line, never in custard"],
  ["web/src/foundry/Foundry.tsx", 'const held = request.kind === "asking" || refreshing;\n  if (!connected', "const held = refreshing;\n  if (!connected", "keepon: a keep-on reads Asking… and holds every other press on the card"],
  ["web/src/foundry/Foundry.tsx", 'const held = request.kind === "asking" || refreshing;\n\n  return (', "const held = refreshing;\n\n  return (", "keepon: a keep-on reads Asking… and holds every other press on the card"],
  ["web/src/foundry/Foundry.tsx", 'const kept = answer.kind === "status" ? keptOnMessage(shownWith(answer), Date.now()) : "";', 'const kept = answer.kind === "status" ? keptOnMessage(null, Date.now()) : "";', "keepon: a keep-on that worked is said once, with the line's new time, and focus stays"],
  ["web/src/foundry/Foundry.tsx", 'className="quiet-button fd-keep-button"', 'key={stopsBy.at}\n            className="quiet-button fd-keep-button"', "keepon: a keep-on that worked is said once, with the line's new time, and focus stays"],
  ["web/src/foundry/Foundry.tsx", "await recheck((after) => keepOnFailedMessage(after, Date.now()));", "await recheck((after) => keptOnMessage(after, Date.now()) || keepOnFailedMessage(after, Date.now()));", "keepon: a refused keep-on checks once and says it didn't work, with that check's time"],
  ["web/src/foundry/Foundry.tsx", "await recheck((after) => keepOnFailedMessage(after, Date.now()));", "void keepOnFailedMessage;\n      setRequest(IDLE);", "keepon: a refused keep-on checks once and says it didn't work, with that check's time"],
  ["web/src/foundry/logic.ts", 'if (r.kind === "refused") return IDLE;', 'if (r.kind === "refused") return r;', "keepon: the next answer clears the keep-on notice"],
  ["web/src/foundry/logic.ts", 'return time ? `That didn’t work. Foundry still stops by itself around ${time}.` : "";', "return `That didn’t work. Foundry still stops by itself around ${time}.`;", "keepon: a failed keep-on says nothing more once the line has gone"],
  ["web/src/foundry/Foundry.tsx", '{stopsBy && (\n        <div className="fd-keep">\n          {timeLine(stopsBy)}', '{(stopsBy || connected) && (\n        <div className="fd-keep">\n          {stopsBy && timeLine(stopsBy)}', "keepon: Keep it on shows only beside the idle stop's line"],
  ["web/src/foundry/Foundry.tsx", "noteFocus();\n      setPassed(Date.now());", "setPassed(Date.now());", "keepon: the line's time passing takes Keep it on away and puts focus on the state"],
  ["web/src/foundry/Foundry.tsx", "if (stopsAt === undefined || keeping) return;", "if (stopsAt === undefined) return;", "keepon: a keep-on on its way outlasts the line's time, and focus stays"],
  ["web/src/foundry/Foundry.tsx", 'noteFocus();\n    setOutcome("");\n    setRequest({ kind: "asking", of: "keep-on" });', 'setOutcome("");\n    setRequest({ kind: "asking", of: "keep-on" });', "keepon: a press that takes the stop question away puts its focus on the state"],
  ["web/src/ToolWorlds.css", ".fd-keep-button {\n  max-width: 100%;", ".fd-keep-button {\n  min-width: 30rem;", "fit: /foundry as a Member fits 320 by 640 with 16 px text"],
  ["web/src/foundry/Foundry.tsx", "setRequest(IDLE);\n    apply(answer, id, kept);", 'setRequest(IDLE);\n    if (answer.kind !== "admin-lost") apply(answer, id, kept);', "keepon: a keep-on refused for admin access leaves the card without admin controls and says so"],
  [STYLES, ".page {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr);\n", ".page {\n  display: grid;\n", "fit: /foundry as a Member fits 390 by 844 with 32 px text"],
  [STYLES, "  :is(.lobby-header, .page-header) :is(a, button) {\n    min-height: 44px;\n", "  :is(.lobby-header, .page-header) :is(a, button) {\n    min-height: 2.75rem;\n", "fit: the header on /foundry as a Member is at most 256 px tall at 320 by 640 with 32 px text"],
  [STYLES, "@container (min-width: 14rem) {", "@container (min-width: 1rem) {", "fit: /lobby/admin as a Member fits 390 by 844 with 32 px text"],
  [STYLES, "  min-height: 1.5rem;\n  margin-top: 0.375rem;\n", "  margin-top: 0.375rem;\n", "fit: /minecraft/admin as a Member fits 320 by 640 with 16 px text"],
  [STYLES, "  width: 100%;\n  min-width: 0;\n  min-height: 3rem;\n", "  min-height: 3rem;\n", "fit: /foundry as a Member fits 320 by 640 with 32 px text"],
  [`${PAGE}/AdminSection.tsx`, "hidden={panel !== null && panel.current !== id}", "hidden={false}", "waiting: Goals alone is visible after selection"],
  [`${PAGE}/AdminSection.tsx`, "aria-selected={compact ? undefined : current === id}", "aria-selected={false}", "waiting: Goals is marked selected"],
  [`${PAGE}/AdminSection.tsx`, "history.pushState(null", "false && history.pushState(null", "waiting: the address follows the tab"],
  [`${PAGE}/AdminSection.tsx`, "<Panel value=", "<Panel key={current} value=", "waiting: a player draft survives a tab change"],
  [`${PAGE}/FailedSections.tsx`, "<HoldPlace on={[offered, line]} />", "<HoldPlace on={[]} />", "waiting: what is in use stays put as two reads fail, 390 by 844"],
  [`${PAGE}/Admin.tsx`, "entering && !movedOn.current", "entering || answered", "waiting: what is in use stays put as the mods arrive after a scroll from the address's section, 390 by 844"],
  [`${PAGE}/Admin.tsx`, "<HoldPlace on={[state]} />", "<HoldPlace on={[]} />", "waiting: what is in use stays put as the mods arrive above the footer, 1280 by 900"],
  [`${PAGE}/Admin.tsx`, "<HoldPlace on={[long]} />", "<HoldPlace on={[]} />", "waiting: what is in use stays put as a mod's summary folds, 390 by 844"],
  [`${PAGE}/AdminGoals.tsx`, "<HoldPlace on={[settings, read]} />", "<HoldPlace on={[]} />", "waiting: what is in use stays put as a World's goal arrives, 390 by 844"],
  [`${PAGE}/AdminToolsPanel.tsx`, "<HoldPlace on={[players, operators]} />", "<HoldPlace on={[]} />", "waiting: what is in use stays put as the player list arrives above the footer, 390 by 844"],
  [`${PAGE}/AdminToolsPanel.tsx`, "<HoldPlace on={[restore]} />", "<HoldPlace on={[]} />", "waiting: what is in use stays put as a World's restore receipt arrives, 390 by 844"],
  [`${PAGE}/launcherAccess.ts`, 'holds("minecraft-admin")', "true", "waiting: a Member without the grant is never shown a section"],
  [`${PAGE}/launcherAccess.ts`, 'if (reason === "open")', 'if (reason !== "poll")', "waiting: no list from before a sign-out is drawn while /api/me is on its way"],
  [`${PAGE}/launcherAccess.ts`, "cancelPageReads();", "void cancelPageReads;", "waiting: losing access cancels the outstanding restore check"],
  [`${PAGE}/restores.ts`, "    left.set(world, started);\n", "", "waiting: an accepted restore after revocation stays silent and starts no read"],
  [`${PAGE}/adminTools.ts`, "backups.some((b) => b.made > copy.made)", "true", "waiting: only a kept copy with a newer backup has Release, and another says what it waits for"],
  ["web/src/ToolWorlds.css", ".mcx-kept {\n", ".mcx-kept {\n  min-width: 30rem;\n", "waiting: the kept copies and their question fit 320 by 640 with 32 px text"],
  [`${PAGE}/KeptCopies.tsx`, "focusNext(() => buttons.current.get(copy.name)", "focusNext(() => void buttons.current.get(copy.name)", "waiting: Escape releases no kept copy, and Release has focus again"],
  [`${PAGE}/KeptCopies.tsx`, 'setRelease({ step: "refused", copy, why: answer });', "setRelease(IDLE);", "waiting: a refused kept copy stays, and its row says why with focus"],
  [`${PAGE}/KeptCopies.tsx`, '(await read()) === "loaded"', 'typeof read === "function"', "waiting: a released kept copy leaves its list, and the result has focus"],
  [`${PAGE}/Minecraft.tsx`, "setAdminReader(next.email);", "if (!refresh) setAdminReader(next.email);", "waiting: a Member who signed in again after a return has the mods before an older read of them answers"],
  [`${PAGE}/AdminToolsPanel.tsx`, "    if (!title.current) return;\n    // The operators", "    // The operators", "waiting: a late player change cannot start a read after revocation"],
  [`${PAGE}/Minecraft.tsx`, "setView(next);", 'setView("worlds");', "waiting: the Admin tab loads all sections after confirmation"],
  [`${PAGE}/Minecraft.tsx`, "    void access.check();\n    return", '    void fetch("/api/minecraft/mods"); void access.check();\n    return', "waiting: a player following an admin bookmark makes no admin request"],
  [`${PAGE}/AdminSection.tsx`, 'sectionForHash(typeof window === "undefined" ? "" : window.location.hash)', 'sectionForHash("")', "waiting: Players alone is visible before mods arrive, 390 by 844"],
  [STYLES, ".la-writer select {\n  width: 100%;\n", ".la-writer select {\n", "fit: /lobby/admin as a Member fits 320 by 640 with 16 px text"],
  [STYLES, ".la-recap {\n  overflow-wrap: anywhere;\n}", "", "recap: the card and its questions fit 320 by 640 with 32 px text"],
  [STYLES, "  align-items: flex-start;\n  padding-block: 0.75rem;\n", "  align-items: flex-start;\n  min-height: 0;\n", "recap: the card's controls and every answer are at least 2.75rem tall"],
  [`${GROUP}/GroupSettings.tsx`, '<button ref={save} className="quiet-button"', '<button ref={save} className="tactile"', "recap: Add Member is the one custard control"],
  [`${LOBBY}/Admin.tsx`, "held={pending !== null}", "held={false}", "recap: the card waits while a grant is on its way"],
  [`${LOBBY}/Admin.tsx`, "          followRecap(choicesOf(answer.roster));", "          if (!before) followRecap(choicesOf(answer.roster));", "recap: the group is read again after a grant"],
  [`${LOBBY}/Admin.tsx`, '    if (!begin({ kind: "recap" })) return;\n', "", "recap: the list waits while the card saves"],
  [`${GROUP}/groupRequests.ts`, "      await read();\n      return answer.why;", "      show(before);\n      return answer.why;", "recap: a lost save is said only with what the site has"],
  [`${LOBBY}/recap.ts`, "If they’re the Foundry group’s writer", "They’re the Foundry group’s writer", "recap: Remove and the Foundry tick ask conditionally when the group can't be read"],
  [`${GROUP}/group.ts`, "group.roster.map((email)", "group.roster.filter((email) => email !== group.writer).map((email)", "recap: control, a Foundry Admin outside the group sees the roster and shared draft"],
  ["web/src/foundry/recap.ts", 'if (desk.save.kind !== "kept") return { ...next, save: { kind: "conflict" } };', "", "recap: the writer's save and the admin's unsaved words survive a conflict"],
  ["web/src/foundry/RecapSections.tsx", '{(writer.kind === "open" || writer.kind === "unread") && (', '{group.group !== null && (writer.kind === "open" || writer.kind === "unread") && (', "recap: a group failure leaves joining, Start and the draft alone"],
  ["web/src/foundry/recap.ts", "settings: !read.admin", "settings: false", "recap: a late group answer cannot restore the roster after admin access ends"],
  [STYLES, ".la-acts {\n  display: flex;\n  flex-wrap: wrap;\n", ".la-acts {\n  display: flex;\n", "rows: an open row fits 320 by 640 with 32 px text"],
  // The build as it is without the groups, then with React in a file of its own.
  [GROUPS, "if (users.length === 1 && !users[0]!.isEntry) return null;", "if (users.length > 0) return null;", "first: /minecraft/admin waits for at most five files at once"],
  [GROUPS, '?.[1] ?? "index";', '?.[1] ?? "react";', "first: /minecraft/admin waits for at most five files at once"],
  [SHELL, '<link rel="apple-touch-icon"', '<link rel="manifest" href="/manifest.webmanifest" />\n    <link rel="apple-touch-icon"', "first: /minecraft/admin waits for at most five files at once"],
  [SHELL, '<div id="root"', '<img src="/icon-192.png"><img src="/icon-512.png"><img src="/icon-maskable-512.png"><div id="root"', "first: /minecraft/admin waits for at most five files at once"],
  [`${PAGE}/Minecraft.tsx`, "export function Minecraft(", `${SIX_MORE}export function Minecraft(`, "first: /minecraft/admin waits for at most five files at once"],
  [SHELL, 'rel: "manifest"', 'rel: "help"', "first: every page links the manifest once it has loaded"],
  // What tells the page that a file was refused.
  [SHELL, 'addEventListener("vite:preloadError", () => start().catch(say));', "", "refused: /minecraft/admin opens after two refusals of Minecraft.js, loaded once"],
  [SHELL, 'target.id === "entry"', "false", "refused: a page that waits for another script opens after two refusals of index.js"],
  [SHELL, 'marked("running") || start().catch(say)', "{}", "refused: index.js with nothing in it ends in a message, and the page is loaded once"],
  [SHELL, 'target.rel === "stylesheet"', "false", "refused: /minecraft/admin opens after two refusals of index.css, loaded once"],
  [SHELL, 'document.addEventListener("load", look, true);', "", "refused: index.css with nothing in it ends in a message, and the page is loaded once"],
  // How it asks again, and for how long.
  [SHELL, "pause *= 2", "pause *= 100", "refused: /minecraft/admin opens after two refusals of index.js, loaded once"],
  [SHELL, "copies[file] ?? name", "name", "first: /minecraft/admin opens after two refusals of each script and stylesheet"],
  [SHELL, '{ redirect: "manual", signal }', '{ redirect: "manual" }', "refused: a stylesheet that isn't finished after a refusal ends in a message, and the page is loaded once"],
  [SHELL, 'signal.addEventListener("abort", stop);', "", "refused: a stylesheet refused for good ends in a message, and the page is loaded once"],
  [SHELL, 'marked("started") || say()', "{}", "refused: a script that the browser asks for again by itself, and isn't answered, ends in a message"],
  [SHELL, 'target.rel === "modulepreload" && own(target.href) && deadline()', "{}", "refused: a script that the browser asks for again by itself, and isn't answered, ends in a message"],
  // What it takes for a file.
  [SHELL, 'answer.headers.get("content-type").toLowerCase().includes(type) && ', "", "refused: a stylesheet that comes back as a page after a refusal ends in a message, and the page is loaded once"],
  [SHELL, "if (empty(sheet)) throw", "if (false) throw", "refused: index.css with nothing in it ends in a message, and the page is loaded once"],
  [SHELL, "link.after(sheet);", "link.replaceWith(sheet);", "refused: the empty stylesheet message stays when React starts"],
  ["web/src/main.tsx", "if (!screen.type) {", "if (false) {", "refused: a script that comes back without its screen after two refusals ends in a message, and the page is loaded once"],
  [FIRST, "now.drawn && ", "", "refused: a page with nothing drawn in it is not taken for open"],
  // What it says when a file doesn't come.
  [SHELL, "() => start().catch(say)", "() => start().catch(() => {})", "refused: Minecraft.js with nothing in it ends in a message, and the page is loaded once"],
  [SHELL, "() => start().catch(say)", "() => start().catch(() => location.reload())", "refused: Minecraft.js with nothing in it ends in a message, and the page is loaded once"],
  [SHELL, "style(target).catch(say)", "style(target).catch(() => {})", "refused: a stylesheet refused for good ends in a message, and the page is loaded once"],
  [SHELL, "() => location.reload(), () => {}", "() => {}, () => {}", "refused: the message's button opens the page once the script is back"],
  [SHELL, "await ask(location.href, (answer) => answer.status < 500, soon()).then", "await Promise.resolve().then", "refused: the message's button keeps the page while the site refuses it, then opens it"],
  [SHELL, 'marked("started") ? [] : document.querySelectorAll("main[aria-busy]")', "[]", "refused: under the message nothing says the page is still at work"],
  [SHELL, 'main.querySelectorAll("[role=status]")', 'main.querySelectorAll(".lobby-status")', "first: /foundry says that it didn't finish, and not that it is still at work"],
  [SHELL, 'marked("started") ? [] : ', "", "refused: a message on a page that has started takes nothing from it"],
  [SHELL, "|| line.remove()", "", "refused: the message leaves a page that starts after all, loaded once"],
  [SHELL, 'redirect: "manual", ', "", "refused: the message's button leads to the sign-in once the Access sign-in has ended"],
  // What it leaves alone: files that somebody added, and a page that has started.
  [SHELL, 'target.id === "entry"', 'target.type === "module"', "refused: files that somebody added bring no message, and the page is started and loaded once"],
  [SHELL, '"stylesheet" && own(target.href)', '"stylesheet"', "refused: files that somebody added bring no message, and the page is started and loaded once"],
  [SHELL, ".filter(own)", "", "refused: files that somebody added keep no page from opening after two refusals"],
  [SHELL, ONCE, "if (starting) return;", "refused: a file that can't be imported later on changes nothing on a page that has started"],
  // A page that starts again by a reload, then one that keeps count of its starts.
  [SHELL, 'await import(copy(document.getElementById("entry").textContent));', "location.reload();", "refused: a link pressed while the page asks again still leads there"],
  [SHELL, ONCE, `${ONCE} if (sessionStorage.again) return;`, "refused: a page that may not store anything opens after two refusals"],
  [SHELL, ONCE, ONCE_A_MINUTE, "refused: a second page in the tab opens after two refusals of its script"],
  // Only Safari's engine keeps a refused file: over a reload, and for an import.
  [SHELL, ONCE, ONCE_A_MINUTE, "webkit: a third page's message opens it at the first press"],
  [SHELL, "copies[file] ?? name", "`${location.origin}/assets/${file}`", "webkit: /minecraft/admin opens after two refusals of index.js, loaded once"],
  [SHELL, "|| line.remove()", "", "webkit: the message leaves a page that starts after all, loaded once"],
  [SHELL, 'redirect: "manual", ', "", "webkit: the message's button leads to the sign-in once the Access sign-in has ended"],
  [WEBKIT, "early, cookies });", "early });", "webkit: control, /admin says that it didn't finish while the Access sign-in is good"],
  [SWIFT, ',\n   {"trigger": {"url-filter": "^http://localhost:[0-9]+/"}, "action": {"type": "ignore-previous-rules"}}', "", "webkit: the message's button leads to the sign-in once the Access sign-in has ended"],
  [WEBKIT, "had || fs.rmSync", "fs.rmSync", "webkit: the helper leaves preferences it didn't make"],
  [WEBKIT, "parseInt(release, 10) < 23", "false", "helper: skips WebKit's checks on an older macOS, and says why"],

  ...shared,

  [WORKER, ' || response.headers.has("X-Lobby-Response")', "", "busy: passes a site-written 503 through untouched"],
  [
    WORKER,
    'const replacement = busyResponse(path === "/signin", answer.headers);',
    'const replacement = new Response(request.url + busyHtml(false), { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });',
    "busy: busy page HTML and logs hold no part of the request URL",
  ],
  [WORKER, '  "/wish",\n', "", "busy: every page address and /signin shows the busy page in Chromium"],
  [WORKER, "location.reload();</script>", "location.reload(); setTimeout(() => location.reload(), 250);</script>", "busy: does not reload automatically or loop while the site stays full"],

  // ---- the Access stand-in
  [ACCESS, 'url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !url.port', "false", "access: will not start for a target off this computer"],
  [ACCESS, '!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)', "false", "access: will not forward to a target that is not loopback"],
  [LOCAL, 'server.listen(port, "127.0.0.1")', 'server.listen(port, "0.0.0.0")', "access: listens on 127.0.0.1 only"],
  [ACCESS, 'http.request({ host: "127.0.0.1", ', "http.request({ host: to.hostname.replace(/[[\\]]/g, \"\"), ", "access: dials 127.0.0.1, whatever a target names"],
  [ACCESS, 'if (!here && req.headers.host !== ASKING.slice("http://".length)) {', "if (false) {", "access: refuses a request made to another name"],
  [ACCESS, "req.headers.origin !== undefined && req.headers.origin !== ASKING", "false", "access: refuses a sign-in sent from another page"],
  [ACCESS, "const url = target(req);", 'if (req.url === "//") process.exit(1);\n  const url = target(req);', "access: an odd request does not end it"],
  [ACCESS, "path: req.url, headers, agent: false", 'path: req.url.replace("//", "/"), headers, agent: false', "access: forwards // as it came"],
  [ACCESS, "allows: (email) => admins.includes(email)", "allows: () => true", "access: /admin refuses an address off its list"],
  [ACCESS, " || !invented(email)", "", "access: refuses an address that does not end in .test"],
  [ACCESS, "/^[^@\\s\\p{C}]+@[a-z0-9.-]+\\.test$/u", "/^[^@]+@[^@]+\\.test$/u", "access: refuses an address that only seems to end in .test"],
  [ACCESS, "if (!admins.every(invented))", "if (false)", "access: will not start with an /admin list that names a real domain"],
  [ACCESS, " || !claims.aud.includes(app.aud)", "", "access: the /admin token does not open /signin"],
  [ACCESS, " || !claims.aud.includes(app.aud)", "", "access: the sign-in token does not open /admin"],
  [ACCESS, '  "cf-access-jwt-assertion",\n', "", "access: drops a token the client sent, and sends its own origin secret"],
  [ACCESS, "ASKING = `http://localhost:${port}`;", "ASKING = ISSUER;", "access: asks who it is on another site than the site's own"],
  [ACCESS, 'if (!here && asked === "POST login")', 'if (asked === "POST login")', "access: takes no sign-in at the site's own address"],
  [ACCESS, "{ Location: `${ISSUER}/cdn-cgi/access/authorized?code=${code}`, ", "{ \"Set-Cookie\": `${COOKIE}=${mint(app, email)}; Path=/`, Location: `${ISSUER}/cdn-cgi/access/authorized?code=${code}`, ", "access: sets no cookie on the sign-in page's site"],
  [ACCESS, "  codes.delete(code);\n", "", "access: a code works once"],
  [ACCESS, "if (url.origin === ISSUER) return url.href;", "return url.href;", "access: a sign-in leads nowhere but the site"],
  [ACCESS, "if (url.origin === ISSUER) return url.href;", "if (url.origin === ISSUER) return url.pathname + url.search;", "access: a sign-in leads nowhere but the site"],
  [ACCESS, "meDelay = ms;", "meDelay = 0;", "access: only the identity answer waits until me-slow-off"],
  [ACCESS, "slots.taken >= slots.at", "false", "access: a limit refuses the rest, and the site never sees them"],
  [ACCESS, '{"message":"Service Unavailable"}', '{"code":"tool_unavailable"}', "access: a limit refuses at once, as API Gateway does"],
  [ACCESS, "wait - (Date.now() - began)", "0", "access: a limit holds each request it lets through"],
  [ACCESS, "      slots.taken -= 1;\n", "", "access: a limit's slot is free once its answer is sent"],
  [ACCESS, "!Number.isInteger(at) || at < 1 || ", "", "access: refuses a limit it cannot read"],
  [ACCESS, "(slots.ready ? slots.warm : slots.hold)", "slots.hold", "access: a slot that has answered before takes the shorter time"],
  [ACCESS, "if (slots?.jitter) await sleep", "if (false) await sleep", "access: a limit with jitter lets requests arrive apart"],
  [ACCESS, 'if (name === "limit-off") {\n    limit = null;', 'if (name === "limit-off") {', "access: limit-off forwards every request again"],
  [ACCESS, "    spoil.times -= 1;\n", "", "access: refuses a file as often as it is told, as API Gateway does"],
  [ACCESS, 'query.get("times") ?? Infinity', 'query.get("times") ?? 1', "access: refuses a file for good when no number is given"],
  [ACCESS, 'comment(res, "text/plain")', 'comment(res, "text/javascript")', "access: answers a file wrongly in the ways it is told, one after another"],
  [ACCESS, "...(spoiled.get(file) ?? []), ", "", "access: answers a file wrongly in the ways it is told, one after another"],
  [ACCESS, '.write("/* ")', '.end("/* ")', "access: leaves a file unfinished, or unanswered, when it is told"],
  [ACCESS, '"file-silent": () => {}', '"file-silent": refused', "access: leaves a file unfinished, or unanswered, when it is told"],
  [ACCESS, "    await sleep(spoil.ms);\n", "", "access: holds a file for the time it is told, and then the site answers"],
  [ACCESS, '!file.startsWith("/assets/") || ', "", "access: refuses a file it cannot read"],
  [ACCESS, "    spoiled.clear();\n", "", "access: file-forwarded forwards every file again"],

  // ---- the table stand-in
  [TABLE, "if (!Object.hasOwn(OPERATIONS, operation)) throw notImplemented(`the operation ${operation}`);", "if (!Object.hasOwn(OPERATIONS, operation)) return answer(res, 200, {});", "table: refuses the operation Query"],
  [TABLE, "if (!PARAMETERS[operation].includes(name))", "if (false)", "table: refuses the parameter Limit"],
  [TABLE, "throw notImplemented(`the function ${token.text}()`)", "{ reader.expect(\",\"); reader.value(); test = () => true; }", "table: refuses begins_with()"],
  [TABLE, 'if (operator.kind !== "symbol" || operator.text !== "=")', "if (false)", "table: refuses the comparison <>"],
  [TABLE, 'if (typeOf(held) !== "L") throw notImplemented("contains() on anything but a list or a set of strings");', 'if (typeOf(held) !== "L") return true;', "table: refuses contains() on a string"],
  [TABLE, 'if (typeOf(type) !== "S" || !TYPES.includes(type.S)) {', "if (false) {", "table: refuses attribute_type() of a type DynamoDB doesn't have"],
  [TABLE, 'if (failed !== "NONE" && failed !== "ALL_OLD") {', "if (false) {", "table: refuses ReturnValuesOnConditionCheckFailure ALL_NEW"],
  [TABLE, 'PutItem: [...WRITE, "Item"],', 'PutItem: [...WRITE, "Item", "ReturnValuesOnConditionCheckFailure"],', "table: refuses ReturnValuesOnConditionCheckFailure on a PutItem"],
  [TABLE, "BARE.has(token.text)) return", "true) return", "table: refuses an attribute name without a placeholder"],
  [TABLE, "if (names.length) throw", "if (false) throw", "table: refuses a placeholder nothing uses"],
  [TABLE, 'if (wanted !== "NONE" && wanted !== "ALL_NEW")', "if (false)", "table: refuses ReturnValues ALL_OLD"],
  [TABLE, 'throw new Refusal("com.amazon.coral.service#UnknownOperationException", "the table stand-in answers DynamoDB calls only");', "return answer(res, 200, {});", "table: refuses another AWS service's call"],
  [TABLE, "Object.keys(given || {}).length === 0) throw", "false) throw", "table: refuses an empty map of names"],
  [TABLE, "Object.keys(given || {}).length === 0) throw", "false) throw", "table: refuses an empty map of values"],
  [TABLE, "if (bytes(key[KEY].S) > MAX_KEY)", "if (false)", "table: refuses a key over 2048 bytes"],
  [TABLE, "if (sizeOf({ M: record }) > MAX_ITEM)", "if (false)", "table: refuses an item over 400 KB"],
  [TABLE, "for (const value of Object.values(item)) checkValue(value);", "for (const value of Object.values(item)) typeOf(value);", "table: refuses a number that is not one"],
  [TABLE, "for (const each of held) checkValue(each, depth + 1);", "", "table: refuses a number that is not one, inside a list"],
  [TABLE, ".length > 38) {", ".length > 99) {", "table: refuses a number of 39 digits"],
  [TABLE, "if (held.length === 0) throw", "if (false) throw", "table: refuses an empty set"],
  [TABLE, "if (new Set(held).size !== held.length) throw", "if (false) throw", "table: refuses a set that holds a value twice"],
  [TABLE, "      mayBeKept(record);\n", "", "table: refuses a Member whose address does not end in .test"],
  [TABLE, "/^[^@\\s\\p{C}]+@[a-z0-9.-]+\\.test$/u", "/^[^@]+@[^@]+$/u", "table: refuses a Member whose key ends in a newline"],
  [TABLE, "/^[^@\\s\\p{C}]+@[a-z0-9.-]+\\.test$/u", "/^[^@]+@[^@]+\\.test$/u", "table: refuses a Member whose key holds a line separator"],
  [TABLE, 'if (/^member#/i.test(id) || (record.kind && record.kind.S === "member"))', "if (/^member#/.test(id))", "table: refuses a Member under another kind of key"],
  [TABLE, "!record.email || record.email.S !== address", "false", "table: refuses a Member with no email"],
  [TABLE, 'if (id.includes("@") && !ADDRESS.test(id.slice(id.lastIndexOf("#") + 1)))', "if (false)", "table: refuses a calendar whose key holds a real address"],
  [TABLE, 'for (const name of ["email", "owner"])', "for (const name of [])", "table: refuses a session of a real address"],
  [TABLE, "for (const member of (record.members && record.members.SS) || [])", "for (const member of [])", "table: refuses a co-editor with a real address"],
  [TABLE, '["writer", "publisher"]', '["publisher"]', "table: refuses a recap whose writer has a real address"],
  [TABLE, '["writer", "publisher"]', '["writer"]', "table: refuses a recap whose publisher has a real address"],
  [TABLE, "const records = actions.map((action) => [action.id, action.after()]);\n    for (const [id, record] of records) keep(id, record);", "for (const action of actions) keep(action.id, action.after());", "table: a refused transaction changes nothing"],
  [TABLE, ".sort((a, b) => (order(a) < order(b) ? -1 : 1))", ".sort()", "table: a Scan answers in the order of the keys' SHA-1 digests"],
  [TABLE, "if (from >= 0 && from + limit < ids.length) answer.LastEvaluatedKey", "if (false) answer.LastEvaluatedKey", "table: a Scan answers a few items a page, and says there are more"],
  [TABLE, "const PAGE = 2;", "const PAGE = 100;", "table: a Scan answers a few items a page, and says there are more"],
  [TABLE, "if (strong || !before.has(id)) return items.get(id);", "return items.get(id);", "table: a read that is not strong misses the last write"],
  [TABLE, "const seen = read.map((id) => look(id, strong))", "const seen = read.map((id) => items.get(id))", "table: a Scan that is not strong misses the last write"],

  // ---- what the store's code needs the table to do
  [TABLE, '  if (!action.holds()) throw conditionFailed(failed === "ALL_OLD" ? action.was : undefined);\n', "", ALIKE],
  [TABLE, 'throw conditionFailed(failed === "ALL_OLD" ? action.was : undefined);', "throw conditionFailed();", "table: an update its condition refuses carries the item, when asked and there is one"],
  [TABLE, "return (item) => !inner(item);", "return inner;", "table: NOT turns a condition round"],
  [TABLE, "test = (item) => name in item && typeOf(item[name]) === type.S;", "test = (item) => name in item;", "table: attribute_type() tells the types apart"],
  [TABLE, 'if (!held || typeOf(held) === "NULL") return false;', "if (!held) return false;", "table: contains() finds nothing in a null"],
  [TABLE, "held.SS.includes(wanted.S)", "held.SS.some((each) => each.includes(wanted.S))", "table: contains() finds a whole string in a set of them"],
  [TABLE, 'action.holds() ? { Code: "None" }', 'true ? { Code: "None" }', ALIKE],
  [TABLE, "{ CancellationReasons: reasons },", "{},", ALIKE],
  [TABLE, "    if (reasons.some((reason) => reason.Code !== \"None\")) {", "    if (reasons.some((reason) => reason.Code !== \"None\")) {\n      for (const action of actions) if (action.holds()) keep(action.id, action.after());", ALIKE],
  [TABLE, "    for (const [id, record] of records) keep(id, record);", "    for (const [id, record] of records.slice(0, 1)) keep(id, record);", ALIKE],
  [TABLE, "test = (item) => name in item;", "test = () => true;", ALIKE],
  [TABLE, "test = (item) => !(name in item);", "test = () => true;", ALIKE],
  [TABLE, "test = (item) => contains(item[name], wanted);", "test = () => true;", ALIKE],
  [TABLE, "return (item) => name in item && equal(item[name], wanted);", "return (item) => name in item;", ALIKE],
  [TABLE, "left = (item) => a(item) || b(item);", "left = (item) => a(item);", ALIKE],
  [TABLE, "left = (item) => a(item) && b(item);", "left = (item) => a(item);", ALIKE],
  [TABLE, "return x.length === y.length && x.every((each, i) => equal(each, y[i]));", "return x.length === y.length;", ALIKE],
  [TABLE, "if (type !== typeOf(b)) return false;", "if (type !== typeOf(b)) return true;", "table: a value of another type is not equal"],
  [TABLE, 'if (change.word === "SET") next[change.name] = structuredClone(change.value);', 'if (change.word === "SET") next[change.name] ??= structuredClone(change.value);', ALIKE],
  [TABLE, "else delete next[change.name];", "else next[change.name] = next[change.name];", ALIKE],
  [TABLE, "{ N: String(sum) }", "{ N: held.N }", ALIKE],
  [TABLE, 'if (kind === "Delete") return undefined;', 'if (kind === "Delete") return was;', ALIKE],
  [TABLE, 'if (wanted === "ALL_NEW") return { Attributes: structuredClone(after) };', 'if (wanted === "ALL_NEW") return { Attributes: {} };', ALIKE],
  [TABLE, "if (from >= 0 && from + limit < ids.length) answer.LastEvaluatedKey", "if (false) answer.LastEvaluatedKey", ALIKE],
  [TABLE, "const found = seen.filter((item) => wanted(item));", "const found = seen;", ALIKE],
  [TABLE, "    const item = look(keyOf(input.Key), input.ConsistentRead === true);", "    const item = look(keyOf(input.Key), false);", ALIKE],

  // ---- the site's own checks
  [ACCESS, "aud: [app.aud],", "aud: APPS.map((each) => each.aud),", "site: refuses a token with the wrong audience"],
  [ACCESS, "aud: [app.aud],", "aud: APPS.map((each) => each.aud),", "site: /admin refuses the sign-in application's token"],
  [ACCESS, "aud: [app.aud],", "aud: APPS.map((each) => each.aud),", "site: /admin/profiles/kids-ipad.mobileconfig refuses the sign-in application's token"],
  [ACCESS, "aud: [app.aud],", "aud: APPS.map((each) => each.aud),", "site: /api/devices/profiles refuses the sign-in application's token"],
  [TABLE, 'if (kind === "Delete") return undefined;', 'if (kind === "Delete") return was;', "site: refuses a session it has ended"],
  [TABLE, 'if (kind === "Delete") return undefined;', 'if (kind === "Delete") return was;', "site: refuses a session the store does not know"],
  [TABLE, 'throw new Refusal("com.amazon.coral.service#UnknownOperationException", "the table stand-in answers DynamoDB calls only");', "return answer(res, 200, {});", "site: a call to another AWS service goes to the table stand-in, which refuses it"],

  [ACCESS, FORWARD_SECRET, '  if (req.url === "/wish") headers.cookie = "site_session=expired";\n' + FORWARD_SECRET, "shift: /wish stays below 0.1 for a Visitor"],

  // ---- the front of the site: /lobby, /vip, the three redirects and notices
  [ACCESS, FORWARD_PATH, 'path: req.url === "/" && !headers.cookie ? "/lobby" : req.url, headers, agent: false', "front: / redirects a Visitor to /lobby"],
  [ACCESS, FORWARD_SEND, mutateResponse('if (req.url === "/" && status === 303) status = 308;'), "front: / redirects a Visitor to /lobby"],
  [ACCESS, FORWARD_PATH, 'path: req.url === "/" && headers.cookie ? "/vip" : req.url, headers, agent: false', "front: / redirects a Member to /vip"],
  [ACCESS, FORWARD_SECRET, '  if (req.url === "/") delete headers.cookie;\n' + FORWARD_SECRET, "front: / redirects a Member to /vip"],
  [ACCESS, FORWARD_SECRET, '  if (req.url.split("?")[0] === "/lobby") delete headers.cookie;\n' + FORWARD_SECRET, "front: /lobby redirects a Member to /vip"],
  [ACCESS, FORWARD_SECRET, '  if (req.url.split("?")[0] === "/vip" && !headers.cookie) headers.cookie = "site_session=forged";\n' + FORWARD_SECRET, "front: /vip redirects a Visitor to /lobby"],
  [ACCESS, FORWARD_SECRET, '  if (headers.cookie === "site_session=") headers.cookie = "site_session=nonempty";\n' + FORWARD_SECRET, "front: an empty session cookie counts as a Visitor"],
  [ACCESS, FORWARD_SEND, mutateResponse('if (status === 303 && h.location) h.location = h.location.split("?")[0];'), "front: the three redirects carry the query string"],
  [ACCESS, FORWARD_SEND, mutateResponse('if (status === 303) delete h["cache-control"];'), "front: the three redirects are never cached"],
  [ACCESS, FORWARD_SEND, mutateResponse('if (status === 303 && req.url.includes("evil.test")) h.location = "//evil.test";'), "front: no redirect leads off the site"],
  [ACCESS, FORWARD_SEND, mutateResponse('if (status === 308 && h.location) h.location = h.location.split("?")[0];'), "front: slash and case variants of /lobby and /vip redirect 308 with query and no-store"],
  [ACCESS, FORWARD_SEND, mutateResponse('if (status === 308) delete h["cache-control"];'), "front: slash and case variants of /lobby and /vip redirect 308 with query and no-store"],
  [ACCESS, FORWARD_SEND, mutateResponse('if (status === 303 && req.url.startsWith("/signin") && h.location === "/vip") h.location = "/";'), "front: /signin returns to /vip by default and to /lobby for a non-member"],
  [ACCESS, FORWARD_PATH, 'path: req.url.startsWith("/lobby?signin=") ? "/lobby" : req.url, headers, agent: false', "front: /lobby serves each sign-in notice at first paint"],
  [ACCESS, FORWARD_SEND, mutateHtml('req.url.includes("plain@example.test")', '.replace("That address", "plain@example.test")'), "front: /lobby ignores an unmasked as= address on a not-invited notice"],
  [ACCESS, FORWARD_PATH, 'path: req.url === "/" && !headers.cookie ? "/lobby" : req.url, headers, agent: false', "front: a Visitor opening /, /lobby or /vip sees the Landing page at /lobby"],
  [ACCESS, FORWARD_PATH, 'path: req.url === "/" && headers.cookie ? "/vip" : req.url, headers, agent: false', "front: a Member opening / or /lobby sees The VIP Lobby at /vip"],
  [ACCESS, FORWARD_SEND, mutateHtml('req.url === "/manifest.webmanifest"', '.replace(/"start_url"\\s*:\\s*"\\/"/, \'"start_url":"/vip"\')'), "front: a Member opening / or /lobby sees The VIP Lobby at /vip"],
  [ACCESS, FORWARD_SEND, mutateHtml('req.url === "/vip"', '.replace("<head>", "<head><script>History.prototype.replaceState = (_, __, to) => location.assign(to);</script>")'), "front: an unknown session cookie on /vip ends on the Landing page at /lobby in one document"],
  [ACCESS, FORWARD_SEND, mutateHtml('req.url === "/vip"', '.replace("<head>", "<head><script>History.prototype.replaceState = () => {};</script>")'), "front: an unknown session cookie on /vip ends on the Landing page at /lobby in one document"],
  [ACCESS, FORWARD_SEND, mutateHtml('req.url.startsWith("/lobby?signin=")', '.replace("<head>", "<head><script>History.prototype.replaceState = () => {};</script>")'), "front: each sign-in notice at /lobby shows and cleans the address"],
  [ACCESS, FORWARD_SEND, mutateResponse('if (status === 303 && req.url.startsWith("/?signin=") && h.location) h.location = h.location.split("?")[0];'), "front: each sign-in notice at /lobby shows and cleans the address"],
  [ACCESS, FORWARD_SEND, mutateResponse('if (status === 303 && req.url.startsWith("/lobby?signin=") && h.location) h.location = h.location.split("?")[0];'), "front: each sign-in notice at /lobby survives the redirect for an ended session"],
  [ACCESS, FORWARD_SEND, mutateHtml('req.url.startsWith("/vip?signin=")', '.replace("<head>", "<head><script>History.prototype.replaceState = (_, __, to) => location.assign(to);</script>")'), "front: each sign-in notice at /lobby survives the redirect for an ended session"],
  [ACCESS, FORWARD_SEND, mutateHtml('req.url.startsWith("/vip?signin=")', '.replace("<head>", "<head><script>History.prototype.replaceState = () => {};</script>")'), "front: each sign-in notice at /lobby survives the redirect for an ended session"],

  // ---- the backends
  [SOCCER, "const all = teams.length ? whole(teams.flat(), true, MAX_MEMBER_TEAMS) : { ids: [] };", "const all = whole(teams.flat(), true, MAX_MEMBER_TEAMS);", "soccer: no Remembered teams are an empty calendar"],
  [SOCCER, "whole(teams.flat(), true, MAX_MEMBER_TEAMS)", "whole(teams.flat(), false, MAX_MEMBER_TEAMS)", "soccer: Team IDs the league no longer knows are an empty calendar"],
  [SOCCER, "if (all.none && !fetchedByApps) return", "if (all.schedule.failed.length) return", "soccer: a Team ID that is gone does not take the others with it"],
  [SOCCER, "whole(teams.flat(), true, MAX_MEMBER_TEAMS)", "whole(teams.map(([id]) => id), true, MAX_MEMBER_TEAMS)", "soccer: a followed Team keeps its earlier Session's games"],
  [SOCCER, "if (all.unavailable) return", "if (false) return", "soccer: a Team the league fails for is no calendar"],
  [SOCCER, "if (given.length > MAX_REMEMBERED) return", "if (false) return", "soccer: a feed of eleven Remembered teams is refused"],
  [SOCCER, "whole(teams.flat(), true, MAX_MEMBER_TEAMS)", "whole(teams.flat(), true)", "soccer: a feed takes ten Remembered teams with two Team IDs each"],
  [SOCCER, "if (!Object.hasOwn(fields, name) ||", "if (Object.hasOwn(fields, name) &&", "soccer: /calendar refuses a field the backend does not know"],
  [SOCCER, "if (!Object.hasOwn(fields, name) ||", "if (Object.hasOwn(fields, name) &&", "soccer: /links refuses a field the backend does not know"],
  [SOCCER, "if (!Object.hasOwn(fields, name) ||", "if (Object.hasOwn(fields, name) &&", "soccer: /feeds refuses a field the backend does not know"],
  [SOCCER, "if (bad.length) return { refused: invalidIDs(bad) };", "", "soccer: /links refuses a Team ID of five digits"],
  [SOCCER, "if (ids.length > most) return", "if (false) return", "soccer: /calendar refuses 21 Team IDs"],
  [SOCCER, "if (ids.length > most) return", "if (false) return", "soccer: /schedule refuses eleven Team IDs"],
  [SOCCER, "whole(sent.team_ids || [], false, MAX_MEMBER_TEAMS)", "whole(sent.team_ids || [], false)", "soccer: /calendar takes 20 Team IDs"],
  [SOCCER, "function combine(raw, most = MAX_TEAMS)", "function combine(raw, most = MAX_MEMBER_TEAMS)", "soccer: /links refuses 11 Team IDs"],
  [SOCCER, "if (all.none) return all.unavailable ? leagueDown() : notFound();", "", "soccer: /schedule of a Team nobody has is 404"],
  [SOCCER, "if (!made) return", "if (false) return", "soccer: a link nobody made is refused"],
  [SOCCER, 'if (turn[1] === "down") down.add(id);\n  else down.delete(id);', "down.delete(id);", "soccer: a Team turned down answers as the league's outage"],
  [SOCCER, "id === OUTAGE_TEAM_ID || down.has(id);", "id === OUTAGE_TEAM_ID || down.size > 0;", "soccer: a Team turned down leaves the others answering"],
  [SOCCER, "|| archiveAge > ARCHIVE_DAYS", "", "soccer: last known games go after seven days"],
  [SOCCER, "as_of: new Date().toISOString(), last_known", "as_of: checkedAt, last_known", "soccer: last known games are dated"],
  [SOCCER, "|| !failsFor(id) ||", "||", "soccer: a Team the league answers for is not last known"],
  [SOCCER, 'query.get("last_known") === "true" && lastKnown(id)', "lastKnown(id)", "soccer: last known games are only for who asks"],
  [SOCCER, "else down.delete(id);", "", "soccer: a Team turned up answers again"],
  [MINECRAFT, 'const HEALTH = "/cdn-cgi/stand-in/health";', 'const HEALTH = "/healthz";', "minecraft: the Launcher has no health check"],
  [MINECRAFT, 'if (sent.operation === "remove") for (const world of WORLDS)', "if (false) for (const world of WORLDS)", "minecraft: a player off the allowlist is no operator any more"],
  [MINECRAFT, 'if (sent.operation === "add" && !listed)', "if (!listed)", "minecraft: an operator may be taken away without the allowlist"],
  [MINECRAFT, 'if (operation !== "add" && operation !== "remove") return false;', "", "minecraft: an operation that is not add or remove is refused"],
  [MINECRAFT, 'if (!sent || !ARCHIVE_NAME.test(sent.archive || ""))', "if (!sent)", "minecraft: a restore takes only an archive's name"],
  [MINECRAFT, "if (sent.force) return", "if (false) return", "minecraft: a forced stop is for an operator"],
  [MINECRAFT, "if (!startable(world)) return refuse", "accept(world, sent.archive);\n    if (true) return refuse", "minecraft: a refused restore leaves no receipt"],
  [MINECRAFT, "{ eligible: startable(world) }", "{ eligible: true }", "minecraft: a world that runs may not be restored"],
  [MINECRAFT, 'query.get("check") !== "1"', "false", "minecraft: a check that is not 1 is refused"],
  [MINECRAFT, "query.size !== (check ? 2 : 1)", "false", "minecraft: a receipt's query names one world"],
  [MINECRAFT, 'if (down.has("restore")) return', "if (false) return", "minecraft: an unavailable receipt returns no eligibility"],
  [MINECRAFT, 'if (!archives(world).some((a) => a.name === sent.archive))', "if (false)", "minecraft: a missing archive cannot start a restore"],
  [MINECRAFT, 'if (outcome !== "restored") world.state = "failed";', "", "minecraft: a failed restore says so, and may be tried again"],
  [MINECRAFT, "accepted_at: new Date(at).toISOString()", "accepted_at: last?.accepted_at ?? new Date(at).toISOString()", "minecraft: a second restore of one backup has a later receipt"],
  [MINECRAFT, 'receipt.outcome !== "accepted"', "false", "minecraft: a later start leaves the receipt as it was"],
  [MINECRAFT, "[...ordinary(world), ...kept[world.id]]", "[...kept[world.id], ...ordinary(world)]", "minecraft: kept archives come after the ordinary ones, newest first"],
  [MINECRAFT, ' || !sent.archive.startsWith("keep/")', "", "minecraft: a release takes only a kept archive's name"],
  [MINECRAFT, 'if (!world) return refuse("unknown_world");\n  const at', 'if (!world) return refuse("archive_not_found", 404);\n  const at', "minecraft: a release in a world it does not have is refused"],
  [MINECRAFT, "if (at < 0) return", "if (false) return", "minecraft: a missing kept archive cannot be released"],
  [MINECRAFT, "if (!ordinary(world).some((each) => madeAt(each.name) > since)) return", "if (false) return", "minecraft: a release needs a newer ordinary archive"],
  [MINECRAFT, 'if (down.has("release")) return', "if (false) return", "minecraft: an unconfirmed release lets nothing go"],
  [MINECRAFT, 'if (restored && restored.outcome === "accepted") return', "if (false) return", "minecraft: a kept archive that is being restored cannot be released"],
  [MINECRAFT, "restored ? Date.parse(restored.accepted_at) : 0", "0", "minecraft: a restored kept archive needs an archive newer than its restore"],
  [MINECRAFT, "kept[world.id].splice(at, 1);", "", "minecraft: a released archive leaves the list"],
  [MINECRAFT, "setTimeout(send, hold.ms)", "send()", "minecraft: slow holds each of the backend's answers"],
  [MINECRAFT, "if (route && hold && ", "if (hold && ", "minecraft: slow does not hold the stand-in's own addresses"],
  [MINECRAFT, "Number.isInteger(ms) && ms > 0 && ", "", "minecraft: refuses a wait it cannot read"],
  [MINECRAFT, " && ms <= LONGEST", "", "minecraft: refuses a wait longer than a timer keeps"],
  [MINECRAFT, " && known)", ")", "minecraft: refuses to hold a path it has no route for"],
  [MINECRAFT, 'url.searchParams.get("path") ?? "/"', '"/"', "minecraft: slow with a path holds no other route"],
  [MINECRAFT, "pathname.startsWith(hold.from)", "pathname === hold.from", "minecraft: slow with a path holds the routes that begin with it"],
  [MINECRAFT, "if (slow[1]) hold = null;", "if (slow[1]) hold = hold;", "minecraft: slow-off answers at once again"],
  [MINECRAFT, "world !== null && !worldOf(world)", "false", "minecraft: refuses to hold a world it does not have"],
  [MINECRAFT, 'url.searchParams.get("world") === hold.world', "false", "minecraft: slow with a world holds that world"],
  [MINECRAFT, '(!hold.world || url.searchParams.get("world") === hold.world)', "true", "minecraft: slow with a world holds no other world"],
  [FOUNDRY, 'if (phase === "pending") return [409, { code: "starting" }];', "", "foundry: a stop straight after a start is refused"],
  [FOUNDRY, 'if (!observed(true).idle_stop_at) return [409, { code: "not_idle" }];', "", "foundry: a keep-on of a stopped host has nothing to put off"],
  [FOUNDRY, "if (!observed(true).idle_stop_at)", "if (!idleStopAt)", "foundry: a keep-on with somebody connected has nothing to put off"],
  [FOUNDRY, "60 * 60_000", "30 * 60_000", "foundry: a keep-on starts the idle stop's hour again from the request"],
  [FOUNDRY, "idleStopAt = utc(Date.now() + 60 * 60_000);\n  return [200, observed(true)];", "return [200, { ...observed(true), idle_stop_at: utc(Date.now() + 60 * 60_000) }];", "foundry: the next admin read gives the time the keep-on gave"],
  [FOUNDRY, 'admin && phase === "ready" && !users', 'phase === "ready" && !users', "foundry: the player status omits the idle stop after a keep-on"],
  [FOUNDRY, 'value !== "contract" && !Object.hasOwn(KEEP_ON_MODES, value)', "false", "foundry: an unknown keep-on mode is refused"],
  [FOUNDRY, "refuse: [409,", "refuse: [200,", "foundry: a keep-on is refused when told to be"],
  [FOUNDRY, "fail: [503,", "fail: [500,", "foundry: a keep-on fails when told to"],
  [FOUNDRY, "missing: [404,", "missing: [405,", "foundry: a controller without the keep-on route answers not_found"],
  [FOUNDRY, "silent: [0],", 'silent: [503, { code: "keep_on_failed" }],', "foundry: a silent keep-on gets no answer"],
  [FOUNDRY, '    lastRunLeaks = false;\n    keepOnMode = "contract";', "    lastRunLeaks = false;", "foundry: a start sets keep-on back to the contract"],
  [ACCESS, FORWARD_SEND, mutateResponse('if (req.url === "/api/foundry/server/keep-on" && status === 403) status = 200;'), "keepon: a player's keep-on is refused before the backend"],
  [ACCESS, FORWARD_SEND, mutateResponse('if (req.url === "/api/foundry/server/keep-on" && status === 401) status = 403;'), "keepon: a Visitor's keep-on is refused before the backend"],
  [ACCESS, FORWARD_SECRET, '  if (req.url === "/api/foundry/server/keep-on") delete headers["sec-fetch-site"];\n' + FORWARD_SECRET, "keepon: a cross-site keep-on is refused before the backend"],
  [ACCESS, FORWARD_SEND, mutateBody(`${KEEP_ON_PRESS} && result.status === 200`, `.replace("{", '{"last_run":{"stopped_by":"idle"},')`), "keepon: a keep-on names the admin to the backend, and answers with the new idle stop and no last run"],
  [ACCESS, FORWARD_SEND, mutateBody(`${KEEP_ON_PRESS} && result.status === 200`, `.replace('"idle_stop_at"', '"idle_stop"')`), "keepon: a keep-on names the admin to the backend, and answers with the new idle stop and no last run"],
  [ACCESS, FORWARD_SEND, mutateBody('req.url === "/api/foundry/server/start"', `.replace("{", '{"idle_stop_at":"2030-01-01T00:00:00Z",')`), "keepon: a start's answer has no idle stop"],
  [ACCESS, FORWARD_SEND, mutateBody('req.url === "/api/foundry/server/stop"', `.replace("{", '{"idle_stop_at":"2030-01-01T00:00:00Z",')`), "keepon: a stop's answer has no idle stop"],
  [FOUNDRY, 'host: "pending", ...off', 'host: "running", ...off', "foundry: a start answers pending, and no start time yet"],
  [FOUNDRY, "nobody_playing === true", "nobody_playing !== undefined", "foundry: a stop without the Member's word is refused"],
  [FOUNDRY, "if (member && (phase", "if ((phase", "foundry: a check that names no Member moves nothing"],
  [FOUNDRY, "/^[0-9]+$/.test(value) && ", "", "foundry: an invalid count is refused"],
  [FOUNDRY, " && Number.isSafeInteger(Number(value))", "", "foundry: an unsafe count is refused"],
  [FOUNDRY, 'phase === "ready" && users', "users", "foundry: admin omits the count while starting"],
  [FOUNDRY, "readStatus(request, true)", "readStatus(request, false)", "foundry: admin reports two connected"],
  [FOUNDRY, 'admin && phase === "ready" && users', 'phase === "ready" && users', "foundry: the player status omits the count after an admin read"],
  [FOUNDRY, "users !== null", "users", "foundry: admin reports an explicit zero"],
  [FOUNDRY, " && users !== null", "", "foundry: admin omits a missing count"],
  [FOUNDRY, "!users && noWorld", "noWorld", "foundry: a positive count overrides setup"],
  [FOUNDRY, "no_world: true", "no_world: false", "foundry: players see setup without a count or idle time"],
  [FOUNDRY, "TIME.test(value) && ", "", "foundry: a start time not in whole UTC seconds is refused"],
  [FOUNDRY, 'admin && phase === "ready" && !users', 'phase === "ready" && !users', "foundry: the player status omits the idle stop"],
  [FOUNDRY, " && !users", "", "foundry: admin omits the idle stop while someone is connected"],
  [FOUNDRY, 'phase === "ready" && !users', "!users", "foundry: the host stops, with nothing checked and no idle stop"],
  [FOUNDRY, 'lastRun && phase === "stopped"', "lastRun", "foundry: admin omits the last run while the host is on"],
  [FOUNDRY, "(admin || lastRunLeaks)", "true", "foundry: the player status omits the last run"],
  [FOUNDRY, "(admin || lastRunLeaks)", "admin", "foundry: the player status gives the last run when told to"],
  [FOUNDRY, " && new Date(value).toISOString().startsWith(value.slice(0, 19))", "", "foundry: a last run on an impossible date is refused"],
  [FOUNDRY, " && stopped >= started", "", "foundry: a last run that stops before it starts is refused"],
  [FOUNDRY, " || !byFits", "", "foundry: a last run stopped by anything else is refused"],
  [FOUNDRY, 'partyMode === "none" ? [] : [PARTY_WORLD]', "[PARTY_WORLD]", "foundry: no export answers an empty worlds list"],
  [FOUNDRY, "if (!manifest || targetWorld !== PARTY_WORLD)", "if (!manifest)", "foundry: an unknown world has no party"],
  [FOUNDRY, "exportID !== manifest.export", "false", "foundry: an older export ID returns no_portrait"],
  [FOUNDRY, "each.portrait === true", "true", "foundry: a member without a portrait returns no_portrait"],
  [FOUNDRY, 'if (partyMode === "fail") return [503, { code: "unavailable" }];\n  return [200, { worlds:', 'return [200, { worlds:', "foundry: fail answers unavailable on /parties"],
  [FOUNDRY, 'if (partyMode === "broken-portrait" && id === "m1") return [404, { code: "no_portrait" }];', "", "foundry: broken-portrait fails m1 while serving m2"],

  // ---- the helper
  [CLOSED, "if (!LOCAL.test(text)) return null;", "", "helper: refuses a backend off this computer"],
  // What the check was before: the address as Node reads it, not as it is written.
  [CLOSED, "if (!LOCAL.test(text)) return null;", 'try {\n    if (!/^http:$/.test(new URL(text).protocol) || !/^(127\\.0\\.0\\.1|localhost|\\[::1\\])$/.test(new URL(text).hostname)) return null;\n  } catch {\n    return null;\n  }', "helper: refuses an address that can be read in two ways"],
  [CLOSED, "(192\\.0\\.2|198\\.51\\.100|203\\.0\\.113)\\.\\d{1,3}$/", "(192\\.0\\.2|198\\.51\\.100|203\\.0\\.113)\\.\\d{1,3}/", "helper: no check may aim a stand-in at a name that only begins with a reserved address"],
  [CLOSED, "Boolean(localAddress(text)) || nowhere(text)", "true", "helper: no check may aim a stand-in at a real host"],
  [LOCAL, 'if (error.code !== "EADDRNOTAVAIL" || tries-- <= 0) reject(error);', "if (tries-- <= 0) reject(error);", "helper: does not wait for another error"],
  [LOCAL, 'if (error.code !== "EADDRNOTAVAIL" || tries-- <= 0) reject(error);', "if (true) reject(error);", "helper: waits when this computer has no port to give"],
  [LOCAL, "tries-- <= 0", "tries-- <= -9", "helper: gives up when it never has one"],
  ["lib/processes.js", 'answer(error.code !== "ECONNREFUSED")', "answer(false)", "helper: a port that could not be asked is not closed"],
  [CLOSED, "/^[a-z0-9.-]+\\.test$/i.test(domain)", "true", "helper: refuses an address that does not end in .test"],
  [CLOSED, "const out = [word.replace(/\\\\u0040/gi, \"@\")];", "const out = [word];", "helper: refuses an address that does not end in .test"],
  [CLOSED, "for (let i = 0; i < 2; i++) {", "for (let i = 0; i < 0; i++) {", "helper: refuses an address that does not end in .test"],
  [CLOSED, "/^AWS_ENDPOINT_URL/.test(name)", "false", "helper: finds each way out it is given"],
  [CLOSED, '["SMTP_PARAMETERS", "INVITE_FROM", "GOOGLE_PARAMETERS", "WISH_PARAMETERS"].includes(name)', "false", "helper: finds each way out it is given"],
  [CLOSED, "const here = localAddress(value) === value;", "const here = /^http:/.test(value) && new URL(value).hostname === \"127.0.0.1\";", "helper: finds an address that is not written the one way"],
  [CLOSED, 'env.NODE_USE_ENV_PROXY && env.NODE_USE_ENV_PROXY !== "0"', "false", "helper: will not run where its requests would go to a proxy"],
  [RUN, "run.site.binary !== path.join(scratchOf(id), \"site\")", "false", "helper: refuses a record that names another program"],
  [RUN, "run.scratch !== scratchOf(id) ||", "", "helper: refuses a record that names another folder"],
  [RUN, "if (run.run !== id)", "if (false)", "helper: refuses a record of another run"],
  [RUN, "if (!/^\\d{8}-\\d{6}-[0-9a-f]{4}$/.test(id))", "if (false)", "helper: refuses a run id that is a path"],
  ["lib/browser.js", "return asked === path || (asked.startsWith(path) && (path.endsWith(\"/\") || asked[path.length] === \"/\"));", "return true;", "helper: sends no cookie anywhere else"],
  [EVIDENCE, "const ok = there && enough;", "const ok = enough;", "helper: a file that is not there passes no check of its lines"],
  [EVIDENCE, ": found.length === count;", ": found.length >= count;", "helper: a count that is not so does not pass"],
  [EVIDENCE, " && last.every((each) => end.includes(each))", "", "helper: a last line that is another does not pass"],
  [EVIDENCE, "ok: !there, did", "ok: true, did", "helper: a file that is there is not missing"],
  [EVIDENCE, 'if (path.relative(folder, file).startsWith(".."))', "if (false)", "helper: reads no file outside the evidence"],
];

module.exports = { MUTATIONS };
