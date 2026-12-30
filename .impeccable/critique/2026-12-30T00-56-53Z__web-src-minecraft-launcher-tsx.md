---
target: web/src/minecraft/Launcher.tsx
title: "Minecraft"
total_score: 27
max_score: 40
p0_count: 0
p1_count: 1
p2_count: 13
p3_count: 14
url:
pr:
na_heuristics:
heuristics: [{"n":1,"score":3},{"n":2,"score":3},{"n":3,"score":3},{"n":4,"score":3},{"n":5,"score":3},{"n":6,"score":2},{"n":7,"score":3},{"n":8,"score":2},{"n":9,"score":3},{"n":10,"score":2}]
target_identity: "file:/home/user/the-lobby/web/src/minecraft/Launcher.tsx"
target_fingerprint: "sha256:a9c65a2bf6e8f1af670217bb30592955401ff2cbf768d8ed10dee3b5258a1108"
target_path: /home/user/the-lobby/web/src/minecraft/Launcher.tsx
timestamp: 2026-12-30T00-56-53Z
slug: web-src-minecraft-launcher-tsx
---
Method: dual-agent (A: w7-348-before-design-01 · B: w7-348-before-detector-01)

# Minecraft Worlds before #348

The question for a Member is whether they can join a World, and how to get into it. This Operate review covers the build at `64f7503a`. A design reviewer and a separate detector reviewer worked in fresh Chromium contexts. Neither saw the other's work. The design reviewer scored the page independently.

## Design Health Score

| # | Heuristic | Score | Next point |
| --- | --- | --- | --- |
| 1 | Visibility of system status | 3 | F6 would earn 4. |
| 2 | Match with the real world | 3 | F14 and F15 would earn 4. |
| 3 | User control and freedom | 3 | F16 would earn 4. |
| 4 | Consistency and standards | 3 | F7, F8 and F17 through F19 would earn 4. |
| 5 | Error prevention | 3 | F5, F11 and F20 would earn 4. |
| 6 | Recognition rather than recall | 2 | F1, F2, F9 and F10 would earn 3. |
| 7 | Flexibility and efficiency | 3 | F3 and F21 would earn 4. |
| 8 | Aesthetic and minimalist design | 2 | F1 and F4 would earn 3. |
| 9 | Error recovery | 3 | F7, F13, F22 through F24 and F28 would earn 4. |
| 10 | Help and documentation | 2 | F1 and F12 would earn 3. |
| **Total** | | **27/40** | **Acceptable** |

## Design specificity verdict

The tent, build site and gatehouse make the board specific to these Worlds. A lit plot says the same thing as its words. One device choice changes every column. The device hints and the question before Stop sound like a family getting ready to play.

Impeccable found zero issues in `web/src/minecraft/Launcher.tsx`. The local overlay ran at 1280 × 900, 390 × 844 and 390 × 844 with 32 px text. All three reported no anti-patterns. There were no detector false positives. The browser reviewer independently reproduced F5, F7, F8 and F22 and found F28. A width probe counted internal overflow that included space for focus rings. Checks of visible text and controls found no clipping there.

## Overall impression

The page makes sense until a player wants to use the address. A family leaderboard and sometimes another World sit between the address and the steps. The first prominent control on a phone starts a different World.

**Cognitive load is moderate.** Three checks fail. The page divides attention between starting, copying, sharing and goals. Three device choices, two Start buttons, Stop, three address buttons, a checkbox and Copy message give eleven controls on the everyday board. Even unavailable Worlds have full connection controls. Remembering the address while finding the steps is a further burden. The grouping inside each column, chunking, single decisions and local hierarchy work well.

**Emotional journey.** Lighting a World when it becomes ready is the high point. The wait before readiness and uncertainty after Copy are the low points. Stop reassures the player, even on refusal. Console players have to hunt for the one explanation that matters.

## What's working

- State is legible in words, a glyph and an illustration. Losing confirmation changes all three.
- Each World keeps its control beside its own address. Long values wrap and can be selected whole.
- Check again keeps focus through another failure. Keep playing returns to the right Stop button.

## Priority issues

1. **F1, P1.** On the phone, Creative's copy control starts at 1,231 px. The guide starts around 2,710 px. Move the guide before goals with `/impeccable layout`.
2. **F3 and F5, P2.** Make the ready World easy to reach from the first screen. Put Copy before Stop on the way there. Use `/impeccable adapt`.
3. **F7 and F8, P2.** A Member can be told to press a button that does not exist. Use the selected device and confirmed actions in `/impeccable clarify`.
4. **F11 and F13, P2.** Explain the console limitation before showing actions. Point directly to help with `/impeccable clarify`.
5. **F28, P2.** On a successful goal retry, keep the reader beside the recovered total with `/impeccable harden`.

## Persona red flags

A first-time player finishes copying without an obvious next step and has to infer what Copy message sends. A distracted phone player sees Start Survival before the ready Creative address. A keyboard user who follows the Creative link reaches Stop next. A family Member joining others can mistake a new start for the main task. A console player can start a World before seeing that joining from a console remains unconfirmed.

## Minor observations

The lead link is a small inline target. Minor inconsistencies in goal captions and recovery wording make repeated messages more noticeable. Large text leaves very little width for contributor names.

## All findings

| ID | P | H | Where | What | Fix |
| --- | --- | --- | --- | --- | --- |
| F1 | P1 | 10, 8, 6 | Launcher, guide | Goals interrupt the path to the joining steps. | Put the guide immediately after the board. |
| F2 | P2 | 6 | WorldValues | The ready card and copy result give no next step. | Link to device-specific instructions beside the value. |
| F3 | P2 | 7 | Phone entry | Creative's Copy address begins at 1,231 px or 3,325 px with large text. | Give ready Worlds an obvious shortcut near the top. |
| F4 | P2 | 8 | Board controls | Start is taller and more prominent than ready Copy. | Make ready Copy the primary action when available. |
| F5 | P2 | 5 | Lead and WorldCard | After the jump, the next Tab reaches Stop first. | Put connection controls before Stop on the joining path. |
| F6 | P2 | 1 | Starting | The player cannot tell how long to wait or that the title follows readiness. | Explain the title cue. Give a duration only with evidence. |
| F7 | P2 | 9, 4 | Device and lead | Java can promise Copy with only a Bedrock address. | Name the available edition and use the current device. |
| F8 | P2 | 4 | Named World lead | No start is possible on a board of stopping or maintenance Worlds, or with a ready World missing its address. | Describe what is up and which actions are possible. |
| F9 | P2 | 6 | Device bar | Only the accessibility tree explains the second row of choices. | Give the device question a visible label. |
| F10 | P2 | 6 | Message | The checkbox and Copy message arrive without context. | Explain what the player can tell someone before the checkbox. |
| F11 | P2 | 5 | Console | A Start button and Ready to join precede the console limitation. | Put the limitation above the actions and reduce their emphasis. |
| F12 | P2 | 10 | Guide | The steps end without help for a refused join. | Give checks for readiness, account and who can help. |
| F13 | P2 | 9 | Console help | Repeated directions name a heading that does not exist. | Link to the actual console heading. |
| F14 | P3 | 2 | Goal footer | Latest stop used is technical phrasing. | Say when the World last supplied the count. |
| F15 | P3 | 2 | Denial | This Cabinet is less specific than Minecraft. | Name the Cabinet if shared wording permits. |
| F16 | P3 | 3 | Starting | The page does not say when Stop returns. | Explain that Stop is available after readiness. |
| F17 | P3 | 4 | Phone header | Players and admins see different header heights. | Check whether both can use the compact header. |
| F18 | P3 | 4 | Goal and idle lines | World capitalization and apostrophes vary. | Align with the glossary and nearby copy. |
| F19 | P3 | 4 | Denied panel | The phone inset differs by about four pixels. | Check the narrower inset against address wrapping. |
| F20 | P3 | 5 | Address labels | Missing caution on unavailable Worlds can suggest they are joinable. | Qualify values outside Ready. |
| F21 | P3 | 7 | Lead link | A roughly 72 × 26 px link gives little hint of its destination. | Enlarge and clarify the shortcut. |
| F22 | P3 | 9 | Manual copy | Up to three messages claim the current selection. | Keep guidance accurate when selection moves. |
| F23 | P3 | 9 | Maintenance | Check back later leaves the player without a time or contact. | Give a supported route to help. |
| F24 | P3 | 8, 9 | Failed goals | Each failed read repeats the same notice and retry. | Reduce repetition or distinguish the retries by World. |
| F25 | P3 | 8 | Goal headers | Family goal repeats the section name. | Drop the redundant caption. |
| F26 | P3 | 8 | Large text | One contributor name stranded its final character. | Give names a full line when space is short. |
| F27 | P3 | 6 | Bedrock | Copying two fields on one phone can require two trips. | Remind players to note the port first. |
| F28 | P2 | 9 | Recovered goal | The retry button goes away and leaves focus on the document. | Return focus to the recovered goal if the player stayed there. |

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

The three-World page was 3,453 px tall. Copy address began at 1,231 px. The design assessment used representative pictures plus the complete state records. The accessible names, roles, focus and status checks used Chromium's tree. No screen reader, no Safari and no real phone were run.

## Since Last Run

The October 13 critique scored 29/40. Its five priorities had no IDs. In order, ready emphasis is partly fixed by the custard button but Stop still comes first. The state hierarchy and original illustration are fixed. Retry and unchanged-answer feedback are fixed for status and access, but the new goal retry loses focus. Joining help is partly fixed by device hints and wrapped values. F1, F7 and F12 remain.

Questions skipped: the decisions in #348 answer them.
