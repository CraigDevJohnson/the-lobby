---
target: web/src/Welcome.tsx
p3_count: 8
url: ""
pr: ""
title: "Welcome to The Lobby"
total_score: 28
max_score: 36
na_heuristics: 7
p0_count: 0
p1_count: 0
p2_count: 3
heuristics: [{"n":1,"score":3},{"n":2,"score":4},{"n":3,"score":3},{"n":4,"score":3},{"n":5,"score":3},{"n":6,"score":3},{"n":8,"score":3},{"n":9,"score":3},{"n":10,"score":3}]
target_identity: "file:/home/user/the-lobby/web/src/Welcome.tsx"
target_fingerprint: "sha256:9ce6d5b499e0dcd3cbde826e7094c317027a37d21818e91897b67b6487836645"
target_path: /home/user/the-lobby/web/src/Welcome.tsx
timestamp: 2026-12-31T23-29-19Z
slug: web-src-welcome-tsx
---
Method: dual-agent (A: claudeAgent/claude-opus-5-6 · B: codex/gpt-6.3-astra)

# The Landing page and Signed-out page

## Design health score

| # | Heuristic | Score | Evidence and next point |
| --- | --- | --- | --- |
| 1 | Visibility of system status | 3 | The hold has a clear notice and an unclear colour. W6 for 4. |
| 2 | Match with the real world | 4 | Invitation and sign-in copy use everyday language. |
| 3 | User control and freedom | 3 | The way to soccer can require scrolling. W2 for 4. |
| 4 | Consistency and standards | 3 | The pose and header indicator need review. W8, W10 for 4. |
| 5 | Error prevention | 3 | The right address becomes clear after a failure. W5 for 4. |
| 6 | Recognition over recall | 3 | Footer links can be hard to discover. W2, W3 for 4. |
| 7 | Flexibility and efficiency | n/a | One main action gives no repeated task to accelerate. |
| 8 | Aesthetic and minimalist design | 3 | Large artwork exposed spacing and stroke details. W1, W4, W9, W11 for 4. |
| 9 | Error recovery | 3 | A repeated failure offers little help. W7 for 4. |
| 10 | Help and documentation | 3 | The invitation does not identify the address. W5 for 4. |
| | **Total** | **28/36** | **Good** |

Scores describe the build seen during assessment. The findings below also record fixes made after the review.

## Design specificity

The low sun and larger robot frame a single clear Sign in action. The invitation and public soccer link give this welcome a purpose specific to The Lobby. The biggest risk is pushing the public route below the first screen.

The source detector found no issues in `web/src/Welcome.tsx`. The browser overlays returned no warnings for either the Landing page or the Signed-out page at 390 × 844 and 1280 × 900.

## What works

- The title, purpose and Sign in keep their reading order and focus treatment.
- The host keeps clear of the invitation, Home Screen guidance and notice text.
- Sign-out explains when Sign in will work again.

## Priority issues

W1 made the robot look detached from its ground. The revised position follows the wave as the drawing grows. W4 reserved a separate row unnecessarily at tablet widths. The robot now fits beside the control there. Use `/impeccable adapt` for a future review of short windows.

W2 and W3 affect visitors looking for soccer. At 390 × 844 the ordinary welcome shows the whole link at y = 754 to 798. The target extends to 850 after sign-out or with the unavailable notice, to 855 in the Home Screen app and to 876 with the not-invited message. With both the Home Screen guidance and that message it ends at 933. The words remain legible for sign-out and the unavailable notice, but the longer notice takes a scroll. Short laptops can also require scrolling. A change to the notice wording or placement of the public link calls for a separate `/impeccable clarify` pass.

## People, choices and feedback

One of eight cognitive load checks flagged the need to recall the invited address. Visitors have three destinations and one primary action. The wave marks arrival. Being turned away is the difficult moment. A sign-out notice gives reassurance by explaining the wait.

Jordan can find Sign in immediately but may try the wrong address. Riley can retry a failure without knowing what to do next. Casey can scroll to Privacy on a phone. A Visitor coming for soccer may miss the public link below a long notice.

## Minor observations

The larger host makes the resting hand and arm segments easier to inspect. Keep the existing drawing. For a future review, decide how to keep soccer discoverable during sign-in recovery.

## All Findings

| ID | P | H | Where | What | Fix |
| --- | --- | --- | --- | --- | --- |
| W1 | P2 | 8 | Wide welcome | At 1920px the feet stood about 26px above the wave. | Fixed in #337. At 1920px the feet now sit 4 to 5px above the wave with the shadow underneath. |
| W2 | P2 | 3, 6 | Not-invited notice | At 390 × 844 the larger robot moves the footer down 62.5px. With the not-invited message the soccer label is below the fold. | Keep the notice, the approved robot size and space around the invitation. The link is reachable by scrolling. A second link or shorter copy needs Craig’s decision. |
| W3 | P2 | 6 | Short laptops | Footer links need scrolling at 1280 × 720 and 1366 × 768. | Keep the approved title and spacing. Review a short-screen layout separately. |
| W4 | P3 | 8 | Narrow arrangement | At 992 × 700 the layout reserved space below Sign in even though the robot fit beside it. | Fixed in #337. Reserve space only when the 136px robot needs a separate row. At 992 × 700 it now fits beside Sign in. |
| W5 | P3 | 5, 10 | Invitation | The page says which address to use only after a failed attempt. | Review an earlier address hint separately. |
| W6 | P3 | 1 | Signed-out control | The translucent disabled control mixes custard and green. | Keep the current hold and styling. Review solid disabled colours separately. |
| W7 | P3 | 9 | Failed sign-in | The notice gives no further step after repeated failures. | A fallback contact would require new copy. |
| W8 | P3 | 4 | Resting hand | The raised hand sits behind the ear after the wave. | Keep the existing pose, as in V11. |
| W9 | P3 | 8 | Arms | The segmented arm strokes look rough at larger sizes. | Keep the original drawing. Redrawing the segments is outside #337. |
| W10 | P3 | 4 | Header | The self-link has no current-page indicator. | Consider aria-current on the Landing page separately. |
| W11 | P3 | 8 | Short phone | At 320 × 640 the antenna appears before the rest of the robot as the page scrolls. | Keep Sign in and its guidance clear. Allow scrolling on short screens. |

## First views

The before captures use `33536a98`. The after captures show #337 after the adjustments above. Both builds used the local verifier and invented Members only.

| Page and viewport | Before | After |
|---|---|---|
| Landing page at 390 × 844 | [before](337-landing-before-390x844.png) | [after](../../docs/design/previews/landing-robot-phone.png) |
| Landing page at 1280 × 900 | [before](337-landing-before-1280x900.png) | [after](../../docs/design/previews/landing-robot-desktop.png) |
| Landing page at 1920 × 1080 | [before](337-landing-before-1920x1080.png) | [after](337-landing-after-1920x1080.png) |
| Signed-out page at 390 × 844 | [before](337-signed-out-before-390x844.png) | [after](337-signed-out-after-390x844.png) |
| Signed-out page at 1280 × 900 | [before](337-signed-out-before-1280x900.png) | [after](337-signed-out-after-1280x900.png) |
| Signed-out page at 1920 × 1080 | [before](337-signed-out-before-1920x1080.png) | [after](337-signed-out-after-1920x1080.png) |
