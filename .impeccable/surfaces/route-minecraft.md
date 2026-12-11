---
version: 1
slug: "route-minecraft"
primary_target: "route:/minecraft"
related_targets: ["web/src/minecraft/Launcher.tsx","web/src/minecraft/Join.tsx","route:/minecraft/admin","web/src/minecraft/Admin.tsx","web/src/minecraft/AdminToolsPanel.tsx","web/src/minecraft/BoardMotion.tsx","web/src/minecraft/WorldPlot.tsx","web/src/minecraft/logic.ts","web/src/minecraft/plot.ts"]
---

# Minecraft Launcher design brief

Status: selected design direction, 2026-10-10. Craig chose **Status beside setup** after confirming **status, start, and join**, with **Java and Bedrock plus console help**. The selection confirms the layout; the proposed state behavior and unresolved operational details below remain design guidance. This is design work, not an implementation plan or permission to build, start a real server, publish, or deploy.

Target: `/minecraft`. Mode: Operate. Visual authority: [DESIGN.md](../../DESIGN.md). Product authority: [PRODUCT.md](../../PRODUCT.md), [baseline](../../docs/baseline.md), [vocabulary](../../CONTEXT.md), and the confirmed answers above.

## Job and outcome

An invited Member with Minecraft Launcher access wants to get into a game. They may be using the page on a phone while Minecraft runs on a computer or console. The page answers three questions in order: **Can I join? Do I need to start the server? How do I connect on my device?**

Success is verified server readiness followed by understandable connection instructions. A successful start request is not evidence that Minecraft is ready. Copying an address is not evidence that the player joined. The browser does not promise to launch Minecraft or join automatically.

The proposed first view represents one configured server, named **Family server** for the mockups. The server count, actual name, World structure, address, ports and compatible versions are not established by the source documents. The examples do not decide these facts. If the backend exposes several independently joinable servers, settle selection and per-server access before implementation; do not silently add a World switcher. A World is saved game content; a Server is the running Minecraft software.

## What carries over from the examples

Craig supplied `mc-pg1.png`, `mc-pg2.png` and `mc-pg3.png` from the primary checkout. Their [preserved references](../../docs/design/references/minecraft/) carry these ideas:

- **mc-pg1:** recognizable server identity, immediate readiness and a clear main action. Its four-server carousel, player list, technical metrics and administrative controls are examples, not confirmed launcher requirements.
- **mc-pg2:** an understandable route from readiness to play. It depicts Foundry; its game-session button, seat count and backup claims do not establish Minecraft behavior.
- **mc-pg3:** a useful boundary for the separate Admin Tool: logs, backups and detailed operations stay there.

The Lobby retains its compact Local Co-op shell: seafoam, navy lettering and outlines, mint reading surfaces, Rubik headings, Nunito Sans body, and the custard control with a coral base. The supplied examples contribute hierarchy and task emphasis. Their dark portfolio navigation, cinematic hero art and glass surfaces do not replace DESIGN.md. No system-wide design change is proposed.

## Selected layout and mockup

**Status beside setup** is the selected layout: [static sketch](../mocks/decision/minecraft-split-guide.html), [desktop preview](../mocks/decision/minecraft-split-guide-desktop.png), and [phone preview](../mocks/decision/minecraft-split-guide-mobile.png).

On desktop, a compact left column holds the server's name, current state, and Start server action. The larger right area holds the explicit device choice, connection details, and joining steps. Readiness remains visible while the Member prepares to connect. On a phone, the same content becomes a single sequence: readiness and Start first, then device choice and joining help. Preserve this arrangement and the established Local Co-op identity when building.

The selected sketch shows a stopped-server example, Java selected, with an explicitly fictional address. It is a static review artifact; its controls do not make network requests. Build the working page from the selected HTML layout, including the responsive behavior and states described below.

The other options remain as unselected exploration:

| Option | Composition | Tradeoff |
| --- | --- | --- |
| [Ready to play](../mocks/decision/minecraft-readiness-stage.html) | A broad server-readiness area above device-specific joining help. | Strongest emphasis on the required first action; occupies more vertical space. |
| [Quick launch](../mocks/decision/minecraft-launch-strip.html) | A compact readiness strip above a larger joining guide. | Fast for returning players; readiness has less emphasis. |

Rendered previews: Ready to play ([desktop](../mocks/decision/minecraft-readiness-stage-desktop.png), [phone](../mocks/decision/minecraft-readiness-stage-mobile.png)); Quick launch ([desktop](../mocks/decision/minecraft-launch-strip-desktop.png), [phone](../mocks/decision/minecraft-launch-strip-mobile.png)); Status beside setup ([desktop](../mocks/decision/minecraft-split-guide-desktop.png), [phone](../mocks/decision/minecraft-split-guide-mobile.png)). All six were inspected at 1440px desktop and 390px phone widths with loaded fonts and no horizontal overflow. They show static composition, not working controls, live status or completed accessibility testing.

An independent review of the brief and all six captures passed at design-review scope with no required corrections. A single mechanical detector pass reported typography-size advisories: these exploratory sketches use some literal sizes outside the documented token ramp. Normalize the selected layout to existing typography tokens during implementation; this does not authorize changes to DESIGN.md. Brief links and JSON records were checked, and the three reference copies match their originals.

Hook follow-up: two cramped-padding warnings in Status beside setup were false positives on the header and footer wrappers. Browser measurements found 22.5px / 24px clearance at desktop width and 19.5px / 22px on the phone; a second reviewer confirmed the existing captures. The layout stays unchanged. Only `cramped-padding` is ignored for this one static sketch through Impeccable's configuration; other rules and files remain covered.

The selected layout keeps The Lobby identity, Back to Tools, secondary Sign out, and a quiet Privacy footer. The signature interaction is the existing tactile Start server button; the status area keeps its place as the server moves through starting to ready. Do not add decorative loading choreography or a fake progress percentage.

**Restyle, 2026-10-13.** Craig found the built page too plain. A critique ([.impeccable/critique/2026-10-13T05-41-44Z__web-src-minecraft-launcher-tsx.md](../critique/2026-10-13T05-41-44Z__web-src-minecraft-launcher-tsx.md)) offered three looks, each sketched live on made-up data, and he chose the Blocky look. The layout, states and behaviour above stay; the page gains the block motif recorded in DESIGN.md. The server card carries an original server block whose lamp lights at Ready, and the state in large lettering beside a block-shaped glyph. The device tabs show a glyph and where each plays, and the connection values sit in a framed slot whose Copy address takes the custard face once the server is ready. Step numbers sit on navy tiles, and the footer is a stepped navy ground where the host stands and waves once when the server turns ready while the page is open. Stop server moved under the server card, after the joining help on phones. The critique's usability fixes came with it: Check status again and Retry keep focus and answer even when nothing changed, the slow-start note is read out, the tab title leads with the state, and values wrap after their dots and colons instead of mid-name.

## Worlds, 2026-11-10

Status: decided by Craig on 2026-11-10 in the "Split Minecraft worlds with per-world mods" thread. He asked for separate worlds so each can have its own mods ("I want to have separate worlds so I can have different mods enabled for each"), chose one EC2 host per world over one host running one world at a time or containers, and chose to start every world fresh. The worlds are **Survival**, **Creative** and **Adventure**. Members with the `minecraft` grant start and stop each world; switching mods belongs to the `minecraft-admin` grant on `/minecraft/admin`, which a later section covers. This section supersedes the Job and outcome paragraph's one configured server and its "do not silently add a World switcher", and the server-count line in "Before building, settle". The backend contract is [docs/minecraft-backend.md](../../docs/minecraft-backend.md). It changes what the server column holds, not the page's look, access rules or deployment authority.

### What the page shows

- **A card per world, beside the shared joining help.** The server column becomes a stack of world cards in the backend's order. Each card is today's server card, compacted: the server block (4.75rem, 4rem on phones) beside the world's name, then the state in State lettering beside its block glyph, the line that explains it, and the one action the state allows. On phones the cards come first, then the joining help. No world picker: every world is in view at once, and several can be up at once.
- **Actions per world.** **Start Creative** (custard, the card's full width) while that world is stopped, **Try starting Creative again** after a confirmed failure, and **Stop Creative** (quiet) while it is ready. Stop asks in the card, **Stop Creative? Everyone's progress is saved first.**, with **Keep playing** first and **Stop Creative** after it in the Ink face; a refusal stands in the card as a notice above Stop and names the world ("Someone is still playing in Creative. Ask them to leave first."). Stop now lives in each card at every width; the earlier move after the joining help on phones is gone, because Copy address no longer sits beside one server.
- **Each card's own requests.** A start or stop's answer, a request the page couldn't confirm, Check status again and the slow-start note belong to the card they came from. One status check serves every card.
- **Addresses in the joining help.** Each world has its own address. The connection slot holds one group per world, in the same order: the world's name and whether it is ready, then its address (and on Bedrock its port), each with its own Copy. A ready world's Copy address takes the custard face; every other Copy stays quiet. The steps say to add each world as its own server, once, named after the world.
- **The lead and tab title name what's up.** "Creative is up. Copy its address and join from Minecraft.", "Get set up to join while Adventure starts.", or "Each world runs on its own. Start the one you want, then join it from Minecraft."
- **One server still works.** A backend that lists no worlds gets today's single card with today's words ("Start server", "Server address"), and its requests carry no body.

The dev and production sites start and stop the same worlds.

## The board, 2026-11-11

Status: chosen by Craig on 2026-11-11. He asked for bolder versions of the page that group each world's server details with its own Start and Stop, compared eight of them live in the browser on made-up data, and picked **The board**, with every world's column on the same ground (a ready world's column is not tinted). This section supersedes two bullets in "Worlds, 2026-11-10", "A card per world, beside the shared joining help" and "Addresses in the joining help", and with them the selected layout's split between a status column and a joining area. Everything else in "Worlds" stands: the actions and their words, each world's own requests, the lead and tab title, and the one-server fallback.

- **One board.** A navy-framed panel (2.5px navy, 1.25rem corners) across the page's width, with the device choice in its navy top bar: Java Edition, Bedrock and Console help, each with its glyph, its name and where it plays, in pale seafoam lettering, the chosen one underlined in seafoam. The choice stays explicit and reversible, and is remembered on this browser.
- **A column per world.** Below the bar each world has a column, in the backend's order, divided by the board's navy showing between them. Each column has four rows that line up across the worlds: the server block beside the world's name; the state in State lettering beside its block glyph, with the line that explains it; the one action (Start in custard at the column's width, or a quiet Stop whose question takes its place); and, under a navy rule, that world's values for the chosen device, each with its own Copy at the column's width: the Java address, or the Bedrock address and port, or for Console help "Joining from a console hasn't been confirmed yet." A world that isn't ready says "Join after it's ready" beside its first value. A column has one custard control: Start while the world is stopped, Copy address once it is ready.
- **The steps under the board.** "Join from your device" follows: the chosen device's lead and steps beside "Before you join" and the console link, in one column under 52rem.
- **Narrower screens.** Under 56rem the columns stack, one world under another, still ruled by the board's navy. On a phone the order is the device choice, each world in turn with its state, action and values, then the steps, which is also the markup's order, so keyboard order matches.

## Pocket Worlds, 2026-11-12

Status: chosen by Craig on 2026-11-12. He asked to "bring the page to life" and make "each world unique"; three directions were put to him (Pocket Worlds, a landscape band whose sky follows the state, and worlds built live from block data) and he picked **Pocket Worlds**. The board, its columns, the actions and every word stand. This section supersedes the server block in "The board" and, for the plots only, the earlier line "Do not add decorative loading choreography": the plots move, but never as progress.

- **A place per world.** Where the server block stood, each world has its own small drawn place: Survival a camp, Creative a build site, Adventure a gatehouse. A world added later gets the server block on a plot of its own, with its initial and a flag that comes from its id, until its place is drawn; the one unnamed server keeps the plain block.
- **The picture follows the words.** The plot draws the state the card says, including Starting from the moment Start is pressed. It is packed up when stopped, at work while starting, lit and open only when the backend says ready, packing up while stopping, visibly a start that didn't take when failed, behind a barrier for maintenance, and a dashed outline when the status can't be confirmed, even if the last known state was ready.
- **It moves when something happens.** Pressing Start, the world turning ready (the page's one big moment, as the host waves), a stop, a failed start and a copied address each get one short move. While a world starts or stops, each status answer gets one small beat, so a quiet backend means a still page. Nothing loops and nothing counts up.
- **Still where it should be.** Under reduced motion, off screen and in a hidden tab nothing moves; the picture is simply right. The plots are decorative and hidden from assistive technology.
- **The state glyph** turns from one mark into the next instead of swapping.
- **Layout.** The plot sits beside the world's name, and the name drops under it where a column is too narrow for both. A stacked world is about 2.5rem taller than before.

Verified on made-up worlds in a local preview; no real server was started.

## Board moves, 2026-11-13

Status: built on 2026-11-13, after Craig asked to "animate the `/minecraft` page". The plots already moved, so this gives the board around them its own moves. No options were put to him first: what follows is what was built, for his review. The board, its columns, the plots, the actions and every word stand, and so does the rule Pocket Worlds set: a move answers something that happened, and nothing is loading choreography.

- **Rows settle.** A world's state, a Stop question, a notice or a different device can change how tall a row is, and the board used to jump to fit. Now the row glides to its new height in about a third of a second. It opens over what has just arrived or closes over what has gone, and the board's frame, the worlds under it and the steps follow. Side by side, every world's rows stay lined up as they move; stacked, each world moves on its own. The lead and the steps settle the same way.
- **The device marker travels.** The chosen tab's underline is one marker that stretches toward a new choice and gathers under it.
- **Custard rises when it becomes the thing to press.** As a world turns ready its Copy address turns custard pressed flat on the card, then springs up onto its coral base once its row has settled. Start does the same when a world can be started again. A press cuts the move.
- **Copied.** What a copy came to slides up into its line, and "copied" lets go as it clears.
- **What doesn't move.** Words and controls change at once, so the page never shows an older state than it knows. None of these moves plays when the page arrives, while a world is only waiting or under reduced motion. With the board off screen or the tab hidden, its rows simply change and no custard control rises. A row a world's card changes by itself (the slow-start note, a copy that has to be done by hand) simply appears.

Verified on made-up worlds with headless Chrome and headless Firefox at 1440 by 1000 and at 390 by 844: every device change both ways, a start through to ready, a stop through to stopped, the Stop question, a refused stop, the copied line and a refused copy. In Chrome each move was stepped through frame by frame. In both browsers the top of every row, and of each thing in it, was sampled every frame: every move lands without a jump, including a second change part-way through the first, which carries on from where the first had got to. A window that changes width mid-move cuts it. Every resting state was compared in Chrome with the page before this change, at four widths. Element by element (attributes, every computed style, box and words) the two pages differ only where this change means them to: the marker and the tabs that hold it, the cut on the copied line, and Before you join keeping to the top of its place. Captured as pixels they match as well, apart from anti-aliasing pixels (a few dozen at most in two million) that move from one capture to the next, as they do between two captures of the old page. With the CPU slowed four times and the old and new pages run turn about, eight times each, a device change costs about half a frame more than it did (1.5 slow frames against 1.0 at phone width, 1.25 against 0.88 at desktop width), and so does a world turning ready at desktop width (1.5 against 1.0). Every other move is level with the page before. No real server was started.

An independent review of the change (five reviewers, each finding then challenged) found four defects, all fixed in the same change and each re-checked: the "Before you join" block spread apart while the steps settled beside it; a long copy message still showing when the device changed left its row a line too tall; a window narrowed or widened across the stacking width mid-move kept the old rows for the rest of it; and where a browser can't cut outside a box's edge, focus rings were clipped at a row's foot. That last one is Safari, which was not run: the fix there is by the rule every browser now shares, checked in the other two. A second pass over the fixes found them sound and added one more ring to keep whole: "See console help" at phone width, whose larger touch target hangs lower than the rest.

## Mods, 2026-11-10

Status: decided by Craig on 2026-11-10 in the same thread ("I'd still like to proceed with a way to manage them, including a page to view, enable and disable mods"). Every world turns on GriefPrevention, so players can claim an area that others can't break, which he asked for on each world. Minecraft Admin at `/minecraft/admin` belongs to the `minecraft-admin` grant, and the Launcher's grant doesn't reach it. The backend contract is the Mods section of [docs/minecraft-backend.md](../../docs/minecraft-backend.md).

- **Job.** An admin sees which mods each world offers and which are on, and switches one on or off for that world. A switch applies at the world's next start, which the lead says once and each outcome says again.
- **Layout.** The page title, a one-line lead, then a panel per world in the backend's order (card mint, 2px navy, 1rem corners, at most 52rem wide), its name as the heading. Each mod is a row divided by 1.5px navy rules: its name with the version beside it, what it does, how it behaves on Bedrock, whether it is on by default in that world, and its switch on the right (under the words on phones).
- **Layout, 2026-11-13.** Replaced by a mod × world grid, which Craig chose so the page keeps up as mods are added: a row per mod and a column per world, a switch where a world offers the mod, a search and a "changed from default" filter from six mods, and the outcome under the grid. DESIGN.md (Minecraft Admin) records the details. Each world's default is named beside a switch only when the setting differs from it.
- **Polish, 2026-11-13.** Craig asked for the rows A to Z by name, for the page to stop naming defaults, and for a filter by setting. The "changed from default" filter became Show: All, On or Off, where On lists mods on in at least one world and Off those off in at least one. This replaces the mentions of defaults in the two layout notes above and in the switch's description below.
- **Critique pass, 2026-11-13.** After a critique of the grid, Craig kept the outcome as a note at the foot of the view and asked that it stop getting in the way. It now goes when the search or Show changes as well as at the next switch, can be dismissed, and rests under the last row at the end of the list. Each setting changed during the visit also says "From next start" under its switch, in the place "Switching…" uses, until it is switched back to what the page first loaded or the page is reloaded; this compares only with what the backend answered and says nothing about which world is running. On a wide window the mod column stops at 28rem and the card is as wide as its columns; the count of mods sits with the search and Show, on a row of its own under them, so a longer line never moves the grid. World names in the header are smaller than mod names and keep to two lines. A waiting switch shows the wait cursor. On phones "Switching…" and "From next start" sit under the switch, not beside it, so a long world name doesn't have to make room. The count beside Show says what On or Off means ("7 of 10 mods are on in at least one world"); the labels stay All, On and Off, as Craig chose. A switch that is waiting on another says why to assistive technology. A server with no worlds, or worlds with no mods, gets a panel with Back to Tools (and Retry when there are no worlds; a Retry that brings the mods moves focus to the page title and says so), and panels with a Retry no longer also say "try again". The grid has row groups, its "nothing matches" cell spans every column, and a mod's link shows and says that it opens a new tab. Where the window is too narrow for a column per world (a phone, or a wider window with three or more worlds) each mod sits over a line per world that offers it; the worlds that don't offer it share one line ("Not offered in Creative or Skyblock Summer Camp") instead of a line each, and a summary longer than two lines is cut to two with More to read the rest. Each part of Show is 44px tall at every width, and the strip of world counts at the top of the stacked layout is smaller. DESIGN.md (Minecraft Admin) records the details.
- **Search only, 2026-11-14.** Craig found the on or off filter not effective and asked for it to go unless something better to filter on turned up; nothing did, since the grid already compares the worlds side by side and the search finds a mod by name or by what it does. Show is removed and the search stays, with its count line ("10 mods", "3 of 10 mods match your search"). This replaces the mentions of Show and of On and Off as a filter in the notes above.
- **Players, operators and backups, 2026-11-14.** Craig chose three of the admin proposals (the-lobby #86, #87 and #91). The page title now leads four sections: Mods (the grid, under its own heading and line), then Players, Operators and Backups, each a card in the grid's shell (card mint, 2px navy, 1rem corners, at most 44rem wide). Players lists the one allowlist every world shares, A to Z with each player's edition, a quiet Remove that asks "Remove NAME?" in place before it acts, and a form to add one (Java or Bedrock, the name, Add player in custard). Operators lists each world's operators with Remove and offers the allowlisted players who aren't one yet in a menu beside "Make operator"; its line says what an operator can do. Backups shows nothing until "Show backups" is pressed for a world, then that world's archives newest first, five at a time, each with the time it was made in the reader's own time, its size and Restore, which asks "Replace WORLD with this backup?" in place. A restore the server refuses because the world is running says to stop it on the Launcher, with a link. Each section says what the last change did under its list, reads its list again after every change, and sends one change at a time. A list that can't be read says so with Retry; the other sections still work. This reverses nothing above: the page still never says which world is running. No full Impeccable pass was run; the sections reuse the grid's tokens and the existing buttons.
- **Questions before a removal, 2026-12-11 (the-lobby #199).** An operator's Remove now asks in place too ("Remove NAME as an operator in WORLD?"), as a player's does. Every question on the page is a group named by its words, with the safe answer first as the quiet button (**Keep**, or **Keep WORLD as it is** for a restore) and the irreversible answer after it in the Ink face (**Yes, remove**, **Yes, restore**). Escape gives the safe answer. While the answer is on its way it reads **Removing…** or **Restoring…**, and both answers stay focusable and take no press.
- **The switch.** A native checkbox with the switch role, named "GriefPrevention in Survival" so the same mod in another world is never confused with it, and described by its default. It is drawn in navy, never custard: custard stays the Launcher's thing to press, and a setting is not a main action. On or Off is written beside it, never said by colour alone.
- **One switch at a time.** While a switch is on its way, its words say "Switching…" and every switch takes no presses. The page then shows the backend's answer and says in that world's panel what changed ("FastAsyncWorldEdit is off in Creative from its next start."). A refused or unanswered switch says so and reads the list again, so the page only ever shows the backend's settings.
- **Out of scope.** Which world is running, adding mods to the reviewed list, mod settings, and restarting a world to apply a switch. Starting and stopping stay on the Launcher.
- **Out of scope, amended 2026-11-13 (critique pass).** Craig chose a link to the Launcher as the cue for applying a switch. After a switch that goes through, the outcome ends "Worlds start and stop on the Launcher.", linking to `/minecraft`. The rest stands: the page still doesn't say which world is running, doesn't restart anything, and says the same words whatever any world is doing. The Launcher starts a world and can stop a ready one; it has no restart, so the link promises none. It is offered to every admin, and the Launcher checks its own grant.

## Task and interaction

1. **Check access, then status.** Do not render private server details before the server confirms the Member's `minecraft` grant. Access failures, missing permission and an offline game server are different states.
2. **Start when needed.** Only a confirmed stopped server offers Start server. The control becomes unavailable immediately during the request. Repeated clicks, refreshes or another Member starting concurrently must resolve to the same current operation. A pending request must never be presented as a running game.
3. **Wait in place.** Show plain progress such as **Starting the server…**. Preserve the chosen edition/device and joining help. Only show milestones or an estimate when the backend can support them. A slow start and an unknown outcome need recovery guidance, not a fictional failure or another blind start request.
4. **Connect in Minecraft.** Once readiness is confirmed, say **Ready to join** and make the relevant connection details the main task. Use **Copy address**, **Copy port** where applicable, and device-specific steps. Changing the device help must not start, stop or change the server.

The proposed device choices are **Java Edition**, **Bedrock** (computer, phone, tablet), and **Console help** (Xbox, PlayStation, Switch). Keep the choice explicit and reversible rather than guessing from the browser device. The website may be open on a different device from the game.

Connection details may remain available while stopped/starting, with **Join after the server is ready** nearby. Connection details are never a success indicator. If a real address cannot yet be supplied, show **Connection details unavailable** rather than a usable-looking placeholder. The mockups use `play.example.net` only as a labelled example.

Copy feedback says **Address copied** or **Port copied** and is announced to assistive technology. Clipboard failure leaves the full value selectable with manual-copy guidance. Do not imply that copying on a phone transfers the value to a console or computer.

## States and ranges

| State | Message and behavior |
| --- | --- |
| Checking access | A labelled, stable loading region; no private server identity or connection data. |
| Signed out / expired | A sign-in prompt, then a return to `/minecraft` after successful sign-in. Remove private data on expiry or sign-out. |
| Access denied | Plain **You don't have access to this Tool**, then that Craig handles invitations and, once the site has answered, the address that is signed in. The header's Back to Tools is the one way back. No request-access or upgrade flow. |
| Access lookup failed | **We couldn't check your access** and Retry; never treat failure as permission denial. |
| Checking server | **Checking server status…**; no inferred readiness or enabled Start server. |
| Stopped | **Stopped — start the server before joining.** One Start server action. |
| Start requested / starting | **Starting the server…**; disable duplicate starts and retain joining help. |
| Ready | **Ready to join** based on game-level readiness, not merely an accepted request or running Machine. Connection details become the focus. |
| Stopping / maintenance | State the condition and withhold conflicting actions. A Member with the grant may stop a ready server from a secondary Stop server control that asks before it acts; the backend refuses while anyone is online or a start is under way, and the page says so and changes nothing. |
| Start failed | Plain failure only when confirmed; provide a supported recovery action. No raw infrastructure errors. |
| Status stale / unavailable | **We can't confirm the server status.** Label any last-known state as such; Retry status, not an automatic restart. |
| No configured server / details absent | A clear unavailable message and Back to Tools. Do not expose setup forms or empty selectors to Members. |

Design for short and multi-line server names, long hostnames, both IPv4 and IPv6 if the backend supports them, and explicit numeric ports without clipping. Connection values wrap or remain selectable; never truncate away the information needed to join. Capacity and player information are omitted from this scope; their existence, audience and freshness have not been established.

## Joining copy and console boundary

**Java Edition:** “When the server is ready, open Minecraft Java Edition. Choose Multiplayer → Add Server, paste the server address, choose Done, then Join Server.” A non-default Java port must be included in the actual connection value when required; do not infer it from the mockup.

**Bedrock on computer or mobile:** “Choose Play → Servers → Add Server. Enter the server name, address and port shown here.” Each field must come from verified configuration. Do not publish a guessed default port or claim compatible game versions before the backend supplies them.

**Console help:** “Playing on Xbox, PlayStation or Switch? Console setup needs extra help.” Put the limitation before the steps: these consoles do not provide the same direct Add Server path as Bedrock on computer or mobile. Offer device-specific guidance only for a method selected and tested for this server. Until then, say **Joining this server from your console hasn't been confirmed yet**, and provide help information without a working-connection promise. No DNS changes, third-party bridge or account linking is prescribed by this brief.

General prerequisites can explain sign-in, multiplayer permissions and any applicable console online membership. The Lobby grant does not itself prove that a Minecraft account is allowed into the server. Game-account access and troubleshooting need a confirmed operational process before launch.

Primary documentation checked for design copy on 2026-10-10:

- [Minecraft server guide](https://www.minecraft.net/en-us/article/how-play-minecraft-server).
- [Minecraft Java joining guide](https://help.minecraft.net/hc/en-us/articles/32899741198989).
- [Minecraft Bedrock joining guide and console restriction](https://help.minecraft.net/hc/en-us/articles/4410316619533).
- [Minecraft multiplayer requirements](https://help.minecraft.net/hc/en-us/articles/35930809028749-Minecraft-Requirements-to-Play-Minecraft-Multiplayer-Games).
- [Geyser console guidance](https://geysermc.org/wiki/geyser/using-geyser-with-consoles/) for the existence and limits of additional console setup, not approval of a particular method.

Documentation is not device testing. Java/Bedrock interoperability and console joining still need proof against the configured server.

## Responsive and accessibility requirements

On a phone, put identity, current state and its next action before device help. Let content scroll normally. Reflow any desktop split into this order; do not shrink a desktop dashboard or preserve a fixed viewport height. Device labels wrap without horizontal clipping. Touch targets should be at least 44px, with legible connection values and explicit Copy labels.

Use one h1, labelled sections, real buttons and links, proper tab or radio semantics for device selection, keyboard navigation and a persistent selected state. Status must be understandable without color. Announce status changes and copy feedback without stealing focus. Preserve the user's focus and device choice during polling; stop decorative motion under reduced-motion preferences. The mockups illustrate layout only; they do not prove interactive or assistive-technology behavior.

## Scope and implementation boundaries

The `minecraft` grant owns the Launcher. The separate `minecraft-admin` grant and `/minecraft/admin` surface do not automatically confer Launcher access. Members with the grant may stop a ready server; it is refused while anyone is online, and nobody is ever kicked. Restart, command console, backups, performance charts, activity feeds, player management, World management, invitations and Owner access controls are outside this brief.

Keep the accepted React/TypeScript/Vite and Go/Chi architecture. The Lobby owns screens, Sign-in sessions and authorization; the Minecraft Tool backend owns operational status and start behavior. The browser must not hold infrastructure credentials or call an administrative control plane directly. No new service or deployment decision follows from this design.

Before building, settle: actual server/World topology and Member visibility; verified connection values and versions; status freshness and game-readiness criteria; start authorization, duplicate handling and failure recovery; game-account admission; the console method and its device proof. Do not invent APIs, timers, automatic shutdown, notifications or technical guarantees from these mockups.

Current-checkout evidence: `web/src/tools.ts` names `/minecraft` and `/minecraft/admin` separately and keeps both `ready: false`; the current server registers neither Minecraft route. This shaping task does not change those flags or application files. The dated statement in PRODUCT.md that React screens are absent is historical; current Welcome, VIP Lobby and Privacy source already exist.
