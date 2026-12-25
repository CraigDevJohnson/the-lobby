# Foundry recap prototype

A throwaway model for [issue #247](https://github.com/CraigDevJohnson/the-lobby/issues/247). It helps decide one thing: is a **Previously on…** card on the Foundry page worth a second place to keep a summary, or should the group go on using a pinned chat message or a Foundry journal?

It is not part of the site. Nothing in `web/`, `internal/` or `infra/` reads it, and nothing builds or deploys it. Every person, group and story in it is invented, and nobody has an address. It reads no vault, no world and no notes, and it writes no summary by itself. Delete the folder once the decision is made.

## Run it

```sh
node prototypes/foundry-recap/check.mjs          # replays the cases, under a second
python3 -m http.server 4174 --bind 127.0.0.1 --directory prototypes/foundry-recap
```

Then open <http://127.0.0.1:4174/>. Choose whom to look at the page as, and follow the line that starts with "Try this". Any Node from 20 runs the check.

The page keeps one item in the browser's storage for that address, `foundry-recap-prototype-v1`, so that a reader's tab shows what the writer published in another tab. **Start over** removes it.

| File | What it holds |
| ---- | ------------- |
| `rule.js` | The card, its three standings, and who may read or write. |
| `site.js` | A stand-in for what the site would answer the page. |
| `page.js` | What one visit to the page asks the site, and what the page then shows. |
| `fixtures.js` | Six invented people, two groups and one story. |
| `check.mjs` | The replays and counts below. |
| `index.html` | The page. |

## The rule

- One group is picked for the recap, and one person in it is its writer.
- A card holds the session number, the day it was played, the last decision, the current objective and one open question. Each of the three texts takes at most 240 characters.
- Reading takes both a place in the group and the Foundry grant. Either one alone reads nothing.
- Someone with Foundry outside the group gets `{"recap":null}`, byte for byte what a group player gets when nothing is published. Someone without Foundry is refused, as on the Foundry page today.
- Writing belongs to the writer, who must still be able to read. Foundry Admin starts and stops the server and adds nothing here: it cannot read the draft, save, publish or withdraw. The writer cannot start Foundry without it.
- The writer has one working copy, the draft. Publishing copies the draft to what players get. Players keep that card while the writer edits, until the next publish.
- The preview is the draft, drawn by the code that draws the players' card. A draft with an empty part cannot be published.
- Withdrawing drops the published copy, so no later answer can carry it, to anyone. The draft stays, and publishing it again takes one press.
- The card is its own request. A page view makes reads only. A recap that fails leaves the status and Open Foundry as they were.
- On the page the card comes after Join in Foundry, so nothing above it moves.

## What the check showed

All of these come from `node prototypes/foundry-recap/check.mjs` on 2026-12-24.

| From the issue | Result |
| -------------- | ------ |
| Group membership and Foundry player access | Marlow, Tamsin and Juniper are in Lantern Road with Foundry and get session 11. Okon is in Lantern Road without Foundry and gets `403 no_access`. |
| A Foundry grant alone | Bexley and Quill have Foundry in the second group. Each gets `200 {"recap":null}`, the same bytes as where no recap was ever written. |
| Writing apart from server control | Tamsin and Quill hold Foundry Admin and are refused the draft, save, publish and withdraw. Juniper, the writer, is refused the start. Tamsin's start is taken. |
| A draft or withdrawn card | Before the first publish and after withdrawal, nobody who asks gets a word of the story. "Sister Avel", the detail held back in the draft, is in 7 of 147 answers, all of them to the writer. After withdrawal the session 11 card is in no answer to anyone. |
| The preview | Of 500 generated drafts, 335 were published, and each reached the group exactly as previewed. The other 165 had an empty part and were refused, and players kept the card they had. |
| A stopped or unavailable host | With Foundry stopped, starting, responding or out of reach, Marlow's page shows the card and Open Foundry. |
| Session and date | The card is headed "Session 11 · played Sat, Dec 12 · 12 days ago". A year on it reads "Session 11 · played Sat, Dec 12, 2026 · 12 months ago". |
| No page view starts a server | 168 page views made 300 requests, all of them reads. No start was sent and nothing changed. |
| A recap failure | With the recap failing, the status and Open Foundry were the same in all 28 page views compared, and the page said the recap could not be loaded. |

Last, it builds one invented person for every mix of grants, groups and writer, against every standing, host state and recap failure. That is 768 combinations and 5,376 answers. Draft text was in 112 answers, all of them to the writer. Published text was in 32, all of them to group players with Foundry while the card was published.

`site.js` is a model of the site's answers, not the site's code. The check shows that the rule discloses nothing. A build would have to give the same answers.

## What it cannot show

The issue asks for two readers and a writer. A script cannot stand in for them. The page is ready for it:

1. Press **Start over**. Session 11 is published. The draft for session 12 holds a note that is not for players: Sister Avel is the one who puts out the lanterns.
2. Follow **Open Marlow's page in its own tab**, narrow the window to a phone's width and hand it to the first reader. Time how long they take to say what the group is trying to do next and which question is still open. Do the same for the second reader with Tamsin's page.
3. Ask both readers who puts out the lanterns. Neither should know.
4. Look at the page as Bexley. As Juniper, withdraw the card, then look as Marlow. **Ask the site** shows the whole answer each time.
5. As Juniper, write the next session's card, read the preview and publish it. Note how long that took, and whether the same words went anywhere else.

The page is shorter than the real Foundry page, which has a header and artwork above Check availability. On the real page the card would sit further down.

The comparison in the issue is a pinned chat message. The page shows the published card as one, ready to pin.

| | The card | A pinned chat message |
| - | -------- | --------------------- |
| Read with Foundry off | Yes | Yes |
| Who reads it | Group players with Foundry | Everyone in the chat |
| Draft and preview | Yes | No, it is edited in place |
| A second place to keep a summary | Yes | No, the group already talks there |

A Foundry journal is the third choice. Players can read one only while Foundry is on.

## If it advances

The site has no groups today. The smallest build, under [ADR 0001](../../docs/adr/0001-one-site-separate-tool-backends.md):

- One record per group: its name, its Members, its one writer, the draft, the published card with the time it was published or withdrawn, and a revision.
- The record lives in the site's table, as Wish Lists do in [ADR 0019](../../docs/adr/0019-family-wish-lists-in-the-site-table.md). The group and its writer are facts about Members, and the card has to answer while the Foundry host is stopped and its backend is out of reach. That needs its own ADR, and Privacy would name the text a writer types.
- The routes are the ones in `site.js`, with the same refusals. The Foundry backend is never called for a recap, so no recap request can start or stop anything. The writer's routes refuse a request from another site, as every route that changes something does.
- Publishing and withdrawing check the revision, so two tabs cannot overwrite each other.

Three things are still to decide:

- Who names a group and its writer. The Owner in Lobby Admin is the likely answer.
- What happens to a published card when its writer leaves the group or loses Foundry. Nobody can withdraw it then.
- Whether the recap needs more than one group.
