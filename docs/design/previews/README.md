# VIP Lobby review captures

Captured on 2026-11-07 from the local Vite render of `web/src/VipLobby.tsx`, after integrating Navy Frame with current main.

- `vip-lobby-navy-frame-desktop.png`: 1440 × 1000 viewport.
- `vip-lobby-navy-frame-phone.png`: 390 × 844 viewport, full-page capture.

The local fixture grants the three Cabinets: Let's Plan Soccer, Minecraft Launcher and Foundry. These captures contain no Member information and do not establish live deployment or access to an actual account.

## Arcade Cabinet

Captured on 2026-11-11 from the local Vite render of `web/src/VipLobby.tsx` after integrating Arcade Cabinet with main. Both images show the full page.

- `vip-lobby-arcade-cabinet-desktop.png` uses a 1440 × 1000 viewport.
- `vip-lobby-arcade-cabinet-phone.png` uses a 390 × 844 viewport.

The fixture includes all three destinations and both entries in the separate admin section of that capture. The Foundry Admin tile in this earlier fixture was a preview. It now leads to Foundry. The captures use fixture data.

## Attract Mode

Captured on 2026-11-11 with headless Chrome from the local Vite render of `web/src/VipLobby.tsx`, after bringing Arcade Cabinet to life with Attract Mode. They use the same fixture and contain no Member information.

- `vip-lobby-attract-mode-desktop.png`: 1440 wide, full page, taken with the viewport set to the page's 1214px height so the capture does not resize it (a resize re-fires hover and restarts the marquee's chase). The pointer rests on Minecraft Launcher, so the selector has closed around it; the marquee is at rest, every other bulb lit.
- `vip-lobby-attract-mode-phone.png`: 390 × 844 viewport, full page, at rest.
- `vip-lobby-attract-mode-launch.png`: 1440 × 1000 viewport, 160ms into Open on Minecraft Launcher, frozen by pausing the page's animations. The navigation was held back for the capture.

## One tile per destination

These Chromium captures show The VIP Lobby for an invented Member with every grant on the local verification site (#442). The four destinations share one section. **Manage Lobby** sits before **Your devices** in the header.

- [Desktop](vip-lobby-destinations-desktop.png) shows the full page at 1280px wide.
- [Phone](vip-lobby-destinations-phone.png) shows the header and all four tiles at 390 × 844.

## Pocket Worlds

Captured on 2026-11-12 with headless Chrome from the local Vite render of `web/src/minecraft/Launcher.tsx`, after giving each Minecraft world its own plot. Both images show the full page on made-up worlds with example addresses: Survival ready, Creative starting and Adventure stopped. No real server was started, and the captures contain no Member information.

- `minecraft-pocket-worlds-desktop.png`: 1440 × 1000 viewport.
- `minecraft-pocket-worlds-phone.png`: 390 × 844 viewport at twice the pixel density.

## Game status checks

These captures show the signed-in site with local stand-ins for both game servers. The browser held a status request until its 12-second deadline.

- Minecraft Launcher offers **Check again** after the first check times out. [Desktop](minecraft-status-timeout-desktop.png) · [Phone](minecraft-status-timeout-phone.png)
- Foundry keeps the start refusal and marks the previous status as possibly out of date. The joining instructions and link stay on the same page. [Desktop](foundry-status-timeout-desktop.png) · [Phone](foundry-status-timeout-phone.png)

The desktop viewport was 1280 × 900. The phone viewport was 390 × 844.

## Board moves

Captured on 2026-11-13 with headless Chrome from the local Vite render of `web/src/minecraft/Launcher.tsx`, after giving the Launcher's board its moves. Each image is a strip of frames from one move: the page's animations were paused the instant the change arrived and stepped to the time under each frame. They use the same made-up worlds with example addresses. No real server was started, and the captures contain no Member information.

- `minecraft-board-moves-desktop.png`: 1440 × 1000 viewport, the board as the device changes from Java Edition to Bedrock. The words change at once, the rows open for the port, and the underline travels to the new tab.
- `minecraft-board-moves-ready.png`: the same viewport, Creative's column as its world turns ready. Its rows close, and Copy address turns custard and then rises onto its coral base.
- `minecraft-board-moves-phone.png`: 390 × 844 viewport at twice the pixel density, Creative turning ready with the worlds stacked. The world under it rides up as the rows close.

## Add to iCloud Calendar

Captured on 2026-11-14 with headless Chrome from the local Vite render of `web/src/soccer/LetsPlanSoccer.tsx`, after adding Add to iCloud Calendar (ADR 0012). The phone images are the Get your calendar section alone; the desktop image is the page for the height of that section. All are at twice the pixel density. Every answer the page asked for was made up inside the test browser: a Member with the `soccer` grant, one Team with three games, an example Apple Account address and two calendars. Nothing was sent to Apple, and the captures contain no Member information.

- `soccer-icloud-connect-phone.png`: 390 wide, not connected: the note, the steps and the form.
- `soccer-icloud-added-phone.png`: 390 wide, connected, after pressing Add 3 games.
- `soccer-icloud-connected-desktop.png`: 1280 wide, connected, after the same press.

## Wish Lists

Captured on 2026-11-27 from The Lobby's local Go server and built React page. Both captures use fictional lists and Members.

- [Desktop](wish-lists-desktop.png) shows the Owner managing a managed list at a 1320 × 860 viewport.
- [Phone](wish-lists-phone.png) shows a Member's personal list at a 320 × 760 viewport.

## Sharing and shopping in Wish Lists

Captured on 2026-11-28 from the built Wish Lists pages served by the local Go server. The list, wishes, and shoppers are fictional.

- [Desktop](wish-shopping-desktop.png) shows a signed-in shopper with the filters open at a 1320 × 860 viewport.
- [Phone](wish-sharing-phone.png) shows the shared list as a signed-out guest at a 390 × 844 viewport.

## List notes

These screenshots show a fictional list on the local Go server.

- [Desktop](wish-list-notes-desktop.png) shows the list notes above the first wish in a Member’s view at 1280 × 900.
- [Phone](wish-list-notes-phone.png) shows an editor choosing to include list notes on a new share link while keeping individual wish notes hidden at 390 × 844.

## Received wishes

The local Go server served these captures of a signed-in editor's personal list. Alex and both wishes are fictional.

- [Desktop](wish-received-desktop.png) shows an active wish and the open Received section at 1280 × 900.
- [Phone](wish-received-phone.png) shows the same controls in a 375-pixel-wide full-page capture.

## Added dates

Captured on 2026-12-07 from the built Wish Lists pages served by the local Go server. The lists, wishes and Members are fictional. Two of the dates, and the wish with none, were written by the verify-lobby skill's `wish-added` fixture, because every wish added in a local run is dated that day.

- [Desktop](wish-added-desktop.png) shows another Member's view of a list at 1280 × 900, with Filter and sort open and Newest first chosen beside Search and Purchase status: three wishes added on different days, one of them in another year, and a wish with no date last.
- [Phone](wish-added-phone.png) shows the same list as a signed-out guest on its share link at 390 × 844. Each dated wish shows its date under its title, after the Purchased mark on the wish another shopper bought.

## Wish pictures

The local Go server served these captures. The list and its wishes are fictional. The site found both pictures at the wishes' links to Wikipedia, and the browser loaded them from Wikimedia. Both paintings are in the public domain.

- [Desktop](wish-pictures-desktop.png) shows a signed-in editor's list at 1280 × 900. Two wishes have pictures, and the wish without a link keeps the text-only row.
- [Wish form](wish-pictures-form-desktop.png) shows the picture beside **Remove this picture** in the open wish form at 1280 × 900.
- [Phone](wish-pictures-phone.png) shows the shared list as a signed-out guest in a 375-pixel-wide full-page capture.

## Live family board

The local Go server served these full-page captures. The lists and wishes are fictional.

- [Desktop](wish-family-board-desktop.png) shows the selected family list and its search field at 1280 × 900.
- [Phone](wish-family-board-phone.png) shows the picker above the filtered list at 320 × 800.

## Family devices

The local Go server served `/admin` with invented profile settings and a throwaway certificate. Both downloads are ready in these full-page captures.

- [Desktop](family-devices-desktop.png) shows the prerequisites beside the installation steps at 1280 × 900.
- [Phone](family-devices-phone.png) shows the supervision check and erase warning before the iPad download at 390 × 844.

## Move a wish between lists

These full-page captures show a signed-in editor moving a wish from search results on the local Go server. The names and wishes are fictional.

- [Desktop](wish-move-desktop.png) shows how **Your list** and **Managed list** distinguish two destinations with the same name at 1280 × 900.
- [Phone](wish-move-phone.png) shows the selected list and the purchase mark notice above **Move wish** at 390 × 844.

## Move a wish to a position

These local captures show a fictional list. The editor has selected position 1 for the last wish, Watercolor set.

- [Desktop](wish-position-desktop.png) shows the position menu alongside the other wishes at 1280 × 900.
- [Phone](wish-position-phone.png) shows how the controls wrap at 390 × 844.

## Find a gift

These captures use fictional family lists on the local Go server. Both shoppers filtered for available birthday gifts under $25.

- [Desktop](wish-finder-desktop.png) shows three recipients and a wish with one of two items purchased.
- [Phone](wish-finder-phone.png) shows the same filters and a search for “paint” at 390 × 844.

## Retry a calendar check

These captures show a fictional Member on the local Soccer page. The browser simulated failed calendar checks before the Member chose a Team.

- [Desktop](soccer-retry-desktop.png) shows **Retry Google Calendar** while iCloud remains connected at 1030 × 820.
- [Phone](soccer-retry-phone.png) shows separate Google and iCloud retry buttons in Chromium mobile emulation at 390 × 844.

## Sign in with an emailed code

These captures show the local Landing page with sign-in disabled.

- [Desktop](signin-email-desktop.png) shows the invitation and emailed code guidance at 1280 × 900.
- [Phone](signin-email-phone.png) shows the not-invited notice without an address at 390 × 844.

## Returning from a store

The local browser opened a fictional product link in another tab and came back to the list. Only the kite asks **Did you buy it?**

- [Desktop](wish-store-return-desktop.png) shows a signed-in shopper on a family list at 1280 pixels wide.
- [Phone](wish-store-return-phone.png) shows a guest on the same list’s share link at 390 pixels wide.

## Whose wish?

These captures use fictional family lists in the local site. The browser loaded a drawing of a kite from a test fixture. No store was contacted.

- [Shared screen](whose-wish-desktop.png) shows a question at 1920 × 1080. The wish has a purchase mark that stays hidden.
- [Phone](whose-wish-phone.png) shows the answer for a wish without a picture at 390 × 844.

## When an empty Minecraft world turns off

The signed-in local Launcher shows a fictional empty Creative world. The stand-in reports a time that falls at 7:40 PM in Boise. The stopped Survival world has no estimate.

- [Desktop](minecraft-idle-desktop.png) shows both worlds at 1440 × 960.
- [Phone](minecraft-idle-phone.png) shows Creative at 390 × 844 after following its link in the opening paragraph.

## Home Screen sign-in

Chrome opened the local Landing page in a standalone window. The guidance under **Sign in** asks the Member to type the emailed code in the app.

- [Desktop](home-screen-desktop.png) shows the page at 1280 × 900.
- [Phone](home-screen-phone.png) shows the full page in a 390 × 844 viewport. This is a Chrome preview. The Owner checks the sign-in flow on an iPhone after merge.

## Tell someone

These captures show the signed-in local site with stand-in backends, fictional Worlds, and a fictional Foundry host. Desktop and phone captures use local Chrome with simulated Web Share. Real iPhone and Android share sheets stay unverified here.

- [Minecraft Launcher desktop](tell-someone-minecraft-desktop.png) shows stopped Survival without the control beside ready Creative with **Include the address** and **Tell someone** at 1280 × 980.
- [Minecraft Launcher phone](tell-someone-minecraft-phone.png) shows Creative’s card and **Tell someone** above the joining steps at 390 × 844.
- [Foundry desktop](tell-someone-foundry-desktop.png) shows responding Foundry with **Open Foundry**, its join address, **Include the address**, and **Tell someone** at 1280 × 900.
- [Foundry phone](tell-someone-foundry-phone.png) shows the full player page with **Tell someone** at 390 pixels wide.

## Foundry controls and joining

These full-page Chromium captures use the local Go site and the `verify-lobby` stand-ins with an invented Member who holds both Foundry grants. The only join address is the stand-in’s example address. No live host was involved.

- [Desktop](foundry-controls-desktop.png) at 1280 × 900 shows both host times and **Stop Foundry** beside the way in. **Open Foundry** is the one custard action.
- [Phone](foundry-controls-phone.png) at 390 × 844 shows **Start Foundry** above **Check again**. The tabletop is hidden and the join link stays available.

The [status timeout captures](#game-status-checks) use the same setup. A second request started and stopped the stand-in while the page still showed Stopped. The stand-in refused Start during shutdown. The local Access stand-in delayed the follow-up status beyond the page’s 12-second deadline.

## Foundry connected count

These details from the local Chromium page show what an admin sees before pressing **Stop Foundry**. The Foundry stand-in reports [two connected on desktop](foundry-connected-desktop.png) at 1280 × 900 and [nobody connected on a phone](foundry-connected-phone.png) at 390 × 844. The phone shows the count above both host times.

## Foundry with no game open

The local controller stand-in reported that Foundry was responding with no game open. The player’s card kept **Check again** and hid the join link, address and sharing controls.

- [Desktop](foundry-no-game-desktop.png) shows the status beside the joining instructions at a 1280 × 900 viewport.
- [Phone](foundry-no-game-phone.png) shows the full page in a 390 × 844 viewport.

## Foundry party

These full-page Chromium captures show **Your party** to a player in the group on the local site run by `lobby-verify launch --sign-in` (#463). The Foundry stand-in supplies the party. Every character, companion and Member is invented, and the stand-in draws the portraits in code. No live host was involved.

- [Desktop](foundry-party-desktop.png) at 1280 × 900 shows four characters before **Previously on…**. Coriander Moss and the companion Bramble have no portrait, so each shows the drawn placeholder.
- [Phone](foundry-party-phone.png) at 390 × 844 shows the same party in one column, below the way in.

## Share these teams

These captures show the local site after opening a Team link to two fictional Teams and choosing **Share these teams**. Local Chrome ran with a stand-in clipboard. Real iPhone and Android share sheets stay unverified here.

- [Desktop](soccer-team-link-desktop.png) shows **Team link copied** under Selected teams at 1280 × 900.
- [Phone](soccer-team-link-phone.png) shows the same at 390 × 844, after the share sheet was refused.

## Open a calendar with the Session link

These captures show the local site after making a Session link for two fictional Teams. Local Chrome ran with the stand-in soccer backend. What Google Calendar and Outlook.com show after the press stays unverified here.

- [Desktop](soccer-provider-links-desktop.png) shows **Add to Google Calendar** under the Session link at 1280 × 900.
- [Phone](soccer-provider-links-phone.png) shows **Add to Outlook.com** at 390 × 844.

## Family goals

Captured on 2026-12-20 with headless Chrome against the local site run by `lobby-verify launch --sign-in`, with the Minecraft stand-in. Every name is invented (AlexTest, Bedrock Two, BuilderTest, LoneMiner) and every Member is on `example.test`. No real server, account or player is involved.

- [Launcher, desktop](minecraft-family-goals-launcher-desktop.png) shows Survival and Creative goals at 1440 × 1000, each with the family total against its target, twenty lamps, and a leaderboard in which two players share rank 2.
- [Launcher, phone](minecraft-family-goals-launcher-phone.png) shows the same at 390 × 844, with each bar on a row under its name.
- [Minecraft Admin, desktop](minecraft-family-goals-admin-desktop.png) shows the Goals section at 1440 × 1000 with Survival's activity changed, so the form says that saving starts a new goal.
- [Minecraft Admin, phone](minecraft-family-goals-admin-phone.png) shows the form at 390 × 844.

## Blocks placed

Captured on 2026-12-21 with headless Chrome against the local site run by `lobby-verify launch --sign-in`, with the Minecraft stand-in and invented players only (AlexTest, BuilderTest, LoneMiner) and Members on `example.test`. No real server, account or player is involved.

- [Launcher, desktop](minecraft-blocks-placed-launcher-desktop.png) shows Creative's goal “Place 300 blocks” at 1440 × 1000, 12 of 300, with ranks 1, 1 and 3.
- [Launcher, phone](minecraft-blocks-placed-launcher-phone.png) shows the same at 390 × 844.
- [Minecraft Admin, desktop](minecraft-blocks-placed-admin-desktop.png) shows Creative's form at 1440 × 1000 after choosing **Blocks placed** while the stand-in acts as an older backend: the note on what counts, and the refusal that leaves the saved “Craft 300 items” goal in place.
- [Minecraft Admin, phone](minecraft-blocks-placed-admin-phone.png) shows the same at 390 × 844.
- [Minecraft Admin, narrow](minecraft-blocks-placed-admin-narrow.png) shows the Goals section at 360 × 740, where the activities are radios: Survival offers five and Creative six.

## Game filters and calendar choices

These captures show the local Let’s Plan Soccer page in Chrome with two games checked for the fictional Verify Rovers. The Visitor chose Google Calendar and **Download .ics**.

- [Desktop](soccer-calendar-choices-desktop.png) shows the active **Remaining games** filter beside the calendar choices at 1280 × 900.
- [Phone](soccer-calendar-choices-phone.png) shows the choices below the games at 390 × 844.

## Compare enabled mods in Minecraft Admin

These captures show a signed-in Member comparing Survival with Creative on the local site in Chromium. The Launcher ran against local stand-ins. Choosing a mod name focuses its switch without changing the setting.

- [Desktop](minecraft-admin-compare-desktop.png) shows the differences and shared mods beside the World counts at 1440 × 900.
- [Phone](minecraft-admin-compare-phone.png) shows the same comparison below the section picker at 390 × 844.

## Worlds and Admin in Minecraft Launcher

These Chromium captures use the local verification site with invented Worlds, addresses and mods. Both views belong to the same Member with player and admin access.

- **Worlds** shows the usual start, stop and connection controls. [Desktop](minecraft-views-worlds-desktop.png) · [Phone](minecraft-views-worlds-phone.png)
- **Admin** opens Mods. The five sections use tabs on [desktop](minecraft-views-admin-desktop.png) and a picker on [phones](minecraft-views-admin-phone.png).

## Busy page

With five local slots in use, the Worker returned the busy page before Privacy could open (#429). [Desktop](busy-page-desktop.png) shows the page at 1280 × 900 and [phone](busy-page-phone.png) at 390 × 844. [Sign-in in dark mode](busy-page-signin-dark.png) shows the return from the Access stand-in at 390 × 844. The only action retries the current address.

## Foundry Admins outside the group

A Foundry Admin who has no place in the group sees the party and published recap, shares the draft and manages the group (#465). These full-page Chromium captures use the local verification site with invented Members, characters, portraits, campaign and story. One character in the full party has no portrait.

| Viewport | Full party | Party of one |
| --- | --- | --- |
| 1280 × 900 | [Full party](foundry-recap-admin-1280.png) | [Party of one](foundry-recap-admin-one-1280.png) |
| 390 × 844 | [Full party](foundry-recap-admin-390.png) | [Party of one](foundry-recap-admin-one-390.png) |
| 320 × 568 | [Full party](foundry-recap-admin-320.png) | [Party of one](foundry-recap-admin-one-320.png) |

## Foundry game-night stage

These full-page captures show a player when Foundry is responding. [Desktop](foundry-stage-desktop.png) uses a 1280 × 900 window and [phone](foundry-stage-phone.png) uses 390 × 844.

The [before and after gallery](foundry-stage/README.md) covers eight views at three sizes, including the first screen of each. The [tabletop sheet](foundry-stage/tabletop.png) shows the component in twelve states. All Members, characters and game details come from local verification with invented data (#349).

## Wish Lists gift tags

June marked the sketchbook purchased and held one set of pencils. The solid stamp and dashed tag show her which is which. The table of presents stays the same for everyone (#351).

These full-page Chromium captures use the local verification site with invented Members and wishes. [Desktop](wish-gift-tags-desktop.png) uses a 1280 × 900 window and [phone](wish-gift-tags-phone.png) uses 390 × 844. **Play Whose wish?** appears locally and on dev. Production hides it.
