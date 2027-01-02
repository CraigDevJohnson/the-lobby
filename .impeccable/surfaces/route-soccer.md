---
version: 1
slug: "route-soccer"
primary_target: "route:/soccer"
related_targets: ["web/src/soccer/LetsPlanSoccer.tsx","web/src/soccer/Delivery.tsx"]
---

# Let's Plan Soccer design brief

Craig selected **Team builder** on 2026-10-09. On 2026-12-27 he kept its single page and added summaries for completed choices and secondary information (#345).

Target: `/soccer`. Mode: Operate. Visual authority: [DESIGN.md](../../DESIGN.md), the established Local Co-op system. Product authority: [PRODUCT.md](../../PRODUCT.md), [baseline](../../docs/baseline.md), and [vocabulary](../../CONTEXT.md).

## Shared blocky world, 2026-10-15

Craig approved extending Minecraft's blocky visual language across the Cabinet pages: Soccer gets pitch and calendar artwork; Foundry gets tabletop artwork. Each uses the existing palette, navy outlines, chunky controls, number tiles and shared stepped footer. This changes presentation, not Cabinet capabilities, access rules or deployment authority. The surface remains Operate mode. See DESIGN.md for the shared materials and state-linked illustration rules.

## Job and outcome

A Visitor, often on a phone, wants their Boise Team's games in the calendar they already use. They may know a Team name, have a Team ID, or only know its division. They should be able to find the right Team, combine it with other Teams, check the games, and understand the next action for Apple Calendar, Google Calendar, or Outlook without signing into The Lobby.

Success is a correct calendar handoff with understandable instructions. A download request or copied link is not proof that the person saved or added it successfully. Show only the result the site can observe: **Download started**, **Session link copied**, or a handoff instruction. Never claim **Your calendar is connected** for a Visitor download or subscription.

The Cabinet exists because the league offers no calendar export. Include a quiet, visible note: **Unofficial. Not affiliated with Let's Play Soccer.** The compact site identity returns to `/lobby` for a Visitor and to `/vip` for a signed-in Member (ADR 0024); the footer links to `/privacy`. No invitation request, membership upsell, or sign-in gate belongs in the Visitor task.

## Selected direction and mockups

**Team builder, 2026-12-27 (#345).** Keep each Team beside its games in one **Selected teams** card. Summarize finished or secondary parts in place. One press opens them without changing the Teams, the checked games or a calendar link. Nothing stores which parts the person opened. The [original mockup](../mocks/decision/soccer-team-builder-v2.png) shows the order. The rules below govern what folds.

The first phone viewport contains the compact header, a modest **Let's Plan Soccer** heading, **Your team's games, in your calendar**, **Boise · No sign-in needed**, and a usable Team finder. Avoid a welcome hero that pushes the task below the fold. The focal moment is the review summary becoming a clear, calendar-specific next action.

Three composition proposals keep the same identity and product scope:

| Proposal | What changes | Tradeoff | Mockup |
| --- | --- | --- | --- |
| Team builder, selected and revised 2026-12-27 (#345) | Find a team, Selected teams and Get your calendar on one page. Each Team opens to its games. Remembered teams and completed calendar choices can fold. | The count and current choices stay visible. Checking an individual game can take one extra press. | [Phone mockup](../mocks/decision/soccer-team-builder-v2.png) |
| One section at a time | Completed sections become editable summaries; calendar setup is open; Google shown | Shorter view, but review requires reopening sections | [Phone mockup](../mocks/decision/soccer-progressive-sections-v2.png) |
| Combined agenda | Games from all selected Teams appear in date order; Outlook shown | Good for checking the combined week, less direct for inspecting one Team | [Phone mockup](../mocks/decision/soccer-combined-agenda-v2.png) |

The [review-page content](../mocks/decision/soccer-options.json) and [composition record](../mocks/decision/soccer-structure-round.json) preserve the alternatives. Each image has an adjacent `.png.json` file containing its exact built-in image-generation prompt and approval status, plus an embedded prompt. All names, divisions, IDs, dates, opponents, times, fields, and counts are fictional design fixtures, not live league data. The differing calendar selections demonstrate help states; every layout supports all three calendars.

The mockups establish composition, not literal production pixels. Follow DESIGN.md for exact colors, typography and component treatment. Correct generated details during a future build: keep a clearly selected calendar option; keep **Sign in** a quiet link; use flat fills and navy rules; remove decorative empty padding; and retain real phone-size text and targets instead of shrinking the images into a 390px screen. The **Sample teams and games** annotation is design evidence, not a production footer link. Add the affiliation note and the manual Apple fallback even where the compressed composition omits them. Selection and Session-link wording follows the confirmed policy below, not accidental implications of a generated image.

## Visitor sequence

1. **Find a Team.** Default to a labelled Team-name input and explicit **Search**. Keep **Use a Team ID** and **Browse divisions** visible beside it. These switch the finder in place, preserve selected Teams, and use the same result presentation. Boise is fixed context, not a selector for unavailable Facilities. Division browsing shows the source's division names; explain once that the league calls them “leagues.” For Team ID, explain **Your Team gets a new ID each Session** and use a numeric keyboard while treating the identifier as text.
2. **Choose the right match.** Show Team name, division, Session and Team ID when supplied by the source. An **Add team** action confirms the choice. Similar or identical names stay separate; never pick a match automatically. A search result is not already selected. Show **Added** for a Team already in the selection, and provide an accessible **Remove [Team name]** control in the selection. **Add another team** returns to the finder with existing choices intact.
3. **Selected teams (2026-12-27, #345).** Step 2 puts **Get your calendar** beside the heading. Give the checked games a purpose in the count, such as “5 of 8 games selected for your download” or “5 of 8 games selected to add now” for a Connected calendar. Keep the note about Session links including later games where it applies. Follow it with any overlap notice, then **Remaining games**, **All games** and a row per Team.
   - Show the division, how many games are checked and **Remembered** when applicable. Use separate 44px controls to open the games and remove the Team. A single Team starts open. With several Teams, lists start closed. Keep each explicit choice as other Teams come and go.
   - Show dates, Boise times, opponents and fields when known. Keep remaining games checked by default and past games unchecked. A shared game appears under both Teams with one selection. Explain that the total counts it once. Show how many earlier games the current view hides or includes, even when lists are closed. Switching views preserves selections. Removing a Team keeps games shared with a Team still chosen. Never guess missing times or fields.
   - After the rows, offer **Remember** when available, **Add another team**, **Share these teams** and “Boise time · 45-minute games”.
4. **Choose the calendar and delivery (2026-12-27, #345).** Offer Apple Calendar, Google Calendar and Outlook in order. Keep both labelled radio groups and all explanations visible until both choices are made. Then announce the pair, such as “Apple Calendar · Session link”, with a **Change** button. Keep the chosen way’s explanation in full. **Change** opens both groups with the checked calendar focused. Choosing again closes the groups. A Session link or download stays chosen when changing calendars. Checking another card leaves the groups open. Keep the computer requirement above the action for Google Calendar and Outlook. A Member managing a Connected calendar without selected Teams sees no delivery group or folded pair.
   - **Interaction details from the 2026-12-28 build.** A provider default is a suggestion. Show all ways until the person confirms one. Arrow keys keep the group open to reach every option. Enter, Space on a checked option or **Done** confirms it.
5. **Complete the handoff.** Show the scope and Team names once, above the action. Label the link field **Session link** and include the Team names in its accessible name only (2026-12-27, #345). Keep the steps below the action. Preserve the selection after failure or cancellation. Copy feedback is announced and leaves instructions visible; if clipboard access fails, show the selectable link with manual-copy guidance. A desktop link to the calendar provider supplements the steps and never claims to complete them. Do not add email-to-self, link shortening, QR services, or device-detection infrastructure for this release.

For an empty start, explain only the immediate finder task; do not display a wall of disabled calendar controls. Once games are available, allow a normal in-page **Get your calendar** jump. On the recommended layout, use headings and document scrolling rather than a forced wizard or modal. A zero-game download is unavailable with a visible reason, **Choose at least one game**; that does not disable the Session link for a valid chosen Team. For a Team whose current Session is confirmed but whose games are not posted, the proposed empty-feed treatment is **No games posted yet; your calendar can pick them up when the league posts them**. Prove that an empty feed can be subscribed to in each client before shipping that treatment.

## Calendar help copy

Put this distinction above the output action:

- **Download .ics:** “Save a one-time copy of your selected games. Imported events won't receive later schedule changes.” Add concise reimport guidance: “Importing again may create duplicates.” Do not promise client deduplication.
- **Session link:** “Subscribe to all games for your chosen Teams in this league Session, including games posted later. Your calendar checks for updates, so changes may take time to appear. Use a new link for the next Session.” Add: “Anyone with this link can use it.” Explain Session as one run of league play on first use. Ending a Session does not imply that calendar events are deleted. The checkbox choices affect only the download.
- **Access:** “No Lobby sign-in needed. Your calendar provider may ask you to sign in.” A public Session link is not a secret Member link or a Connected calendar.

Instructions stay inline in the delivery section. Use numbered steps and explicit button labels, not an unexplained .ics filename or three equally prominent action buttons. Keep device requirements above the button. An optional **More help** disclosure may contain troubleshooting, never the computer requirement or snapshot-versus-subscription distinction.

### Apple Calendar

**Session link on iPhone — intended preferred path, subject to device proof**

Button: **Open in Apple Calendar**. Supporting copy: “Tap below, then confirm the subscription in Apple Calendar.” Opening the prompt does not mean the subscription was added. Keep **Copy Session link** and **Add it manually** available.

Manual steps: “Copy the Session link. In Calendar, open Calendars → Add Calendar → Add Subscription Calendar. Paste the link, then tap Find—or Subscribe on older iOS versions—and finish adding it.” If the automated handoff is not proven, make the copy-and-manual route primary instead of advertising one-tap success.

**Download .ics**

“On a Mac, open Calendar → File → Import, choose your downloaded file, and select a calendar.” For iPhone: “For a file import, Apple supports opening an .ics attachment in Mail. For the simpler phone setup, use the Session link.” Do not promise that a Safari download or Files will show **Add All** until that exact multi-game flow is tested.

Sources checked for this draft: [Apple calendar subscriptions](https://support.apple.com/en-us/102301), [iPhone account and calendar guide](https://support.apple.com/guide/iphone/set-up-mail-contacts-and-calendar-accounts-ipha0d932e96/ios), [Mac calendar import](https://support.apple.com/en-gb/guide/calendar/icl1023/mac).

### Google Calendar

Lead with **Setup needs a computer** for both outputs. “The Google Calendar phone app cannot add a calendar from a link or import this file.” Never present the public Session link as a Google authorization flow or as a phone shortcut around that limit.

**Session link**

1. “On a computer, open Google Calendar.”
2. “Choose + beside Other calendars → From URL.”
3. “Paste the Session link and add the calendar.”
4. “Google doesn't use the link's game reminders. To get one, open Settings, choose the calendar under Settings for other calendars, then Add notification under Event notifications.”
5. “On your phone, make sure that calendar is selected in the app's menu.”

Button: **Copy Session link**. On a phone, say “Keep this link somewhere you can open on your computer.” Clipboard copying by itself does not transfer it to another device. Offer the same selectable-link fallback used elsewhere.

**Download .ics**

“On a computer, open Google Calendar → Settings → Import & Export. Select your downloaded .ics file, choose a calendar, and import it.” Button: **Download .ics**. On a phone, keep the computer requirement visible and explain that the file must be accessible there. Do not imply that downloading imports events into the phone app.

Sources checked for this draft: [Google subscription setup](https://support.google.com/calendar/answer/37100?co=GENIE.Platform%3DDesktop&hl=en), [phone calendar visibility](https://support.google.com/calendar/answer/37100?co=GENIE.Platform%3DAndroid&hl=en), [Google import](https://support.google.com/calendar/answer/37118?hl=en), [calendar notifications](https://support.google.com/calendar/answer/37242?hl=en&co=GENIE.Platform%3DDesktop). No numeric Google refresh deadline is established by these instructions.

Every game in a Session link carries a 40-minute reminder (`VALARM`, `TRIGGER:-PT40M`), but Google Calendar drops it from a calendar added From URL. Checked on 2026-10-18 in Craig's own Google Calendar: every game in his subscribed calendar has `useDefaultReminders: true`, and the calendar has no default notifications, so nothing fires. The same games imported from a downloaded file earlier in 2026 kept a 40-minute pop-up each. Google documents per-calendar Event notifications only for calendars you own, but they work on a From URL calendar too: on 2026-10-19, after Craig added a 1-hour notification to his subscribed calendar, its default reminders read pop-up 60 minutes and every game uses them.

### Outlook

Lead with **Use Outlook on the web on a computer** as the supported setup recommendation. This is not a claim that every Outlook phone route is impossible.

**Session link**

“Open Calendar → Add calendar → Subscribe from web. Paste the Session link and finish adding it.” Button: **Copy Session link**. Add: “Schedule changes can take more than 24 hours to appear.” Do not substitute a direct Windows Outlook handoff for this documented web route.

**Download .ics**

“In Outlook on the web, open Calendar → Add calendar → Upload from file. Choose your downloaded .ics file, select a calendar, and import it.” Button: **Download .ics**. Repeat that this is a one-time copy.

Source checked for this draft: [Microsoft import and subscription instructions](https://support.microsoft.com/en-us/outlook/import-or-subscribe-to-a-calendar-in-outlook-com-or-outlook-on-the-web). Google Calendar on Android is one client; these instructions do not establish behavior for every Android calendar app.

## Layout, access and interaction

Phone first: design the task at 390px and check 320px through 430px. Use the compact shared header and footer. The header reads The Lobby (linking to `/lobby`) with Sign in for a Visitor, and The VIP Lobby (linking to `/vip`) with Your devices and Sign out for a signed-in Member. At 48rem and below a Member's Sign out is underlined text beside Your devices, and wraps with it (2027-01-01, #468, decision 1). A Visitor keeps Sign in. The [full design guide](../design-full.md#navigation) has the height limits. The server sends a browser with a Sign-in session cookie the page opening with a Member's header, so the longer name doesn't push the page down when the check answers (#333, #332). Use an approximately 17px body size, labelled controls, and at least 44px touch targets. Titles may wrap. Keep the finder's submission action below the input when needed; long Team names wrap rather than truncate the distinguishing information. Calendar choices may stack. Avoid a horizontal schedule table, clipped tabs, sticky overlays above the keyboard, and bottom bars that cover controls or device safe areas.

**Layout, 2026-12-27 (#345).** On a phone, show **Find a team**, **Selected teams**, **Next Session**, **Remembered teams** and **Get your calendar** in that order when they apply. At wide sizes put the first two on the left and the rest on the right. Start both columns at the top and leave no empty side panel on arrival.

Use seafoam for the field, pale mint for work areas, and navy for text, rules, icons and focus. Rubik carries headings and actions; Nunito Sans carries help and game details. Only the current primary action gets the custard face and coral base. Cards and notices stay flat. Sun, foliage and wave scenery belong to the public welcome. This Cabinet uses the compact pitch and calendar miniature and shared stepped footer, with a decorative robot. Preserve DESIGN.md rather than redefining its tokens.

Use semantic headings, fieldsets and legends for delivery choices, native buttons and checkboxes, visible focus, full-row game labels, and programmatically named remove controls. Announce results, selection changes, copy success and errors without moving focus unexpectedly. Give each input a persistent label and associate errors with it. Preserve information at 200% zoom and reflow at 400%; validate contrast and keyboard operation in an actual build. Motion only explains a change; respect reduced motion. No raster mockup is evidence that these checks pass.

## States and content ranges

Design fixtures exercise zero, one, a few and many results; one, two and several selected Teams; empty, partial and long schedules; long names; and repeated names across divisions or Sessions. These are coverage cases, not invented league limits or product caps. Keep source filters and bounded result pages manageable without hiding selected Teams.

| State | Visible behavior and recovery |
| --- | --- |
| First visit | Useful finder; Boise context and no-sign-in promise; no Membership prerequisite |
| Invalid Team ID | Inline “Enter a Team ID using numbers”; keep input; do not send an unusable lookup |
| Searching / loading schedule | Named progress near the affected area; preserve selected Teams and layout; prevent duplicate submission |
| No match | “No teams found”; keep query and offer Team ID or division browsing |
| Ambiguous names | Show distinguishing source details; require the Visitor to choose |
| Team already added | Say “Added”; never add the same Team twice |
| Schedule not yet published | “The league hasn't posted games for this Team yet”; do not confuse this with an outage or promise a publication date |
| Partial schedule | Say more games may be posted; show a verified update time only if actually available |
| No remaining games (2026-12-27, #345) | Say **No games left** in the Team row. Inside it explain that the Session may be finished and offer the full list or a search for next Session's Team. |
| Nothing checked | Disable the download action with “Choose at least one game”; keep checkboxes and controls available |
| One Team fails to load (2026-12-27, #345) | Keep the other Teams and their choices. Show the failure beside the affected Team even when its list is closed. Keep Retry when available and a separate Remove control. Prevent an incomplete output. |
| League known to be down as the page opens | A coral-tinted notice in **Find a team**, under the controls, so the finder stays in the first phone view and does not move: “The league’s schedule service isn’t answering.”, then that a Team may still be found and that games checked in the last week show with that date, that calendars already set up keep their games, and a link to Let's Play Soccer. No Retry: any lookup is one. It goes once the league answers a lookup. A search the backend may have answered from its kept Team list makes the page ask again rather than clear it. If the page can't learn the league's state, it says nothing. It never shows for games not posted yet |
| League unavailable for a lookup | Plain message, Retry and a verified link to Let's Play Soccer, whether the league refuses or hangs, and for one Team's games too; in **Find a team** it takes the place of the notice above; no alternate scraping or invented cached-success claim |
| League unavailable, last known games on hand (2026-12-24, #342 and #395, revised 2026-12-27, #345) | Under the **Selected teams** heading, keep the coral-tinted outage notice and **Retry**. Explain that games marked “last checked” are the last ones known. Times may have changed and newer games may be missing. Keep the link to Let's Play Soccer. Each such Team says “3 games, last checked Tue 15 Dec” under its name, even when closed. Its list follows the usual rule and its games are rows without checkboxes. Once seven days pass, show the Team's own outage notice instead, even on an open page. Omit the count, **Remaining games** and **All games** when there are no live games to choose. If another Team has live games, keep the count and views for those games. Judge overlaps by live times only. **Retry** asks for every Team the outage touched, also those that did not load. The games stay in view until that Team's own answer is better: live games, or a newer copy with its date. While any are still last known games, “Still no answer. Try again in a few minutes.” shows under it. When the page hears the league answer, for another Team or on coming back to the page, the notice says “The league’s schedule service is answering again.” and “Press Retry for live games.”, and **Get your calendar** says “Calendars wait until you press Retry under Games.” Live games never come in by themselves, which would move what the person is reading or typing. When Retry gets an answer, live games take their place with the remaining ones checked, and focus goes to the card's heading. While any chosen Team shows last known games, **Get your calendar** holds only “Calendars wait until the league is back.” and why. A Member with a connected calendar still gets **Connected calendar** to manage it, with no Add. Choices on Teams that did load stay |
| Link generation / download failure | Keep selection and chosen calendar; named error plus retry; no success claim |
| Copy denied | Reveal a selectable URL with manual-copy instructions |
| App handoff cancelled | Keep the page and selection usable; leave manual steps available |
| Back from Sign in with Teams chosen | The same Teams and checked games, none checked included; nothing is remembered until the Member presses Remember |
| Opened from a Team link (2026-12-27, #345) | Show the Teams in **Selected teams** with the remaining games checked. Open one list for one Team and close all lists for several. An unknown Team ID says **No longer listed by the league**. Opening the link remembers nothing. |
| Sign-in expired or identity check failed | Public lookup and output remain available; private Member content must not leak |

## Member boundary

Visitors and signed-in people without the soccer grant get Session links and downloads. A Member with the grant can also save up to ten Teams under **Remembered teams**. Offer **Choose** and **Forget** independently of connecting a calendar. Choosing a Remembered team adds its newest Team at once, then the Team of its Session before when that one has a game still to play, and the status line says so (#381). For existing Member links, offer **Stop old Member link** with a confirmation.

**Remembered teams, 2026-12-27 (#345).** With no selection, leave the card open. Once a Team is chosen, a Member with saved Teams gets a toggle such as “Remembered teams · 4 of 10”. Respect its state until the selection empties. Open the card for a failed read, either provider’s Retry, a failed Forget or Stop, the Stop confirmation, a link to this card or focus on its heading. With no Remembered teams, keep the guidance visible.

When a Member chooses Apple Calendar or Google Calendar, show the corresponding connected calendar first when available. Google connects through OAuth. Before requesting the Apple Account email and app-specific password, explain what the password permits and how to create or revoke it. Show the connected account, writable calendar picker, **Add N games** and Disconnect. Only the Disconnect confirmation explains how access ends and that games already added stay in the calendar (2026-12-27, #345). If the page can't read a provider's status, because the request fails or gets no answer within 12 seconds, Remembered teams shows a notice with **Retry Google Calendar** or **Retry iCloud Calendar**, even before a Team is chosen. Until then the page offers no direct option for that provider. A retry asks only for that status. It keeps focus while it checks and announces the outcome. When the provider answers, focus moves to Remembered teams. Teams, checked games, the other provider, Session link and download are unchanged. A provider that answers that it is turned off has answered, so it offers no retry.

**Add new games every day (2026-12-27, #345)** is opt-in for each provider. The switch describes the daily addition of upcoming games for Remembered teams and warns that a move can replace notes and alerts. **More about daily updates** starts closed directly below it. Explain there that The Lobby emails about moves and carries Teams over on a clear match. It turns updates off and emails the Member if the connection stops working. It leaves edits alone until a move. A tracked game the Member deletes stays deleted. Keep pauses, missing Team guidance and failures visible. The Member can manage updates without selected games. A different destination redirects future updates. An end-of-Session notice leads to the Team picker when there is no clear match. [ADR 0018](../../docs/adr/0018-daily-google-calendar-and-remembered-teams.md), [ADR 0022](../../docs/adr/0022-email-a-member-when-their-daily-update-stops.md)

Do not imply that arbitrary Visitors can request access.

## Decisions and proof before implementation or release

**Design selection confirmed.** Craig selected **Team builder** in review round `28df2e8e`; its `soccer-team-builder-v2.png` sidecar records approval. On 2026-12-27 (#345) Craig adopted the folding summaries from the second proposal. Team builder still sets the order and grouping.

**Session-link selection policy confirmed by Craig, 2026-10-09.** The download contains exactly the checked games. The Session link follows all games for the chosen Teams during the current Session, including games published later. Individual checkbox exclusions do not change a subscribed calendar. State what the checkboxes affect in the **Selected teams** count (2026-12-27, #345). Show **2 Teams · this Session** for a Session link instead of a fixed selected-game count. Do not infer that links span Sessions or that changing the browser selection edits an already-issued link. Link creation before games are published still needs the empty-feed proof described above.

**Session-link handoff chosen by Craig, 2026-10-13.** When a Team's Session ends, its Session link adds one all-day notice that links to `/soccer`, which suggests next Session's Team by the same name and coach; the person adds it and gets a new link. The link itself never follows.

**Team link, 2026-12-18 (#278).** **Share these teams** is a quiet button under Selected teams, after **Add another team**. It opens the device's share sheet with `/soccer?team=…`, one `team` for each chosen Team, and says nothing when the person cancels or shares. Where there is no share sheet it copies the link and announces it; if the clipboard refuses, it selects the link for the person to copy. The page keeps the link in its address until the person adds or removes a Team. Checking or unchecking games leaves it, because the link carries Teams and not game choices.

**Overlap notice, 2026-12-18 (#239), revised 2026-12-27 (#345).** When two checked games still to play overlap in time, a coral-tinted group sits in **Selected teams** after the count and its note, before the game view controls. It says “N pairs of selected games overlap”. Explain that both stay selected and the check covers only games being copied now. Exclude Session links and daily updates. Show each pair as two link-styled buttons with the time span, matchup and field, joined by “overlaps”. A button opens its Team's list and moves focus to the game's checkbox. It never unchecks a game or says the person cannot attend both. Leave out games that touch end to start, games with no usable end and a shared game compared with itself. A visually hidden polite status announces changes to the number of pairs and when the last overlap clears.

**Provider links, 2026-12-18 (#277).** Once a Session link exists, **Add to Google Calendar** or **Add to Outlook.com** shows under it, styled like **Open in Apple Calendar**. Each opens a new tab on that calendar's own add page with the link filled in; Outlook.com also gets the Teams' names as the calendar's name. The line under it says the person still finishes there. The steps, **Copy Session link** and the computer requirements stay as they were. Neither company documents these addresses, and a person who is signed out may have to open the link again after signing in. The Google phone copy changes only for a platform the Owner has tested.

The baseline also leaves cache age, migration duplicates, Google calendar-list refusal, and missing Member calendars unresolved. This design does not approve those assumptions. Calendar event titles put the person's Team first, then its opponent, then the field (`ROVERS vs KICKERS - Field 3`), and the description repeats the field and the matchup, as the soccer backend sets since CraigDevJohnson/soccer#11. After kickoff a score from the league replaces `vs` (`ROVERS 3-5 BANDITS - Field 1`, CraigDevJohnson/soccer#83), and the game's row on the page reads **Won 7-5**, **Lost 5-7** or **Drew 3-3** beside **Earlier game**, the Team's goals first (#279). Game-row sample copy is not that contract.

Before describing the experience as ready:

- Prove Apple, Google and Outlook can fetch a public Session link through Cloudflare without interactive sign-in. Keep link secrets out of logs where applicable.
- Test the actual iPhone subscription prompt, manual fallback, and multi-game file behavior; test the actual Android file outcome. Official documentation is guidance, not real-client proof for this site.
- Verify 45-minute duration, local Boise start times and daylight-saving transitions; the baseline warns that league-local times are labelled UTC. Verify multiple-Team output, duplicate games when both participating Teams are selected, and stable event identity across updates before promising deduplication or continuity.
- Verify no-match versus unavailable-service behavior, partial schedules, game selection, output retry, and clipboard failure at the implemented UI boundary.
- Validate the phone and desktop layout, long content, keyboard, screen-reader feedback and zoom once semantic UI exists.
- Keep Member Google permission classification and consent/audience limits as separate proof gates before presenting Connected calendars as ready.
- Prove Add to iCloud Calendar with a real Apple Account before Members are told about it: the calendar list, a game landing with its reminder and Boise time, a second press updating without duplicates, and a game already in that calendar from an imported file (ADR 0012).
- Prove the daily update on dev first, with a real Apple Account: a game already there left as it is, a deleted game staying deleted, a new game landing with its reminder and Boise time, and what Apple answers for a game already imported from a file (ADR 0015).
- A moved game was proved on dev on 2026-11-19 with a real Apple Account, with the move faked: a game the Member had edited shown at the league's time again on the Member's devices, a deleted game left alone, and the email arriving and saying which was which (#105, ADR 0017). Still to see: a game the league itself moves.

## Evidence from the original design review

Inspected checkout: `f429b36`, detached isolated worktree `a801/the-lobby`, clean before this design work. The site contains Welcome, VIP Lobby and Privacy screens; `web/src/tools.ts` links to `/soccer`, but the Go route registration does not implement `/soccer`. PRODUCT.md's earlier statement that no React interface exists is stale; source inspection establishes the current scope without repairing that document as a side effect.

Deliverables are this brief, the selected Team builder mockup, two alternate revised phone mockups (`-v2`), their prompt records and a local composition review page. The original three images are retained as the preceding proposal, not the current selection set. Exact prompts and the revision relationship are in the adjacent JSON files; images were made with built-in image generation. Local references, JSON validity and embedded prompt provenance were checked. A separate read-only brief review found one wording issue, corrected to **Download started**. The calendar guidance was checked against the official sources cited above; no account was accessed while writing this brief.

No application source, product baseline, design system, authentication, backend, infrastructure or live calendar was changed. No tests of the proposed route or real calendar accounts ran for this design-only request. Later, on 2026-10-18 and 2026-10-19, Craig's own Google Calendar was read to check game reminders on a Session link; that evidence is under [Google Calendar](#google-calendar). The app remains React/TypeScript/Vite served by Go/Chi; the Cabinet backend remains a separate repository and data boundary. Do not turn a layout approval into implementation or publication authorization.
