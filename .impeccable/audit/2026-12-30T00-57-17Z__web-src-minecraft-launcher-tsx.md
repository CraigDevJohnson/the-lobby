---
target: web/src/minecraft/Launcher.tsx
p3_count: 1
total_score: 16
max_score: 20
p0_count: 0
p1_count: 0
p2_count: 6
title: "Minecraft"
target_identity: "file:/home/user/the-lobby/web/src/minecraft/Launcher.tsx"
target_fingerprint: "sha256:a9c65a2bf6e8f1af670217bb30592955401ff2cbf768d8ed10dee3b5258a1108"
target_path: /home/user/the-lobby/web/src/minecraft/Launcher.tsx
timestamp: 2026-12-30T00-57-17Z
slug: web-src-minecraft-launcher-tsx
---
# Minecraft Worlds technical audit before #348

## Audit Health Score

| # | Dimension | Score | Key evidence |
| --- | --- | --- | --- |
| 1 | Accessibility | 2 | Lost goal focus and ambiguous feedback. |
| 2 | Performance | 4 | Parallel opening reads, bounded polling and no extra file for World art. |
| 3 | Theming | 4 | Consistent tokens and legible text on the site's single palette. |
| 4 | Responsive design | 3 | Values fit, but the shortcut is small for a frequent task. |
| 5 | Implementation integrity | 3 | Instructions sometimes disagree with the action that exists. |
| **Total** | | **16/20** | **Good** |

## Implementation integrity verdict

The implementation passes the product-specific design check. The board, original illustrations, quiet Stop, confirmed ready state and one device choice belong together. Impeccable detected zero source issues for `web/src/minecraft/Launcher.tsx` or the supporting header, joining, status, goals and plot components. The three local overlays reported no anti-patterns. There were no detector false positives. Element widths alone suggested clipping, but the affected boxes included intentional space for focus rings. Text bounds and pictures showed intact labels.

## Executive summary

There are six P2 findings, one P3 and no P0 or P1. The first fixes should keep keyboard users on their goal, identify retries by World, distinguish available connection data from readiness, and stop making contradictory claims about the clipboard.

## Detailed findings by severity

| ID | P | Category and location | Effect and evidence | Recommendation |
| --- | --- | --- | --- | --- |
| A1 | P2 | Accessibility, `GoalsSection.tsx:137-171` | Try again disappears on success. All six recovery checks ended with no focused control in the tree, even though the page announced the total. Keyboard users lose their place. Focus order risk, WCAG 2.4.3. | Use `/impeccable harden` to focus the recovered heading only when the lost button still had focus. |
| A2 | P2 | Accessibility, `GoalsSection.tsx:198-208` | All three failed reads offer Try again without a World in the name. Identifying the right button requires its surrounding text. See WCAG 2.4.6. | Use `/impeccable clarify` to put the World after the visible label in the accessible name. |
| A3 | P2 | Accessibility, `Join.tsx:461-479` and `TellSomeone.tsx:45-63` | Copy message, then Creative and Survival addresses. Three status lines claim a selection, although only the last value is selected. Members can paste the wrong text. | Use `/impeccable harden` to describe the relevant value without a stale selection claim. Keep manual selection and status feedback. |
| A4 | P2 | Accessibility, `Launcher.tsx:112-122,783-850` | The lead promises an address. Following Creative and pressing Tab reaches Stop Creative first in all 12 configurations. Confirmation still prevents an accidental stop. | Use `/impeccable adapt` to make the shortcut land on the joining action. |
| A5 | P2 | Integrity, `logic.ts:364-383` and `Join.tsx:162-234` | The introduction offers Start where nothing can start and Copy where the active edition has no address. The guide can use the wrong example. | Use `/impeccable clarify` to derive the next action and example from the confirmed state and chosen device. |
| A6 | P2 | Accessibility, `logic.ts:269-313` | The status region says Creative is ready to join when no address was supplied. The missing detail stays in the card. A Member waiting for the announcement gets only half the answer. | Use `/impeccable clarify` to announce server readiness and any missing address together. |
| A7 | P3 | Responsive design, `Launcher.tsx:520-532` | The inline ready link measures about 72 × 26 px. It meets the 24 px minimum and is in prose, but falls short of the brief's 44 px target. | Use `/impeccable adapt` to give the shortcut a larger hit area. |

## Patterns and strengths

A single state can drive different sentences in the introduction, guide and live region. Each needs the same evidence for what is possible. A control can also disappear between a request and its reply. The status and access retries already keep focus on unchanged answers and move it to the result on recovery.

In Chromium, the opening status and identity requests each ran once and overlapped. Three Worlds peaked at three concurrent API reads and four at four. The verifier's initial HTML and resource accounting gave five files in both cases at all sizes. The board updates after responses. No animation was running in 97 reduced-motion states, and frame sampling during device changes, Stop, Escape and Copy found no motion. Other sizes showed animations for the same actions. No page was wider than its window.

The sampled normal text pairs ranged from 6.65 to 10.98 to one. Navy on seafoam gave the minimum. Status marks and text agreed without requiring color. The radio group exposed one checked item. The view tabs allowed focus to move without activating Admin. Keyboard focus returned to Stop on cancellation and refusal. Goal reads withheld stale scores when totals failed. The title, live regions and board withheld early server details when identity failed.

## Method and limits

Accessibility checks used Chromium's accessibility tree for roles, names, checked or selected states, focus and live-region content. These observations describe what the browser exposed. No screen reader, no Safari and no real phone were run. The check used mouse and keyboard events in emulated viewports. It does not establish physical touch behavior.

With three Worlds at 390 px, the page height was 3,453 px. Copy address began at 1,231 px. A second load with the same goal matched both values.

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

The run used the local Access and table stand-ins, the Minecraft Launcher stand-in, the soccer and Foundry backend stand-ins and invented family device settings. Only invented Members and players were used. We used the two-World stand-in for first load, Start, Stop, refusal, idle time and goal controls. In separate browser contexts we extended the successful status responses through polling for three and four Worlds. DevTools supplied additional World and goal data, long values, exceptional states, failed reads and the slow clock. The site still handled sign-in and actual Start and Stop requests locally. No real game backend, email, device share sheet, successful clipboard write or deployed environment was tested.

## Recommended actions

1. Use `/impeccable harden` on A1 and A3 for retries and clipboard refusals.
2. Use `/impeccable clarify` on A2, A5 and A6 so controls and announcements name the action available.
3. Use `/impeccable adapt` on A4 and A7 for the ready shortcut, then `/impeccable polish` on the complete path.
