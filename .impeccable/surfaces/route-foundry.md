---
version: 1
slug: "route-foundry"
primary_target: "route:/foundry"
related_targets: ["web/src/foundry/Foundry.tsx","route:/foundry/admin"]
---

# Foundry player-page brief

Status: given by Craig on 2026-10-14 (his words below, as he wrote them). He asked to keep The Lobby's existing design and fixed the layout himself, so no layout options or new look were explored. This records design decisions; it does not authorize deployment or new grants. Server controls were kept off the page then; Craig added them on 2026-10-27 ("Start and stop" below).

Target: `/foundry`. Mode: Operate. Visual authority: [DESIGN.md](../../DESIGN.md). Product authority: [PRODUCT.md](../../PRODUCT.md), [vocabulary](../../CONTEXT.md) and Craig's brief. Backend contract: `docs/foundry-backend.md`, which arrives with the site's side of the Foundry backend.

## Shared blocky world, 2026-10-15

Craig approved extending Minecraft's blocky visual language across the Tool pages: Soccer gets pitch and calendar artwork; Foundry gets tabletop artwork. Each uses the existing palette, navy outlines, chunky controls, number tiles and shared stepped footer. This changes presentation, not Tool capabilities, access rules or deployment authority. The surface remains Operate mode. See DESIGN.md for the shared materials and state-linked illustration rules.

## Craig's brief

> Foundry player-page brief
>
> * Purpose: Invited players check availability and open Foundry from `/foundry`.
> * Layout: Keep The Lobby’s existing design. Place “Check availability” on the left and “Join in Foundry” on the right. Stack them in that order on phones.
> * Actions: Show status, when it was checked, Check again, and Open Foundry. Players finish joining inside Foundry. For authorized players, a failed status check should not block the configured joining link.
> * States: Handle checking, confirmed stopped or starting, responding, stale status, unavailable status, and access failures distinctly. “Foundry is responding” does not mean a world is ready to play; that stronger claim requires additional backend evidence.
> * Scope: Player access only. No server controls, campaign picker, player counts, backups, or admin features.

## Job and outcome

A Member with the `foundry` grant wants to get into a game on Craig's Foundry Virtual Tabletop server. The page answers two questions in order: **Is Foundry up, and how sure are we? How do I get in?** Joining itself happens inside Foundry, where the player picks their name and enters their password; The Lobby does not sign anyone in to Foundry.

Success is a player opening Foundry's join page while Foundry is responding. A responding join page is not evidence that a game is open, so the page never says a game or world is ready. Opening the link is not evidence that the player joined.

## Layout

The Lobby's compact header retains the identity, Back to Tools, Your devices and an outlined Sign out. The identity reads The VIP Lobby for a signed-in Member, and The Lobby for a Visitor once the page knows nobody is signed in (#333). The page title **Foundry** and a one-line lead introduce the task. The availability card includes the tabletop miniature; the shared stepped footer carries the decorative robot and Privacy.

On wide screens **Check availability** sits on the left: a 24rem column (20rem under 64rem) holding the status card. **Join in Foundry** takes the wider right column. It shares the Minecraft Launcher's status-beside-help layout, number tiles, framed controls and stepped terrace, with its own tabletop artwork. Under 45rem the two stack in that order, which is also the markup and keyboard order.

## Actions

- **Status:** the state in the large state lettering beside a drawn mark, so it reads without colour, and a sentence on what it means for joining.
- **When it was checked:** "Checked at 7:42 PM" in the player's own time, from the backend's `checked_at`. When the status couldn't be checked, the page says when it tried instead ("Tried at …"), even when the backend answered `unknown` with its own time.
- **Check again:** a quiet control in the card, always offered once there is a status. Until the first answer it reads Check again and waits, as the card's own line already says it is checking; it reads Checking… only while a press is on its way. Each status check has a 12-second deadline, including the check after a refused change. A timeout keeps the refusal visible and marks an earlier status as possibly out of date. It stays in place while it asks, keeps focus, and says the result even when nothing changed: "The status hasn't changed." or "Still no answer.", as the time above it already says when. The page also checks by itself while it is visible: often while Foundry is starting or shutting down, about once a minute otherwise, and at once when the tab is shown again.
- **Open Foundry** links to the configured join page, with the address below it. Hide both while a current check confirms no game is open. The link takes the full-width custard face while Foundry is responding, when the last check found it responding and is now stale, or when nothing has been confirmed on this visit. For stopped, starting, shutting down, not answering or no server, the link stays quiet and working with a line explaining why it may not open.

A failed status check never takes the link away. The link comes with every status answer the backend gives. When the site cannot get a status from the backend at all, it sends its own copy of the configured link (`FOUNDRY_JOIN_URL`) with that failure, added with the site's side of the Foundry backend; the page reads it there when present, and otherwise uses a link it already received on this visit. A failed access check hides the link with everything else until Retry, but does not make the page forget it.

## States

| State | What the page says and does |
| --- | --- |
| Checking | Both sections are in place from the first paint: the status card says "Checking Foundry…" beside the loading dots, Check again waits, and Open Foundry's place is kept at its size but draws nothing, so nothing jumps when the first answer lands. Nothing about the server is on screen, and the prerendered page holds nothing private. |
| Stopped | **Foundry is stopped.** There's no game to join yet; players are told Craig starts it before a game, and to message him if they're expecting one. Open Foundry is quiet. A Member who also holds `foundry-admin` sees **Start it in Foundry Admin**, a text link to `/foundry/admin`, under the meaning line. Foundry Admin offers Start Foundry ("Start and stop" below). |
| Starting | **Foundry is starting.** The page checks again every few seconds. Open Foundry is quiet. No estimate, no progress. |
| Shutting down | **Foundry is shutting down** (the backend's `stopping`). Treated with stopped and starting as a confirmed state that is not responding. |
| Responding | **Foundry is responding.** Its join page answers; whether a game is open shows in Foundry. Open Foundry takes the custard face. Stop Foundry is offered, quiet. |
| No game open | **Foundry is on. No game is open.** The lamp stays lit. The player page offers Check again and explains when to expect the link. Foundry Admin still offers Stop Foundry. |
| Not answering | **Foundry isn't answering** (`unresponsive`): the server is on but the join page doesn't answer. If it lasts, players are told to message Craig. Foundry Admin's card says to stop Foundry, then start it again, and offers Stop Foundry. |
| No server | **Foundry has no server right now** (`404 no_server`), for example during a rebuild. Check back later. |
| Stale | The last confirmed state is kept in the past tense (**Foundry was responding**) with "Last checked at …", when a newer check failed or when it is more than five minutes old (the tab slept, say). Its mark is that state's own, drawn open and still on a dashed outline, so it reads apart from both a confirmed state and Unavailable. The meaning line opens with **This may be out of date.** Check again; Open Foundry stays available, with the custard face only when the last state was Responding. A hidden tab keeps what it showed; shown again, it checks at once and shows an old state as out of date only if that answer takes more than two seconds. |
| Unavailable | **We can't check Foundry right now** (the backend's `unknown`, the site's `tool_unavailable`, or no readable answer) with nothing confirmed earlier on this visit, with "Tried at …". That doesn't mean Foundry is down; Open Foundry takes the custard face when the link is known. Without it, Join in Foundry says **We don't have Foundry's link yet. Check again in a moment.** |
| Signed out | "Sign in to use Foundry." and Sign in, returning to `/foundry`. Anything private leaves the screen. |
| No access | "You don't have access to this Tool.", then that Craig handles invitations and, once the site has answered, the address that is signed in. On Foundry Admin a Member who holds the Foundry grant also gets **Go to Foundry**. The header's Back to Tools is the one way back. No request-access flow. |
| Access check failed | "We couldn't check your access." and Retry, which keeps focus. Never treated as no access. |
| Not set up | "Foundry isn't available here yet." and Back to Tools, when the site has no Foundry backend configured. |

Announce state changes and Check again's result without moving focus. The tab title leads with the state. When focus was on something an answer removed, it moves to the new status or problem.

## Joining copy and the Foundry boundary

Steps inside Foundry, as help rather than promises: open Foundry; choose your name from its list; enter your password if you have one, then join the game. A player who lands on Foundry's setup screen instead has reached Foundry with no game open; the page says so and says to message Craig. Foundry names and passwords come from Craig, not from The Lobby, and the Lobby grant does not prove a Foundry user exists for the player.

Foundry's own documentation could not be reached from the cloud build on 2026-10-14. The steps stay at that general level, matching hosting guides that describe the join page as a list of player names with an optional password, and need checking against the running server.

## Responsive and accessibility requirements

One h1, two labelled sections in reading order, real links and buttons, 44px targets, visible focus, and no horizontal scroll from 320px up. The address wraps after its dots, colons and slashes rather than mid-name. Status is said in words beside its mark; motion is the existing loading dots and a turning mark while starting or shutting down, both stopped under reduced motion.

## Scope and implementation boundaries

The player page shows the status, the way in and, for a group's players, their recap ("The recap" below), with no player counts. Only Foundry Admin offers start and stop and can show a count in the stop question. Neither page offers restart, a world or campaign picker, or backups. A `ready` status means the join page answered. A claim that a game is open needs new backend evidence first.

The site owns the page, Sign-in sessions and the `foundry` grant check; the Foundry backend owns the status. The browser never calls the backend or AWS directly.

## Direction contract

Development-only build contract, recorded 2026-10-14 for the code-led build of Craig's pinned layout.

- THESIS: Foundry's door, not its dashboard. One card says whether Foundry is responding and when that was checked, and the way in stays open beside it. It refuses a server console, a "game ready" claim, and any control that changes the server.
- OWN-WORLD: The VIP Lobby's materials unchanged: seafoam field, 1.5px navy rules under the header and over the footer, a card-mint status card with a 2px navy outline and 1rem corners, the state in the Rubik state lettering beside a round navy mark from the Tool glyph stroke family, an outlined Check again, one custard Open Foundry on its coral base, the 40px robot in the footer.
- STORY: A player sees whether Foundry is responding and how fresh that is, checks again if they doubt it, and opens Foundry to finish joining there.
- FIRST VIEWPORT: Compact header (The VIP Lobby for a Member, The Lobby for a Visitor; Back to Tools and outlined Sign out); "Foundry" with a one-line lead; on the left a 24rem column titled Check availability holding the status card (mark and state, checked time, meaning, Check again); on the right the wider Join in Foundry column with Open Foundry, the address it opens, and the steps inside Foundry. Phones stack the two in that order.
- FORM: Craig's pinned two-column layout, in his words: "Keep The Lobby’s existing design. Place “Check availability” on the left and “Join in Foundry” on the right. Stack them in that order on phones." Structured like the Minecraft Launcher's status beside setup. A precisely specified request on the established world is shaped directly, so no concept roll ran: seed: none (layout pinned by Craig's brief, quoted here).
- FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Start and stop, 2026-10-27

Status: decided by Craig on 2026-10-27 in the "The Lobby open issues" thread ([the-lobby #29](https://github.com/CraigDevJohnson/the-lobby/issues/29)). Five questions were put to him with a recommendation each, pointing at `docs/foundry-backend.md`, foundry's `CONTEXT.md` and `docs/status-api.md`, and `PRODUCT.md`; he took every recommendation ("As recommended for all questions"). This section supersedes the Scope line that kept server controls off this page and the direction contract's "any control that changes the server". It changes what the status card offers, not the page's layout, look, access rules or deployment authority.

### Decisions

1. **Where.** On `/foundry` itself, in the status card, the Minecraft Launcher's pattern. The backend already lets any Member with the `foundry` grant start and stop (Craig's "Every player" choice), the player who finds Foundry stopped is the one who needs Start, and Foundry Admin stays for things only Craig does. The Foundry Admin card in The VIP Lobby is unchanged and still not ready. (Alternatives put to him: a separate Foundry Admin page for the `foundry-admin` grant; Start here and Stop only there.)
2. **What a stop asks.** The Launcher's shape: pressing Stop Foundry turns the control into a question, **Is anyone playing or preparing a game in Foundry? Stopping disconnects them.**, with the answers **Keep it running**, first and quiet, and **Nobody is, stop** after it in the Ink face. No checkbox or typed text. Pressing "Nobody is, stop" is the Member's confirmation that nobody is playing, which the site sends as `{"nobody_playing": true}`; foundry's Host control asks the same ("playing or preparing") and foundry's `CONTEXT.md` counts a GM preparing alone as a session.
3. **A change under way, or failed.** The existing Starting and Shutting down states carry the change, with their turning mark and the fast rechecks; no control is offered while one is under way. When the backend reports that the latest stop failed (`checks.stop` is `failed`) while the server is on (Responding or Not answering), the meaning line adds **A stop sent earlier didn't finish, so Foundry's server is still on. Craig has been alerted.** and Stop Foundry is offered again; a host that stopped some other way may still carry the record, and then nothing is added. Since 2026-12-11 only Foundry Admin shows or announces it (as a state of its own, below): players can't start or stop Foundry, so the player page never does. A refused change says why and what to do instead (below). No new backend work.
4. **No snapshot or backup status.** The controller has no snapshot read, and a stop takes no backup; the scheduled snapshot already holds the finished session.
5. **No "who last started or stopped it".** The backend logs the Member who asked; the status does not carry it, and players don't need it.

### What the card offers

Only a state the backend has just confirmed offers a change. A stale state (a newer check failed, or the last one is more than five minutes old) and an unconfirmed status offer nothing: Check again comes first.

| Confirmed state | Control |
| --- | --- |
| Stopped | **Start Foundry**, the custard tactile control at the Launcher's Start server size, full width of the card. Open Foundry is quiet then, so one custard control stays the rule. |
| Responding, Not answering | **Stop Foundry**, quiet, under the meaning line. Not answering offers it because the server is on and a stop then a fresh start is what clears it. |
| Starting, Shutting down, No server | Nothing. |

The controls sit between the meaning line and Check again, so the card reads state, when it was checked, what it means, the one change that fits, Check again. They are inside the card on every width.

### While a change is on its way

The state's own words stay as the backend last confirmed them; the meaning line says **Asking Foundry to start…** or **Asking Foundry to stop…**. Start Foundry reads **Starting…**, unavailable and sunk at full strength like Retry; the question's **Nobody is, stop** reads **Stopping…**, unavailable with a progress cursor as Check again is while it asks, and **Keep it running** stays focusable and takes no press. The page's own rechecks pause until the answer lands, and Check again waits too, so the answer is the one shown. The status card announces "Asking Foundry to start." or "…to stop." without moving focus.

The answer is the backend's status, shown as any check's answer is: a `202` lands in Starting or Shutting down, a `200` in the state that had nothing to change. When the control the Member pressed goes with the new state, focus moves to the state line.

### Refusals and no answer

A `409` changes nothing. Its reason stands above the control as a notice. A refused stop puts focus back on Stop Foundry, where the question was; a refused start leaves focus on Start Foundry:

- a start while the host is still shutting down: **Foundry is still shutting down. It can be started once it has stopped.**
- a stop while the host is still starting: **Foundry's server is still starting up. Try stopping it again in a minute.**
- a stop before the host's agent is connected: **Foundry's server has only just started and can't take a stop yet. Try again in a minute.**

A refusal is read only for a reason that change can be refused for; any other `409`, and `400`, `503` or an answer the page can't read, is a change with no answer. Then the page can't tell whether the request reached Foundry: the status is shown as the last check, now possibly out of date, the meaning line says **We couldn't tell whether Foundry got the start request. Check again before trying again.** (or stop), no control is offered, and Check again's confirmed answer brings the controls back; an answer the backend couldn't confirm leaves the line as it is. The same request is never offered until a check lands.

### Focus and announcements

Pressing Stop Foundry puts focus on the question; Keep it running, Escape and a refusal put it back on Stop Foundry. The question goes by itself when the state moves on (another Member stopped Foundry, say, or the confirmed state aged). Refusals are announced as said; the status change that follows a start or stop is announced as any status change is, and a change with no answer is announced in the meaning line's words. When the confirmed state ages away from a focused control, focus moves to the state line, as when an answer takes one away.

### Boundaries

The site's `/api/foundry/server/start` and `/stop` routes and the backend are unchanged (`docs/foundry-backend.md`). Both site environments' backends act on the one host: a Member on the dev site stops the host production shows. No restart, no player counts, no snapshot status, no Foundry Admin surface.

## Foundry Admin, 2026-11-14

Status: asked for by Craig on 2026-11-14: "Build out a foundry admin page to keep admin tasks in separate from the foundry page (move the start/stop to it) which should just have the join and other info." This replaces decision 1 of "Start and stop" above and his earlier "Every player" choice.

- **Where.** Start Foundry and Stop Foundry live only on Foundry Admin at `/foundry/admin`, for Members with the `foundry-admin` grant, the way Minecraft Admin sits beside the Launcher. Its card shows in The VIP Lobby's Admin Tools.
- **Foundry Admin.** The same status card, titled **Start and stop**, with everything "Start and stop" above describes: the controls, the stop's question, refusals, the unsure state and focus. Beside it, **For players** links to the Foundry page with one line saying players see the status and open Foundry from there. The page has no join link of its own.
- **Foundry.** The player page is as first built: Check availability and Join in Foundry, with no controls. Its lead reads **See whether Foundry is up, then open it to join your game.**
- **The site.** A start or stop needs `foundry-admin`; `foundry` alone is refused. Foundry Admin reads the status through `/api/foundry/admin/server`, which needs `foundry-admin` too (`docs/foundry-backend.md`). The backend is unchanged.

## Foundry Admin's own words, 2026-12-11

Status: shipped for [the-lobby #208](https://github.com/CraigDevJohnson/the-lobby/issues/208). Foundry Admin had shown the player page's words, showed a failed stop as a healthy Responding, and pointed at an Open Foundry it does not have. For Foundry Admin only, this replaces the meaning lines in States, decision 3's failed-stop line, the Unavailable line, the refusal notice in "Refusals and no answer" and the For players block in "Foundry Admin, 2026-11-14". The player page's words and behaviour are unchanged.

### What each state means on Foundry Admin

The label, mark and tab title are the player page's, except for a failed stop. The meaning line speaks to the Member who starts and stops Foundry:

| State | Meaning line |
| --- | --- |
| Stopped | Players can't open it until you start it. |
| Starting | It's on its way up. This page checks again every few seconds. |
| Shutting down | It's on its way down. This page checks again every few seconds. |
| Responding | Its join page is answering, so players can open it. Stop Foundry once everyone is done. |
| Not answering | Its server is on, but Foundry's join page isn't answering. Stop Foundry, then start it again. |
| No server | There's no host to start or stop, as happens during a rebuild. Check again once the rebuild is done. |
| Unavailable, link known | That doesn't mean it's down. Players can still try opening it from Foundry's page. |
| Unavailable, no link | That doesn't mean it's down. Try checking again in a moment. |

### A failed stop

When the backend reports a failed stop (`checks.stop` is `failed`) while the server is on, Foundry Admin shows it as a state of its own: **Foundry's stop failed** beside the problem mark, the tabletop's lamp unlit, the tab titled **Stop failed · Foundry Admin · The Lobby**, and the meaning line **A stop sent earlier didn't finish, so Foundry's server is still on. Craig has been alerted. Press Stop Foundry to try again.** Stop Foundry is offered. A screen reader hears **Foundry's stop failed. Press Stop Foundry to try again.** Gone stale, it reads **Foundry's stop had failed**. The player page shows Responding or Not answering and nothing about the stop (#204, below).

### Refusals

A refused start or stop checks the status at once, and nothing else is sent or checked until that answer lands or 12 seconds pass: the control keeps reading **Starting…** or **Stopping…**. The notice is written from what the check shows, so it never contradicts the state on the card:

- The check confirms a state that no longer offers the change (Foundry is starting or shutting down, say): no notice, as the state says why and the control has gone. What was refused is said in the past tense before the new state, in one announcement, such as **Foundry's server was still starting up, so it wasn't stopped. Foundry is starting.** The other two read **Foundry was still shutting down, so it wasn't started.** and **Foundry's server couldn't take a stop yet, so it wasn't stopped.**
- The check still offers the change and its reason has passed: **Foundry was still shutting down a moment ago. It has stopped now, so you can start it.**, **Foundry's server was still starting up a moment ago. It's on now, so you can stop it.** or **Foundry's server couldn't take a stop a moment ago. It can now, so you can stop it.**
- The check still offers a stop, but the host's agent isn't connected (the status's `checks.agent` is anything but `online`): **Foundry's server is on, but it can't take a stop yet. Try again in a minute.**
- The check confirmed nothing: the state reads as possibly out of date, no control is offered, and the notice is the past-tense sentence, so the Member sees why nothing happened.
- The check gave no answer within 12 seconds: the card and its control stay as they were under the same past-tense notice, and the page's own checks start again.

A notice goes with the next status answer, as before, and when the state it was written for ages. It sits inside the card, so it is set off from the meaning line by a 1.5px navy rule rather than framed as a notice. Focus is as before: a refused stop returns it to Stop Foundry while that is still offered, unless the Member has moved it out of the question meanwhile, and when the control goes it moves to the state line. When the check ends in an access problem, the refusal is still said.

### The rest of the card and page

- Start Foundry, Stop Foundry and its question clear Check again's result line.
- Until the first answer the state line says **Checking Foundry…**, and Check again rests as itself, unavailable; only a press reads **Checking…**.
- The time has seconds ("Checked at 7:42:05 PM"), so two checks a few seconds apart read apart. The player page keeps the minute.
- Under 45rem the tabletop is left out and the space above the card and the controls is tighter. At 320×568, Start Foundry's label is in the first screen, with the foot of its face just below it.
- For players is its heading and one line: **Players see this status on Foundry's page and open Foundry from there. They can't start or stop it.**, with "Foundry's page" linking to `/foundry`. No framed control.

Not done here: an "On since" time on Foundry Admin, which #208 left to consider and #265 added (below); a quiet Open Foundry link there, still open; the stop question's grouping and disabled answers, tracked in #199.

## Player page fixes, 2026-12-11 (#204)

Status: fixes for [the-lobby #204](https://github.com/CraigDevJohnson/the-lobby/issues/204). They change the player page's copy, the Open Foundry face and the phone layout's sizes, not its layout order, access rules or the backend. Foundry Admin's own copy is #208's, above.

- **Who starts Foundry.** Stopped tells players that Craig starts it before a game, and to message him if they're expecting one. Not answering says "If this lasts, message Craig." The setup-screen note ends "Message Craig." Foundry Admin keeps its own sentences for both states.
- **Foundry Admin link.** On the player page only, the site's `/api/me` is read once; a Member who holds `foundry-admin` sees **Start it in Foundry Admin** under the meaning line while Foundry is confirmed stopped. It is a text link with a full touch target, not a button face. Any failure to read `/api/me` leaves it out.
- **Open Foundry on a stale state.** Custard only when the last confirmed state was Responding. A stale Stopped, Starting, Shutting down, Not answering or No server keeps it quiet.
- **A failed stop is Foundry Admin's.** The player page never records, shows or announces it.
- **Tab return.** A state doesn't age while its tab is hidden, so a hidden tab's title keeps the last confirmed state. Shown again, the check starts at once; an old state is shown as out of date only if no answer has landed within two seconds, so the card doesn't flash "Out of date" on its way to the same state.
- **Unavailable always says "Tried".** The backend's `unknown` carries its own time, but nothing was confirmed, so "Checked" would contradict "We can't check".
- **Check again.** On both pages it reads Check again until the first answer and Checking… only while a press is on its way. Its result line says only "The status hasn't changed." or "Still no answer.", without a second "Checked" or "Tried" beside the time.
- **Without the link.** Join in Foundry says "We don't have Foundry's link yet. Check again in a moment."
- **Join in Foundry.** The caveat sits above the address. The quiet Open Foundry is as wide as its words; the custard one still fills the column. Open Foundry's place before the first answer draws no frame.
- **Steps inside Foundry.** Their numerals are outlined in navy, so they read apart from the page's filled section tiles.
- **Phones.** Below 45rem the tabletop is 5.5rem wide, so Open Foundry stays in the first viewport at 390x844 while Responding. The order (Check availability, then Join in Foundry) is Craig's and stays; at 320x568 Open Foundry is still below the fold.
- **Tabletop lamp.** Drawn about twice as long along the table's edge, with its rays moved to match, so the lit state reads at the card's size.

## Tell someone, 2026-12-15 (#269)

Only a current **Foundry is responding** check offers **Tell someone** on the player page. A stale check can keep **Open Foundry** in custard, but the message option goes away. Foundry Admin has no message option.

Keep **Open Foundry** and its address together. Below them, a quiet button as wide as its words opens the device’s share sheet. “The table is up” means the join page answered. Players still check inside Foundry for an open game. The message links to `/foundry` on this site. **Include the address** starts unchecked and adds the full join link. Without that link, omit the checkbox.

Cancelling copies nothing. Where sharing is unavailable or refused, **Copy message** copies the text and announces “Message copied.” If the clipboard refuses, the page selects the text for the Member to copy.

## No game open (foundry#108)

Only a confirmed `ready` reading with `checks.no_world` set to `true` hides **Open Foundry**, the address, **Tell someone** and **Copy message**. Remove any selected message too. Keep the URL for a failed or stale check. The next answer without the flag follows the usual rules, even if it names no world. The recap stays independent.

Both pages announce the change and lead the tab title with **No game open**. A failed stop still takes precedence on Foundry Admin. The host times and the stop question follow the same rules as for Responding. The Foundry Cabinet tile keeps its link to the page and reads **No game open**.

## Foundry Admin's stop question, 2026-12-16 (#264)

For [#264](https://github.com/CraigDevJohnson/the-lobby/issues/264), a confirmed `ready` status with `checks.users` adds **Foundry reports 2 connected.** or **Foundry reports nobody connected.** before the question. Without a current count, the question stands alone. Even at zero, the Member must choose **Keep it running** or **Nobody is, stop**.

[foundry#78](https://github.com/CraigDevJohnson/foundry/issues/78) shipped no world field. The player page stays unchanged.

## Foundry stops by itself, 2026-12-24 (#265)

For [#265](https://github.com/CraigDevJohnson/the-lobby/issues/265), Craig chose on 2026-12-24 that the backend stops the host after 60 minutes with nobody connected, and after 60 minutes with no world open. A Member's own stop keeps its question and both answers.

**Foundry Admin.** Under the meaning line, in the checked time's type, a confirmed Responding, Not answering or failed stop shows:

- **On since 7:02 PM**, from `started_at`. On another day it reads **On since Tuesday at 7:02 PM**, then **On since Oct 13 at 7:02 PM**.
- **Stops by itself around 11:40 PM if nobody joins**, from `idle_stop_at`, rounded up to five minutes because the stop comes at the backend's next look after that time.

Each line needs its own field. Once the idle stop's time passes, its line goes, also while the page is open: the stop may be moments away or may not come. Both lines go when the state is stale or unconfirmed. A screen reader finds them in the card, but the page does not announce them.

**Player page.** Stopped and Responding each say once **Foundry stops by itself after an hour with nobody in it.** The page never gives the time or says who is connected. On phones the space above Check availability is as tight as Foundry Admin's, so Open Foundry stays in the first screen at 390x844.

Not done here: a "Keep it on until …" control.

## The recap, 2026-12-25 (#402)

Status: decided by Craig on 2026-12-25 for [the-lobby #402](https://github.com/CraigDevJohnson/the-lobby/issues/402). Craig tried a model of the page on 2026-12-24, then took the recommendation on all four questions. [ADR 0023](../../docs/adr/0023-foundry-recap-in-the-site-table.md) and the package comment of `internal/recap` hold the record and its routes.

On the player page only, this section supersedes:

- the Scope line in Craig's brief, where it keeps the page to checking availability and opening Foundry
- "Foundry's door, not its dashboard" in the direction contract's THESIS, where it leaves room only for the status and the way in
- "The player page is as first built" in "Foundry Admin, 2026-11-14"

"Scope and implementation boundaries" said that the player page shows the status and the way in. It now names the recap too.

The page still refuses server controls, player counts, a "game ready" claim, a campaign picker and backups. Foundry Admin is unchanged.

### Decisions

1. **Who writes.** The Owner names one group and its one writer on Lobby Admin. The writer needs only the `foundry` grant. (Alternatives put to Craig: the writer adds the players, or Craig does it with a command and no screen.)
2. **When the writer can no longer write.** The published card is withdrawn at that moment. When the Owner names another writer, or removes the Member, the draft goes too. (Alternative: the card stays up for the next writer to withdraw or replace.)
3. **What a withdrawal keeps.** The site deletes the withdrawn card and keeps only the draft. (Alternative: keep the card for the writer to put back.)
4. **How many groups.** One now, in a record of its own, so that a second can follow. (Alternative: several from the start.)

### Where it stands

The recap comes after the two-column workspace, in the markup and on the screen, at every width. Nothing above it changes size or place. It is not a step, so it has no number tile. It is there whatever Foundry is doing: stopped, starting, responding or out of reach. It leaves the screen with the workspace during an access problem, and comes back with it.

The recap is its own request. It never delays or changes the status, **Open Foundry** or **Tell someone**. The page reads it when it loads and when its tab is shown again. The prerendered page holds nothing of it.

**Open Foundry** stays the page's one custard control. The recap's controls are quiet, apart from **Yes, withdraw** in the Ink face.

### What a player sees

| The recap | What the page shows |
| --- | --- |
| On its way, no card, or a Member outside the group | Nothing. The page is as it was before the recap. |
| Published | **Previously on…**, then a line such as **Session 11 · played Sat, Dec 12 · 12 days ago**, then **Last decision**, **Current objective** and **Open question**. |
| Failed, or no answer within 12 seconds | **Previously on…** and **We couldn't load the recap just now. You can still check Foundry's status.** Every Member with `foundry` gets the same note, and it names no group. |
| Failed after a card was shown | The card stays, and the page says nothing. |
| Refused (`401` or `403`) | Nothing. The status request speaks for access. |

The age counts from the Member's own calendar day: today, yesterday, days up to 13, weeks up to 59 days, then months. A date in the future has no age.

### What the writer sees

Below the players' card, **Write the recap**, with this note: **Only you see this part, as the writer for your group. Players get the card after you publish it and lose it when you withdraw it.** The page asks for the draft only after the recap answer says that this Member is the writer.

- **The form.** **Session**, **Date played** and the three texts of the card. A text takes 240 characters. When 40 or fewer are left, a small line under it says how many. It is not announced.
- **What your group will see.** The preview is drawn by the component that draws the players' card, from the draft the site last answered. An empty part reads **Not written yet**.
- **The standing line.** It says where the card stands, with the time in the writer's own time. Beside it are **Publish** and **Withdraw**.

| Where the card stands | Standing line | Controls |
| --- | --- | --- |
| Never published | **Not published. Your group sees no recap.** | Publish |
| Published, draft the same | **Published at 7:42 PM. Your group sees exactly this.** | Withdraw |
| Published, draft changed | **Published at 7:42 PM. Your group still sees that card, without the changes in your draft.** | Publish, Withdraw |
| Withdrawn | **Withdrawn at 7:42 PM. Your group sees no recap. Only your draft is kept, and publishing sends it as the preview shows.** | Publish |
| Withdrawn, and the draft is empty | **Withdrawn at 7:42 PM. Your group sees no recap.** | Publish |

A writer named after the card came down starts at the last row. The site deleted the draft of the writer before them, so the line says nothing of a draft that is kept.

Publish reads **Publish these changes** over a published card, **Publish session 12** when the draft has a session, and **Publish** otherwise.

### Saving

Typing saves the draft 0.8 seconds after the last keystroke, one save at a time. The line under the form reads **Saving…**, then **Draft saved.** Publish waits for the last save, so the preview and the published card can't differ. Over a published card it is there, and unavailable, from the first keystroke, so it never appears under a press meant for Withdraw.

- **A failed save** says **We couldn't save your draft. Your words are still here.** and offers **Try again**.
- **A draft changed somewhere else** says **Your draft was changed in another tab or on another device. The preview shows that saved draft. Your words here aren't saved.** The writer chooses **Use the saved draft** or **Save my words over it**. When the two hold the same words, the page asks nothing.
- **Leaving with unsaved words**, by a link, a reload or **Sign out**, brings the browser's own question.

### Publishing and withdrawing

- **Withdraw** asks in place, as Stop Foundry does: **Withdraw the recap? Your group will see nothing, and only your draft is kept.** The answers are **Keep it published**, first, and **Yes, withdraw**. Escape keeps the card.
- **An incomplete card** says **Not published. Still to fill in:** and names the parts in the form's own words.
- **A refused change** says **That didn't work. Nothing was published.** or **Nothing was withdrawn.** If the draft was replaced meanwhile, the page asks the writer to read the preview first.
- **A lost answer** has the page read the draft again before it says anything. If that read fails too, the page says **We couldn't tell whether that worked. Check the recap before you try again.** and offers only **Check the recap**.
- **A writer who is no longer the writer** loses the writer's part. The players' part stays, and the page says once **This page can no longer write the recap.** If words were unsaved, it adds **The changes you hadn't saved are gone.**

### Focus, announcements and sizes

Focus moves to the standing line after a publish, a withdrawal or a refusal. Pressing **Withdraw** puts focus on the question, and **Keep it published** and Escape put it back on **Withdraw**. When any other control the writer pressed goes, focus moves to the line that says what happened. It stays where it is when the writer has moved on to something else, such as the form. The recap has a status region of its own, because each status announcement replaces what the page's shared one says. It says how a save ended, and says **Draft saved.** once until a save ends another way.

Controls are at least 2.75rem tall. The form and the preview sit side by side above 45rem and stack at 45rem and narrower, form first. **Session** and **Date played** share a row, and stack at 24rem and narrower. Nothing scrolls sideways from 320px up, also at 32px text.

### Boundaries

The page has no list of past recaps, no history of a card, no formatting and no names of who wrote or read one. A Member who can't see a card is told nothing about a group. The Owner names the group on Lobby Admin, which this document does not cover.
