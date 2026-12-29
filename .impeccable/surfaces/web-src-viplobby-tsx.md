---
version: 1
slug: "web-src-viplobby-tsx"
primary_target: "web/src/VipLobby.tsx"
related_targets: ["route:/vip","route:/lobby/admin","web/src/lobby/Admin.tsx"]
---

# The VIP Lobby design brief

Craig approved access, grouping, and state behavior on 2026-10-08. On 2026-11-11, Craig selected **Arcade Cabinet** from five overdrive variants, and the same day chose **Attract Mode** from three overdrive directions to bring it to life. The accepted layout is implemented in `web/src/VipLobby.tsx` and `web/src/styles.css`; its living cabinet adds `web/src/useCabinet.ts`, `web/src/CabinetArt.tsx` and `web/src/cabinet.ts`. On 2026-12-24, Craig asked for one live line on each granted Cabinet's tile (#280), which amends this brief's rule against server status: see [Live lines](#live-lines-2026-12-24). Issue #241, built the same day, puts one control on the Let’s Plan Soccer tile, which amends its rule against Cabinet-specific operations: see [Next games](#next-games-2026-12-24). On 2026-12-23 he asked for the marquee's idle chase back, and on 2026-12-25 he said yes to a control that pauses it (#334): see [Attract Mode](#attract-mode).

Target: `/vip` (reached directly or by `303` redirect from `/` and `/lobby` when a Sign-in session cookie is present; ADR 0024). Mode: Operate. This extends the confirmed [landing-page brief](route.md) and [product context](../../PRODUCT.md).

## Job and outcome

A Member arrives to recognize and open a Cabinet they can use. The VIP Lobby replaces the large public welcome with a compact, useful collection. Its name and Local Co-op identity are already confirmed.

Success is one clear open action per destination, with no inaccessible Cabinets to sort through. The collection ranges from Let's Plan Soccer alone to four tiles.

## Access and grouping

On 2026-12-26 Craig chose one collection under **Your Cabinets** (#338, #442). This replaces the separate section for admins from 2026-10-08 and the temporary admin tiles in the Minecraft and Foundry briefs. Keep the order Craig chose on 2026-12-25 (#336). List the ready destinations A to Z by the name the Member reads.

| Tile | Who sees it | Where admin controls appear |
| --- | --- | --- |
| Foundry | Members with `foundry` | Start and Stop on the status card with `foundry-admin` |
| Let’s Plan Soccer | Every Member | None |
| Minecraft | Members with `minecraft` | The Admin tab with `minecraft-admin` |
| Wish Lists | Members with `wish` | None |

Each private tile needs its own grant. An old record with only an admin grant still opens its admin address directly. It adds no tile. Lobby Admin keeps its two checkbox groups, Cabinets and Admin access, in catalog order. Invitations list each Cabinet once, with a note on its line for admin access. Manage Lobby has its own block for Members with `lobby-admin`.

Public Let's Plan Soccer access does not grant its extra Member features. Remembered teams and Connected calendar still require the relevant grant. An admin grant brings the Cabinet it runs: Minecraft Admin gives Minecraft and Foundry Admin gives Foundry, never the reverse. Craig chose this on 2026-12-25 (#356), which reverses the rule approved on 2026-10-08. Lobby Admin, added on 2026-11-15, is the Owner's access-management screen and appears only with its own `lobby-admin` grant.

Only expose destinations that are ready to use. The [original Grouped Cards preview](../mocks/decision/vip-round1-cards.png) shows the five tiles planned at the time; it remains a historical grouping example, not the current visual reference or a claim that all five are Cabinets. Its [prompt record](../mocks/decision/vip-round1-cards.png.json) preserves the reference image and generation provenance.

## Selected layout

**Arcade Cabinet** holds one collection in a pale seafoam enclosure. The compact navy header reads The VIP Lobby, Pause lights, Manage Lobby, Your devices, Sign out (#333, #334, #442, #275). Only this header shows **Manage Lobby**, and only after the access check confirms `lobby-admin`. It uses the same pale text and underline as **Your devices** and wraps with it. It opens `/lobby/admin` directly, without a glyph, live line or launch screen.

The centred title uses Rubik 760 at up to 4.6rem, with no line beneath it (#335). Keep the space between the title and the cabinet the same in every access state. On a window under 50rem tall the title shrinks with the height, to no less than 2.375rem, and the space around it tightens.

The cabinet, header, and footer content share a 67rem maximum width. Tiles use an auto-filling grid with a 12rem minimum column width and 0.875rem gaps. Each seafoam tile pairs the full Cabinet name in bold Rubik, centred in the tile, with its glyph and a custard Open control, full width above 35rem. The Let’s Plan Soccer tile also carries its tagline, **Link. Plan. Score**, under the name, until its live line takes that place. Set **Your Cabinets** at 1.25rem, weight 650, with a navy rule underneath. The grid keeps its order after filtering and a single tile fills the row.

Local Co-op's navy outlines and type, seafoam surfaces, and custard controls with coral bases carry the design. The navy footer holds a custard Privacy link and the decorative 40px robot. Glyphs are 3.75rem on desktop and 3rem at 40rem and below.

Pair each destination’s glyph with its full name. Admin access leaves the glyph and name unchanged. The signature interaction is the living cabinet: picking a tile closes a navy selector around it, plays its glyph's move, races the marquee and leans the deck's joystick; pressing Open keeps its tactile sink, flashes the marquee and grows the tile into a launch screen while the Cabinet loads. The layout introduces no activity feed, recent-use history, search, personalization controls beyond Pause lights in the header, or Cabinet-specific operations beyond Next games on the Let’s Plan Soccer tile, and no server status beyond the one read-only line on a granted Cabinet's tile.

## Attract Mode

Craig chose this direction on 2026-11-11, described here in the current terminology: "Stays in the flat Local Co-op drawing style. A marquee of custard bulbs frames the title, idles in a slow chase and races when you pick a Cabinet. A chunky navy selector glides between tiles on hover, focus or arrow keys, like a joystick cursor. Each glyph has its own move: the calendar flips a page, the cube spins, the F stamps and the admin gears turn. A drawn control deck's joystick tilts and its buttons press. Open zooms into the Cabinet while the page loads, with no added wait, and the footer robot reacts."

The original pitch included admin gears. Since #442, only the four destination glyphs move.

The marquee idles in that slow chase while the Cabinets are on screen and nobody acts. The first build left it out, because motion that starts on its own and lasts more than five seconds needs a way to pause it (WCAG 2.2.2) and the page had none. Craig asked for the idle chase back on 2026-12-23 (#334), and on 2026-12-25 he said yes to a pause control. The page now carries that mechanism, as WCAG's technique G186 describes it: a control at the top of the page that the keyboard reaches before the marquee and the tiles.

- CONTROL: one quiet button after the identity and before the header links. Its label says **Pause lights**, then **Play lights**. It stays in every access state. The device remembers the choice, and no server is told. It is on this page only.
- PAUSED: no bulb moves, for a pick, the Cabinets' arrival or Open. The selector, the glyph moves, the joystick, the host and the launch screen still answer.
- AT REST: the lights also rest while access is checked, after a failed check, while the marquee is out of view and while the Next games sheet is open, which covers the control. Under reduced motion they never move, so the control isn't shown.

The build adds three small things the option did not name: the tiles rise into place as the Member's Cabinets arrive (fully drawn from the first frame), the marquee races on that arrival, and the host greets the first pick after 12 seconds without one, as well as jumping when Open is pressed. [DESIGN.md](../../DESIGN.md) records the measurements and timings under "The living cabinet".

## Live lines, 2026-12-24

Craig asked on 2026-12-24 for each granted Cabinet's tile to say how its Cabinet is now, before anyone opens it (#280). One short, read-only line per granted Cabinet is allowed on this page. It never blocks the tiles. The rest of the list above is still out: no count, no "New" line, no feed and no control on the tile. [Next games](#next-games-2026-12-24) is the one exception to that last rule.

| Cabinet | Its line |
| --- | --- |
| Let's Plan Soccer | The next game of the Member's Remembered teams, such as "Next game Tue 7:15, Field 3", in Boise time. A game six or more days away also gives its date, "Next game Thu 31 Dec 7:00, Field 4". For a team that has moved to its next Session, a game left in the Session before counts too. |
| Minecraft | The Worlds that are running, such as "Survival and Creative are running", or else the ones that are starting, or else "All Worlds off". |
| Foundry | "Up", "No game open", "Off", "Starting" or "Stopping". Only a responding host with `checks.no_world` set to `true` gets "No game open". |

- PLACE: under the Cabinet's name, where a tagline goes, in the tagline's type. A line takes the tagline's place. It has no icon, dot, colour or motion of its own, so the words carry the state.
- ORDER: the tiles, their Open controls and the arrival motion come first. The page asks for the lines once the Cabinets are on screen, and all of them arrive together.
- TRUTH: a line says only what the Cabinet's backend confirms. Without that there is no line, and the tile doesn't say why: the Cabinet's own page does.
- HEARD: one hidden status reads only the names and lines of tiles on screen, once when the lines arrive and again when a line changes. The Open link's name stays as it was, and focus doesn't move.

## Next games, 2026-12-24

Issue #241 asks for one action on the VIP Lobby's soccer card that shows a Member the games of all their Remembered teams on the next seven Boise dates, without building a calendar. It is the one control a tile has beside Open, and the one Cabinet-specific operation on this page. It reads and never writes.

- WHO: a Member who holds the Let’s Plan Soccer grant. Every other Member sees the tile as it was, with Open alone. `collectionFor` in `web/src/tools.ts` decides it, once, from the access check.
- CONTROL: a quiet button named **Next games**, between the Cabinet's name and Open, so the reading order, the Tab order and the order on screen agree, and the Opens of a row stay level. It is not a second Open: Open stays the tile's custard control and its hit area stays the whole tile, with Next games above it.
- SHEET: one press, Enter or Space opens a sheet over the cabinet, a modal dialog named Next games. The cabinet stays where it is, so no tile moves. The sheet hangs from the top of the window, so the games that arrive don't move its title. The title takes focus, then Close. Escape, Close or a press outside closes it, forgets what it read, and puts focus back on Next games.
- WEEK: today in Boise and the six dates after it, whatever zone the device is in. Each date that has a game is headed like a cabinet section, "Today, Thu 24 Dec", "Tomorrow, Fri 25 Dec", then "Sat 26 Dec". Under it, each game is a small seafoam tile in kickoff order: the kickoff first and largest, then the field, then both Teams. A game two Remembered teams share shows once. Two games at one time both show, in field order. A finished game is left out. A last line says the kickoffs are in Boise time.
- ASKED: nothing until the press. Then the Remembered teams once and each Team ID's schedule once, four at a time. A Member's ten Remembered teams can hold 20 Team IDs. The four reads leave one of the page's five slots free. A team that has moved to its next Session has two: the newest, and the one from the Session before, which may still have games (#381). The newest are asked for first. Retry asks only for what failed. A read with no answer after 12 seconds counts as failed.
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

- **Checking access:** show a stable, labelled loading state without private Cabinet names or Manage Lobby. Public `/soccer` remains available independently of sign-in.
- **Normal access:** show Let's Plan Soccer and the eligible private tiles. The status says “Your Cabinets are ready.”
- **No grants:** a Member Craig has given no Cabinets sees Let's Plan Soccer normally and a short line saying Craig hasn't given them any Cabinets yet. Any grant hides that line, even one with no tile. A Member with only Lobby Admin sees Let's Plan Soccer and the Manage Lobby link.
- **Access check fails:** hide Manage Lobby and show a plain error and Retry. A check with no answer after 10 seconds fails too. A Retry that fails again says it checked just now, and from the second one it also suggests signing out and in again, or letting Craig know. Do not treat failure as an empty collection or reveal previously authorized private entries as if access were confirmed.
- **Lines on their way:** the tiles are whole and Open works. Each shows its tagline, or nothing under its name, until the lines arrive, which takes up to six seconds.
- **A backend is down or slow:** that Cabinet has no line and its tile stays as it was. The other Cabinets' lines still show, at six seconds at the latest.
- **No line:** Wish Lists has none. Let's Plan Soccer has none without a Remembered team or a game to come, and Minecraft and Foundry have none in a state their backend can't confirm. The tile shows its tagline or nothing.
- **Coming back to the page:** hide Manage Lobby until the new check confirms its grant. The lines on screen stay until the new ones arrive. A Cabinet whose line can't be read again loses it. A failed access check, a sign-out or another Member takes every line away.
- **Access changes:** re-render the permitted collection when updated access is known. A removed grant must not remain usable through a stale screen; the server checks every protected action.
- **Sign-out or expiry:** return to the public welcome and remove private Cabinet content. When `/api/me` answers Visitor on `/vip`, render the Landing page in place and rewrite the address to `/lobby` with `history.replaceState` without navigating (ADR 0024). Preserve the recovery behavior described in the parent brief for sign-in failures.

Do not add locked cards, unavailable future placeholders, upgrade language, request-access controls, or totals that count hidden Cabinets.

## Interaction and responsive behavior

Use standard links and buttons. Each Cabinet tile expands the hit area of its Open link and provides one keyboard target with an accessible name that identifies the Cabinet. The Let’s Plan Soccer tile of a Member who holds its grant has a second target before it, Next games. After the identity, Tab visits Pause lights, Manage Lobby when available, Your devices and Sign out. Privacy remains a quiet footer link.

Tab visits the tiles in order. Arrow keys also move between tiles, like a joystick: left and right stay in the row, up and down go to the next row that way even when it holds one tile, and an arrow with no tile that way scrolls as usual. With the cabinet's script running, its selector is the focus cursor and the tile's own ring steps aside; without script, or in forced colours, the ring outlines the focused tile. The tile with Next games has two stops, so there each control shows its own ring and the tile shows none. A page scrolled by the keyboard or assistive technology under a resting pointer does not move the selector off the focused tile, and while the script runs only the picked tile takes the leaf-mid fill. Open navigates at once. The launch screen only decorates the wait: it never delays or replaces the navigation, skips clicks that open a new tab or window, takes the focus so assistive technology hears "Opening" and the Cabinet's name (its drawing stays hidden), and makes the lobby underneath inert while it shows. Escape, a back/forward restore, the opened Cabinet disappearing, or 8 seconds without a navigation hand the lobby back, with focus where it was.

On narrower screens, let the grid reduce its columns and finish with one tile per row. Above 35rem, tiles have a 13rem minimum height, and each of Your Cabinets keeps room for three rows under its name, so nothing moves when a line fills in. At 35rem and below, each tile is one row, the glyph beside the name and Open at its end, and its height follows the content, a line that wraps included. Open drops below the name only when the name's longest word leaves it no room, and at 22rem and below it always takes a row of its own. A tile with Next games gives its glyph and name the first row and its two controls the second, Next games taking the room Open leaves, and at 22rem and below each control has a row. Open controls remain at least 3rem tall. Let long names and the header controls wrap, including at 320px with doubled text.

Keep focus visible and distinct, text contrast sufficient, and decorative glyphs or character art out of the accessibility tree when adjacent text already names their purpose. Motion answers the Cabinets arriving, a pick or a press and settles within 2.5 seconds. The marquee's idle chase is the one motion that goes on, until Pause lights stops it. Motion never delays the collection or a navigation, and stops entirely under reduced-motion preferences. These are acceptance conditions to verify during implementation, not completed accessibility tests.

## Lobby Admin, 2026-11-15

**Shared admin headings (#353).** Use a navy line icon with a small coral accent for Invite a Member, Members, Foundry recap and Site. Keep the existing card layout and navigation. Only Minecraft Admin uses tabs.

Craig asked on 2026-11-15 for an admin page for managing The Lobby, its Members and their grants included, with any other admin actions that could be added. Target: `/lobby/admin`, for the `lobby-admin` grant (ADR 0013). Mode: Operate. It extends Minecraft Admin's world rather than starting one: the same header, card shell, rows, quiet buttons, status line and problem panels, with one custard control.

- JOB: the Owner sees who can sign in to this environment and what each Member can open, and changes that without a terminal: change a grant, invite someone, remove someone, or sign out a lost phone.
- MEMBERS: one card, a row per Member, the Owner first and then A to Z. Each row names the address (a navy "You" tag on the Owner's own), when they were added and when they were last here on how many devices, then their grants as checkboxes in two groups, Cabinets and Admin access, A to Z within each group. A tick saves at once, one change at a time, and a status line inside that row says what it did; the line under the list speaks only when the row is gone, after a Remove or when the Member was already removed elsewhere. An outcome stays while a newer list shows that Member's row as the change left it (their grants and devices, or no row after a Remove), and ends when their row changes, another change starts or an invite is typed. A row's question closes once the row is gone, Remove's once the Member can't be removed, and a sign-out's once there is nothing left to sign out. Before a line or question that has focus goes, focus moves to that Member's address while they have a row, or else to the page's title. Changed on 2026-12-11 (#206): Lobby Admin has no box, anyone's. A Member who holds it has a line in their row ("You hold Lobby Admin, which only the Owner command gives or takes." on the Owner's own), and the site refuses a change to it from the page (ADR 0013). Grants the page has no box for are named, not dropped.
- ACTIONS: Sign out everywhere (Sign out my other devices on the Owner's own row) and Remove, both quiet, right after the address. Each asks in place, one question to a row at a time, with the safe answer first and the irreversible one after it in the Ink face. Remove says everything it ends and deletes ("Remove NAME? This ends their access to their Cabinets and deletes their personal wish list, connected calendars, remembered teams and any Member link. It can’t be undone.") with Keep and Yes, remove. For the writer of the Foundry recap it also says what the recap loses, before "It can’t be undone." (RECAP). Sign out everywhere asks "Sign out NAME everywhere? They’ll need to sign in again on each device." and Sign out my other devices "Sign out your other devices? This one stays signed in.", both with Keep them signed in and Yes, sign out.
- BROUGHT, added 2026-12-25 (#356): Minecraft Admin brings Minecraft, and Foundry Admin brings Foundry. While the admin box is ticked, the other box stays ticked, dimmed and still reachable by keyboard, and a line across that section's boxes says why. The Foundry box says "Foundry comes with Foundry Admin, which they hold. Take that away first." The Minecraft box names both grants in full (#346) and reads "Minecraft comes with Minecraft Admin, so it stays ticked." A tick that gives both names both ("NAME can open Minecraft Admin and Minecraft now."), and one that gives only admin access names that alone. When Minecraft came with it, the row asks for their player as for a tick of its own. Removing admin access says what stays: "NAME can’t open Foundry Admin any more. They can still open Foundry." In the invite, unticking the admin box takes back what it brought, since nothing is saved yet.
- INVITE: a second card with the address field in the search's style, the same Cabinets and Admin access groups, and Add Member as the page's one custard control. An address already listed is answered before anything is sent ("NAME is already a Member.") with Go to their row, which moves focus to it; the answer clears when the list's rows change. An add emails the new Member their invite where the site sends email (ADR 0014, #101) and says which happened: "NAME is a Member. Their invite is on its way by email. To send it another way too:", "NAME is added, but the email didn’t send. Send them this:", or, where nothing is sent, "NAME is a Member. Send them this:". The line to send and a quiet Copy invite show in every case; the Member record is the whole invite (ADR 0013). Email invite sends it again (below).
- COPY INVITE AGAIN, 2026-12-18 (#240): a quiet Copy invite, named for the Member ("Copy invite for NAME"), sits in the row of anyone but the Owner whom the list reports signed in on no device, between their address and their access boxes. It sends nothing: the line is made on the page from the Member's address and this page's address, and the page never says they haven't signed in before, only that no device is signed in now. Where the clipboard can't be written, the line is selected under the row's address with the add's own wording. What it said ends when the list's rows change, and the button goes once the Member has a device or no row. If it had focus, focus moves to that Member's address, or to the page's title when the row has gone. While the add's result shows an invite, that Member's row has none, so each person has one Copy invite.
- EMAIL INVITE, 2026-12-25 (#357): a quiet Email invite, named for the Member ("Email invite to NAME"), sits right after every Copy invite, in the add's result and in rows, where the site sends email. It replaces the earlier rule that there is no Resend button. One press sends the invite email again with their current access; it asks nothing first and has no limit. It reads "Sending…" while the email is on its way, and it is the one change on its way, so every other control waits. The outcome is said where it was pressed: in the add's result, in place of its first line, or in that Member's row. "The invite to NAME is on its way by email.", "The email to NAME didn’t send. Try again, or copy the invite and send it yourself." or, when no clear answer came, "We couldn’t tell whether the invite to NAME was sent. If you email it again, they may get it twice." Focus stays on the button. It goes when Copy invite goes, and focus moves as it does there.
- MINECRAFT, added 2026-11-15 (#100): only for someone who also holds minecraft-admin. With Minecraft ticked, the invite asks for an optional Minecraft player (edition, then the name) in Minecraft Admin's Players style, and its outcome follows the invite line. A tick that grants Minecraft asks in the row's question slot "Add their player name to the allowlist?" with Add to allowlist and Not now, both quiet; a name the allowlist refused at invite is asked for there again. A refused name leaves the question open with what was typed and says why under it. Taking Minecraft away, or removing a Member who held it, says a player on the allowlist stays there until removed on Minecraft Admin, linked for someone who can open it. An invite with Minecraft and no player says the player still needs adding there. Nothing about a player is stored.
- SITE, added 2026-11-15 (#98): a third card under Invite, named Site: the address and which environment it is, a row per Cabinet backend (Answering, Not answering, Not set up), Google and iCloud calendars (Offered, Not set up), the running version (short commit, when it was committed, and ", with local changes" when that applies), and a quiet Check again with a status line.
- SHARED RECAP, 2026-12-28 (#465, ADR 0027). The writer and Foundry Admins share a draft. The Owner and Foundry Admins use the same group form, including **Campaign**, on their respective pages. Lobby Admin still shows no story text or publisher. Use conditional wording when a warning depends on who published the card. This replaces the single-writer wording and the unconditional warnings below.
- RECAP, 2026-12-25 (#402, ADR 0023): a card named Foundry recap between Invite and Site, in the Site card's shell, for the one group that reads the recap on the Foundry page and the one Member who writes it. In order: a lead, Group name (60 characters at most, or empty), In the group (a checkbox per listed Member in the list's order, with "Can’t open Foundry yet" under one who lacks Foundry), Writer (Nobody or a listed Member, with a line under it saying what they need before they can write), "A card is published." or "No card is published.", and a quiet Save group that is unavailable until something differs. It shows nothing else of the card: no words, session or day. What the Owner has changed and not saved stays over a newer answer. The card reads by itself, and again after each new Members list, so after every grant, removal and add. When it can't be read it is one line and a quiet Check again.
- RECAP QUESTIONS, 2026-12-25 (#402): a save that takes the published card down or deletes the draft asks in the card, in Save group's place, and says which: "Save the group? NAME won’t write the recap any more, so the published card comes down and their draft is deleted. It can’t be undone." or, for a writer left without a place, "Save the group? NAME writes the recap and won’t have a place in the group, so the published card comes down. Giving the place back doesn’t bring it back. Their draft stays.", with Don’t save and Yes, save group. Any other save asks nothing. The writer's row has a small line, "Writes the Foundry recap." ("You write the Foundry recap." on the Owner's own), and while a card is published their Foundry tick asks "Take Foundry from NAME? They write the Foundry recap, so its published card comes down. Giving Foundry back doesn’t bring it back. The draft stays." with Keep Foundry and Yes, take Foundry. Remove adds "They write the Foundry recap, so its published card comes down, its draft is deleted and its group has no writer.", naming only what there is to lose. A question about the writer reads the recap again first, since the writer can publish at any time. When it can't be read, Remove and the Foundry tick ask in every row and say it with an "if". What a save did is said inside the card. After a conflict or a lost answer the card first shows what the site has, and then says that nothing was saved, or that it can't tell.
- LAYOUT, 2026-12-11 (#206), with Foundry recap since 2026-12-25 (#402): from 75rem Members take the wide column and Invite, Foundry recap and Site stand beside them; narrower, the cards stack and Members starts with a link to Invite a Member. Site also stays under a problem panel, when the page can't check access or read the Members. The reading order is the order on screen at every width.
- NOT HERE: a Member's soccer data (#99, closed as not planned: Members manage it themselves, and Remove clears it).



The following records the original 2026-10-08 implementation-discovery scope. The 2026-11-11 selection covers the visual treatment.

This remains a web interface using the accepted React/TypeScript/Vite and Go/Chi architecture. The server determines access; client-side filtering is presentation, not authorization. Cabinet interiors, new invitations flows, infrastructure, deployment, and production cutover are outside this shaping task.

The current trial exposes role, email, and a grant array through [the identity endpoint](../../internal/web/web.go). It does not provide a display name, avatar, recency, or service-health data. The eventual implementation must distinguish access-check failures from normal signed-out state and safely handle an empty or omitted grant list; the trial cannot yet support every planned state correctly.

Before implementation, resolve the exact per-Cabinet grant identifiers, configured destinations, release readiness, final fonts and icon assets, and behavior when an accessible Cabinet is unavailable. Do not infer those values or new Cabinet behavior from the mockup. The selected layout needs responsive and state verification in the eventual working interface. Shape creates no application code, DESIGN.md, or implementation direction contract.

## Direction contract

Development-only build contract, first recorded 2026-10-08 and updated 2026-11-11 for Arcade Cabinet and Attract Mode. The [design system](../../DESIGN.md) records the current visual treatment.

- THESIS: A working launcher with the feel of a living Local Co-op arcade cabinet that answers every pick and press, and keeps its marquee lights chasing when left alone, until the Member pauses them.
- OWN-WORLD: Navy field, a marquee of custard bulbs around the title, pale cabinet, seafoam launch tiles with 2px navy outlines, a navy selector, custard Open controls on a coral base, and a seafoam control deck with a joystick and two buttons. The 40px robot stays in the footer.
- STORY: A Member picks a destination under Your Cabinets and opens it. Admin controls appear inside that destination.
- FIRST VIEWPORT: A compact header with Manage Lobby before Your devices for Members with Lobby Admin, the centred title in its marquee, and one Your Cabinets section. The footer holds Privacy.
- FORM: Arcade Cabinet, selected from five overdrive variants on 2026-11-11, brought to life with Attract Mode, chosen from three overdrive directions the same day (seed: none, pinned by that choice). Each tile is the hit area for its Open link.
- FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
