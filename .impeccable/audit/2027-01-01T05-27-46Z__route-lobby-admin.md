---
target: "route:/lobby/admin"
p3_count: 7
total_score: 16
max_score: 20
p0_count: 0
p1_count: 1
p2_count: 3
title: "Lobby Admin"
target_identity: "file:/home/user/the-lobby/route:/lobby/admin"
timestamp: 2027-01-01T05-27-46Z
slug: route-lobby-admin
---
# Lobby Admin technical audit, after the fixes for #355

This is the second and last audit for the-lobby#355. The first scored 16/20. It audits the built page at `/lobby/admin` from commit `3feeab2`, which holds the fixes, in `lobby-verify launch --sign-in` runs, signed in as `admin@example.test`, an invented Member who holds Lobby Admin and both admin grants. Every Member was invented and ended in `.test`. Its IDs are written 2A1 to 2A11, because the first report uses A1 to A17.

Two findings of this round were fixed after it, in commit `4e9acbe`, and were not audited again: the jump link that moved the list (2A2) and the gap a question left in a row on a phone (2A3). #355 allows no third round. The section “After this round” says what was checked.

**No screen reader was run.** Accessibility was judged from the accessibility trees the run’s browser printed, from measured contrast, target sizes and focus rings, and from the source.

## Audit Health Score

| # | Dimension | Score | Before | Key finding |
| --- | --- | ---: | ---: | --- |
| 1 | Accessibility | 3 | 3 | The three P2 findings of the first audit are fixed. Small gaps remain: rows and panel titles are not headings, and a locked box’s focus ring is dimmed. |
| 2 | Performance | 4 | 4 | The page’s own script is 36.1 kB, 11.8 kB compressed. It opens with three reads that run together. |
| 3 | Theming | 3 | 3 | Every colour in the page’s own rules is a token. The checkboxes keep the browser’s grey outline. |
| 4 | Responsive design | 3 | 3 | Nothing overflows at any size, with a refused name at 32 px text too. On a phone the add’s result and a question’s answers open outside the window. |
| 5 | Implementation integrity | 3 | 3 | The source scan is clean and one place says which invite is selected. At this commit, focusing the jump link moved the list. |
| **Total** | | **16/20** | **16/20** | **Good** |

The total is the same because each band is wide. Ten of the first audit’s 17 findings are fixed, among them all six P2, one of those (A5) from 40rem only. This round has four findings at P1 or P2. Two came from the fixes themselves (2A2, 2A3), one was P3 in the first audit (2A4), and one was in the page before and the first audit did not look for it (2A1).

## Implementation Integrity Verdict

**Pass.** The page expresses The Lobby’s system. Its rules use the shared tokens, the shared card and button classes, and native checkboxes, fields and buttons. The detector found nothing in the 14 source files of `web/src/lobby`. In the page, the second assessment made 15 scans over nine states and the lead made four, one for each size. They raised three rules, and each was checked in place.

- `hover-layout-shift`, warning, true. At 1280 wide, focusing the “Invite a Member” jump link put it back in the flow and moved the Members list down by about 52 px (2A2). The fix for A1 caused it. It fired in all four roster scans at that width.
- `cramped-padding`, warning, true by one pixel. At 390 wide with 32 px text the Copy invite buttons have 16 px beside their text where the rule asks for 17 px (2A9). One rule narrows the padding on purpose at that size.
- `nested-cards`, warning, intended. The invite line’s bordered box sits inside its card. It is the notice shell the brief asks for, so it is not a finding here.
- `straggler`, which the first audit raised for “PM” alone on a line, did not fire.
- `bounce-easing` at `web/src/styles.css:1205` styles The VIP Lobby’s joystick. It is not on this page.

The detector hovers and focuses at most 60 controls a page. A roster with ten Members has about 105, so the rest were not checked for movement on hover.

## Executive Summary

- Audit Health Score: **16/20** (Good), as before.
- 11 findings. No P0, 1 P1, 3 P2 and 7 P3. The first audit had 17: no P1, 6 P2 and 11 P3.
- The top issues:
  1. On a phone the result of Add Member lands below the window (2A1).
  2. Focusing the jump link moved the list at 1280 wide (2A2). Fixed after this round.
  3. A question left a blank gap in its row on a phone (2A3). Fixed after this round.
  4. A question can open with its answers out of sight on a small window (2A4).
- Next steps: none in #355. 2A1 and 2A4 each get an issue of their own.

## Detailed Findings by Severity

### P1

**[P1] 2A1. On a phone the result of Add Member lands below the window**
- **Location:** `web/src/lobby/Invite.tsx`, and the order of the list and the invite under 75rem.
- **Category:** Responsive.
- **Impact:** at 390 × 844 the new Member’s row opens above the invite and pushes the form down. In the lead’s run the new row pushed the form down by 348 px, and after the press Add Member sat about 750 px down an 844 px window. The result is 296 px tall and starts under the button, so little more than its first line showed: no invite line and no Copy invite. The form is emptied, which looks like a lost entry. Focus stays on Add Member and the status is announced, so a screen reader user hears the result. Critique 2F1 is the same finding. The fixes did not change the order of the list and the invite, so the page did this before them, and the first audit did not look.
- **WCAG/Standard:** none. 4.1.3 Status Messages is met.
- **Recommendation:** after an add, scroll the result into view, with its line and Copy invite.
- **Suggested command:** `/impeccable adapt`.

### P2

**[P2] 2A2. Focusing the jump link moved the list at 1280 wide**
- **Location:** `.la-jump` in `web/src/styles.css`, from 75rem.
- **Category:** Implementation integrity.
- **Impact:** the link was out of the flow until it took focus, and then took a line of its own above the list. The first Member’s row moved down by about 52 px each time focus passed through the link. Critique 2F31 is the same finding.
- **WCAG/Standard:** none.
- **Recommendation:** show the link out of the flow, the same size seen or unseen.
- **Suggested command:** `/impeccable layout`.

**[P2] 2A3. A question left a blank gap in its row on a phone**
- **Location:** `.la-acts[data-asking]` in `web/src/styles.css`.
- **Category:** Responsive.
- **Impact:** the fix for A5 kept the room of a row’s unseen buttons so that the boxes would not move. Under 40rem the buttons sit on lines of their own, so the room kept was a blank gap of about 115 px between the address and the boxes, and it pushed the question further down the window. Critique 2F12 is the same finding.
- **WCAG/Standard:** none.
- **Recommendation:** keep the room only where the buttons sit beside the address.
- **Suggested command:** `/impeccable adapt`.

**[P2] 2A4. A question can open with its answers out of sight**
- **Location:** `web/src/lobby/MemberList.tsx`, where a question takes focus.
- **Category:** Responsive.
- **Impact:** at 320 × 640 Remove’s question is 270 px tall and opened with both answers below the window. At 390 × 844 the design review saw both answers cut by the window’s edge. Focus moves to the question’s text, and the browser brings only that into view. This is the first audit’s A12, which was P3. It is P2 here with critique 2F7, because it happened at 390 × 844 too.
- **WCAG/Standard:** none. The answers are next in the Tab order.
- **Recommendation:** after focus moves, scroll the whole question into view.
- **Suggested command:** `/impeccable adapt`.

### P3

| ID | Category | Location | What | Recommendation |
| --- | --- | --- | --- | --- |
| 2A5 | Accessibility | Problem and sign-in panels | Each title is a paragraph that looks like a heading. First audit A7 | Make it a level 2 heading, keeping the alert |
| 2A6 | Accessibility | Member rows | The address is a paragraph, so rows can’t be reached by heading. First audit A8, critique 2F26 | Make the address a level 3 heading |
| 2A7 | Accessibility | `.la-tool[data-locked] input` | A locked box is drawn at 55% opacity, which fades its focus ring too. First audit A10 | Dim the colour, or draw the ring on the label |
| 2A8 | Accessibility | A row’s refused player name | Focus stays on Add to allowlist, where the invite’s form now moves it to the field at fault. Critique 2F22 | Move focus to the name field |
| 2A9 | Responsive | Copy invite buttons at 32 px text | 16 px beside the text where the detector asks for 17 px. First audit A14 | None needed |
| 2A10 | Theming | Checkboxes and radios | They keep the browser’s thin grey outline where fields and buttons have 2 px navy. First audit A11, critique 2F20 | Draw a navy box that still works in forced colours |
| 2A11 | Performance | Site-wide stylesheet | One 160.9 kB stylesheet, 31.9 kB compressed, carries every page’s rules. It is site-wide. First audit A17 | None for this page |

## What was measured

- **Contrast.** No pair fails. The lowest is 4.56 to 1, the unavailable Save group button. Body text on a card is 10.7 to 1, the custard button 9.11 to 1 and the header 6.65 to 1. Two menus in the recap card could not be measured because their arrow is a background picture.
- **Focus rings.** None missing.
- **Target sizes.** Every button, field, menu and link is at least 44 px tall, the jump link among them. Checkbox and radio inputs are 20 × 20 px inside labels that are at least 44 px tall, and the label is the target.
- **Console.** No script error or warning in any state. The only lines are the browser’s own notes for answers that were meant to fail.
- **Sideways scrolling.** None at 390 × 844, 320 × 640 or 390 × 844 with 32 px text. With the refused name of A4 showing at 32 px text, the page is as wide as the window at 390 and at 320.
- **A row’s boxes when a question opens.** At 1280 × 900 they do not move. The first audit measured 21 px there.
- **Focus.** An empty Add Member moves focus to Email address, and a refused name in the invite moves it to the name field. The jump link is the fifth Tab stop at 1280 wide, and Enter moves focus to the Invite a Member heading. The first audit counted about 80 stops.
- **Page structure.** As in the first audit. A row’s status now says when a question about the player name follows.
- **Reduced motion.** One rule in `web/src/styles.css` turns off every animation and transition. Judged from the source.
- **Build sizes,** from the build of `4e9acbe`. `Admin` script 36,144 bytes, 11,785 compressed (34,551 and 11,189 before). Shared script 247,566 bytes, 77,310 compressed (the same). Stylesheet 160,878 bytes, 31,851 compressed (160,447 and 31,769 before). The page still opens with three reads.
- **Whole page height with ten Members.** 7,336 px at 390 × 844 (7,413 before). 7,861 px at 320 × 640 (7,887 before). 21,307 px at 390 × 844 with 32 px text (21,311 before). 3,282 px at 1280 × 900 (3,472 before).

## What was covered and missed

The second assessment drove all twelve states of #355 at 1280 wide, the list at all four sizes, and the Remove question, the add’s result, a failed copy, the Site card and access that can’t be checked at 390 × 844. Its window at 1280 wide was 757 px tall, not 900. The lead walked all twelve states at 1280 × 900, 390 × 844, 320 × 640 and 390 × 844 with 32 px text, with the recap’s saved group, published card and two questions at 1280 × 900 only. The lead also saw the Site card with the stand-in’s league down, where it now reads “Answering, but the league’s schedule service is down”, and a copy that works, with a stand-in for the clipboard inside the page.

The two failed states came from the page itself, as in the first audit. A small program on the browser’s debugging port answered the Members’ read with 503 `access_unavailable` or with 500 in place of the site. No Go code was changed for it.

Missed:

- **A screen reader, a real phone and forced colours.** Not run.
- **Email invite.** A local run sends no email, so the button is not shown.
- **A real clipboard.** The run’s browser refuses it. The stand-in inside the page proves nothing about one.
- **A league read that fails or is slow.** The stand-in’s league either answers or is down. The Go tests cover it.
- **Reduced motion and touch in the browser.** The helper has no switch for either. Presses were made with a mouse in an emulated phone window.
- **The detector’s hover check** past the first 60 controls of a roster.
- **The page for a Lobby Admin without Minecraft Admin.** Not driven.

Stand-ins, as each run’s `stand-ins.txt` printed them:

- `scripts/access-stand-in.js` replaces Cloudflare in front of the site and Cloudflare Access on /signin and /admin. It proves nothing about Cloudflare, its sign-in page, its emailed code, its policies or the limit of the site’s real Lambda.
- `scripts/table-stand-in.js` replaces the site’s DynamoDB table, and refuses calls to every other AWS service. It proves nothing about DynamoDB, AWS or the site role’s permissions.
- `scripts/soccer-stand-in.js` replaces the soccer repo’s backend. It proves nothing about that backend or the league.
- `scripts/minecraft-stand-in.js` replaces the minecraft repo’s Launcher. It proves nothing about that Launcher, Crafty Controller or any game.
- `scripts/foundry-stand-in.js` replaces the foundry repo’s controller. It proves nothing about that controller or the Foundry host.
- A set of invented device settings, with a throwaway certificate, replaces the family’s Gateway settings. It proves nothing about the real filter or a real device.

## After this round

Commit `4e9acbe` changed two things this round found. Neither was audited again.

- **2A2.** From 75rem the jump link sits out of the flow in the Members card’s corner beside the title, the same size seen or unseen. The detector’s scans of that build found nothing at 1280 × 900, 390 × 844 and 320 × 640, and only `cramped-padding` at 32 px text. The lead Tabbed to the link at 1280 × 900: the first row stayed 374 px from the top of the page, and Enter moved focus to the Invite a Member heading.
- **2A3.** A row’s unseen buttons keep their room only from 40rem. At 390 × 844 and 320 × 640 the gap is gone, and the row’s boxes move up by the buttons’ height when a question opens, 56 px for one button, as they did before #355. So A5 is fixed from 40rem and is as it was on a phone.

The lead also looked at 2A1 and 2A4 in that build, and both are as described.

## Patterns & Systemic Issues

- **What opens can land outside the window.** The add’s result (2A1) and a question’s answers (2A4) both appear below what was pressed, and on a phone nothing brings them into view.
- **A fix can move the page.** Two fixes of the first round each moved something else: the jump link moved the list (2A2), and the kept room made a gap (2A3). Both showed only in the size the fix was not made for.
- **The page is long because every row is open.** Critique F4 and #511 cover it.

## Positive Findings

- Every colour in the page’s own rules is a token, and no contrast pair fails.
- Every control has a visible focus ring, a name that includes its Member and a target at least 44 px tall.
- One place at a time says which invite is selected, and a copy that works is announced.
- A refused form moves focus to the field at fault, and a recovered page gives back what was typed.
- The Site card tells a league outage from a healthy backend.

## Since the first audit

The first audit is `.impeccable/audit/2027-01-01T04-32-36Z__route-lobby-admin.md`.

| First ID | P | What it said | Now |
| --- | --- | --- | --- |
| A1 | P2 | About 80 Tab stops before the invite on a wide window | fixed. The link is the fifth stop. At `3feeab2` focusing it moved the list (2A2), fixed after this round |
| A2 | P2 | The player question opens without an announcement | fixed |
| A3 | P2 | An invalid submit leaves focus on Add Member | fixed |
| A4 | P2 | At 32 px text a refused player name makes the page wider than the window | fixed |
| A5 | P2 | A row’s boxes move when a question opens or closes | fixed from 40rem. At `3feeab2` it left a gap on a phone (2A3). After this round a phone is as it was before #355 |
| A6 | P2 | Each Copy invite keeps its own result | fixed |
| A7 | P3 | Panel titles are paragraphs | still open (2A5) |
| A8 | P3 | Rows can’t be reached by heading | still open (2A6) |
| A9 | P3 | A copy that works is not announced | fixed. Seen with a stand-in for the clipboard |
| A10 | P3 | A locked box’s focus ring is dimmed | still open (2A7) |
| A11 | P3 | Checkboxes keep the browser’s grey outline | still open (2A10) |
| A12 | P3 | A question does not bring both answers into view | still open, P2 this round (2A4) |
| A13 | P3 | The jump link is under 44 px tall | fixed. It is 44 px |
| A14 | P3 | Detector `cramped-padding` at 32 px text | unchanged (2A9) |
| A15 | P3 | Comments name parts the page no longer has | fixed |
| A16 | P3 | “PM” alone on a line | fixed |
| A17 | P3 | One site-wide stylesheet | unchanged (2A11) |

## Recommended Actions

1. **[P1] `/impeccable adapt`**: bring the add’s result into view on a phone (2A1), in an issue of its own.
2. **[P2] `/impeccable adapt`**: bring a question’s answers into view (2A4), in an issue of its own.
3. **[P3] `/impeccable polish`**: the remaining small items.
