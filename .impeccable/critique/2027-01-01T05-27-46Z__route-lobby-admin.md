---
target: "route:/lobby/admin"
p3_count: 19
url: 
pr: 
title: "Lobby Admin"
total_score: 28
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 1
p2_count: 13
heuristics: [{"n":1,"score":3},{"n":2,"score":3},{"n":3,"score":3},{"n":4,"score":3},{"n":5,"score":3},{"n":6,"score":3},{"n":7,"score":2},{"n":8,"score":2},{"n":9,"score":3},{"n":10,"score":3}]
target_identity: "file:/home/user/the-lobby/route:/lobby/admin"
timestamp: 2027-01-01T05-27-46Z
slug: route-lobby-admin
---
Method: dual-agent (A: claudeAgent/claude-opus-5-6, effort high, task 355-after-assess-A-1 · B: antigravity/gemini-4-neon, thought level xhigh, task 355-after-assess-B-1)

## Impeccable critique of `/lobby/admin`, after the fixes for #355

**28/40, Good.** This is the second and last critique for the-lobby#355. The first scored 24/40. Both assessments looked at the built page from commit `3feeab2`, which holds the fixes, in `lobby-verify launch --sign-in` runs, signed in as `admin@example.test`, an invented Member who holds Lobby Admin and both admin grants. Every Member was invented and ended in `.test`. Neither assessment saw the first reports or each other’s work. The review found no P0, 1 P1, 13 P2 and 19 P3 findings. Its IDs are written 2F1 to 2F33, because the first report uses F1 to F52.

Two findings of this round were fixed after it, in commit `4e9acbe`, and were not critiqued again: the jump link that moved the list (2F31) and the gap a question left in a row on a phone (2F12). #355 allows no third round. The lead checked both fixes in the page, and the section “After this round” says what was checked.

### Design health

| # | Heuristic | Score | Before | Key issue |
| --- | --- | ---: | ---: | --- |
| 1 | Visibility of system status | 3 | 3 | On a phone the result of Add Member lands below the window (2F1). |
| 2 | Match with the real world | 3 | 2 | The soccer box does not say what it gives before the tick (2F5). |
| 3 | User control and freedom | 3 | 2 | Recap edits have no way back (2F6). A question can open with its answers out of sight (2F7). |
| 4 | Consistency and standards | 3 | 2 | The recap’s boxes look like the saving ones and wait for a button (2F8). |
| 5 | Error prevention | 3 | 3 | A Member can be added with no Cabinets and no remark (2F9). |
| 6 | Recognition rather than recall | 3 | 3 | The add’s result has no link to the new row (2F24). |
| 7 | Flexibility and efficiency | 2 | 2 | A second tick made while the first is saving is ignored (2F4). |
| 8 | Aesthetic and minimalist design | 2 | 2 | Rows are tall and alike, and the phone page is very long (2F11, 2F13). |
| 9 | Error recovery | 3 | 2 | A refused player name is explained in the invite and fixed in the row (2F2). |
| 10 | Help and documentation | 3 | 3 | “The Owner command” is never explained (2F18). |
| **Total** | | **28/40** | **24/40** | **Good** |

### Design specificity verdict

**Specific in language and behaviour, ordinary in composition.** The verdict is the first report’s.

- **Design review.** An unrelated product could not use the words or rules unchanged. Minecraft Admin brings Minecraft, a Minecraft tick asks for the player, taking Foundry from the recap’s writer warns about the published card, and Remove lists what this site deletes. The colours, the one custard control and the icons are The Lobby’s. The composition is still a plain access list: each Member is the same stack of address, buttons and six boxes, and nothing shows at a glance who has what.
- **Deterministic scan.** The source scan of the 14 files in `web/src/lobby` found nothing. Assessment B made 15 scans of the page over nine states. They raised three rules. `hover-layout-shift` fired on the jump link in all four roster states at 1280 wide (2F31), and it is true: focusing the link moved the Members list down by about 52 px. `nested-cards` fired wherever an invite line showed (2F32), which is the notice box the brief asks for. `cramped-padding` fired on eight Copy invite buttons at 390 wide with 32 px text (2F33), one pixel under the detector’s line. The first report’s `straggler` (“PM” alone on a line) did not fire.
- **Visual overlays.** None. The detector read the signed-in page in place over the browser’s debugging port.

### Overall impression

The fixes did what they set out to do. The page no longer says anything untrue about Let’s Plan Soccer, one place at a time claims the selected invite, the keyboard has a short way to the invite, and the Site card tells a league outage from a healthy backend. The large weakness is unchanged, because #355 left it to an issue of its own: every Member is fully open, so ten Members still make a phone page 7,336 px tall (#511). The sharpest new finding is on a phone, where the invite’s result and a question’s answers open outside the window (2F1, 2F7).

### What’s working

1. **Consequences are specific.** Remove, Take Foundry and Save group read the current state first and name only what this Member stands to lose.
2. **Focus is handled with care.** Questions take focus, Escape gives it back to the control that asked, a refused form goes to the field at fault, and a recovered page lands on the title or the row concerned.
3. **Failure states stay useful.** A failed read keeps the Site card in view, tells “couldn’t check your access” from “can’t load the Members”, names the change in doubt, and brings back what was typed after Retry.

### Priority issues

- **[2F1 · P1] On a phone, the result of Add Member lands below the window.** At 390 × 844 the new row pushes the form down. Add Member moved from about 563 px to 770 px, and only the first line of the result showed. With a Minecraft player nothing of the result showed. **Why it matters:** the Owner sees an emptied form, which looks like a lost entry, and the line to send is out of sight. **Fix:** after an add, scroll the result into view, with its line and Copy invite. **Suggested command:** `/impeccable adapt`.
- **[2F2 · P2] A refused player name is explained in one place and fixed in another.** The invite says “Check the spelling, or choose Bedrock”, but its form has been cleared. The field to correct is in the new Member’s row, and nothing says so. **Fix:** end the message with a link to their row, and give the row’s field the refusal as its own problem line. **Suggested command:** `/impeccable harden`.
- **[2F3 · P2] After a change in doubt, the page has the answer and does not say it.** After a good Retry the row still reads “We couldn’t tell whether NAME can open Wish Lists now. The list now shows what the site has.” **Fix:** compare the change with the new list and say whether it was saved. **Suggested command:** `/impeccable clarify`.
- **[2F7 · P2] On small windows a question can open with its answers out of sight.** At 320 × 640 neither answer to Remove showed. At 390 × 844 both were cut by the window’s edge. **Fix:** after focus moves, scroll the whole question into view. **Suggested command:** `/impeccable adapt`.
- **[2F9 · P2] A Member can be added with no Cabinets and no remark.** The add succeeded with nothing ticked and gave the usual line. **Fix:** keep it allowed and say “They can open only Let’s Plan Soccer so far.” with a link to their row. **Suggested command:** `/impeccable clarify`.

### Persona red flags

The walk is the primary action, which is to invite a Member and choose their access.

- **Alex, an impatient power user.** Quick ticks in one row can be dropped (2F4). There is no filter and no way to see everyone who has one Cabinet. Invite a Member is out of reach from the fourth row down on a desktop (2F27).
- **Sam, on a keyboard and a screen reader.** The jump link saves a long run of stops, and the way back has no heading for each Member (2F26). After a refused player name the error is announced in the invite, and the field that fixes it is earlier in the page (2F2).
- **Casey, a distracted phone user.** Add Member appears to clear the form and do nothing (2F1). Remove sits beside Copy invite under the thumb (2F10).
- **Craig, the Owner.** Comes back after weeks and has to remember that the soccer box is not about opening soccer (2F5) and that the recap waits for Save group (2F8). Can add a relative with no Cabinets and hear about it from them (2F9).

### Minor observations

- The Owner’s own row calls them “they” (2F17), and two sentences explain the same lock (2F19).
- A failed Check again wipes the Site card’s last known answers (2F16).
- The problem panel is 640 px wide above a 768 px Site card (2F21).
- The two detector warnings that remain need no design change. The invite’s bordered box is the brief’s notice shell (2F32), and the button padding at 32 px text is one pixel under the detector’s line (2F33).

### Questions to consider

1. What if the list answered “who can open Foundry?” as easily as “what can Ada open?” A grid of Members against Cabinets would do both in a third of the height.
2. Does the recap’s group belong here, now that Foundry Admins have the same form on the Foundry page?
3. If a Member’s access changes a few times a year, why is every box live all the time?
4. Should a tick that gives admin access feel the same as one that gives Wish Lists?

### Where the two assessments agree and differ

- **Agree.** No contrast pair or focus ring fails. Nothing overflows at 390 or 320 wide, or at 390 wide with 32 px text. Focus lands where it should after every question, tick and Retry that either drove.
- **Only the detector caught.** The jump link moving the list at 1280 wide (2F31). The design review praised the link and did not Tab to it with the list in view.
- **Only the design review caught.** The P1 and all twelve of its P2 findings, among them the gap a question left in a row on a phone (2F12). None is visible to a rule that reads markup and pixels.
- **Only the lead’s walk covered.** The Site card with the league down, and a copy that works. Neither assessment was asked to take the stand-in’s league away, and the run’s browser refuses the clipboard.

### What was covered

Sizes are width by height in CSS pixels. “32 px” means 390 × 844 with the browser’s text size set to 32 px.

| # | State | Design review (A) | Detector and browser (B) | Lead’s walk |
| --- | --- | --- | --- | --- |
| 1 | Signed out | 1280 × 900 | 1280 wide | 1280 × 900, 390 × 844, 320 × 640, 32 px |
| 2 | No access | 1280 × 900 | 1280 wide | all four |
| 3 | Members listed, ten Members | 1280 × 900, 390 × 844, 320 × 640, 32 px | all four | all four |
| 4 | A question open, Remove and Sign out everywhere | Remove at all four. Sign out everywhere and Remove for the recap’s writer at 1280 | Remove at 1280 and 390. Sign out everywhere at 1280 | all four |
| 5 | A change said in a row | 1280 × 900 | 1280 wide | all four |
| 6 | The player question, with a refused name | 1280 × 900 | 1280 wide | all four |
| 7 | Invite, empty, filled, its result, already a Member | 1280 × 900, with no boxes ticked and a long address too. Filled, result and a refused name at 390 × 844 | 1280 wide, and the result at 390 × 844 | all four |
| 8 | A failed copy, in the add’s result and in two rows | 1280 × 900 | 1280 wide, and the add’s result at 390 × 844 | all four, and a copy that works at 1280 × 900 |
| 9 | Foundry recap, no group, a saved group, a published card, the save that asks | 1280 × 900. The list only at 390 × 844 | 1280 wide | all of it at 1280 × 900. No group only at the other three |
| 10 | Site card, as launched and after Check again | 1280 × 900, with a failed check | 1280 wide, 390 × 844 | all four, and with the stand-in’s league down |
| 11 | Access can’t be checked, with Retry | 1280 × 900 | 1280 wide, 390 × 844 | all four |
| 12 | Members can’t load, and a change the page couldn’t confirm, with Retry | 1280 × 900, with a Remove in doubt. Members can’t load at 390 × 844 | 1280 wide | all four |

Assessment B’s window at 1280 wide was 757 px tall, not 900, because its scans at that width did not hold the window’s height. Its phone sizes were held exactly.

**The whole page with ten Members is 7,336 px tall at 390 × 844.** Before the fixes it was 7,413 px. It is 7,861 px at 320 × 640 (7,887 before), 21,307 px at 390 × 844 with 32 px text (21,311 before) and 3,282 px at 1280 × 900 (3,472 before). The lead read each from the page just opened in a run seeded as the first round’s was. Assessment B read 7,336 px at 390 × 844 from its own run.

The two failed states came from the page itself, as in the first round. A small program on the browser’s debugging port answered the Members’ read with 503 `access_unavailable` or with 500 in place of the site. No Go code was changed for it.

### What was missed

- **Email invite.** A local run sends no email, so the button is not shown. Read in the source only.
- **A copy that works, by the assessments.** The run’s browser refuses the clipboard. The lead saw “Invite copied.” with a stand-in for the clipboard inside the page, which proves nothing about a real clipboard.
- **The league outage line, by the assessments.** Read in the source only. The lead saw it with the stand-in’s league down.
- **A league read that fails or is slow.** The stand-in’s league either answers or is down. The Go tests cover it.
- **The checking and saving states.** Local answers arrive too fast to capture, so 2F4 is from the source.
- **The page for a Lobby Admin without Minecraft Admin.** Not driven.
- **Reduced motion in the browser.** The helper has no switch for it. Judged from `web/src/styles.css`, where one rule turns off every animation and transition.
- **Forced colours, a real phone and a real screen reader.** Outside these runs. Accessibility was judged from the printed accessibility trees.
- **The detector’s hover check** past the first 60 controls of a roster.

### Stand-ins

Each run printed these lines in its `stand-ins.txt`.

- `scripts/access-stand-in.js` replaces Cloudflare in front of the site and Cloudflare Access on /signin and /admin. It proves nothing about Cloudflare, its sign-in page, its emailed code, its policies or the limit of the site’s real Lambda.
- `scripts/table-stand-in.js` replaces the site’s DynamoDB table, and refuses calls to every other AWS service. It proves nothing about DynamoDB, AWS or the site role’s permissions.
- `scripts/soccer-stand-in.js` replaces the soccer repo’s backend. It proves nothing about that backend or the league.
- `scripts/minecraft-stand-in.js` replaces the minecraft repo’s Launcher. It proves nothing about that Launcher, Crafty Controller or any game.
- `scripts/foundry-stand-in.js` replaces the foundry repo’s controller. It proves nothing about that controller or the Foundry host.
- A set of invented device settings, with a throwaway certificate, replaces the family’s Gateway settings. It proves nothing about the real filter or a real device.

### After this round

Commit `4e9acbe` changed two things this round found. Neither was critiqued again.

- **2F31.** From 75rem the jump link sits out of the flow in the Members card’s corner beside the title, the same size seen or unseen. The lead Tabbed to it at 1280 × 900: the first row stayed 374 px from the top of the page, and Enter moved focus to the Invite a Member heading. The detector’s scan of that build at 1280 × 900 found nothing.
- **2F12.** A row’s unseen buttons keep their room only from 40rem, where they sit beside the address. At 390 × 844 and 320 × 640 the gap is gone, and the row’s boxes move up by the buttons’ height when a question opens, 56 px for one button, as they did before #355. At 1280 × 900 the boxes still do not move.

### Since the first run

The first critique is `.impeccable/critique/2027-01-01T04-32-35Z__route-lobby-admin.md`. It was opened only after this report’s scores and findings were settled, and it changed none of them. “Still open” means the code is as it was, whether or not this round raised it again.

| First ID | P | What it said | Now |
| --- | --- | --- | --- |
| F1 | P1 | One failed read replaces the list and clears a half-typed invite | partly fixed. The invite’s draft comes back. The list is still replaced (#509) |
| F2 | P1 | The page says a Member can’t open Let’s Plan Soccer | partly fixed. The lines say what the grant gives. The box is unlabelled (2F5, #512) |
| F3 | P1 | An unconfirmed Remove can misreport the Member | partly fixed. The line says to press Remove again. The row has no mark (#510) |
| F4 | P1 | Every Member is fully expanded | still open (#511) |
| F5 | P2 | Remove leads the row, above Copy invite on a phone | still open (2F10) |
| F6 | P2 | Boxes save at once here and wait elsewhere, unsaid | partly fixed. The Members lead says so. The recap’s lead does not (2F8) |
| F7 | P2 | The add’s result does not say what access was given | still open |
| F8 | P2 | The invite line is impersonal | still open (#513) |
| F9 | P2 | Another row’s change discards the player question | still open (#514) |
| F10 | P2 | The recap form has no way back | still open (2F6, #515) |
| F11 | P2 | The recap offers people who can’t open Foundry | still open (2F13) |
| F12 | P2 | Unticking a mistaken admin tick leaves its Cabinet | still open |
| F13 | P2 | The player question opens unannounced | fixed. The row’s status says a question follows |
| F14 | P2 | One lock explained two ways, and “they” for the Owner | still open (2F17, 2F19) |
| F15 | P2 | Saved, failed and unconfirmed outcomes look the same | still open (#516) |
| F16 | P2 | A press on another box while saving is dropped | still open (2F4) |
| F17 | P2 | Remove’s question leaves out the allowlist | still open |
| F18 | P2 | Remove’s outcome moves the Owner to the end of the list | still open (2F14) |
| F19 | P2 | About 80 Tab stops before the invite at 1280 wide | fixed. The link is the fifth stop. At `3feeab2` focusing it moved the list (2F31), fixed after this round |
| F20 | P2 | An invalid submit leaves focus on the button | fixed |
| F21 | P2 | The recap card is a full editor | still open |
| F22 | P2 | Each invite means choosing the same access again | still open (#517) |
| F23 | P2 | After a second failed copy the first still says its invite is selected | fixed. One place at a time says so |
| F24 | P2 | “The Owner command” is never explained | still open (2F18) |
| F25 | P2 | Remove’s question looks like more row text | still open (2F28, #518) |
| F52 | P2 | The Site card says Answering while the league is down | fixed. Seen in the lead’s walk |
| F26 | P3 | “Admin access” wraps at 1280 wide | fixed |
| F27 | P3 | The Site card reads healthy while the Members can’t load | still open |
| F28 | P3 | One message for four mistakes in an address | still open |
| F29 | P3 | A question does not bring both answers into view | still open (2F7) |
| F30 | P3 | Checkboxes are drawn in the browser’s grey | still open (2F20) |
| F31 | P3 | The last-here line breaks inside “Last here today” | still open (2F29) |
| F32 | P3 | An address breaks inside its ending at 32 px | still open (2F29) |
| F33 | P3 | A row’s empty outcome line adds a gap | fixed |
| F34 | P3 | A locked box’s focus ring is dimmed | still open |
| F35 | P3 | “Checked just now.” never expires | still open (2F15) |
| F36 | P3 | The add’s result has no link to the new row | still open (2F24) |
| F37 | P3 | Nothing says why Save group is unavailable | still open |
| F38 | P3 | The Members card has no count | still open |
| F39 | P3 | The list has no filter | still open |
| F40 | P3 | The invite’s player labels stack at one weight | still open |
| F41 | P3 | The invite’s player fields open unannounced | still open |
| F42 | P3 | The player question does not say which allowlist | still open |
| F43 | P3 | “can join running and stopped worlds now” is hard to parse | still open |
| F44 | P3 | A copy that works is not announced | fixed. Seen by the lead with a stand-in for the clipboard |
| F45 | P3 | Member rows can’t be reached by heading | still open (2F26) |
| F46 | P3 | Problem panel titles are paragraphs | still open |
| F47 | P3 | “Yes, remove” is the heaviest thing in the row | still open |
| F48 | P3 | The side column ends well above the page’s end | still open |
| F49 | P3 | Detector `nested-cards` on the invite line | unchanged, and intended (2F32) |
| F50 | P3 | “PM” alone on a line | fixed |
| F51 | P3 | Detector `cramped-padding` at 32 px | unchanged (2F33) |

## All Findings

| ID | P | H | Where | What | Fix |
| --- | --- | --- | --- | --- | --- |
| 2F1 | P1 | 1 | Invite a Member, 390 × 844, `Invite.tsx` | The result of Add Member lands below the window, and the form looks emptied | Scroll the result into view after an add |
| 2F2 | P2 | 9 | An add with a refused Minecraft name, `Admin.tsx` | The invite explains the refusal, and the field to fix is in the new row, unsaid | Link to their row, and give the row’s field its own problem line |
| 2F3 | P2 | 9 | After a change in doubt and a good Retry, `members.ts` | The page still says “We couldn’t tell”, though it now has the answer | Say whether the change was saved |
| 2F4 | P2 | 7 | Any row, `parts.tsx`. Source only | A second tick made while the first is saving is ignored | Queue ticks, or say “Saving…” in the row. First report F16 |
| 2F5 | P2 | 2 | Let’s Plan Soccer box | Does not say what it gives until after the tick | A short line under the box. First report F2 |
| 2F6 | P2 | 3 | Foundry recap, `GroupSettings.tsx` | Edits can’t be discarded | A quiet “Undo changes”. First report F10 |
| 2F7 | P2 | 3 | A question at 320 × 640, 390 × 844 and 32 px | Opens with its answers out of sight or cut off | Scroll the whole question into view. First report F29 |
| 2F8 | P2 | 4 | Foundry recap’s boxes | Look like the saving ones and wait for a button, unsaid | Say so in the lead, and show “Not saved yet.” |
| 2F9 | P2 | 5 | Invite with no boxes ticked | Adds a Member with no Cabinets and the usual line | Say “They can open only Let’s Plan Soccer so far.” |
| 2F10 | P2 | 5 | Rows at 390 and 320 wide | Remove is the first or second button, 12 px from Copy invite | Put Remove last on narrow windows. First report F5 |
| 2F11 | P2 | 8 | Rows at 1280 wide | Copy invite takes a line of its own in 8 of 10 rows | Put it beside Remove from 40rem |
| 2F12 | P2 | 8 | A question at 390 and 320 wide, `.la-acts[data-asking]` | The unseen buttons leave a blank gap of about 115 px in the row | Keep their room only where they sit beside the address |
| 2F13 | P2 | 8 | Foundry recap, In the group | Every Member has equal weight, with “Can’t open Foundry yet” six times | List Members with Foundry first. First report F11 |
| 2F31 | P2 | 4 | Jump link at 1280 wide, `.la-jump`. Detector `hover-layout-shift` | Focusing “Invite a Member” moves the Members list down by about 52 px | Show it out of the flow |
| 2F14 | P3 | 1 | Remove’s outcome | Moves the page to the end of the list | Say it where the row was. First report F18 |
| 2F15 | P3 | 1 | Site card. Source only | Keeps old answers with no time on them | Read it again with the Members, or show the time. First report F35 |
| 2F16 | P3 | 1, 9 | Site card after a failed Check again | Every row goes, and so does the environment | Keep the last answers under a notice |
| 2F17 | P3 | 2 | The Owner’s own row | “which they hold” about the Owner | Say “which you hold”. First report F14 |
| 2F18 | P3 | 2, 10 | Rows that hold Lobby Admin | “Owner command” is never explained | Name the command. First report F24 |
| 2F19 | P3 | 4 | Locked box notes | Two sentences explain the same lock | Use one pattern. First report F14 |
| 2F20 | P3 | 4 | Checkboxes and radios | Keep the browser’s thin grey outline | Draw a 2 px navy box. First report F30 |
| 2F21 | P3 | 4 | Problem panel and Site card, 1280 wide | 640 px above 768 px, so the right edges miss | Give both one maximum width |
| 2F22 | P3 | 4 | A row’s refused player name | Focus stays on Add to allowlist | Move focus to the name field |
| 2F23 | P3 | 5 | Invite. Source only | The add emails at once, with no check for a likely slip | Ask “Did you mean …?” for near misses |
| 2F24 | P3 | 6 | Add’s result | No link to the new row | Offer “Go to their row”. First report F36 |
| 2F25 | P3 | 6 | Go to their row | Does not mark the row for a mouse or touch user | Show the focus outline for every input |
| 2F26 | P3 | 7 | Member rows | Not headings, so assistive technology can’t step between them | Make each address a level 3 heading. First report F45 |
| 2F27 | P3 | 7 | Invite a Member, 1280 wide | Scrolls away past the fourth row, and the jump link is for the keyboard only | Show the link to everyone, or add one at the list’s end |
| 2F28 | P3 | 8 | Remove’s question | One undivided paragraph | Put “Remove NAME?” on its own line in the bolder weight. First report F25 |
| 2F29 | P3 | 8 | Last-here line and long addresses | Break in awkward places | Break at the dot, and after “@” and “.”. First report F31, F32 |
| 2F30 | P3 | 8 | Remove’s outcome | Mentions the allowlist for a Member who never had Minecraft | Show it only when they held Minecraft |
| 2F32 | P3 | 8 | Invite line. Detector `nested-cards` | The bordered invite box sits inside its card | None. It is the notice shell the brief asks for. First report F49 |
| 2F33 | P3 | 8 | Copy invite buttons, 32 px. Detector `cramped-padding` | 16 px beside the text where 17 px is asked | None needed. First report F51 |

Questions skipped: the fix policy in #355 decides.
