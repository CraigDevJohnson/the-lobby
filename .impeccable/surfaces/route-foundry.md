---
version: 1
slug: "route-foundry"
primary_target: "route:/foundry"
related_targets: ["web/src/foundry/Foundry.tsx","web/src/foundry/art.tsx","web/src/foundry/logic.ts","web/src/foundry/PartySection.tsx","web/src/foundry/party.ts","web/src/foundry/RecapSections.tsx","web/src/recapGroup/GroupSettings.tsx"]
---

# Foundry

Status: given by Craig on 2026-10-14 (his words below, as he wrote them). He asked to keep The Lobby's existing design and fixed the layout himself, so no layout options or new look were explored. This records design decisions; it does not authorize deployment or new grants. Server controls were kept off the page then; Craig added them on 2026-10-27 ("Start and stop" below).

Target: `/foundry`. Mode: Operate. Visual authority: [DESIGN.md](../../DESIGN.md). Product authority: [PRODUCT.md](../../PRODUCT.md), [vocabulary](../../CONTEXT.md) and Craig's brief. Backend contract: `docs/foundry-backend.md`, which arrives with the site's side of the Foundry backend.

## Game-night stage, 2026-12-27 (#349)

Craig chose the game-night stage during [#349](https://github.com/CraigDevJohnson/the-lobby/issues/349) triage on 2026-12-27. He compared three sketches with captures of the running page. Decisions 1 and 2 were his. Decisions 3 to 7 follow from that choice and the existing rules for this page.

### Decisions

1. **Game-night stage.** One wide stage puts the game table, the status in large type and **Open Foundry** together. The three joining steps become tiles under it.
2. **No characters or portraits in the stage.** The party has its own section (#463, below).
3. **No word changes.** Every label, sentence, heading level, control and behaviour stays.
4. **The scene never says more than the words.** `describe` in `web/src/foundry/logic.ts` returns both from the same reading.
5. **The scene changes once when the state does.** Nothing in it moves at rest.
6. **Phone limits stay.** Keep **Open Foundry** and **Start Foundry** within the first screen at the sizes listed under Phones.
7. **Craig's look is the last gate.** He compares captures from before and after, once Impeccable's critique of the built page is done.

### Order on the page

Title and lead, the stage, the joining steps with their two notes, then any party, recap, writer's part and group settings. The markup, the screen and the keyboard share that order at every width.

### The stage

- **Card.** It keeps the status card's materials (card mint, 2px navy outline, 1rem corners, no shadow) and spans the page's width.
- **From 45rem up.** The scene is on the left, at least 17rem wide. On the right are the state, when it was checked, the open campaign, what it means, an admin's count and host times, the one change that fits and **Check again**. A 1.5px navy rule follows, then **Open Foundry** with its caveat, the address and **Tell someone**.
- **Lettering.** The state is Rubik 700 between 2.5rem and 2.875rem from 45rem up. Under 45rem it keeps its earlier size and its 12.75vw cap.
- **Sections.** **Check availability** and **Join in Foundry** keep their `h2` and their words for a screen reader. The headings and their number tiles are hidden from sight, because the stage shows the order. The joining steps stay inside **Join in Foundry**.
- **Before the first answer.** The stage is in place from the first paint, with **Checking Foundry…**, a bare table and room kept for the answer.
- **Instead of the stage.** Access problems, the signed-out page and "Foundry isn't available here yet." keep their panels.

### The scene

An original isometric game table with a folding game screen, a map, two pawns, a die and a standing lamp. The drawing receives only the table position, whether the map has pieces and whether the lamp is lit.

| What the page shows | Table | Pieces on the map | Lamp |
| --- | --- | --- | --- |
| Checking, Unavailable, No server | Bare, without screen or map | No | Off |
| Stopped | Packed away, the screen folded flat | No | Off |
| Starting, Shutting down | The screen half raised | No | Off |
| Responding | Set, with the screen standing and the die out | Yes | Lit |
| No game open | Set | No | Lit |
| Not answering, and an admin's failed stop | Set | No | Off |
| Stale | The last confirmed state's table | As that state | Off |

- The lit lampshade is the scene's only custard. Nothing in the scene is coral.
- Pieces on the map do not claim that a game is open. The words beside them still say where to find out.
- The scene is the same for every Member and campaign. It never changes with a count, a world, a recap or who is connected.
- It is decorative and hidden from assistive technology.

### Step tiles

The three steps stay in an ordered list under **In Foundry** or **When the game opens**. Each is a pale seafoam tile with a 2px navy outline and a large navy numeral. From 45rem up they share a row. Under 45rem they stack. The name and password note follows the steps. The setup note follows it except when the page already says no game is open.

### Motion

Each move is one short ease-out. Words and controls change at once and never wait for it.

- **Arrival.** The first answer of a page load settles the scene into its state (440 ms).
- **A changed table.** The screen rises or folds on its hinges (520 ms).
- **The lamp.** It brightens as it comes on (280 ms) and goes off at once.

A check that changes nothing moves nothing. No move plays under reduced motion, in a hidden tab or off screen. The loading dots and the turning mark are unchanged.

### Phones

Under 45rem the stage is one column with the scene above the state. Players and admins get the same scene, sized to the height of the screen.

- At 390 × 844, a player sees **Open Foundry** in the first screen while Foundry is responding.
- At 320 × 568, an admin sees the full **Start Foundry** label in the first screen while Foundry is stopped.

**Stop Foundry** and **Check again** share a row where they fit. A question or a refusal takes the full row.

### What this supersedes

- "Layout" in Craig's brief, and in the Layout section the miniature's place in the availability card and the two columns
- FIRST VIEWPORT and FORM in the direction contract
- in "Start and stop on Foundry, 2026-12-27", the number tiles on screen, the admin's phone view without the tabletop and its tighter card
- in "Foundry Admin's own words, 2026-12-11", the same phone rule
- in "Player page fixes, 2026-12-11", the tabletop's phone size, the lamp along the table's edge and the outlined step numerals
- in "Foundry stops by itself, 2026-12-24", the phone spacing above Check availability
- in "The recap, 2026-12-25", its place straight after the two-column workspace

"Foundry's door, not its dashboard", the words in States and every rule about what the page may claim still hold.

## Foundry Admins and the recap, 2026-12-28 (#465)

Craig decided on 2026-12-27 that Foundry Admins have admin-level access to everything on this page, the recap and its group included ([#465](https://github.com/CraigDevJohnson/the-lobby/issues/465)). [ADR 0027](../../docs/adr/0027-foundry-admins-share-the-recap-and-group.md) records the decisions and the access rule. This section covers the page.

It amends two earlier decisions.

- in "The recap, 2026-12-25", that admin access gives nobody the right to read or write the recap, that only the writer sees the draft, and that a card goes when the writer can no longer write (it goes when the Member who published it can’t)
- in "Party strip, 2026-12-27", that Foundry Admins outside the group and a campaign picker on this page wait for #465

### Who sees what

| Member | Party and recap card | Draft and its controls | Group settings |
| --- | --- | --- | --- |
| `foundry`, no place in the group | Nothing | Nothing | Nothing |
| Player in the group | Shown | Nothing | Nothing |
| Named writer | Shown | Shown | Nothing |
| Foundry Admin | Shown, with or without a place | Shown | Shown |

A Foundry Admin needs `foundry` as well. An old record with `foundry-admin` alone keeps the status card’s controls and joining, and sees no party, recap or settings.

Players keep the same card. Foundry Admins use the same editor as the named writer.

### The group’s settings

- **Place.** After the writer’s part, as the last section before the footer, at every width. Nothing above it moves.
- **Form.** Both pages share the same form with **Group name**, **In the group**, **Writer**, **Campaign** and **Save group**, with the same labels, rules and question before a save that takes something away. **Save group** stays quiet, so **Start Foundry** or **Open Foundry** keeps the only custard face.
- **Who it lists.** Only current Members who can open Foundry, by email address. The Owner can give a place to someone who can’t open Foundry yet. The form leaves that Member out, and saving keeps their place.
- **When it shows.** Only after a current recap answer says `admin: true`. The page never decides from its own reading of the grants. The prerendered page holds none of it.
- **Its own request.** The group is read through the page’s read queue. A failed read has its own retry and leaves the status, joining, Start and Stop, the party and the recap as they were.

### One record, two forms

The draft, the card and the settings share one revision, so each form has to follow the other’s saves.

- After a group save, the recap and the draft are read again. After a draft save, a publish or a withdrawal, the settings are brought up to date.
- An update from the other form keeps unsaved edits. A stale settings save reloads the group and says that nothing was saved.
- If another writer saved the draft first, the preview shows their version. The form keeps the Member’s own words so they can choose which version to keep.
- The party follows a changed campaign on its next read.

### Lost access

When a Foundry Admin loses the grant, the settings go at the next answer. The draft goes too, unless the site still says that they are the writer. The card and the party stay only for a player in the group. A late answer, or one meant for another Member, never brings any of it back.

### Words

- The writer’s part must not say that only the writer sees the draft. Foundry Admins see it too.
- The settings and Lobby Admin must not say that one Member alone writes the recap.
- A warning before a save must hold for every publisher. The form is never told who published the card. Where that decides what happens, say what could happen and when.
- The page never says who published a card.

## Party strip, 2026-12-27 (#463)

Craig decided on 2026-12-27 during triage of [#463](https://github.com/CraigDevJohnson/the-lobby/issues/463) to show a Foundry group its campaign's party on `/foundry`. On 2026-12-28 he narrowed the first build to today's page because [#349](https://github.com/CraigDevJohnson/the-lobby/issues/349) and [#465](https://github.com/CraigDevJohnson/the-lobby/issues/465) were not built yet. #465 has since given Foundry Admins the party and a **Campaign** choice on this page (above).

### Decisions (2026-12-27)

1. **Source.** A script on the Foundry host exports the open world's Party sheet on shutdown, and the Foundry backend serves the last export (`foundry#115`). The strip works while the host is off and is at most one session behind.
2. **Shown fields.** Each character shows its portrait, name and one-line summary (such as `Level 5 dwarf cleric`) when present. Companions sit with their owner, smaller, with portrait and name only. Player names and Foundry user names never appear.
3. **Portraits.** The backend resizes portraits to 384 by 384 JPEGs of at most 100 KB. The site streams them at `/api/foundry/party/portraits/{export}/{id}` with `Cache-Control: private, max-age=86400, immutable` and `X-Content-Type-Options: nosniff`, and stores no pictures or character names.
4. **Art rights and opt-in.** Whoever uploaded a portrait in Foundry vouches for it. The site records no art source and adds no per-player opt-in. Removing a character from Foundry's Party sheet removes it at the next shutdown; clearing the group's campaign hides the strip at once.
5. **World IDs and privacy.** The site stores only the group's world ID beside the recap. World IDs never reach a browser or a log. The picker shows and sends campaign names from `FOUNDRY_CAMPAIGNS`.
6. **Silent absence.** No campaign, no export, an empty party, an outsider, a backend failure or a malformed answer all return the same `{"party":null}` bytes and render nothing. No loading state, error or retry appears.
7. **Read-only backend calls.** Party reads send only `GET` requests to `/parties`, `/parties/{world}` and `/parties/{world}/{export}/portraits/{id}`, and never observe, start or stop the host.

### 2026-12-28 scope on today's page

- **Access.** The first version used `store.FoundryRecap.MayRead(m)` to require a place in the group and `foundry`. #465 extended that rule to Foundry Admins outside the group.
- **Campaign picker.** The Owner picks the group's campaign with the **Campaign** select (**None** first) on Lobby Admin's Foundry recap card (`/api/lobby/recap`). #465 added the same picker on `/foundry`.
- **Placement.** The strip sits directly after the joining steps and their notes, and directly before **Previously on…**, at every width. Until #349 it followed the two-column workspace.

### Layout, materials and requests

- **Request.** `GET /api/foundry/party` runs once per page load and again when the tab is shown again, for Members whose identity check does not rule out `foundry`. It never delays status or moves **Open Foundry**. The prerendered page holds no party text and no portrait address.
- **Heading and date.** Section heading **Your party** (`h2`, `.fd-section-title`, no number tile), followed by one quiet semibold line (`As of Sat, Dec 26`, adding the year when it differs) formatted from `as_of` in the reader's time zone in the same form as the recap's played day.
- **Tiles.** An auto-filling grid (`minmax(min(100%, 17rem), 1fr)`, `0.875rem` gap) holds one flat card-mint tile per member in export order (`2px` navy outline, `1rem` corners, `1rem` padding, no shadow, no custard, no coral). Each tile pairs a `4.5rem` square portrait frame (`2px` navy outline, `0.625rem` corners) beside the member's Rubik 700 name and optional Nunito Sans 600 summary.
- **Companions.** Listed inside their owner's tile beneath a `1.5px` navy rule, each with a `2.25rem` square frame (`0.4rem` corners) and Rubik 600 name.
- **Portraits and placeholder.** Each portrait reads its `image/jpeg` bytes through the page's read queue (`pageReads`) so the page never exceeds four API reads at once, and displays them in an `<img>` from a `blob:` object URL (revoked on unmount, address change or decode failure) with `alt=""` and explicit `width` and `height`. While waiting or loading, the fixed frame holds the box so nothing jumps. A missing portrait or one that fails to load renders a flat-drawn Local Co-op bust silhouette SVG in the same frame size, leaving the name intact.
- **Reflow.** Names and summaries wrap with `overflow-wrap: anywhere` so an 80-character name never overflows at 320px. Under `18rem` (320px at 32px text), tile side padding narrows to `0.5rem`, the member portrait shrinks to `3.5rem` and stacks above the name, and companion frames shrink to `1.75rem`.

## Open campaign, 2026-12-27 (#389)

Craig chose how to name the open campaign in [#389](https://github.com/CraigDevJohnson/the-lobby/issues/389).

1. The Owner names worlds in the private `FOUNDRY_CAMPAIGNS` GitHub secret. The Go server looks up the open world's ID and removes it from every answer. Only the mapped name reaches the browser.
2. Everyone with Foundry access can see the name, regardless of who can read a recap. Keep it off the Cabinet tile, tab title and shared messages.
3. Keep **Foundry is responding**. Put **Open now: &lt;name&gt;** on a quiet line directly below the checked time, before the meaning. Wrap even a 60-character word. Announce the line with the status and once when the name changes.

Show the line only on a fresh, confirmed Responding card. Omit it for an unknown name, no open game or a failed stop on the admin card. With the line, players read “Its join page is answering. Foundry stops by itself after an hour with nobody in it.” The admin meaning stays the same.

The local [admin desktop](../../docs/design/previews/foundry-campaign-desktop.png) and [player phone](../../docs/design/previews/foundry-campaign-phone.png) captures use an invented campaign and the Foundry stand-in.

## Keep it on for an hour, 2026-12-31 (#459)

Craig chose on 2026-12-27, in [#354](https://github.com/CraigDevJohnson/the-lobby/issues/354), that one press keeps Foundry on for an hour from that press, over a chosen time or a cap on presses. [#459](https://github.com/CraigDevJohnson/the-lobby/issues/459) gives the rest.

- **Where.** Only beside **Stops by itself around 11:40 PM if nobody joins**, and only while that line shows: a confirmed status with an idle stop still ahead, with `foundry-admin`. The line wraps to make room. Where the card is too narrow, the button drops under the line.
- **Face.** A quiet button, **Keep it on for an hour**. It is never custard. **Open Foundry** stays the one custard control while Foundry is responding.
- **No question.** The press sends at once, as it stops nothing and disconnects nobody. Each press gives an hour from that press. There is no cap and no count.
- **Asking.** The button reads **Asking…**, keeps focus and takes no second press. Check again, Stop Foundry and the page's own checks wait. The meaning line stays as it was. A press while the stop question is open replaces the question. After 12 seconds without an answer the press has failed.
- **It worked.** The line shows the new time, and the page says once **Foundry stays on until around 12:10 AM if nobody joins.** with the line's time. Focus stays on the button.
- **It didn't.** A refusal, a failure, no answer or an unreadable answer gets one status check. If the line still shows, the card says and announces **That didn't work. Foundry still stops by itself around 11:40 PM.** where a refusal notice stands, with that check's time. The next status answer removes it. If the line has gone, because somebody joined or Foundry is stopping, the page says nothing more, as the state says why.
- **Focus.** When the line's time passes, or an answer takes the line away while the button has focus, focus moves to the state line. While a keep-on is asking, the line and the button stay until its answer, even past the line's time. A press that takes the stop question away while focus is in the question also moves focus to the state line, as a click in Safari leaves focus where it was.
- **Access.** A `403 no_access` takes the control away and says **You can no longer start or stop Foundry.** once, with no whole-page refusal. A `401` asks for sign-in.
- **Sizes.** The target is at least 44px each way. Nothing scrolls sideways from 320px, also at 32px text, where the label wraps inside the button. The phone limits are unchanged. They cover a player's **Open Foundry** and a stopped card's **Start Foundry**. An admin's **Open Foundry** can run past the first screen at 390 × 844 while the line shows.

## Last run on the admin card, 2026-12-31 (#458)

Craig decided in [#354](https://github.com/CraigDevJohnson/the-lobby/issues/354) that only Foundry Admins see when Foundry last ran and what stopped it ([#458](https://github.com/CraigDevJohnson/the-lobby/issues/458)). The card never says who. Decision 5 of “Start and stop, 2026-10-27” still stands.

With `foundry-admin`, show the lines only when the card confirms **Foundry is stopped** and the latest answer includes a valid `last_run`. Use the other host times’ type below the meaning. On short phones, place the lines below the controls so the full **Start Foundry** label fits the first screen at 320 × 568. The cause follows the times on its own line.

- For a run on one day, show **Last on Tuesday, 7:02 PM to 11:41 PM.**
- Across midnight, name both days. **Last on Tuesday, 7:02 PM to Wednesday, 12:41 AM.**
- With only a start, show **Last started Tuesday at 7:02 PM.**
- For `idle`, add **It stopped by itself after an hour with nobody in it.** For `lobby`, add **It was stopped from The Lobby.** Any other cause adds no sentence.

Use the Member’s time zone. Say **today** for the current day, the weekday for the previous six calendar days and the date, such as **Oct 13**, for older runs. **On since** and the checked time use the same calendar boundaries.

Omit the run if the start or the check time is unreadable, or the start is later than the check. A stop that is unreadable, before the start or later than the check leaves **Last started** and no cause. Keep the status and controls.

Omit the lines for a stale or unconfirmed status. A screen reader finds the lines in the card. The page never announces them. They wrap at 32px text without sideways scrolling.

The local captures show an invented overnight run on [desktop](../../docs/design/previews/foundry-last-run-desktop.png) and at [390 × 844](../../docs/design/previews/foundry-last-run-390.png). At [320 × 568](../../docs/design/previews/foundry-last-run-320.png), the first screen shows the full Start label.

## Connected count on the admin card, 2026-12-27 (#457)

An admin can check how many people are connected before pressing **Stop Foundry**. Craig chose this in [#354](https://github.com/CraigDevJohnson/the-lobby/issues/354). [#457](https://github.com/CraigDevJohnson/the-lobby/issues/457) supersedes the earlier limit to the stop question in #440, #264 and Scope below.

With `foundry-admin`, show the count only when the card confirms **Foundry is responding** and the latest answer includes a valid `checks.users`. Put it directly below the meaning, before **On since** and **Stops by itself around**, in the same type. It can stand alone. A screen reader finds the line in the card. The page never announces the count or its changes.

Use the same sentence on the card and in the stop question.

- **Foundry reports 2 connected.**
- **Foundry reports 1 connected.**
- **Foundry reports nobody connected.**

Remove the line as soon as an answer lacks a count. Omit it for a stale or unconfirmed status and every other state, including **No game is open** and a failed stop.

The count changes no controls. The question keeps its count and both answers. Even at zero, only **Nobody is, stop** sends a stop. Players never request the admin status or see a count. The Cabinet tile shows no count.

## Start and stop on Foundry, 2026-12-27 (#440)

Craig chose one destination for players and admins in [#338](https://github.com/CraigDevJohnson/the-lobby/issues/338). These are his four decisions for [#440](https://github.com/CraigDevJohnson/the-lobby/issues/440).

1. **Keep the admin card.** With `foundry-admin` the meaning speaks to the Member who can act. Keep seconds on the checked time, a failed stop as its own state, **On since** and **Stops by itself around** when known. Read in order from the state through the checked time, meaning, host times, allowed change and **Check again**. The count stayed in the stop question until #457 added it before the host times. Confirm every stop, even at zero. Keep the question, refusals, deadlines and focus rules below. Players get their usual words and minute precision.
2. **Keep the same page.** The heading is **Foundry**. The lead reads “See whether Foundry is up, then open it to join your game.” Both roles see **1 Check availability** and **2 Join in Foundry**. Use the same tab title suffix for everyone, including **Stop failed · Foundry · The Lobby**. Keep joining, the address, sharing and the group’s recap under their usual conditions. When checking fails with a known link, say **You can still try opening it.** For an admin, **Start Foundry** takes the only custard face while stopped. **Open Foundry** takes it while responding. **Stop Foundry** stays quiet.
3. **Put controls first on phones.** Under 45rem, keep the player’s tabletop and omit it for admins. Use tighter spacing in the admin card. Let **Stop Foundry** and **Check again** share a row where they fit. A question or refusal takes the full row. At 320 × 568 the full Start label belongs on the first screen. At 390 × 844 keep Open on the first screen for a player and aim for it with both host times for an admin.
4. **Say a lost grant once.** Remove the controls, question, host times, count and admin words. Show and announce **You can no longer start or stop Foundry.** once in the refusal’s place. Clear it on the next status answer. If a focused control goes, move focus to the status. Keep the player’s card, joining and the recap while access to them lasts.

This supersedes the separate screen, headings and **For players** block in “Foundry Admin, 2026-11-14”. It replaces the title suffix, the unavailable sentence for a known link and the directions to another page in “Foundry Admin's own words, 2026-12-11”. It replaces the one-time grant check and the link to start elsewhere in “Player page fixes, 2026-12-11”. Those dated sections record the earlier decisions. The grant rule from November still applies.

Read `/api/me` before the first status and again on tab return. Show **Checking Foundry…** until the status arrives. A confirmed admin uses `/api/foundry/admin/server`. Everyone else uses `/api/foundry/server`, including when identity cannot be checked. A failed identity read never announces a lost grant. Recheck on the next return. An admin `403 no_access` on a read, start or stop falls back to the player route. Only a refusal there denies the page. A `401` asks for sign-in.

The tile and invite link to `/foundry`. The invite notes when the Member can also start and stop Foundry. The old `/foundry/admin` bookmark answers 303 to `/foundry`, signed in or out. An old sign-in return goes directly to `/foundry`.

## Shared blocky world, 2026-10-15

Craig approved extending Minecraft's blocky visual language across the Cabinet pages: Soccer gets pitch and calendar artwork; Foundry gets tabletop artwork. Each uses the existing palette, navy outlines, chunky controls, number tiles and shared stepped footer. This changes presentation, not Cabinet capabilities, access rules or deployment authority. The surface remains Operate mode. See DESIGN.md for the shared materials and state-linked illustration rules.

## Craig's brief

> Foundry player-page brief
>
> * Purpose: Invited players check availability and open Foundry from `/foundry`.
> * Layout: Keep The Lobby’s existing design. Place “Check availability” on the left and “Join in Foundry” on the right. Stack them in that order on phones.
> * Actions: Show status, when it was checked, Check again, and Open Foundry. Players finish joining inside Foundry. For authorized players, a failed status check should not block the configured joining link.
> * States: Handle checking, confirmed stopped or starting, responding, stale status, unavailable status, and access failures distinctly. “Foundry is responding” does not mean a world is ready to play; that stronger claim requires additional backend evidence.
> * Scope: Player access only. No server controls, campaign picker, player counts, backups, or admin features.

## Job and outcome

A Member with `foundry` or `foundry-admin` wants to get into a game on Craig's Foundry Virtual Tabletop server. The page answers two questions in order: **Is Foundry up, and how sure are we? How do I get in?** Joining itself happens inside Foundry, where the player picks their name and enters their password; The Lobby does not sign anyone in to Foundry.

Success is a player opening Foundry's join page while Foundry is responding. A responding join page alone says nothing about which game is open. Only a separate observation from the controller can identify the open campaign. Opening the link is not evidence that the player joined.

## Layout

Since #349 the game-night stage above replaces the availability card and the two columns described here. The header, title, lead and footer still apply.

The Lobby's compact header retains the identity, Your devices and Sign out. Above 48rem it also shows Back to Cabinets, and Sign out is outlined. The identity reads The VIP Lobby (linking to `/vip`, as Back to Cabinets does) for a signed-in Member, and The Lobby (linking to `/lobby`) for a Visitor once the page knows nobody is signed in (#333, #332). The page title **Foundry** and a one-line lead introduce the task. The availability card includes the tabletop miniature except for admins on phones; the shared stepped footer carries the decorative robot and Privacy.

**The header on a phone, 2027-01-01 (#468, decision 1).** At 48rem and below the identity is the one link home, so Back to Cabinets isn't shown. Sign out is underlined text beside Your devices, and wraps with it. Each link and button is at least 44px tall, set in px, so large text adds only the height its words need. The [full design guide](../design-full.md#navigation) has the height limits.

On wide screens **Check availability** sits on the left: a 24rem column (20rem under 64rem) holding the status card. **Join in Foundry** takes the wider right column. It shares the Minecraft page's status-beside-help layout, number tiles, framed controls and stepped terrace, with its own tabletop artwork. Under 45rem the two stack in that order, which is also the markup and keyboard order.

## Actions

- **Status:** the state in the large state lettering beside a drawn mark, so it reads without colour, and a sentence on what it means for joining.
- **When it was checked:** "Checked at 7:42 PM" in the player's own time, from the backend's `checked_at`. When the status couldn't be checked, the page says when it tried instead ("Tried at …"), even when the backend answered `unknown` with its own time.
- **Check again:** a quiet control in the card, always offered once there is a status. Until the first answer it reads Check again and waits, as the card's own line already says it is checking; it reads Checking… only while a press is on its way. Each status check has a 12-second deadline, including the check after a refused change. A timeout keeps the refusal visible and marks an earlier status as possibly out of date. It stays in place while it asks, keeps focus, and says the result even when nothing changed: "The status hasn't changed." or "Still no answer.", as the time above it already says when. The page also checks by itself while it is visible: often while Foundry is starting or shutting down, about once a minute otherwise, and at once when the tab is shown again.
- **Open Foundry** links to the configured join page, with the address below it. Hide both while a current check confirms no game is open. The link takes the full-width custard face while Foundry is responding, when the last check found it responding and is now stale, or when nothing has been confirmed on this visit. For stopped, starting, shutting down, not answering or no server, the link stays quiet and working with a line explaining why it may not open.

A failed status check never takes the link away. The link comes with every status answer the backend gives. When the site cannot get a status from the backend at all, it sends its own copy of the configured link (`FOUNDRY_JOIN_URL`) with that failure, added with the site's side of the Foundry backend; the page reads it there when present, and otherwise uses a link it already received on this visit. An access failure from the status route hides the link with everything else until Retry, but does not make the page forget it.

## States

| State | What the page says and does |
| --- | --- |
| Checking | Both sections are in place from the first paint: the status card says "Checking Foundry…" beside the loading dots, Check again waits, and Open Foundry's place is kept at its size but draws nothing, so nothing jumps when the first answer lands. Nothing about the server is on screen, and the prerendered page holds nothing private. |
| Stopped | **Foundry is stopped.** Players can message Craig if they expect a game. Admins see **Players can’t open it until you start it.** and **Start Foundry**. Only admins see the last run and what stopped it when known (#458). Open Foundry is quiet. |
| Starting | **Foundry is starting.** The page checks again every few seconds. Open Foundry is quiet. No estimate, no progress. |
| Shutting down | **Foundry is shutting down** (the backend's `stopping`). Treated with stopped and starting as a confirmed state that is not responding. |
| Responding | **Foundry is responding.** Its join page answers. Open Foundry takes the custard face. Admins also get a quiet Stop Foundry. |
| Stop failed | Only admins see **Foundry’s stop failed** with the problem mark, the explanation and **Stop Foundry**. Players see the underlying state. |
| No game open | **Foundry is on. No game is open.** The lamp stays lit. Hide joining and sharing. Admins can still stop Foundry. |
| Not answering | **Foundry isn't answering** (`unresponsive`). If it lasts, players can message Craig. Admins see advice to stop Foundry and start it again, and **Stop Foundry**. |
| No server | **Foundry has no server right now** (`404 no_server`), for example during a rebuild. Check back later. |
| Stale | The last confirmed state is kept in the past tense (**Foundry was responding**) with "Last checked at …", when a newer check failed or when it is more than five minutes old (the tab slept, say). Its mark is that state's own, drawn open and still on a dashed outline, so it reads apart from both a confirmed state and Unavailable. The meaning line opens with **This may be out of date.** Check again; Open Foundry stays available, with the custard face only when the last state was Responding. A hidden tab keeps what it showed; shown again, it checks at once and shows an old state as out of date only if that answer takes more than two seconds. |
| Unavailable | **We can't check Foundry right now** (the backend's `unknown`, the site's `tool_unavailable`, or no readable answer) with nothing confirmed earlier on this visit, with "Tried at …". That doesn't mean Foundry is down; Open Foundry takes the custard face when the link is known. Without it, Join in Foundry says **We don't have Foundry's link yet. Check again in a moment.** |
| Signed out | "Sign in to use Foundry." and Sign in, returning to `/foundry`. Anything private leaves the screen. |
| Admin access lost | Switch to the player’s card. Say **You can no longer start or stop Foundry.** once. |
| No access | **You don’t have access to this Cabinet.** Explain that Craig handles invitations and show the signed-in address when known. The way back is the header’s Back to Cabinets, or its identity on a phone. |
| Access check failed | "We couldn't check your access." and Retry, which keeps focus. Never treated as no access. |
| Not set up | "Foundry isn't available here yet." and Back to Cabinets, when the site has no Foundry backend configured. |

Announce state changes and Check again's result without moving focus. The tab title leads with the state. When focus was on something an answer removed, it moves to the new status or problem.

## Joining copy and the Foundry boundary

Steps inside Foundry, as help rather than promises: open Foundry; choose your name from its list; enter your password if you have one, then join the game. A player who lands on Foundry's setup screen instead has reached Foundry with no game open; the page says so and says to message Craig. Foundry names and passwords come from Craig, not from The Lobby, and the Lobby grant does not prove a Foundry user exists for the player.

Foundry's own documentation could not be reached from the cloud build on 2026-10-14. The steps stay at that general level, matching hosting guides that describe the join page as a list of player names with an optional password, and need checking against the running server.

## Responsive and accessibility requirements

One h1, two labelled sections in reading order, real links and buttons, 44px targets, visible focus, and no horizontal scroll from 320px up. The address wraps after its dots, colons and slashes rather than mid-name. Status is said in words beside its mark; motion is the existing loading dots and a turning mark while starting or shutting down, both stopped under reduced motion.

## Scope and implementation boundaries

Both grants allow status and joining on `/foundry`. Only `foundry-admin` allows server controls and a connected count on the card and in the stop question. The recap and the party strip each require `foundry` itself, with a place in the group or `foundry-admin` (#465). An old admin-only record allows controls and joining without a recap or party strip. A Foundry Admin changes the group and its campaign here, and the Owner does so on Lobby Admin. No restart, campaign picker for players, backups or claim that a game is ready.

The site owns the page, Sign-in sessions and the grant checks. The Foundry backend owns the status. The browser never calls the backend or AWS directly.

## Direction contract

Development-only build contract, recorded 2026-10-14 for the code-led build of Craig's pinned layout.

- THESIS: Foundry's door, not its dashboard. One card says whether Foundry is responding and when that was checked, and the way in stays open beside it. It refuses a server console, a "game ready" claim, and any control that changes the server.
- OWN-WORLD: The VIP Lobby's materials unchanged: seafoam field, 1.5px navy rules under the header and over the footer, a card-mint status card with a 2px navy outline and 1rem corners, the state in the Rubik state lettering beside a round navy mark from the Cabinet glyph stroke family, an outlined Check again, one custard Open Foundry on its coral base, the 40px robot in the footer.
- STORY: A player sees whether Foundry is responding and how fresh that is, checks again if they doubt it, and opens Foundry to finish joining there.
- FIRST VIEWPORT: Compact header (The VIP Lobby for a Member, The Lobby for a Visitor; Back to Cabinets and outlined Sign out above 48rem, the identity and underlined Sign out on a phone); "Foundry" with a one-line lead; on the left a 24rem column titled Check availability holding the status card (mark and state, checked time, meaning, Check again); on the right the wider Join in Foundry column with Open Foundry, the address it opens, and the steps inside Foundry. Phones stack the two in that order.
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
| Stopped | **Start Foundry**, the custard tactile control at the Minecraft page's Start server size, full width of the card. Open Foundry is quiet then, so one custard control stays the rule. |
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

The separate screen described here lasted until #440. The grant checks remain.

Status: asked for by Craig on 2026-11-14: "Build out a foundry admin page to keep admin tasks in separate from the foundry page (move the start/stop to it) which should just have the join and other info." This replaces decision 1 of "Start and stop" above and his earlier "Every player" choice.

- **Where.** Start Foundry and Stop Foundry live only on Foundry Admin at `/foundry/admin`, for Members with the `foundry-admin` grant, the way Minecraft Admin sits beside the Launcher. At the time, it had its own tile in a separate section for admins.
- **Foundry Admin.** The same status card, titled **Start and stop**, with everything "Start and stop" above describes: the controls, the stop's question, refusals, the unsure state and focus. Beside it, **For players** links to the Foundry page with one line saying players see the status and open Foundry from there. The page has no join link of its own.
- **Foundry.** The player page is as first built: Check availability and Join in Foundry, with no controls. Its lead reads **See whether Foundry is up, then open it to join your game.**
- **The site.** A start or stop needs `foundry-admin`; `foundry` alone is refused. Foundry Admin reads the status through `/api/foundry/admin/server`, which needs `foundry-admin` too (`docs/foundry-backend.md`). The backend is unchanged.

## Foundry Admin's own words, 2026-12-11

Status: shipped for [the-lobby #208](https://github.com/CraigDevJohnson/the-lobby/issues/208). Foundry Admin had shown the player page's words, showed a failed stop as a healthy Responding, and pointed at an Open Foundry it does not have. For Foundry Admin only, this replaces the meaning lines in States, decision 3's failed-stop line, the Unavailable line, the refusal notice in "Refusals and no answer" and the For players block in "Foundry Admin, 2026-11-14". The player page's words and behaviour are unchanged.

### What each state means for an admin

The label, mark and tab title are the player page's, except for a failed stop. The meaning line speaks to the Member who starts and stops Foundry:

| State | Meaning line |
| --- | --- |
| Stopped | Players can't open it until you start it. |
| Starting | It's on its way up. This page checks again every few seconds. |
| Shutting down | It's on its way down. This page checks again every few seconds. |
| Responding | Its join page is answering, so players can open it. Stop Foundry once everyone is done. |
| Not answering | Its server is on, but Foundry's join page isn't answering. Stop Foundry, then start it again. |
| No server | There's no host to start or stop, as happens during a rebuild. Check again once the rebuild is done. |
| Unavailable, link known | That doesn't mean it's down. You can still try opening it. |
| Unavailable, no link | That doesn't mean it's down. Try checking again in a moment. |

### A failed stop

When the backend reports a failed stop (`checks.stop` is `failed`) while the server is on, the admin card shows it as a state of its own: **Foundry's stop failed** beside the problem mark, the tabletop's lamp unlit, the tab titled **Stop failed · Foundry · The Lobby**, and the meaning line **A stop sent earlier didn't finish, so Foundry's server is still on. Craig has been alerted. Press Stop Foundry to try again.** Stop Foundry is offered. A screen reader hears **Foundry's stop failed. Press Stop Foundry to try again.** Gone stale, it reads **Foundry's stop had failed**. The player page shows Responding or Not answering and nothing about the stop (#204, below).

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
- The former **For players** line gave way to **Join in Foundry** in #440.

The host times came in #265. Joining on the same page came in #440.

## Player page fixes, 2026-12-11 (#204)

Status: fixes for [the-lobby #204](https://github.com/CraigDevJohnson/the-lobby/issues/204). They change the player page's copy, the Open Foundry face and the phone layout's sizes, not its layout order, access rules or the backend. Foundry Admin's own copy is #208's, above.

- **Who starts Foundry.** Stopped tells players that Craig starts it before a game, and to message him if they're expecting one. Not answering says "If this lasts, message Craig." The setup-screen note ends "Message Craig." Foundry Admin keeps its own sentences for both states.
- **Earlier link.** The **Start it in Foundry Admin** link and one-time grant check ended in #440.
- **Open Foundry on a stale state.** Custard only when the last confirmed state was Responding. A stale Stopped, Starting, Shutting down, Not answering or No server keeps it quiet.
- **Only admins see a failed stop.** The player page never records, shows or announces it.
- **Tab return.** A state doesn't age while its tab is hidden, so a hidden tab's title keeps the last confirmed state. Shown again, the check starts at once; an old state is shown as out of date only if no answer has landed within two seconds, so the card doesn't flash "Out of date" on its way to the same state.
- **Unavailable always says "Tried".** The backend's `unknown` carries its own time, but nothing was confirmed, so "Checked" would contradict "We can't check".
- **Check again.** For both roles it reads Check again until the first answer and Checking… only while a press is on its way. Its result line says only "The status hasn't changed." or "Still no answer.", without a second "Checked" or "Tried" beside the time.
- **Without the link.** Join in Foundry says "We don't have Foundry's link yet. Check again in a moment."
- **Join in Foundry.** The caveat sits above the address. The quiet Open Foundry is as wide as its words; the custard one still fills the column. Open Foundry's place before the first answer draws no frame.
- **Steps inside Foundry.** Their numerals are outlined in navy, so they read apart from the page's filled section tiles.
- **Phones.** Below 45rem the tabletop is 5.5rem wide, so Open Foundry stays in the first viewport at 390x844 while Responding. The order (Check availability, then Join in Foundry) is Craig's and stays; at 320x568 Open Foundry is still below the fold.
- **Tabletop lamp.** Drawn about twice as long along the table's edge, with its rays moved to match, so the lit state reads at the card's size.

## Tell someone, 2026-12-15 (#269)

Only a current **Foundry is responding** check offers **Tell someone** for either role. A stale check can keep **Open Foundry** in custard, but the message option goes away.

Keep **Open Foundry** and its address together. Below them, a quiet button as wide as its words opens the device’s share sheet. “The table is up” means the join page answered. The message links to `/foundry` on this site and never names the open campaign. **Include the address** starts unchecked and adds the full join link. Without that link, omit the checkbox.

Cancelling copies nothing. Where sharing is unavailable or refused, **Copy message** copies the text and announces “Message copied.” If the clipboard refuses, the page selects the text for the Member to copy.

## No game open (foundry#108)

Only a confirmed `ready` reading with `checks.no_world` set to `true` hides **Open Foundry**, the address, **Tell someone** and **Copy message**. Remove any selected message too. Keep the URL for a failed or stale check. The next answer without the flag follows the usual rules, even if it names no world. The recap stays independent.

The page announces the change and leads the tab title with **No game open**. A failed stop still takes precedence for admins. The host times and the stop question follow the same rules as for Responding. The Foundry Cabinet tile keeps its link to the page and reads **No game open**.

## The admin stop question, 2026-12-16 (#264)

For [#264](https://github.com/CraigDevJohnson/the-lobby/issues/264), a confirmed `ready` status with `checks.users` adds **Foundry reports 2 connected.** or **Foundry reports nobody connected.** before the question. Without a current count, the question stands alone. Even at zero, the Member must choose **Keep it running** or **Nobody is, stop**.

[foundry#104](https://github.com/CraigDevJohnson/foundry/issues/104) later added the open world ID. The campaign line in #389 uses it without changing the stop question.

## Foundry stops by itself, 2026-12-24 (#265)

For [#265](https://github.com/CraigDevJohnson/the-lobby/issues/265), Craig chose on 2026-12-24 that the backend stops the host after 60 minutes with nobody connected, and after 60 minutes with no world open. A Member's own stop keeps its question and both answers.

**Admins.** Under the meaning line, in the checked time's type, a confirmed Responding, Not answering or failed stop shows:

- **On since 7:02 PM**, from `started_at`. On another day it reads **On since Tuesday at 7:02 PM**, then **On since Oct 13 at 7:02 PM**.
- **Stops by itself around 11:40 PM if nobody joins**, from `idle_stop_at`, rounded up to five minutes because the stop comes at the backend's next look after that time.

Each line needs its own field. Once the idle stop's time passes, its line goes, also while the page is open: the stop may be moments away or may not come. Both lines go when the state is stale or unconfirmed. A screen reader finds them in the card, but the page does not announce them.

**Players.** Stopped and Responding each say once **Foundry stops by itself after an hour with nobody in it.** The page never gives the time or says who is connected. On phones the space above Check availability is as tight as on the admin view, so Open Foundry stays in the first screen at 390x844.

A press that puts the stop off came later: see "Keep it on for an hour, 2026-12-31".

## The recap, 2026-12-25 (#402)

Status: decided by Craig on 2026-12-25 for [the-lobby #402](https://github.com/CraigDevJohnson/the-lobby/issues/402). Craig tried a model of the page on 2026-12-24, then took the recommendation on all four questions. [ADR 0023](../../docs/adr/0023-foundry-recap-in-the-site-table.md) and the package comment of `internal/recap` hold the record and its routes.

On the player page only, this section supersedes:

- the Scope line in Craig's brief, where it keeps the page to checking availability and opening Foundry
- "Foundry's door, not its dashboard" in the direction contract's THESIS, where it leaves room only for the status and the way in
- "The player page is as first built" in "Foundry Admin, 2026-11-14"

"Scope and implementation boundaries" said that the player page shows the status and the way in. It now names the recap too.

The recap gives nobody the right to start or stop Foundry. Until #465, admin access gave nobody the right to read or write the recap. "Foundry Admins and the recap" above has the current rule.

### Decisions

1. **Who writes.** The Owner names one group and its one writer on Lobby Admin. The writer needs only the `foundry` grant. (Alternatives put to Craig: the writer adds the players, or Craig does it with a command and no screen.)
2. **When the writer can no longer write.** The published card is withdrawn at that moment. When the Owner names another writer, or removes the Member, the draft goes too. (Alternative: the card stays up for the next writer to withdraw or replace.)
3. **What a withdrawal keeps.** The site deletes the withdrawn card and keeps only the draft. (Alternative: keep the card for the writer to put back.)
4. **How many groups.** One now, in a record of its own, so that a second can follow. (Alternative: several from the start.)

### Where it stands

The recap comes after the two-column workspace, in the markup and on the screen, at every width. Nothing above it changes size or place. It is not a step, so it has no number tile. It is there whatever Foundry is doing: stopped, starting, responding or out of reach. It leaves the screen with the workspace during an access problem, and comes back with it.

The recap is its own request. It never delays or changes the status, **Open Foundry** or **Tell someone**. The page reads it when it loads and when its tab is shown again. The prerendered page holds nothing of it.

The recap’s controls stay quiet, apart from **Yes, withdraw** in the Ink face. Only **Start Foundry** or **Open Foundry** can take the custard face.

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

The page asks for the draft only after the recap answer says that this Member can write. **Write the recap** sits below the players’ card. Since #465, the note explains that the writer and Foundry Admins share the draft.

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

The page has no list of past recaps, no history of a card, no formatting and no names of who wrote or read one. A Member who can't see a card is told nothing about a group. The Owner names the group on Lobby Admin, which this document does not cover. Since #465 a Foundry Admin can also change it on this page.
