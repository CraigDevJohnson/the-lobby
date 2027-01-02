---
target: web/src/VipLobby.tsx
p3_count: 15
url: 
pr: 
title: "The VIP Lobby · The Lobby"
total_score: 30
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 0
p2_count: 3
heuristics: [{"n":1,"score":3},{"n":2,"score":3},{"n":3,"score":3},{"n":4,"score":3},{"n":5,"score":3},{"n":6,"score":4},{"n":7,"score":3},{"n":8,"score":3},{"n":9,"score":3},{"n":10,"score":2}]
target_identity: "file:/home/user/the-lobby/web/src/VipLobby.tsx"
target_fingerprint: "sha256:10c99ac4e0d6c7e36b6280ab0e3ccbc9106f2224d7615f1dc79a9b14cab61df4"
target_path: /home/user/the-lobby/web/src/VipLobby.tsx
timestamp: 2027-01-02T02-59-10Z
slug: web-src-viplobby-tsx
---
Method: dual-agent (A: claudeAgent/claude-opus-5-6 · B: claudeAgent/claude-opus-5-6)

# The VIP Lobby on a phone, for #468

**30/40, Good. No P0 or P1.** The review looked at the build of `5db0de0b`, which holds #468's compact phone header. It covered a Member with every grant and a Member with four Cabinets, at 390 × 844 and 320 × 640, with 16px and 32px text, with the lights playing and with reduced motion. It also opened the page once at 1280 × 900. Both Members were invented (`owner@example.test`, `june@example.test`) and every backend was a stand-in.

## Design health score

| # | Heuristic | Score | Evidence and next point |
| --- | --- | --- | --- |
| 1 | Visibility of system status | 3 | Live state is the smallest text on a tile. V10 for 4. |
| 2 | Match with the real world | 3 | "Up" and "Off" are terse, and Foundry's page uses other words. V11 for 4. |
| 3 | User control and freedom | 3 | One press of Sign out can't be undone without a new code. V3 for 4. |
| 4 | Consistency and standards | 3 | The account links change place between pages. V5, V6, V7 for 4. |
| 5 | Error prevention | 3 | Sign out looks like the links 12px away. V3 for 4. |
| 6 | Recognition over recall | 4 | Every Cabinet has a glyph, a name and a visible Open. |
| 7 | Flexibility and efficiency | 3 | Five tab stops come before the first Cabinet. V12 for 4. |
| 8 | Aesthetic and minimalist design | 3 | The name appears twice, and large text crowds the top. V2, V4, V8, V9 for 4. |
| 9 | Error recovery | 3 | With large text, Retry is almost two screens down. V2 for 4. |
| 10 | Help and documentation | 2 | Nothing says who to ask. V13 for 3. |
| | **Total** | **30/40** | **Good** |

Scores describe the build seen during assessment. The findings below also record what was done afterwards.

## Design specificity

**Authored.** The bulb marquee, the robot on the cabinet's edge, the joystick deck and the corner selector belong to this product. The phone header is the one generic part, a name and a row of underlined links.

**Deterministic scan.** `impeccable detect` on `VipLobby.tsx`, `SignOut.tsx`, `Identity.tsx` and `ToolChrome.tsx` found nothing. On `styles.css` it gave one advisory, `bounce-easing`, which is the same on main. Five rendered scans of `/vip` with the lights playing gave the same advisory and nothing else. The detector has no rule for a focus ring that is cut off or covered. Measurement in the page found both (V1, V14).

**Visual overlay.** Not used. The detector attached to the run's own browser, so the overlay path was not needed.

## What works

- Each tile has one obvious action. At 390px all four Cabinets fit the first screen.
- The keyboard selector is distinctive and easy to see.
- The lowest text contrast measured in the header is 10.98:1, and the focus ring is 9.11:1 against the navy. Every header control is at least 44 × 44px.

## Header heights

Measured in the page, in px.

| Member | 390 × 844, 16px | 320 × 640, 16px | 390 × 844, 32px | 320 × 640, 32px |
| --- | --- | --- | --- | --- |
| Every grant, lights playing | 96 | 140 | 224 | 273.4 |
| Four Cabinets, lights playing | 96 | 140 | 171 | 220.4 |
| Every grant, reduced motion | 96 | 96 | 180 | 229.4 |
| Four Cabinets, reduced motion | 52 | 96 | 127 | 176.4 |

No size scrolls sideways.

## Priority issues

- **[V1 · P2] Focus rings collided with Pause lights.** The header's rows touch, and a ring reached 6px past its control. Pause lights covered the bottom of the name's ring, and the Manage Lobby ring crossed the Pause lights face. **Fixed in #468** (`14245808`). A ring on a header link or button now sits 1px from it at 48rem and below, and shows over the control beside it.
- **[V2 · P2] Large text leaves no Open button on the first screen.** With 32px text the first Open starts at 905px in a 640px window. Outside #468, which changes the header only.
- **[V3 · P2] Sign out now looks like a navigation link.** It sits 12px from Your devices with the same face, and one press signs out with no question. #468 chose the underlined text. Setting it apart is Craig's call.

## People, choices and feedback

- **A Member on a phone.** Sign out is a 57px wide target beside Your devices, and a slip costs an emailed code (V3).
- **A Member with low vision who uses a keyboard.** With 32px text the name comes twice before any Cabinet (V2, V4).
- **A power user.** Five stops come before the first tile (V12).
- **A grandparent invited for Wish Lists.** "Up" and "Off" mean little (V11), and nothing says who to ask (V13).
- **Load.** Low. The Owner's header has five controls, which is the one place with more than four choices.
- **Feeling.** Arrival is the peak, with a warm sign and a waving robot. The valley is large text, where the name comes twice and no Open button shows.

## Minor observations

The header name is sized by the same `13vw` rule as before #468. At 320px with 32px text it ends about 3px past the right gutter and stays inside the window.

## All Findings

| ID | P | H | Where | What | Fix, and what was done |
| --- | --- | --- | --- | --- | --- |
| V1 | P2 | 4 | Phone header | Focus rings collide with Pause lights at 320px, and at 390px for Sign out. | **Fixed in #468.** The ring sits 1px out and shows over its neighbour. |
| V2 | P2 | 8 | Page, 32px text | No Open button on the first screen. | Cap the title and put the glyph beside the name. Not in #468. |
| V3 | P2 | 5 | Phone header | Sign out looks like the link beside it. | Set it apart by 24px or at the row's far end. Left for Craig, since #468 chose this face. |
| V4 | P3 | 8 | Phone header | The name appears in the header and again on the sign. | Hide the header name on `/vip` on a phone. Changes #333, so left for Craig. |
| V5 | P3 | 4 | Phone header | Sign out is at the right of row one on a Cabinet page and at the left of row two here. | Right-align the account row. Not in #468. |
| V6 | P3 | 4 | Phone header, 32px | Pause lights keeps a 44px height while its corners and label grow. | Set the radius in px and let the height grow. **Partly done in #468** (`19c7fc30`). The corners are 12px on a phone. The height stays 44px, since a taller button would pass the limit at 320px. |
| V7 | P3 | 4 | Phone header | Sign out's focus ring kept the old button's corners. | **Fixed in #468.** It has the links' 6px corners. |
| V8 | P3 | 8 | Phone header, 32px | No gap under Pause lights, then 8px between wrapped links. | One row gap for both. Not done. A shared gap makes Minecraft's header taller than before. |
| V9 | P3 | 8 | Phone header, 32px | The marquee starts about 4px under the header. | Keep 1rem above the sign. Not in #468. |
| V10 | P3 | 1 | Tiles | Live state is 13px spaced capitals and breaks over two lines. | Sentence case at 15px. Not in #468. |
| V11 | P3 | 2 | Foundry tile | The tile says "Up" or "Off", the page says "responding" or "stopped". | Use the page's words. Not in #468. |
| V12 | P3 | 7 | Header | Five tab stops before the first Cabinet. | A skip link. Not in #468. |
| V13 | P3 | 10 | Page | Nothing says who gives access. | A quiet line of help. New copy, not in #468. |
| V14 | P3 | 4 | Phone header, 16px | The top row's ring lost 2px above the window. | **Fixed in #468.** The ring now fits the 4px above the first row. |
| V15 | P3 | 8 | Phone header, 320px | Pause lights' face starts 2px right of the name. | A pale border. Not done. |
| V16 | P3 | 8 | Marquee, 320px, 32px | Bulbs shrink to 6.39px and look oval. | Whole-pixel bulbs. Not in #468. |
| V17 | P3 | 8 | Wide header | Pause lights and Sign out are the loudest controls. | Outline them. Not in #468, which leaves the wide header alone. |
| D1 | P3 | 8 | `styles.css` | Detector advisory `bounce-easing`. | Same on main. The cited curve is a fallback no element uses in this browser. |

## Since the last run

The last report for this page is `2026-12-31T23-29-19Z__web-src-viplobby-tsx.md`.

| Earlier ID | Now |
| --- | --- |
| V5, a slip near Your devices signs out | Still open. It is V3 here. |
| V7, Pause lights draws more attention than the links | Still open. It is V17 here. |
| V8, the phone header's rows wrap unevenly | Partly fixed. The header is compact and held to a height. V8 here is what remains. |
| V2, V12 | Still open. They are V10 and V13 here. |
| V1, V3, V4, V6, V9, V10, V11, V13, V14 | Unchecked in this run. |

## First views

Before is main at `fbc9affc`. After is the build of `19c7fc30`. Both show the Member with every grant and the lights playing.

| Size | Before | After |
| --- | --- | --- |
| 390 × 844, 16px text | ![before](468-vip-390-before.png) | ![after](468-vip-390-after.png) |
| 390 × 844, 32px text | ![before](468-vip-390-text32-before.png) | ![after](468-vip-390-text32-after.png) |
| 320 × 640, 32px text | ![before](468-vip-320-text32-before.png) | ![after](468-vip-320-text32-after.png) |
