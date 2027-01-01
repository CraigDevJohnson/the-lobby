---
target: "route:/lobby/admin"
p3_count: 11
total_score: 16
max_score: 20
p0_count: 0
p1_count: 0
p2_count: 6
title: "Lobby Admin"
target_identity: "file:/home/user/the-lobby/route:/lobby/admin"
timestamp: 2027-01-01T04-32-36Z
slug: route-lobby-admin
---
# Lobby Admin technical audit, before the fixes for #355

This is the baseline for the-lobby#355. Nothing was fixed before it was written. It audits the built page at `/lobby/admin` from commit `7f41a9a`, in `lobby-verify launch --sign-in` runs, signed in as `admin@example.test`, an invented Member who holds Lobby Admin and both admin grants. Every Member was invented and ended in `.test`.

**No screen reader was run.** Accessibility was judged from the accessibility trees the run’s browser printed, from measured contrast, target sizes and focus rings, and from the source.

## Audit Health Score

| # | Dimension | Score | Key finding |
| --- | --- | ---: | --- |
| 1 | Accessibility | 3 | No contrast or focus ring fails. On a wide window about 80 Tab stops lie before the invite, and the player question opens unannounced. |
| 2 | Performance | 4 | The page’s own script is 34.6 kB, 11.2 kB compressed. It opens with three reads that run together. |
| 3 | Theming | 3 | Every colour in the page’s own rules is a token. The checkboxes keep the browser’s grey outline. |
| 4 | Responsive design | 3 | Nothing overflows at 390 or 320 wide. At 32 px text a refused player name makes the page 51 px wider than the window, and a row’s boxes jump when a question opens. |
| 5 | Implementation integrity | 3 | The source scan is clean. Each Copy invite keeps its own result, so several can claim the one selection. |
| **Total** | | **16/20** | **Good** |

## Implementation Integrity Verdict

**Pass.** The page expresses The Lobby’s system. Its rules use the shared tokens, the shared card and button classes, and native checkboxes, fields and buttons. The detector found nothing in the 14 source files of `web/src/lobby`, with the project’s settings and without them. In the page it raised three rules across 19 scans, and each was checked in place.

- `straggler`, advisory, true. “PM” sits alone on the last line of Running version in the Site card at 1280 wide (A16).
- `cramped-padding`, warning, true by one pixel. At 390 wide with 32 px text the Copy invite buttons have 16 px beside their text where the rule asks for 17 px (A14). One rule narrows the padding on purpose at that size.
- `nested-cards`, warning, intended. The invite line’s bordered box sits inside its card. It is the notice shell the brief asks for, so it is not a finding here.
- `bounce-easing` at `web/src/styles.css:1205` styles The VIP Lobby’s joystick. It is not on this page.

The detector hovers and focuses at most 60 controls a page. A roster with ten Members has about 105, so the rest were not checked for movement on hover.

## Executive Summary

- Audit Health Score: **16/20** (Good).
- 17 findings. No P0, no P1, 6 P2 and 11 P3.
- The top issues:
  1. At 32 px text a refused player name makes the page wider than the window (A4).
  2. A row’s boxes move when a question opens or closes, by 108 px on a phone (A5).
  3. Each Copy invite keeps its own result (A6).
  4. The keyboard path to the invite is about 80 stops on a wide window (A1).
  5. The player question opens without an announcement (A2).
- Next steps: fix A4, A5 and A6 in the page’s own files, then decide A1 to A3 with the matching critique findings.

## Detailed Findings by Severity

### P2

**[P2] A1. About 80 Tab stops lie before the invite on a wide window**
- **Location:** `.la-jump` in `web/src/styles.css`, hidden from 75rem. `web/src/lobby/MemberList.tsx:154`.
- **Category:** Accessibility.
- **Impact:** a keyboard user passes 4 stops in the header and 77 in the list before Email address. The page has no skip link. Headings and regions do let a screen reader user jump. Critique F19 is the same finding.
- **WCAG/Standard:** 2.4.1 Bypass Blocks is met by the headings and regions. This is about effort, not a failure.
- **Recommendation:** keep the “Invite a Member” link at every width, shown on focus where the invite is already in view.
- **Suggested command:** `/impeccable harden`.

**[P2] A2. The player question opens without an announcement**
- **Location:** `web/src/lobby/MemberList.tsx:293` and `:309`.
- **Category:** Accessibility.
- **Impact:** after a Minecraft tick the tree shows focus on the box, the status “… can open Minecraft now.”, and a new form after the boxes. Nothing says a question was asked. Critique F13 is the same finding.
- **WCAG/Standard:** 4.1.3 Status Messages, in spirit. The form is reachable in order.
- **Recommendation:** say in the status that a question follows, and put the status before the form.
- **Suggested command:** `/impeccable harden`.

**[P2] A3. An invalid submit leaves focus on Add Member**
- **Location:** `web/src/lobby/Invite.tsx:58`.
- **Category:** Accessibility.
- **Impact:** “Type their email address.” is an alert and the field is marked invalid, and focus stays on the button below six checkboxes. Critique F20 is the same finding.
- **WCAG/Standard:** 3.3.1 Error Identification is met. Moving focus is the usual next step.
- **Recommendation:** move focus to the first field with a problem.
- **Suggested command:** `/impeccable harden`.

**[P2] A4. At 32 px text a refused player name makes the page wider than the window**
- **Location:** `.la-ask` and `.la-problem-line` in `web/src/styles.css`. `web/src/lobby/MemberList.tsx:363`.
- **Category:** Responsive.
- **Impact:** with the player question open in a row and the line “No Java account is named NobodyByThatName. …” showing, the page is 441 px wide in a 390 px window and 436 px wide in a 320 px window. The question’s one grid column grows to the longest word in that line, 398 px, and every part of the question takes that width. A Java name can be 16 characters, so a real name does this. The page then scrolls sideways and the field runs off the right edge. Without the line the question is 305 px wide and fits. At 16 px text it fits at both widths.
- **WCAG/Standard:** 1.4.4 Resize Text. The content stays reachable by scrolling sideways, so this is P2.
- **Recommendation:** let the question’s column shrink, `minmax(0, 1fr)`, and let the line break inside a long name.
- **Suggested command:** `/impeccable adapt`.

**[P2] A5. A row’s boxes move when a question opens or closes**
- **Location:** `web/src/lobby/MemberList.tsx:196`, where the row’s buttons are left out while a question is open.
- **Category:** Responsive.
- **Impact:** opening Sign out everywhere in a row moved that row’s first box up by 108 px at 390 × 844, 21 px at 1280 × 900 and 226 px at 390 × 844 with 32 px text. A Minecraft tick opens the player question, so the box just pressed leaves the pointer and another Cabinet’s box takes its place. Closing the question moves them back. A second press in the same place changes a different Cabinet. Critique F25 saw the buttons leave.
- **WCAG/Standard:** none. It is an error-prone layout shift caused by the Owner’s own press.
- **Recommendation:** keep the row’s buttons in place while a question is open, held, or reserve their space.
- **Suggested command:** `/impeccable layout`.

**[P2] A6. Each Copy invite keeps its own result**
- **Location:** `web/src/lobby/CopyInvite.tsx:33`.
- **Category:** Implementation integrity.
- **Impact:** after a failed copy in the add’s result and in two rows, three places say “The invite is selected above, so you can copy it yourself.” The browser has selected only the last. The state that says so lives in each copy, and the selection is one for the page. Critique F23 is the same finding, and #355 names it as a known fault.
- **WCAG/Standard:** none.
- **Recommendation:** hold which place has the selection once, above every copy.
- **Suggested command:** `/impeccable harden`.

### P3

| ID | Category | Location | What | Recommendation |
| --- | --- | --- | --- | --- |
| A7 | Accessibility | Problem and sign-in panels | Each title is a paragraph that looks like a heading. Critique F46 | Make it a level 2 heading, keeping the alert |
| A8 | Accessibility | Member rows | A row is a list item named by its address, and the address is a paragraph, so rows can’t be reached by heading. Critique F45 | Make the address a level 3 heading |
| A9 | Accessibility | `CopyInvite.tsx:72` | A copy that works changes the button to “Copied” and leaves the status empty. Source only. Critique F44 | Put “Invite copied.” in the status |
| A10 | Accessibility | `.la-tool[data-locked] input` | A locked box is drawn at 55% opacity, which fades its focus ring too. Critique F34 | Dim the colour, or draw the ring on the label |
| A11 | Theming | Checkboxes and radios | They keep the browser’s thin grey outline where fields and buttons have 2 px navy. Critique F30 | Draw a navy box that still works in forced colours |
| A12 | Responsive | Questions at 320 × 640 and at 32 px text | Opening a question does not bring both answers into view. Critique F29 | Scroll the question and its answers into view |
| A13 | Responsive | `.la-jump a` | “Invite a Member” is 124.5 × 25.5 px at 390 and 320 wide. That passes 24 px and is under 44 px | Give it a 44 px tall target |
| A14 | Responsive | Copy invite buttons at 32 px text | 16 px beside the text where the detector asks for 17 px. Critique F51 | None needed |
| A15 | Implementation integrity | `web/src/styles.css`, the Lobby Admin rules, and comments in `Invite.tsx`, `MemberList.tsx`, `members.ts` | Comments still say “Your Tools and Admin Tools” and “Minecraft Launcher”, which the page no longer says | Update them when those lines are next changed |
| A16 | Implementation integrity | Site card, 1280 wide | “PM” alone on the last line of Running version. Critique F50 | Keep the time and “PM” together |
| A17 | Performance | Site-wide stylesheet | One 160.4 kB stylesheet, 31.8 kB compressed, carries every page’s rules. It is site-wide | None for this page |

## What was measured

- **Contrast.** No pair fails. The lowest is 4.56 to 1, the unavailable Save group button. Body text on a card is 10.7 to 1, the custard button 9.11 to 1 and the header 6.65 to 1. Two menus in the recap card could not be measured because their arrow is a background picture.
- **Focus rings.** None missing. Every control shows a 3 px navy ring, and the custard buttons draw theirs a different way with the same result.
- **Target sizes.** Every button, field, menu and header link is at least 44 px tall. Checkbox and radio inputs are 20 × 20 px inside labels that are at least 44 px tall, and the label is the target. The jump link is the one exception (A13).
- **Console.** No script error or warning in any state. The only lines are the browser’s own notes for answers that were meant to fail.
- **Sideways scrolling.** None at 390 × 844, 320 × 640 or 390 × 844 with 32 px text, in the roster and the other states, except A4.
- **Page structure.** One level 1 heading, four regions each with a level 2 heading, a banner, a named navigation and a footer. Every row control carries its Member’s address in its name. A roster of ten has 25 empty status nodes that wait for an outcome, which is the intended pattern.
- **Reduced motion.** One rule in `web/src/styles.css` turns off every animation and transition. Nothing on this page depends on movement to say what changed.
- **Build sizes.** `Admin` script 34,551 bytes, 11,189 compressed. Shared script 247,566 bytes, 77,310 compressed. Stylesheet 160,447 bytes, 31,769 compressed. The page opens with three reads, for the Members, the recap and the site’s status.
- **Whole page height with ten Members.** 7,413 px at 390 × 844. 7,887 px at 320 × 640. 21,311 px at 390 × 844 with 32 px text. 3,472 px at 1280 × 900. #220 measured 2,938 px at 390 wide with three Members.

## What was covered and missed

All twelve states of #355 were walked at 1280 × 900, 390 × 844, 320 × 640 and 390 × 844 with 32 px text. They are signed out, no access, Members listed, a question open, a change said in a row, the player question with a refused name, the invite and its result, a failed copy in one and two places, the Foundry recap, the Site card, access that can’t be checked, and Members that can’t load or a change the page couldn’t confirm. The recap’s saved group, published card and two questions were driven at 1280 × 900 only. The Site card was also checked with the stand-in’s league down, where it still read “Answering”.

The two failed states came from the page itself. The page learns that access can’t be checked from `GET /api/lobby/members` answering 503 with the code `access_unavailable`, not from `GET /api/me`. A small program on the browser’s debugging port answered that request, and the Members’ read with 500, in place of the site. No Go code was changed.

Missed:

- **A screen reader, a real phone and forced colours.** Not run.
- **Email invite.** A local run sends no email, so the button is not shown.
- **A copy that works.** The run’s browser refuses the clipboard, so every copy fails.
- **Reduced motion and touch in the browser.** The helper has no switch for either. Presses were made with a mouse in an emulated phone window.
- **The detector’s hover check** past the first 60 controls of a roster.
- **One limit of the helper.** While the page is wider than the window, as in A4, the helper’s presses land in the wrong place. That is why A4 was found. It says nothing about a person’s press.

Stand-ins, as each run’s `stand-ins.txt` printed them:

- `scripts/access-stand-in.js` replaces Cloudflare in front of the site and Cloudflare Access on /signin and /admin. It proves nothing about Cloudflare, its sign-in page, its emailed code, its policies or the limit of the site’s real Lambda.
- `scripts/table-stand-in.js` replaces the site’s DynamoDB table, and refuses calls to every other AWS service. It proves nothing about DynamoDB, AWS or the site role’s permissions.
- `scripts/soccer-stand-in.js` replaces the soccer repo’s backend. It proves nothing about that backend or the league.
- `scripts/minecraft-stand-in.js` replaces the minecraft repo’s Launcher. It proves nothing about that Launcher, Crafty Controller or any game.
- `scripts/foundry-stand-in.js` replaces the foundry repo’s controller. It proves nothing about that controller or the Foundry host.
- A set of invented device settings, with a throwaway certificate, replaces the family’s Gateway settings. It proves nothing about the real filter or a real device.

## Patterns & Systemic Issues

- **State that belongs to the page is kept in a part of it.** The copy result (A6) and the invite’s draft (critique F1) both live in one component, and both go wrong when the page needs one answer.
- **A question replaces what is near it.** The row’s buttons leave (A5), the answers can fall outside the window (A12), and the question is not announced (A2).
- **The page is long because every row is open.** Critique F4 covers it. It is why the keyboard path (A1) and the jump link (A13) matter.

## Positive Findings

- Every colour in the page’s own rules is a token, and no contrast pair fails.
- Every control has a visible focus ring and a name that includes its Member.
- Questions take focus, give it back to the button that asked, and close on Escape.
- Failed and unconfirmed answers are told apart, and Retry says what it found.
- The page’s script is small and is loaded only for this page.

## Since the December audit

An earlier audit of this page was written on 2026-12-10 and was never committed. It scored 16/20 with 5 P2 and 4 P3 findings. It was read only after this report’s scores and findings were settled, and it changed none of them.

| December finding | P | Now |
| --- | --- | --- |
| Status lines left the accessibility tree while empty | P2 | fixed. They stay in the tree, empty |
| Focus moves raced the next render | P2 | fixed in what was driven. Every focus move in these runs landed where it should |
| The Owner’s locked Lobby Admin box read as unticked | P2 | partly fixed. That box is gone. Other locked boxes are still drawn at 55% opacity (A10) |
| The invite’s address field overflowed at 320 wide and at 200% text | P2 | fixed. A different overflow at 200% text was found (A4) |
| The page loaded every route in one script | P2 | fixed. Its own script is 34.6 kB |
| The header shifted when Sign out arrived | P3 | unchecked. The checking state is too brief to capture in a local run |
| Retry’s message was in the tree twice, and a failed first Site check was an alert | P3 | partly fixed. The message is there once. The alert remains |
| A row’s buttons came after its boxes in Tab order on a wide window | P3 | fixed |
| A signed-out Visitor got an empty navigation landmark | P3 | fixed |

## Recommended Actions

1. **[P2] `/impeccable harden`**: one place for the copy result (A6), the announcement for the player question (A2) and focus after an invalid submit (A3).
2. **[P2] `/impeccable adapt`**: let the player question shrink at large text (A4).
3. **[P2] `/impeccable layout`**: keep a row’s buttons in place while a question is open (A5), and the jump link at every width (A1).
4. **[P3] `/impeccable polish`**: the remaining small items, after the fixes above.
