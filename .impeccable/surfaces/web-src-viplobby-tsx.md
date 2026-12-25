---
version: 1
slug: "web-src-viplobby-tsx"
primary_target: "web/src/VipLobby.tsx"
related_targets: ["route:/lobby/admin","web/src/lobby/Admin.tsx"]
---

# The VIP Lobby design brief

Craig approved access, grouping, and state behavior on 2026-10-08. On 2026-11-11, Craig selected **Arcade Cabinet** from five overdrive variants, and the same day chose **Attract Mode** from three overdrive directions to bring it to life. The accepted layout is implemented in `web/src/VipLobby.tsx` and `web/src/styles.css`; its living cabinet adds `web/src/useCabinet.ts`, `web/src/CabinetArt.tsx` and `web/src/cabinet.ts`. On 2026-12-24, Craig asked for one live line on each granted Tool's tile (#280), which amends this brief's rule against server status: see [Live lines](#live-lines-2026-12-24). Issue #241, built the same day, puts one control on the Let’s Plan Soccer tile, which amends its rule against Tool-specific operations: see [Next games](#next-games-2026-12-24). On 2026-12-23 he asked for the marquee's idle chase back, and on 2026-12-25 he said yes to a control that pauses it (#334): see [Attract Mode](#attract-mode).

Target: the signed-in state of `/`. Mode: Operate. This extends the confirmed [landing-page brief](route.md) and [product context](../../PRODUCT.md).

## Job and outcome

A Member arrives to recognize and open a Tool they can use. The VIP Lobby replaces the large public welcome with a compact, useful collection. Its name and Local Co-op identity are already confirmed.

Success is one clear open action per destination, with no inaccessible Tools to sort through. The current maximum is seven names; the design must also work with Let's Plan Soccer alone.

## Access and grouping

Craig confirmed both rules on 2026-10-08: Let's Plan Soccer always appears for every Member, and granted Admin Tools belong in a separate section.

| Section | Display order and eligibility |
| --- | --- |
| Your Tools | A to Z: Foundry, Let's Plan Soccer, Minecraft Launcher, then Wish Lists. Let's Plan Soccer always; each of the others when the Member has the corresponding access. |
| Admin Tools | A to Z: Foundry Admin, Lobby Admin, then Minecraft Admin, each only with its own grant. Hide the entire section when none is granted. |

On 2026-12-25 Craig chose A to Z by the name a Member reads, for both sections and for the lists that follow this order: Lobby Admin's checkboxes and the invite email (#336). No Tool is an exception, so Foundry comes before Let's Plan Soccer. For a Member with every Tool, Foundry Admin falls under Foundry and Minecraft Admin under Minecraft Launcher wherever the cabinet has three or four columns.

Public Let's Plan Soccer access does not grant its extra Member features. Remembered teams and Connected calendar still require the relevant grant. An admin grant brings the Tool it runs: Minecraft Admin gives Minecraft Launcher and Foundry Admin gives Foundry, never the reverse. Craig chose this on 2026-12-25 (#356), which reverses the rule approved on 2026-10-08. Lobby Admin, added on 2026-11-15, is the Owner's access-management screen and appears only with its own `lobby-admin` grant.

Only expose destinations that are ready to use. The [original Grouped Cards preview](../mocks/decision/vip-round1-cards.png) assumes one Member can use all five planned Tools; it remains a historical grouping example, not the current visual reference or a claim that those Tools are implemented. Its [prompt record](../mocks/decision/vip-round1-cards.png.json) preserves the reference image and generation provenance.

## Selected layout

**Arcade Cabinet** keeps both Tool groups in one pale seafoam enclosure. A compact navy header contains the identity, which reads The VIP Lobby here as in every signed-in Member's header (#333), a pale Pause lights control (#334), a pale link to Your devices and a pale Sign out control (#275). The centred title uses Rubik 760 at up to 4.6rem, with no line beneath it (#335). Nothing between the title and the cabinet changes with the state, so the cabinet doesn't move when the Tools arrive. On a window under 50rem tall the title shrinks with the height, to no less than 2.375rem, and the space around it tightens.

The cabinet, header, and footer content share a 67rem maximum width. Tiles use an auto-filling grid with a 12rem minimum column width and 0.875rem gaps, so both sections share the same columns and Admin Tools line up under Your Tools. Each seafoam tile pairs the full Tool name in bold Rubik, centred in the tile, with its glyph and a custard Open control, full width above 35rem. The Let’s Plan Soccer tile also carries its tagline, **Link. Plan. Score**, under the name, until its live line takes that place. Section labels are 1.25rem at weight 650 with a navy rule underneath. The grid keeps its order after filtering and a single tile fills the row.

Local Co-op's navy outlines and type, seafoam surfaces, and custard controls with coral bases carry the design. The navy footer holds a custard Privacy link and the decorative 40px robot. Glyphs are 3.75rem on desktop and 3rem at 40rem and below.

Keep the recognizable glyphs and full labels together, especially for Minecraft Launcher versus Minecraft Admin and Foundry versus Foundry Admin. The signature interaction is the living cabinet: picking a tile closes a navy selector around it, plays its glyph's move, races the marquee and leans the deck's joystick; pressing Open keeps its tactile sink, flashes the marquee and grows the tile into a launch screen while the Tool loads. The layout introduces no activity feed, recent-use history, search, personalization controls beyond Pause lights in the header, or Tool-specific operations beyond Next games on the Let’s Plan Soccer tile, and no server status beyond the one read-only line on a granted Tool's tile.

## Attract Mode

Craig chose this direction on 2026-11-11, quoted as offered: "Stays in the flat Local Co-op drawing style. A marquee of custard bulbs frames the title, idles in a slow chase and races when you pick a Tool. A chunky navy selector glides between tiles on hover, focus or arrow keys, like a joystick cursor. Each glyph has its own move: the calendar flips a page, the cube spins, the F stamps and the admin gears turn. A drawn control deck's joystick tilts and its buttons press. Open zooms into the Tool while the page loads, with no added wait, and the footer robot reacts."

The marquee idles in that slow chase while the Tools are on screen and nobody acts. The first build left it out, because motion that starts on its own and lasts more than five seconds needs a way to pause it (WCAG 2.2.2) and the page had none. Craig asked for the idle chase back on 2026-12-23 (#334), and on 2026-12-25 he said yes to a pause control. The page now carries that mechanism, as WCAG's technique G186 describes it: a control at the top of the page that the keyboard reaches before the marquee and the tiles.

- CONTROL: one quiet button in the header, before Your devices and Sign out, whose label is what it will do: **Pause lights**, then **Play lights**. It shows in every state of the lobby, so the header doesn't shift when the Tools arrive. The device remembers the choice, and no server is told. It is on this page only.
- PAUSED: no bulb moves, for a pick, the Tools' arrival or Open. The selector, the glyph moves, the joystick, the host and the launch screen still answer.
- AT REST: the lights also rest while access is checked, after a failed check, while the marquee is out of view and while the Next games sheet is open, which covers the control. Under reduced motion they never move, so the control isn't shown.

The build adds three small things the option did not name: the tiles rise into place as the Member's Tools arrive (fully drawn from the first frame), the marquee races on that arrival, and the host greets the first pick after 12 seconds without one, as well as jumping when Open is pressed. [DESIGN.md](../../DESIGN.md) records the measurements and timings under "The living cabinet".

## Live lines, 2026-12-24

Craig asked on 2026-12-24 for each granted Tool's tile to say how its Tool is now, before anyone opens it (#280). One short, read-only line per granted Tool is allowed on this page. It never blocks the tiles. The rest of the list above is still out: no count, no "New" line, no feed and no control on the tile. [Next games](#next-games-2026-12-24) is the one exception to that last rule.

| Tool | Its line |
| --- | --- |
| Let's Plan Soccer | The next game of the Member's Remembered teams, such as "Next game Tue 7:15, Field 3", in Boise time. A game six or more days away also gives its date, "Next game Thu 31 Dec 7:00, Field 4". For a team that has moved to its next Session, a game left in the Session before counts too. |
| Minecraft Launcher | The Worlds that are running, such as "Survival and Creative are running", or else the ones that are starting, or else "All Worlds off". |
| Foundry | "Up", "Off", "Starting" or "Stopping". |

- PLACE: under the Tool's name, where a tagline goes, in the tagline's type. A line takes the tagline's place. It has no icon, dot, colour or motion of its own, so the words carry the state.
- ORDER: the tiles, their Open controls and the arrival motion come first. The page asks for the lines once the Tools are on screen, and all of them arrive together.
- TRUTH: a line says only what the Tool's backend confirms. Without that there is no line, and the tile doesn't say why: the Tool's own page does.
- HEARD: one hidden status, there before the lines are, reads each Tool's name and line once, and again only when a line changes. The Open link's name stays as it was, and focus doesn't move.

## Next games, 2026-12-24

Issue #241 asks for one action on the VIP Lobby's soccer card that shows a Member the games of all their Remembered teams on the next seven Boise dates, without building a calendar. It is the one control a tile has beside Open, and the one Tool-specific operation on this page. It reads and never writes.

- WHO: a Member who holds the Let’s Plan Soccer grant. Every other Member sees the tile as it was, with Open alone. `collectionFor` in `web/src/tools.ts` decides it, once, from the access check.
- CONTROL: a quiet button named **Next games**, between the Tool's name and Open, so the reading order, the Tab order and the order on screen agree, and the Opens of a row stay level. It is not a second Open: Open stays the tile's custard control and its hit area stays the whole tile, with Next games above it.
- SHEET: one press, Enter or Space opens a sheet over the cabinet, a modal dialog named Next games. The cabinet stays where it is, so no tile moves. The sheet hangs from the top of the window, so the games that arrive don't move its title. The title takes focus, then Close. Escape, Close or a press outside closes it, forgets what it read, and puts focus back on Next games.
- WEEK: today in Boise and the six dates after it, whatever zone the device is in. Each date that has a game is headed like a cabinet section, "Today, Thu 24 Dec", "Tomorrow, Fri 25 Dec", then "Sat 26 Dec". Under it, each game is a small seafoam tile in kickoff order: the kickoff first and largest, then the field, then both Teams. A game two Remembered teams share shows once. Two games at one time both show, in field order. A finished game is left out. A last line says the kickoffs are in Boise time.
- ASKED: nothing until the press. Then the Remembered teams once and each Team ID's schedule once, four at a time, because the site takes five requests at once and a Member's ten Remembered teams can hold 20 Team IDs. A team that has moved to its next Session has two: the newest, and the one from the Session before, which may still have games (#381). The newest are asked for first. Retry asks only for what failed. A read with no answer after 12 seconds counts as failed.
- SAID: one status line under the title tells the outcomes apart, and a screen reader hears it once when the answer is in.

| Outcome | The line, and what goes with it |
| --- | --- |
| On its way | "Checking your Teams’ games…" with the three dots. Games already read stay on screen during a Retry. |
| No Remembered teams | "You have no Remembered teams yet." and a quiet link, Open Let’s Plan Soccer. |
| Every Team read, no game | "No games listed from Thu 24 Dec to Wed 30 Dec." Only this outcome says the week is clear. |
| Every Team read, games | "3 games from Thu 24 Dec to Wed 30 Dec." and the days. |
| Some Teams not read | "Verify Quails couldn’t be read, so games may be missing. 2 games found so far from …" A panel names each Team with why, and one Retry. The Team of a Session before is named as one, "Verify Quails (previous Session)". If the league no longer lists that one, it has no games left and counts as read. A newest Team the league no longer lists also gets a quiet link, Open Let’s Plan Soccer, where its current Team ID is found. The games that were read show under it. |
| No Team read | "… couldn’t be read, so your games from … aren’t known yet." with the same panel. |
| Remembered teams not read | "Your Remembered teams couldn’t be read just now." and Retry. |

- GONE: a sign-out, another Member, the grant taken away or a failed access check takes the control and an open sheet away, and an answer still on its way puts nothing back. Focus that was in the sheet goes to the heading of what is then on screen.
- NOT HERE: picks, a calendar, a count on the tile, results of finished games, and any change to the soccer live line, which still names the one next game.

## States and ranges

- **Checking access:** show a stable, labelled loading state without private Tool names. Public `/soccer` remains available independently of sign-in.
- **Normal access:** show Let's Plan Soccer and the eligible private entries. The all-five example is the current largest planned collection, not a fixed number of slots.
- **No grants:** a Member Craig has given no Tools sees Let's Plan Soccer normally and a short line saying Craig hasn't given them any Tools yet. A Member whose only grant is Let's Plan Soccer, or whose grants are for Tools not ready yet, sees Let's Plan Soccer without it. Omit the Admin Tools section.
- **Access check fails:** show a plain error and Retry. A check with no answer after 10 seconds fails too. A Retry that fails again says it checked just now, and from the second one it also suggests signing out and in again, or letting Craig know. Do not treat failure as an empty collection or reveal previously authorized private entries as if access were confirmed.
- **Lines on their way:** the tiles are whole and Open works. Each shows its tagline, or nothing under its name, until the lines arrive, which takes up to six seconds.
- **A backend is down or slow:** that Tool has no line and its tile stays as it was. The other Tools' lines still show, at six seconds at the latest.
- **No line:** Wish Lists and the Admin Tools have none. Let's Plan Soccer has none without a Remembered team or a game to come, and Minecraft Launcher and Foundry have none in a state their backend can't confirm. The tile shows its tagline or nothing.
- **Coming back to the page:** the lines on screen stay until the new ones arrive. A Tool whose line can't be read again loses it. A failed access check, a sign-out or another Member takes every line away.
- **Access changes:** re-render the permitted collection when updated access is known. A removed grant must not remain usable through a stale screen; the server checks every protected action.
- **Sign-out or expiry:** return to the public welcome and remove private Tool content. Preserve the recovery behavior described in the parent brief for sign-in failures.

Do not add locked cards, unavailable future placeholders, upgrade language, request-access controls, or totals that count hidden Tools.

## Interaction and responsive behavior

Use standard links and buttons. Each Tool tile expands the hit area of its Open link and provides one keyboard target with an accessible name that identifies the Tool. The Let’s Plan Soccer tile of a Member who holds its grant has a second target before it, Next games. Pause lights and Sign out are secondary header actions and Privacy remains a quiet footer link.

Tab visits the tiles in order. Arrow keys also move between tiles, like a joystick: left and right stay in the row, up and down go to the next row that way even when it holds one tile, and an arrow with no tile that way scrolls as usual. With the cabinet's script running, its selector is the focus cursor and the tile's own ring steps aside; without script, or in forced colours, the ring outlines the focused tile. The tile with Next games has two stops, so there each control shows its own ring and the tile shows none. A page scrolled by the keyboard or assistive technology under a resting pointer does not move the selector off the focused tile, and while the script runs only the picked tile takes the leaf-mid fill. Open navigates at once. The launch screen only decorates the wait: it never delays or replaces the navigation, skips clicks that open a new tab or window, takes the focus so assistive technology hears "Opening" and the Tool's name (its drawing stays hidden), and makes the lobby underneath inert while it shows. Escape, a back/forward restore, the opened Tool disappearing, or 8 seconds without a navigation hand the lobby back, with focus where it was.

On narrower screens, let the grid reduce its columns and finish with one tile per row. Above 35rem, tiles have a 13rem minimum height, and each of Your Tools keeps room for three rows under its name, so nothing moves when a line fills in. At 35rem and below, each tile is one row, the glyph beside the name and Open at its end, and its height follows the content, a line that wraps included. Open drops below the name only when the name's longest word leaves it no room, and at 22rem and below it always takes a row of its own. A tile with Next games gives its glyph and name the first row and its two controls the second, Next games taking the room Open leaves, and at 22rem and below each control has a row. Open controls remain at least 3rem tall. Keep Your Tools before Admin Tools and allow long names to wrap.

Keep focus visible and distinct, text contrast sufficient, and decorative glyphs or character art out of the accessibility tree when adjacent text already names their purpose. Motion answers the Tools arriving, a pick or a press and settles within 2.5 seconds. The marquee's idle chase is the one motion that goes on, until Pause lights stops it. Motion never delays the collection or a navigation, and stops entirely under reduced-motion preferences. These are acceptance conditions to verify during implementation, not completed accessibility tests.

## Lobby Admin, 2026-11-15

Craig asked on 2026-11-15 for an admin page for managing The Lobby, its Members and their grants included, with any other admin actions that could be added. Target: `/lobby/admin`, for the `lobby-admin` grant (ADR 0013). Mode: Operate. It extends Minecraft Admin's world rather than starting one: the same header, card shell, rows, quiet buttons, status line and problem panels, with one custard control.

- JOB: the Owner sees who can sign in to this environment and what each Member can open, and changes that without a terminal: tick or untick a Tool, invite someone, remove someone, or sign out a lost phone.
- MEMBERS: one card, a row per Member, the Owner first and then A to Z. Each row names the address (a navy "You" tag on the Owner's own), when they were added and when they were last here on how many devices, then their Tools as checkboxes in two groups, Your Tools and Admin Tools, in the VIP Lobby's order. A tick saves at once, one change at a time, and a status line inside that row says what it did; the line under the list speaks only when the row is gone, after a Remove or when the Member was already removed elsewhere. An outcome stays while a newer list shows that Member's row as the change left it (their Tools and devices, or no row after a Remove), and ends when their row changes, another change starts or an invite is typed. A row's question closes once the row is gone, Remove's once the Member can't be removed, and a sign-out's once there is nothing left to sign out. Before a line or question that has focus goes, focus moves to that Member's address while they have a row, or else to the page's title. Changed on 2026-12-11 (#206): Lobby Admin has no box, anyone's. A Member who holds it has a line in their row ("You hold Lobby Admin, which only the Owner command gives or takes." on the Owner's own), and the site refuses a change to it from the page (ADR 0013). Grants the page has no box for are named, not dropped.
- ACTIONS: Sign out everywhere (Sign out my other devices on the Owner's own row) and Remove, both quiet, right after the address. Each asks in place, one question to a row at a time, with the safe answer first and the irreversible one after it in the Ink face. Remove says everything it ends and deletes ("Remove NAME? This ends their access to their Tools and deletes their personal wish list, connected calendars, remembered teams and any Member link. It can’t be undone.") with Keep and Yes, remove. Sign out everywhere asks "Sign out NAME everywhere? They’ll need to sign in again on each device." and Sign out my other devices "Sign out your other devices? This one stays signed in.", both with Keep them signed in and Yes, sign out.
- BROUGHT, added 2026-12-25 (#356): Minecraft Admin brings Minecraft Launcher, and Foundry Admin brings Foundry. While the admin Tool is ticked, the other box stays ticked, dimmed and still reachable by keyboard, and a line across that section's boxes says why: "Foundry comes with Foundry Admin, so it stays ticked." A tick that gives both names both ("NAME can open Minecraft Admin and Minecraft Launcher now."), and one that gives only the admin Tool names it alone. When Minecraft Launcher came with it, the row asks for their player as for a tick of its own. Taking the admin Tool says what stays: "NAME can’t open Foundry Admin any more. They can still open Foundry." In the invite, unticking the admin Tool takes back what it brought, since nothing is saved yet.
- INVITE: a second card with the address field in the search's style, the Tools as checkboxes in the same two groups, and Add Member as the page's one custard control. An address already listed is answered before anything is sent ("NAME is already a Member.") with Go to their row, which moves focus to it; the answer clears when the list's rows change. An add emails the new Member their invite where the site sends email (ADR 0014, #101) and says which happened: "NAME is a Member. Their invite is on its way by email. To send it another way too:", "NAME is added, but the email didn’t send. Send them this:", or, where nothing is sent, "NAME is a Member. Send them this:". The line to send and a quiet Copy invite show in every case; the Member record is the whole invite (ADR 0013). Email invite sends it again (below).
- COPY INVITE AGAIN, 2026-12-18 (#240): a quiet Copy invite, named for the Member ("Copy invite for NAME"), sits in the row of anyone but the Owner whom the list reports signed in on no device, between their address and their Tools. It sends nothing: the line is made on the page from the Member's address and this page's address, and the page never says they haven't signed in before, only that no device is signed in now. Where the clipboard can't be written, the line is selected under the row's address with the add's own wording. What it said ends when the list's rows change, and the button goes once the Member has a device or no row. If it had focus, focus moves to that Member's address, or to the page's title when the row has gone. While the add's result shows an invite, that Member's row has none, so each person has one Copy invite.
- EMAIL INVITE, 2026-12-25 (#357): a quiet Email invite, named for the Member ("Email invite to NAME"), sits right after every Copy invite, in the add's result and in rows, where the site sends email. It replaces the earlier rule that there is no Resend button. One press sends the invite email again with the Tools they hold now; it asks nothing first and has no limit. It reads "Sending…" while the email is on its way, and it is the one change on its way, so every other control waits. The outcome is said where it was pressed: in the add's result, in place of its first line, or in that Member's row. "The invite to NAME is on its way by email.", "The email to NAME didn’t send. Try again, or copy the invite and send it yourself." or, when no clear answer came, "We couldn’t tell whether the invite to NAME was sent. If you email it again, they may get it twice." Focus stays on the button. It goes when Copy invite goes, and focus moves as it does there.
- MINECRAFT, added 2026-11-15 (#100): only for someone who also holds minecraft-admin. With Minecraft Launcher ticked, the invite asks for an optional Minecraft player (edition, then the name) in Minecraft Admin's Players style, and its outcome follows the invite line. A tick that grants Minecraft Launcher asks in the row's question slot "Add their player name to the allowlist?" with Add to allowlist and Not now, both quiet; a name the allowlist refused at invite is asked for there again. A refused name leaves the question open with what was typed and says why under it. Taking Minecraft Launcher away, or removing a Member who held it, says a player on the allowlist stays there until removed on Minecraft Admin, linked for someone who can open it. An invite with Minecraft Launcher and no player says the player still needs adding there. Nothing about a player is stored.
- SITE, added 2026-11-15 (#98): a third card under Invite, named Site: the address and which environment it is, a row per Tool backend (Answering, Not answering, Not set up), Google and iCloud calendars (Offered, Not set up), the running version (short commit, when it was committed, and ", with local changes" when that applies), and a quiet Check again with a status line.
- LAYOUT, 2026-12-11 (#206): from 75rem Members take the wide column and Invite and Site stand beside them; narrower, the cards stack and Members starts with a link to Invite a Member. Site also stays under a problem panel, when the page can't check access or read the Members. The reading order is the order on screen at every width.
- NOT HERE: a Member's soccer data (#99, closed as not planned: Members manage it themselves, and Remove clears it).



The following records the original 2026-10-08 implementation-discovery scope. The 2026-11-11 selection covers the visual treatment.

This remains a web interface using the accepted React/TypeScript/Vite and Go/Chi architecture. The server determines access; client-side filtering is presentation, not authorization. Tool interiors, new invitations flows, infrastructure, deployment, and production cutover are outside this shaping task.

The current trial exposes role, email, and a grant array through [the identity endpoint](../../internal/web/web.go). It does not provide a display name, avatar, recency, or service-health data. The eventual implementation must distinguish access-check failures from normal signed-out state and safely handle an empty or omitted grant list; the trial cannot yet support every planned state correctly.

Before implementation, resolve the exact per-Tool grant identifiers, configured destinations, release readiness, final fonts and icon assets, and behavior when an accessible Tool is unavailable. Do not infer those values or new Tool behavior from the mockup. The selected layout needs responsive and state verification in the eventual working interface. Shape creates no application code, DESIGN.md, or implementation direction contract.

## Direction contract

Development-only build contract, first recorded 2026-10-08 and updated 2026-11-11 for Arcade Cabinet and Attract Mode. The [design system](../../DESIGN.md) records the current visual treatment.

- THESIS: A working launcher with the feel of a living Local Co-op arcade cabinet that answers every pick and press, and keeps its marquee lights chasing when left alone, until the Member pauses them.
- OWN-WORLD: Navy field, a marquee of custard bulbs around the title, pale cabinet, seafoam launch tiles with 2px navy outlines, a navy selector, custard Open controls on a coral base, and a seafoam control deck with a joystick and two buttons. The 40px robot stays in the footer.
- STORY: A Member recognizes the Tools they can use, in Your Tools then Admin Tools, picks one, and opens it.
- FIRST VIEWPORT: A compact header, the centred title in its marquee, and the cabinet with Your Tools first. Admin Tools appear below when granted and ready. The footer holds Privacy.
- FORM: Arcade Cabinet, selected from five overdrive variants on 2026-11-11, brought to life with Attract Mode, chosen from three overdrive directions the same day (seed: none, pinned by that choice). Each tile is the hit area for its Open link.
- FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
