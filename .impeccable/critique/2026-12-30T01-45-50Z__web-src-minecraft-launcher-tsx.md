---
target: web/src/minecraft/Launcher.tsx
title: "Minecraft"
total_score: 29
max_score: 40
p0_count: 0
p1_count: 0
p2_count: 10
p3_count: 18
url:
pr:
na_heuristics:
heuristics: [{"n":1,"score":3},{"n":2,"score":3},{"n":3,"score":3},{"n":4,"score":3},{"n":5,"score":3},{"n":6,"score":3},{"n":7,"score":3},{"n":8,"score":2},{"n":9,"score":3},{"n":10,"score":3}]
target_identity: "file:/home/user/the-lobby/web/src/minecraft/Launcher.tsx"
target_fingerprint: "sha256:65007440e47aed642c36bf2cede8999ea640775e5dd95d1cbcdf58d6aef1ee62"
target_path: /home/user/the-lobby/web/src/minecraft/Launcher.tsx
timestamp: 2026-12-30T01-45-50Z
slug: web-src-minecraft-launcher-tsx
---
Method: dual-agent (A: w7-348-after-design-01 · B: w7-348-after-detector-01)

# Minecraft Worlds after the first fixes for #348

This Operate review covers the built page at `039bb280`. An independent design assessment used the brief, implementation, a fresh visit and the recorded states. A separate assessment checked the source, ran the browser overlay and inspected the browser evidence. Neither assessment had the earlier reports or the other assessment’s findings.

## Design Health Score

| # | Heuristic | Score | What earns another point |
| --- | --- | --- | --- |
| 1 | Visibility of system status | 3 | F1–F3 and F21 would earn 4. |
| 2 | Match with the real world | 3 | F11–F14 would earn 4. |
| 3 | User control and freedom | 3 | F5 and F15 would earn 4. |
| 4 | Consistency and standards | 3 | F16–F19 would earn 4. |
| 5 | Error prevention | 3 | F4 and F7–F9 would earn 4. |
| 6 | Recognition rather than recall | 3 | F6 and F20 would earn 4. |
| 7 | Flexibility and efficiency | 3 | F22 and F23 would earn 4. |
| 8 | Aesthetic and minimalist design | 2 | F10, F24 and F25 would earn 3. |
| 9 | Error recovery | 3 | F26 and F27 would earn 4. |
| 10 | Help and documentation | 3 | F5 and F28 would earn 4. |
| **Total** | | **29/40** | **Good** |

## Design specificity verdict

The camp, build site and gatehouse give each World an identity. Their lamps, barrier and broken outline show what the family can do right now. One device question changes the details across the board. A stop can be refused to protect someone still playing. Those choices make this page recognizable as part of this family’s Lobby.

The generic part is the stack of equally wide secondary controls. Impeccable’s source scan of `web/src/minecraft/Launcher.tsx` and three local browser overlays found no anti-patterns. The design review identified the effort of carrying information across screens. The browser evidence confirmed the distance. There were no detector-only findings or detector false positives.

## Overall impression

A Member can answer “Can I join?” on the first screen of a 390 × 844 phone. Getting from Copy to the correct screen inside Minecraft still involves a long trip. With three Worlds and one goal the page measured 3,470 px and the top of **Copy address** was 664.6 px down. With doubled text those figures were 9,270 px and 1,859.5 px.

**Cognitive load is moderate.** Three of eight checks fail. A ready Java card presents five controls. With four Worlds and Bedrock, the board can present 18 including the device choices. A player needs to remember the port while copying the address. Worlds that cannot be joined still expose their full setup controls. Focus, grouping, hierarchy, chunking and doing one thing at a time work well.

**Emotional journey.** The lit plot and custard button make arrival inviting. Starting gives an immediate response, followed by a wait with little guidance on a phone. Confirmation brings a wave and raises the Copy button. The success message is brief and leaves the Member to remember the next step. The Stop question is reassuring because it names the World and puts the safe choice first.

## What’s working

- The request, the server’s answer and an unconfirmed state are distinct. An uncertain request leads to a status check.
- Words, a mark and the plot agree about each state. The browser can suppress movement without hiding the state.
- Long names and connection details wrap. No measured board control fell below 44 × 44 px. Following the shortcut and pressing Tab reached the ready address in all twelve size and count combinations.

## Priority issues

1. **F1–F3, P2.** Give phone players a visible cue while they wait and keep a failed start in the summary. Use `/impeccable clarify` on the status and title.
2. **F4–F7, P2.** Put the account and device checks before an avoidable wait. Keep the Bedrock reminder by the values and give the guide a way back. Use `/impeccable adapt` for the phone path.
3. **F8–F9, P2.** Avoid sharing a World without an address. The documented stop takes about ten minutes. Make the cost clear before confirming.
4. **F10, P2.** Keep setup available but give inactive Worlds less space. Use `/impeccable distill` to separate advance setup from joining.

## Persona red flags

A first-time Member may take the initial Java selection for an answer and discover account requirements late. A phone player must remember a second Bedrock value. A keyboard user gets a useful shortcut, but loses the point of departure in the guide. A family host may share an unreachable World or underestimate shutdown time.

Both reviewers questioned screenshots in which a focused action had left the window. In a separate Chromium touch check at 390 × 844, the ready status occupied y=473–507, Copy occupied y=596–650 and the refusal occupied y=282–358. A scroll and tap kept all three in view. The stills alone do not establish a defect. Check the real device after merge.

## Minor observations

The eighteen P3 observations concern setup wording, repeated explanations, the access panel and header, navigation, very large text and recovery. The complete review found ten P2s and no P0 or P1.

## All findings

| ID | P | H | Location | Evidence | Recommendation |
| --- | --- | --- | --- | --- | --- |
| F1 | P2 | 1 | Starting message in `logic.ts` | The tab title is hard to see on phones. | Describe the change on this page first. |
| F2 | P2 | 1 | Starting card | The wait has no context until the four-minute notice. | Give a useful cue without promising a finish time. |
| F3 | P2 | 1 | `pageTitle` and `lead` | A failed start simply drops out of the starting list. | Name the failure in the summary and tab title. |
| F4 | P2 | 5 | Account guidance | The required Minecraft account first appears below the board. | Put the prerequisite near the start of the task. |
| F5 | P2 | 10, 3 | Link to instructions | The first step is around 2,275 px down on the phone. The link goes one way. | Give a nearby next step and a route back to the World. |
| F6 | P2 | 6 | Bedrock values | The port reminder appears only in the guide. | Put it beside the values. |
| F7 | P2 | 5 | `useDevice` | The initial Java choice looks intentional even for a new phone player. | Signal the default and point phone players to Bedrock. |
| F8 | P2 | 5 | Tell someone | Row 15 offers a message even though there is no address to use. | Offer sharing once a connection exists. |
| F9 | P2 | 5 | Stop and Stopping | Neither gives the approximate ten-minute shutdown described in the backend contract. | Say how long a stop can take and when Start returns. |
| F10 | P2 | 8 | Inactive Worlds | Each full-width Copy control competes for space on a 3,470 px page. | Compact the secondary setup controls or fold them. |
| F11 | P3 | 2 | Setup caption | “For setup only” leaves the next step implicit. | Explain that a player can save details now and join later. |
| F12 | P3 | 2 | Stop question | Keep playing can sound odd to someone outside the game. | Consider “Leave it running”. |
| F13 | P3 | 2 | Access denial | “This Cabinet” is less specific than the page title. | Use Minecraft if the site’s shared wording permits. |
| F14 | P3 | 2 | Empty World | The estimate omits what happens if someone joins. | Explain the effect of a returning player. |
| F15 | P3 | 3 | Access denial | Signing out requires going to the header. | Consider a sign-out control in the panel. |
| F16 | P3 | 4 | Phone header | A Member with both grants has a more compact header. | Check whether the two layouts should match. |
| F17 | P3 | 4 | Device names | Two labels are editions. One names a help topic. | Consider the shorter “Console”. |
| F18 | P3 | 4 | Board order | The first ready World can differ between visits. | Consider a fixed order on wide screens. |
| F19 | P3 | 4 | Shared status check | Its phone inset starts at 46 px compared with the cards’ 38 px. | Align the two insets. |
| F20 | P3 | 6 | Guide | The prerequisites have no heading of their own. | Label this part “Before you join”. |
| F21 | P3 | 1 | Message | The complete text appears only on refused copy. | Consider a short preview before sharing. |
| F22 | P3 | 7 | One edition available | “Choose Bedrock” requires a trip up to the device bar. | Consider switching from the card. |
| F23 | P3 | 7 | Large text and zoom | Copy begins below the first window at 32 px and 720 × 450. | Preserve the shortcut and look for safe savings above it. |
| F24 | P3 | 8 | Stopped card | The state, action and two explanatory lines repeat one idea. | Drop the redundant sentence. |
| F25 | P3 | 8 | Slow start | The more important notice is smaller and lighter than the routine text. | Replace the routine message when the wait becomes long. |
| F26 | P3 | 9 | Unchanged unknown | “We still can’t confirm it” leaves the next check unclear. | Explain that polling continues. |
| F27 | P3 | 9 | Maintenance | No time or contact accompanies “check back later”. | Name a contact if appropriate. Give a time only if supplied. |
| F28 | P3 | 10 | Can’t join? | The disclosure omits edition and port checks. | Include the common device-specific mistakes. |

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

The design reviewer sampled images and used trees and measurements across the matrix. The second reviewer and the parent checked the reduced-motion records. There were no running animations in the reduced-motion cases. No screen reader, no Safari and no real phone were run.

## Since Last Run

Compared with the first #348 critique, the total rose from 27 to 29. Recognition and help each gained one point. No heuristic fell.

| Earlier IDs | Result | What the second review saw |
| --- | --- | --- |
| F1, F3, F4, F5, F9, F21 | fixed | The guide precedes goals. The ready World leads, its raised Copy comes first and the larger shortcut is keyboard accessible. The device question is visible. |
| F2, F6, F10, F12, F27 | partly fixed | Links, title advice, a message heading, help and a port reminder exist. New F1, F2, F5, F6, F21 and F28 cover their remaining limits. |
| F7, F8, F11, F13, F16 | fixed | Device-specific advice, the named-World lead, console warning and return of Stop agree with the page. |
| F14, F18, F20, F22, F24, F25, F26, F28 | fixed | Count wording, setup cautions, selection feedback, distinct retries, goal labels, name wrapping and recovery focus were verified. |
| F15, F17, F19, F23 | still open | Shared wording, header and denial spacing remain. The backend still supplies no end of maintenance. |

Questions skipped: the decisions in #348 answer them.
