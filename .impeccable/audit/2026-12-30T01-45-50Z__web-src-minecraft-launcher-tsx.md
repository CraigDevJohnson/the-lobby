---
target: web/src/minecraft/Launcher.tsx
p3_count: 2
total_score: 18
max_score: 20
p0_count: 0
p1_count: 0
p2_count: 0
title: "Minecraft"
target_identity: "file:/home/user/the-lobby/web/src/minecraft/Launcher.tsx"
target_fingerprint: "sha256:65007440e47aed642c36bf2cede8999ea640775e5dd95d1cbcdf58d6aef1ee62"
target_path: /home/user/the-lobby/web/src/minecraft/Launcher.tsx
timestamp: 2026-12-30T01-45-50Z
slug: web-src-minecraft-launcher-tsx
---
# Minecraft Worlds technical audit after the first fixes for #348

## Audit Health Score

| # | Dimension | Score | Evidence |
| --- | --- | --- | --- |
| 1 | Accessibility | 3 | The ready shortcut, goal focus and copy status now agree with the task. A partial connection still gets a generic announcement. |
| 2 | Performance | 4 | The first two reads overlap. Even four Worlds remain inside the file and API budgets. |
| 3 | Theming | 4 | The palette, typography and state marks stay consistent. |
| 4 | Responsive design | 3 | Long values and actions fit. Reaching Copy at very large text still takes a shortcut or a long scroll. |
| 5 | Implementation integrity | 4 | Device, readiness, current selection and recovery controls report what the page can confirm. |
| **Total** | | **18/20** | **Excellent** |

## Implementation integrity verdict

Pass. At `039bb280`, the single board, device question, original World art, status marks and quiet Stop match the product brief. The Impeccable source check found no issues in `web/src/minecraft/Launcher.tsx` or the accompanying page, joining, goals, status and plot components. The local overlay reported no anti-patterns at desktop, phone or large text. Its console was quiet during those observations. No detector finding required dismissal.

## Executive summary

Two P3 observations remain. There are no P0, P1 or P2 technical findings. The seven earlier problems have working fixes in the browser. The main remaining opportunities are clearer spoken text about the other edition and shortening the trip to the address when text is very large.

## Detailed findings by severity

| ID | P | Category and location | Impact and evidence | Recommendation |
| --- | --- | --- | --- | --- |
| A1 | P3 | Accessibility, `logic.ts:279–296` | With only Bedrock available and Java selected, the live region says “Creative is ready.” The lead and card specify Bedrock. Someone relying on just the change message may need to reread the card. | Consider `/impeccable clarify` to name the available edition in the change message. The region exists and the text is accurate. This is a precision improvement. |
| A2 | P3 | Responsive design, `Launcher.tsx:539–580`, `styles.css:3422–3485` | The address starts at 1,859.5 px with doubled text and 599 px at 720 × 450. The shortcut helps, but people who scroll still pass the device choices. | Use `/impeccable adapt` if the controls can be shortened while keeping their labels and touch area. These views reflow without horizontal scrolling. |

## Patterns and strengths

**Status and recovery.** A status read that beats a failed identity check exposes no World in the title, rendered page, browser storage or accessibility tree. Retry fetches a new status. An unanswered first check has an alert and Check again. A later failure clears the confirmed status and leaves one shared check. Subsequent failures keep the button focused and expose an updated status. No unconfirmed request produced a ready label, light or join promise.

**Keyboard and announcements.** Each device group has three radios with one checked. Arrow keys, Home and End change the choice. On the view tabs, moving focus to Admin leaves Worlds selected. The ready shortcut followed by Tab reached Copy in twelve of twelve size and count combinations. Escape and Keep playing return to Stop. The refusal leaves Creative running and restores Stop. A focused goal retry returns to its heading, including after switching tabs. A Member who tabs away retains their position. A background refresh kept the page at the top when the retry was off screen. Tied ranks read 1, 2, 2, 4 and a failed goal read removed the old names and totals.

**Size and contrast.** Sampled text contrast ranged from 6.65∶1 to 10.98∶1. Each state has words, a mark and a plot. No measured board control fell below 44 × 44 CSS px. Extra internal width around buttons and radios came from focus-ring space and the negative margin around their text. Text bounds and page widths fit in all six display settings. The animation observer saw motion in ordinary views and none in the reduced-motion run.

**Follow-up on the captures.** Two reviewers noticed a ready status and a refusal outside individual screenshot windows. A repeat with scroll and Chromium touch input, without intervening full-page screenshots, kept the status and Copy in view after Start. The refusal and its Stop control were visible together. These stills did not establish a focus or scroll defect.

**First view.** In the local timing check, exactly one identity and one status request left together. Three and four Worlds peaked at three and four concurrent API reads respectively, with at most five initial files. The 390 px page with one goal measured 3,470 px. Creative’s Copy address began at 664.6 px in both equivalent captures, compared with 1,231.1 px on a 3,453 px page in the first audit.

## Since the first audit

| Previous IDs | Result | Evidence |
| --- | --- | --- |
| A1, A2 | Fixed | Goal recovery keeps focus and every goal retry names its World. |
| A3 | Fixed | Consecutive manual copies leave a single selection notice. |
| A4, A7 | Fixed | The larger shortcut puts ready Copy next in the keyboard order. |
| A5, A6 | Fixed | Missing connection details no longer prompt an impossible Start or a join announcement. The available edition appears on the page. |

## Method and limits

Accessibility evidence comes only from Chromium’s accessibility tree. The checks read roles, names, focus, states, alerts and live-region text. They cannot establish what a specific assistive product says or how a physical touch screen feels. No screen reader, no Safari and no real phone were run.

## What we checked

The local Chromium run used the built Minecraft page at `/minecraft`. The target is `web/src/minecraft/Launcher.tsx`. We checked the header, the views, Worlds, and the access screens. We left the contents of Admin out.

| # | State and observation |
| --- | --- |
| 1 | Visiting signed out gave a sign-in alert and no World data. |
| 2 | A Member without Minecraft got a denial and no board, address or score. |
| 3 | A player had no tabs. With both grants, Worlds stayed selected while Right Arrow moved focus to Admin. |
| 4 | Survival was off. Creative was ready and occupied. We checked the title, lead, link, Java Edition, Bedrock and Console help. |
| 5 | Start Survival went through the pending request and Starting before the local server confirmed readiness. |
| 6 | We opened the Stop question, kept playing, stopped Survival, and saw the occupied Creative refuse Stop and stay ready. |
| 7 | The browser refused Copy address, Copy port and Copy message. We checked the selected text, with and without an address on Java and Bedrock. Console offered no checkbox. |
| 8 | The local empty-World control showed the estimated stop. A returning player cleared it. |
| 9 | We checked tied ranks, blocks placed, totals only, failed totals without old names, and recovery. |
| 10 | Three and four Worlds included a long name and a long hostname with a port. |
| 11 | Did not start, maintenance and stopping appeared beside a ready World. We also tried a board where nothing could start. |
| 12 | We checked one unknown, all unknown, the shared retry, unchanged answers and a failed poll after the board appeared. |
| 13 | A failed first status read showed Check again without a board. We retried through another failure and recovery. |
| 14 | A World kept starting across polls. We advanced Chromium time by 245 seconds and checked the slow-start notice. |
| 15 | Creative was ready with no connection. The others were stopping or under maintenance. We also checked a Bedrock-only address with Java selected. |
| 16 | An early status followed by failed identity stayed private through another failure. Retry requested fresh status and returned to Worlds. |

Both counts ran at 1280 × 900 and 390 × 844. Rows 1 and 2 have no World count by design. Rows 4, 5, 6, 10 and 12 also ran at 320 × 640, 390 × 844 with 32 px default text, 720 × 450 for the 200% laptop view and 390 × 844 with reduced motion. No requested row or size was missed. The phone measurement used Java, both grants, three Worlds, just Creative ready and one Survival goal with four contributors. The depth is the top of Creative's Copy address in CSS pixels from the document top after fonts and layout settled.

The run used the local Access and table stand-ins, the Minecraft Launcher stand-in, the soccer and Foundry backend stand-ins and invented family device settings. Only invented Members and players were used. We used the two-World stand-in for first load, Start, Stop, refusal, idle time and goal controls. In separate browser contexts we extended the successful status responses through polling for three and four Worlds. DevTools supplied additional World and goal data, long values, exceptional states, failed reads and the slow clock. The site still handled sign-in and actual Start and Stop requests locally. No real game backend, email, device share sheet, native clipboard write or deployed environment was tested. A separate local stub returned success to check the position of the guide link.

## Recommended actions

1. **P3.** Consider `/impeccable clarify` for A1 if a compact announcement can carry the edition without repeating every device hint.
2. **P3.** Keep the shortcut for A2. Use `/impeccable adapt` only with a check at 32 px text and 720 × 450.
