---
target: web/src/VipLobby.tsx
p3_count: 13
url: ""
pr: ""
title: "The VIP Lobby · The Lobby"
total_score: 32
max_score: 40
na_heuristics: ""
p0_count: 0
p1_count: 0
p2_count: 1
heuristics: [{"n":1,"score":3},{"n":2,"score":3},{"n":3,"score":4},{"n":4,"score":3},{"n":5,"score":3},{"n":6,"score":4},{"n":7,"score":3},{"n":8,"score":3},{"n":9,"score":4},{"n":10,"score":2}]
target_identity: "file:/home/user/the-lobby/web/src/VipLobby.tsx"
target_fingerprint: "sha256:10c99ac4e0d6c7e36b6280ab0e3ccbc9106f2224d7615f1dc79a9b14cab61df4"
target_path: /home/user/the-lobby/web/src/VipLobby.tsx
timestamp: 2026-12-31T23-29-19Z
slug: web-src-viplobby-tsx
---
Method: dual-agent (A: claudeAgent/claude-opus-5-6 · B: codex/gpt-6.3-astra)

# The VIP Lobby

## Design health score

| # | Heuristic | Score | Evidence and next point |
| --- | --- | --- | --- |
| 1 | Visibility of system status | 3 | Live lines look like slogans. V2, V9 for 4. |
| 2 | Match with the real world | 3 | The no-grants message needs context. V3 for 4. |
| 3 | User control and freedom | 4 | Pause, Retry and Sign out stay available. |
| 4 | Consistency and standards | 3 | Tile rows and labels do not align at every size. V1, V4 for 4. |
| 5 | Error prevention | 3 | One slip can start a sign-out hold. V5 for 4. |
| 6 | Recognition over recall | 4 | Cabinet names stay visible. |
| 7 | Flexibility and efficiency | 3 | Arrow navigation has no hint. V6 for 4. |
| 8 | Aesthetic and minimalist design | 3 | The header and wide grid need the most space. V1, V7, V8, V10, V11, V13 for 4. |
| 9 | Error recovery | 4 | Retry explains the result. |
| 10 | Help and documentation | 2 | Little help is available before a second failure. V3, V6, V12 for 3. |
| | **Total** | **32/40** | **Good** |

Scores describe the build seen during assessment. The findings below also record fixes made after the review.

## Design specificity

The cabinet border gives the host a place to stand. Its position, the marquee and the joystick make this recognisably The VIP Lobby. The controls still lead the eye to the Cabinets.

The source detector found no issues in `web/src/VipLobby.tsx`. Browser overlays at 390 × 844 and 1280 × 900 flagged only `bounce-easing` on the existing joystick fallback. Chromium used the sampled `linear()` easing. The warning did not describe the active transition. The browser assessment also found V14.

## What works

- At 390 × 844 the host fits beside the sign and all four Open links remain visible.
- The selector and the separate focus ring on Next games show where the keyboard will act.
- The title and robot stay in place when access fails or a Member has no grants. At 320px with doubled text, the title uses the full row and the robot is omitted in all states.

## Priority issues

V1 is the main layout issue. At 1920px the Cabinet area leaves 808px for a four-column grid that needs 810px. The same wrap appears in the before capture. A separate `/impeccable layout` pass could test a cap on the side padding.

V10 and V14 concerned the drawing at small sizes and at the peak of its jump. The revised edge leaves the dark detail visible. The hand can cross the SVG boundary without clipping. A follow-up `/impeccable animate` check should preserve the wave and reduced motion.

## People, choices and feedback

One of eight cognitive load checks flagged the number of choices. The four-Cabinet Member sees four Open links, Next games and four header controls. An Owner also sees Manage Lobby. Grouping keeps the decision manageable.

Alex can launch in one press but may miss the arrow keys. Sam gets labelled controls, spoken status and visible focus, though the small state text can be hard to scan. A family Member reaches all four Open links on a phone. The Owner gets another row of links at 320px.

The arrival sequence draws attention to the tiles. A failed check interrupts that welcome. Retry gives the Member a way forward. On success, Open moves straight into the chosen Cabinet.

## Minor observations

The empty space in Wish Lists and the positions of the soccer label and header controls predate this change. For a future review, decide how much prominence live status deserves beside a Cabinet name.

## All Findings

| ID | P | H | Where | What | Fix |
| --- | --- | --- | --- | --- | --- |
| V1 | P2 | 4, 8 | Wide cabinet | At 1920px Wish Lists wraps onto a second row. The deck and Privacy move below the fold. | Keep the existing grid for #337. Review a cap on the side padding separately. |
| V2 | P3 | 1 | Live lines | Status and tagline share one small caps style. | Keep the chosen style. Revisit sentence case if the distinction matters. |
| V3 | P3 | 2, 10 | No grants | The message says there are no Cabinets directly below a public one. | Consider explaining why soccer remains available. No copy change here. |
| V4 | P3 | 4 | Tile labels | Next games puts the soccer name higher than its neighbours. | Review top alignment across the row separately. |
| V5 | P3 | 5 | Sign out | A misplaced tap near Your devices triggers a one-minute hold. | Check button spacing in the phone header work. |
| V6 | P3 | 7, 10 | Tile keyboard use | Arrow navigation has no visible cue. | A focus hint would need a copy decision. |
| V7 | P3 | 8 | Pause lights | The filled control draws more attention than the links beside it. | Review header emphasis separately. Keep the pause control reachable. |
| V8 | P3 | 8 | Phone header | The control rows wrap unevenly, especially with Manage Lobby. | Leave the header to #468. |
| V9 | P3 | 1 | Access failure | The smiling pose can look out of place beside an error. | Keep the agreed drawing in every state. No animated greeting runs on failure. |
| V10 | P3 | 8 | VIP outline | A 1.5px edge filled narrow gaps in the 84px figure. | Fixed in #337. The edge now grows from 1px to 1.5px, keeping the spaces around the legs and arm legible. |
| V11 | P3 | 8 | Resting hand | The hand meets the ear and can read as listening. | Keep the original hand and wave. Changing the pose needs a separate decision. |
| V12 | P3 | 10 | Help | The page mentions help only after repeated retries. | Leave the footer to Privacy. Additional help would change the copy. |
| V13 | P3 | 8 | Wish Lists tile | With no live line, the middle of this tile stays empty. | A tagline would be new copy. Keep the tile unchanged. |
| V14 | P3 | 8 | Open animation | At maximum rotation the hand stroke reached about 0.23 SVG units past the left boundary. | Fixed in #337. The hand can cross the SVG boundary without changing its rotation. |

## First views

The before captures use `33536a98`. The after captures show #337 after the adjustments above. Both builds used the local verifier and invented Members only.

| Page and viewport | Before | After |
|---|---|---|
| The VIP Lobby at 390 × 844 | [before](337-vip-before-390x844.png) | [after](../../docs/design/previews/vip-lobby-robot-phone.png) |
| The VIP Lobby at 1280 × 900 | [before](337-vip-before-1280x900.png) | [after](../../docs/design/previews/vip-lobby-robot-desktop.png) |
| The VIP Lobby at 1920 × 1080 | [before](337-vip-before-1920x1080.png) | [after](337-vip-after-1920x1080.png) |
