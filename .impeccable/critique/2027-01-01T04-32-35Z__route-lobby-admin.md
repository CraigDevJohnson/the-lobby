---
target: "route:/lobby/admin"
p3_count: 26
url: 
pr: 
title: "Lobby Admin"
total_score: 24
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 4
p2_count: 22
heuristics: [{"n":1,"score":3},{"n":2,"score":2},{"n":3,"score":2},{"n":4,"score":2},{"n":5,"score":3},{"n":6,"score":3},{"n":7,"score":2},{"n":8,"score":2},{"n":9,"score":2},{"n":10,"score":3}]
target_identity: "file:/home/user/the-lobby/route:/lobby/admin"
timestamp: 2027-01-01T04-32-35Z
slug: route-lobby-admin
---
Method: dual-agent (A: claudeAgent/claude-opus-5-6, effort high, task 355-baseline-assess-A-1 · B: antigravity/gemini-4-neon, thought level xhigh, task 355-baseline-assess-B-1)

## Impeccable critique of `/lobby/admin`, before the fixes for #355

**24/40, Acceptable.** This is the baseline for the-lobby#355. Nothing was fixed before it was written. Both assessments looked at the built page from commit `7f41a9a` in `lobby-verify launch --sign-in` runs, signed in as `admin@example.test`, an invented Member who holds Lobby Admin and both admin grants. Every Member was invented and ended in `.test`. The review found no P0, 4 P1, 22 P2 and 26 P3 findings.

### Design health

| # | Heuristic | Score | Key issue |
| --- | --- | ---: | --- |
| 1 | Visibility of system status | 3 | The add’s result does not say what access was given (F7). The Site card says Let’s Plan Soccer is answering while the league is down (F52). |
| 2 | Match with the real world | 2 | The page says a Member can’t open Let’s Plan Soccer, which everyone can open (F2). |
| 3 | User control and freedom | 2 | Another row’s change discards a half-finished player question (F9). The recap form has no way back (F10). |
| 4 | Consistency and standards | 2 | The same checkbox saves at once in one card and waits for a button in two others (F6). |
| 5 | Error prevention | 3 | Remove leads each row and sits right above Copy invite on a phone (F5). |
| 6 | Recognition rather than recall | 3 | Earlier failed copies still say their invite is selected (F23). |
| 7 | Flexibility and efficiency | 2 | About 80 Tab stops lie before the invite on a wide window (F19). |
| 8 | Aesthetic and minimalist design | 2 | Every Member is fully expanded, so the list is very long (F4). |
| 9 | Error recovery | 2 | One failed read throws away the list and a half-typed invite (F1). An unconfirmed Remove can misreport the Member (F3). |
| 10 | Help and documentation | 3 | “The Owner command” is never explained (F24). |
| **Total** | | **24/40** | **Acceptable** |

### Design specificity verdict

**Partly specific.** The words and the behaviour belong to this product. The composition does not.

- **Design review.** The navy on seafoam cards, the one custard button and the rules in the copy are The Lobby’s own. Foundry Admin brings Foundry. A Minecraft tick asks for a player. Removing the recap’s writer says what the recap loses. The main surface is still a flat stack of address rows, each with the same six checkboxes and two or three outlined buttons. Change the nouns and it is any permissions page. Nothing in a row shows at a glance who this person is to The Lobby.
- **Deterministic scan.** The source scan of the 14 files in `web/src/lobby` found nothing, with the project settings and without them. The scan of the page in the run’s browser made 19 passes over the 12 states. It raised three rules. `straggler` fired in all seven roster states at 1280 wide (F50). `cramped-padding` fired on eight Copy invite buttons at 390 wide with 32 px text (F51). `nested-cards` fired wherever an invite line showed (F49), which is the notice box the brief asks for. A scan of `web/src/styles.css` raised `bounce-easing` at line 1205. That rule styles The VIP Lobby’s joystick and is not on this page, so it is not a finding here.
- **Visual overlays.** None. The detector read the signed-in page in place over the browser’s debugging port. The run’s helper has no live overlay.

### Overall impression

The page is honest and careful in the small. Each question names its consequences, and each failure says what it does and does not mean. It is weak in the large. Ten Members make a phone page 7,413 px tall, and most of that is empty boxes. The biggest opportunity is to show a Member as a short summary and open the boxes on request (F4). That one change shortens the page, cuts the keyboard path and makes “who can open Foundry?” a glance.

### What’s working

1. **Questions are asked in place and name their consequences.** Remove lists the wish list, calendars, teams and Member link. The safe answer comes first, Escape works, and focus returns to the button that asked. Both assessments saw this in the accessibility tree.
2. **Focus and announcements are handled with care.** A question takes focus. A tick keeps focus on its box and reports in a status inside that Member’s row. A Retry that works moves focus to the page title. Every row control carries the Member’s address in its name.
3. **Failures are told apart.** “We couldn’t check your access.” adds “This doesn’t mean your access has changed.” An unconfirmed grant is named in the problem panel and again in the row after Retry.

### Priority issues

- **[F1 · P1] One failed read throws away the list and a half-typed invite.** A tab switch during one bad read replaces the whole page with “We can’t load the Members right now.” After Retry the address and the ticks are gone. **Why it matters:** the Owner loses work through no action of their own. **Fix:** keep the invite’s draft above the view switch, and keep a list that is already on screen under a notice with Retry. **Suggested command:** `/impeccable harden`.
- **[F2 · P1] The page says a Member can’t open Let’s Plan Soccer, which is false.** Unticking it says “dov@example.test can’t open Let’s Plan Soccer any more.” Soccer is public, and the grant adds only saved teams and calendar updates. **Why it matters:** the Owner is told they removed something they did not. **Fix:** label the box for what it gives and give it its own outcome lines. **Suggested command:** `/impeccable clarify`.
- **[F3 · P1] After an unconfirmed Remove, the page can misreport the Member.** It says the list “shows what the site has”. A removal that stopped part way leaves the Member listed with no access, looking like anyone else. **Why it matters:** this is the page’s one action that cannot be undone. **Fix:** say “We couldn’t tell whether NAME was removed. If they’re still listed, press Remove again to finish.” **Suggested command:** `/impeccable harden`.
- **[F4 · P1] Every Member is fully expanded.** A row is about 270 px tall at 1280 wide and about 415 px at 390 wide. **Why it matters:** two Members fill a phone screen, and the page grows by a whole panel with each invite. **Fix:** collapse each row to the address, the last-here line and a summary of what they hold, with a “Change access” button. **Suggested command:** `/impeccable distill`.
- **[F23 · P2] After a second failed copy, the first still says its invite is selected.** Both assessments reproduced it. Three places said “The invite is selected above, so you can copy it yourself.” and the browser had selected only the last. **Why it matters:** the Owner can copy one person’s invite and send it to another. **Fix:** let one place say its line is selected, the place whose line the browser has selected. **Suggested command:** `/impeccable harden`.

### Persona red flags

The walk is the primary action, which is to invite a Member and choose their access.

- **Alex, an impatient power user.** Nothing repeats an invite with the same access (F22). Quick ticks can be lost (F16). “Who has Foundry?” means reading every row (F4, F39).
- **Sam, on a keyboard and a screen reader.** About 80 Tab stops lie between the header and Email address on a wide window (F19). Ticking Minecraft opens a form that is never announced, in a row (F13) and in the invite (F41). After “Type their email address.” focus stays on Add Member (F20). Member rows have no headings to move by (F45).
- **Craig, the Owner, on a phone between other things.** The first screen is his own locked boxes and notes. One bad read while he looks up an address loses the invite he was filling in (F1). Nothing confirms the access he just gave (F7). Removing someone drops him at the end of the list (F18).
- **Nan, a family member who gets the invite.** The line does not say it is from Craig or what she can do there (F8). It asks her to go to an address, sign in and wait for a code, with no reason given.

### Minor observations

- “Admin access” wraps onto two lines in every row at 1280 wide (F26), and “PM” sits alone on the last line of Running version (F50).
- The outcome of a change, a failed change and an unconfirmed change all look the same (F15).
- A row’s empty outcome paragraph stays in the grid and adds a gap under each row (F33).
- The two detector warnings need no design change. The invite’s bordered box is the brief’s notice shell (F49), and the button padding at 32 px text is one pixel under the detector’s line (F51).

### Questions to consider

1. What if the page showed people, not permissions? With a name beside each address, would six boxes for each person still need to be on screen?
2. Does the Foundry recap belong here, now that Foundry Admins have the same form on the Foundry page?
3. If Let’s Plan Soccer is open to everyone, is it a Cabinet grant, or something every Member should have?
4. Should a Member be told when their access changes?

### Where the two assessments agree and differ

- **Agree.** The second failed copy (F23). The buttons in a row leave when a question opens (F25). No contrast or focus ring fails.
- **Only the detector caught.** The lone “PM” (F50), the padding at 32 px text (F51) and the box inside a card (F49).
- **Only the design review caught.** All four P1 findings. None is visible to a rule that reads markup and pixels.
- **Only the lead’s walk caught.** The Site card with the league down (F52). Neither assessment was asked to take the stand-in’s league away.

### What was covered

Sizes are width by height in CSS pixels. “32 px” means 390 × 844 with the browser’s text size set to 32 px.

| # | State | Design review (A) | Detector and browser (B) | Lead’s walk |
| --- | --- | --- | --- | --- |
| 1 | Signed out | 1280 × 900 | 1280 × 900, 390 × 844 | 1280 × 900, 390 × 844, 320 × 640, 32 px |
| 2 | No access | 1280 × 900 | 1280 × 900 | all four |
| 3 | Members listed, ten Members | 1280 × 900, 390 × 844, 320 × 640, 32 px | all four | all four |
| 4 | A question open, Remove and Sign out everywhere | Remove at 1280, 390 and 32 px. Sign out everywhere at 1280 and 320 | Remove at 1280 and 390. Sign out everywhere at 1280 | all four |
| 5 | A change said in a row | 1280 × 900, 390 × 844 | 1280 × 900 | all four |
| 6 | The player question, with a refused name | 1280 × 900 | 1280 × 900 | all four |
| 7 | Invite, empty, filled, its result, already a Member | 1280 × 900, and without a player at 390 × 844 | 1280 × 900, 390 × 844 | all four |
| 8 | A failed copy, in the add’s result and in two rows | 1280 × 900 | 1280 × 900, and the add’s result at 390 × 844 | all four |
| 9 | Foundry recap, no group, a saved group, a published card, the save that asks | 1280 × 900, with the Foundry question too | 1280 × 900 | all of it at 1280 × 900. No group only at the other three |
| 10 | Site card, as launched and after Check again | 1280 × 900 | 1280 × 900 | all four, and with the stand-in’s league down |
| 11 | Access can’t be checked, with Retry | 1280 × 900 | 1280 × 900, 390 × 844 | all four |
| 12 | Members can’t load, and a change the page couldn’t confirm, with Retry | 1280 × 900, 390 × 844 | 1280 × 900 | all four |

**The whole page with ten Members is 7,413 px tall at 390 × 844.** It is 7,887 px at 320 × 640, 21,311 px at 390 × 844 with 32 px text and 3,472 px at 1280 × 900. #220 measured 2,938 px at 390 wide with three Members.

The two failed states came from the page itself. The page learns that access can’t be checked from `GET /api/lobby/members` answering 503 with the code `access_unavailable`, not from `GET /api/me`. A small program on the browser’s debugging port answered that one request, and the Members’ read with 500, in place of the site. No Go code was changed.

### What was missed

- **Email invite.** A local run sends no email, so the button is not shown. Read in the source only.
- **A copy that works.** The run’s browser refuses the clipboard, so every copy fails. Read in the source only.
- **The checking and saving states.** Local answers arrive too fast to capture.
- **A save conflict in the recap.** Not driven.
- **Reduced motion in the browser.** The helper has no switch for it. Judged from `web/src/styles.css`, where one rule turns off every animation and transition.
- **Forced colours, a real phone and a real screen reader.** Outside these runs. Accessibility was judged from the printed accessibility trees.
- **The states B and A drove at 1280 only.** The table says which.

### Stand-ins

Each run printed these lines in its `stand-ins.txt`.

- `scripts/access-stand-in.js` replaces Cloudflare in front of the site and Cloudflare Access on /signin and /admin. It proves nothing about Cloudflare, its sign-in page, its emailed code, its policies or the limit of the site’s real Lambda.
- `scripts/table-stand-in.js` replaces the site’s DynamoDB table, and refuses calls to every other AWS service. It proves nothing about DynamoDB, AWS or the site role’s permissions.
- `scripts/soccer-stand-in.js` replaces the soccer repo’s backend. It proves nothing about that backend or the league.
- `scripts/minecraft-stand-in.js` replaces the minecraft repo’s Launcher. It proves nothing about that Launcher, Crafty Controller or any game.
- `scripts/foundry-stand-in.js` replaces the foundry repo’s controller. It proves nothing about that controller or the Foundry host.
- A set of invented device settings, with a throwaway certificate, replaces the family’s Gateway settings. It proves nothing about the real filter or a real device.

### Since the December run

An earlier critique of this page was written on 2026-12-10 and was never committed. It scored 26/40 with 4 P1, 5 P2 and 11 P3 findings. It was read only after this report’s scores and findings were settled, and it changed none of them. Its IDs are written D-F1 to D-F20 here, because this report uses F1 to F52 for its own findings.

| December ID | P | What it said | Now |
| --- | --- | --- | --- |
| D-F1 | P1 | Lobby Admin was one unconfirmed checkbox in every row and in the invite | fixed. The page has no Lobby Admin checkbox |
| D-F2 | P1 | Remove’s question left out the wish list and calendars, and its outcome left out the allowlist | partly fixed. The question names them. The allowlist is still said only afterwards (F17) |
| D-F3 | P1 | Outcomes appeared only at the foot of the Members card | partly fixed. Each row says its own outcome. Remove still moves the Owner to the end of the list (F18) |
| D-F4 | P1 | A refused player name closed the question and lost what was typed | fixed |
| D-F5 | P2 | A failed change hid the roster and the Site card, and forgot which change was in doubt | partly fixed. The Site card stays and the row names the change after Retry. A failed read still replaces the list (F1) |
| D-F6 | P2 | The Owner’s locked Lobby Admin box was too faint | partly fixed. That box is gone. Other locked boxes still dim their focus ring (F34) |
| D-F7 | P2 | One flat grid of seven boxes, tall phone rows, no link to the invite | partly fixed. Two groups and a jump link exist. Rows are still fully open (F4) |
| D-F8 | P2 | Sign out everywhere acted on one press, and “Yes, remove” looked like “Keep” | fixed |
| D-F9 | P2 | Invite and copy messages lingered, and an address already listed offered no way to its row | partly fixed. “Go to their row” exists. Earlier copy messages still linger (F23) |
| D-F10 | P3 | A field problem had no mark | fixed |
| D-F11 | P3 | A row’s buttons came after its boxes in Tab order on a wide window | fixed |
| D-F12 | P3 | Retry’s message was in the tree twice | fixed. It is there once |
| D-F13 | P3 | A signed-out Visitor got an empty navigation landmark | fixed |
| D-F14 | P3 | No access repeated its way back and gave no next step | partly fixed. The way back appears once. The panel still gives no next step |
| D-F15 | P3 | “devices” sat alone on the last-here line | still open, in another form (F31) |
| D-F16 | P3 | The Members lead used developer words | fixed |
| D-F17 | P3 | The Owner’s row was last | fixed. It is first |
| D-F18 | P3 | An invite with Minecraft and no player left no reminder | unchecked |
| D-F19 | P3 | A failed first Site check was an alert | still open. `SiteCard.tsx` still uses an alert for it |
| D-F20 | P3 | One narrow column left half a wide window empty | fixed. The side column now ends early instead (F48) |

## All Findings

| ID | P | H | Where | What | Fix |
| --- | --- | --- | --- | --- | --- |
| F1 | P1 | 9, 3 | Whole page, `Admin.tsx`, `Invite.tsx` | One failed read replaces the list and clears a half-typed invite | Keep the draft above the view switch. Keep a list already on screen under a notice with Retry |
| F2 | P1 | 2 | Let’s Plan Soccer box, `members.ts` | Says a Member “can’t open Let’s Plan Soccer any more”, but soccer is public | Label the box for what it gives and give it its own outcome lines |
| F3 | P1 | 9 | Unconfirmed Remove, `members.ts` | Says the list “shows what the site has” when a removal may have stopped part way | Give Remove its own line that says to press Remove again |
| F4 | P1 | 8, 7 | Members list, `MemberList.tsx` | Every Member is fully expanded. 7,413 px at 390 wide with ten | Collapse rows to a summary with a “Change access” button |
| F5 | P2 | 5, 8 | Row actions | Remove leads the row and sits 12 px above Copy invite on a phone | One group, ordered Copy invite, Email invite, Sign out everywhere, Remove |
| F6 | P2 | 4 | Members lead | Boxes save at once here and wait for a button in two other cards, unsaid | Say “Ticking a box saves straight away.” in the lead |
| F7 | P2 | 1, 6 | Add’s result | Does not say what access was given | Name the Cabinets in the result |
| F8 | P2 | 2 | Invite line, `inviteText` | Impersonal, and does not say who it is from or what it is for | Say who invites, what The Lobby is and what they can open |
| F9 | P2 | 3 | Player question | A change in another row discards the question and what was typed | Keep it open, or leave “Their player isn’t added yet.” in the row |
| F10 | P2 | 3 | Foundry recap form | No way to discard changes and no sign that there are any | Show “Not saved yet” with “Undo changes” |
| F11 | P2 | 5 | Recap group and Writer | Offers people who can’t open Foundry. The fix is in another card | List people with Foundry first. Offer only writers in Writer |
| F12 | P2 | 3 | Admin tick | Unticking a mistaken admin tick leaves its Cabinet behind | Offer “Undo” in the outcome line |
| F13 | P2 | 1 | Player question | Opens unannounced, and its outcome appears beneath it | Put the status above the question and say a question follows |
| F14 | P2 | 4 | Locked box notes | One rule explained two ways, and “they” is the Owner in the Owner’s row | Use “comes with Foundry Admin, so it stays ticked.” for both |
| F15 | P2 | 9, 1 | Row outcomes | Saved, failed and unconfirmed outcomes look the same | Give failed and unconfirmed outcomes the problem mark |
| F16 | P2 | 1, 7 | Checkboxes while saving | A press on another box is dropped in silence. Source only | Queue ticks, or hold only the row that is saving |
| F17 | P2 | 5 | Remove question | Leaves out the Minecraft allowlist and mentions it only afterwards | Say it in the question for anyone who holds Minecraft |
| F18 | P2 | 5, 3 | Remove outcome | Moves the Owner to the end of the list | Show the outcome where the row was |
| F19 | P2 | 7 | Keyboard path, 1280 wide | About 80 stops before Email address. The jump link is hidden from 75rem | Keep the jump link at every width, shown on focus |
| F20 | P2 | 7, 9 | Invite | An invalid submit leaves focus on the button | Move focus to the first field with a problem |
| F21 | P2 | 7, 8 | Foundry recap card | A full editor for one Cabinet, about 1,150 px tall | Show one line with a Change button |
| F22 | P2 | 7 | Invite | Each invite means choosing the same access again | Offer “Invite another with the same access” |
| F23 | P2 | 6, 1 | Copy invite, `CopyInvite.tsx` | After a second failed copy the first still says its invite is selected | Let one place say so, the place whose line is selected |
| F24 | P2 | 2, 10 | Lobby Admin note | “The Owner command” is never explained | Name the command to run |
| F25 | P2 | 4 | Remove question | Looks like more row text, and opens about 230 px below the button that left | Put it in the notice shell under the address |
| F52 | P2 | 1 | Site card, Let’s Plan Soccer row | Reads “Answering” while the stand-in’s league is down. Seen in the lead’s walk | Read the backend’s `GET /league`, as #355 decided |
| F26 | P3 | 8 | Row, 1280 wide | “Admin access” wraps onto two lines in a 7rem column | Widen the column, or label it “Admin” |
| F27 | P3 | 9 | Site card | Reads healthy while the Members can’t load | Add a row for Members and sign-in |
| F28 | P3 | 9 | Invite address | One message for four different mistakes. Source only | Name the mistake found |
| F29 | P3 | 3 | Questions, 320 wide and 32 px | Opening a question does not bring both answers into view | Scroll the question and its answers into view |
| F30 | P3 | 4 | Checkboxes | Drawn in the browser’s thin grey, not navy | Draw a 2 px navy box |
| F31 | P3 | 8 | Last-here line | Breaks inside “Last here today” | Break at the dot |
| F32 | P3 | 8 | Address, 32 px | Breaks inside its ending | Allow a break after the @ and after dots first |
| F33 | P3 | 8 | Row | The empty outcome paragraph adds a gap under each row | Take it out of the grid while empty |
| F34 | P3 | 1 | Locked box | The focus ring is dimmed with the box | Dim the colour, not the opacity |
| F35 | P3 | 1 | Site card | “Checked just now.” never expires | Show the time of the check |
| F36 | P3 | 6 | Add’s result | No link to the new Member’s row | Offer “Go to their row” |
| F37 | P3 | 10 | Save group | Nothing says why it is unavailable | Say “Nothing to save”, or hide it |
| F38 | P3 | 6 | Members card | No count or summary | Put a count in the lead |
| F39 | P3 | 7 | Members list | No way to filter | Add a filter once the list is long |
| F40 | P3 | 8 | Invite player fields | “Minecraft player” and “Edition” stack at the same weight | Hide the Edition legend visually |
| F41 | P3 | 6 | Invite player fields | Open away from the box that asked, unannounced | Open them after the Cabinets group |
| F42 | P3 | 2 | Player question | Does not say which allowlist | “Add their Minecraft player, so they can join the worlds?” |
| F43 | P3 | 2 | Allowlist outcome | “can join running and stopped worlds now” is hard to parse. Shared with Minecraft Admin | Say what happens for a world that is running |
| F44 | P3 | 1 | Copy invite | A copy that works is not announced. Source only | Put “Invite copied.” in the status |
| F45 | P3 | 7 | Member rows | Not reachable by heading | Make the address a level 3 heading |
| F46 | P3 | 4 | Problem and sign-in panels | Titles are paragraphs, not headings | Make each a level 2 heading |
| F47 | P3 | 5 | Remove answers | “Yes, remove” is the heaviest thing in the row. The colour is site-wide | Name it fully, “Yes, remove NAME” |
| F48 | P3 | 7 | Side column, 1280 wide | Ends at about 2,530 px of a 3,472 px page | F4 and F21 shorten both columns |
| F49 | P3 | 8 | Invite line | Detector `nested-cards`. The bordered invite box sits inside its card | None. It is the notice shell the brief asks for |
| F50 | P3 | 8 | Site card, 1280 wide | Detector `straggler`. “PM” alone on the last line of Running version | Keep the time and “PM” together |
| F51 | P3 | 8 | Copy invite buttons, 32 px | Detector `cramped-padding`. 16 px beside the text where 17 px is asked | None needed. One rule narrows the padding on purpose at that size |

Questions skipped: the fix policy in #355 decides.
