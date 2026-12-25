# Foundry recap prototype

A throwaway model for [issue #247](https://github.com/CraigDevJohnson/the-lobby/issues/247). It helps decide one thing: is a **Previously on…** card on the Foundry page worth a second place to keep a summary, or should the group go on using a pinned chat message or a Foundry journal?

It is not part of the site. Nothing in `web/`, `internal/` or `infra/` reads it, and nothing builds or deploys it. Every person, group and story in it is invented, and nobody has an address. It reads no vault, no world and no notes, and it writes no summary by itself. Delete the folder once the decision is made.

## Run it

```sh
node prototypes/foundry-recap/check.mjs          # replays the cases, under a second
python3 -m http.server 4174 --bind 127.0.0.1 --directory prototypes/foundry-recap
```

Then open <http://127.0.0.1:4174/>. Choose whom to look at the page as, and follow the line that starts with "Try this".

The check ran on Node 22.24, 24.14 and 26.15. It stops with a syntax error on a Node that reads a `.js` file as CommonJS, as 20.18 does.

The stand-in for the site runs inside the page. So the page's files hold the whole story, the held-back note included, and the browser keeps the stand-in's state, draft included, in one stored item, `foundry-recap-prototype-v1`. That is how a reader's tab follows what the writer does in another tab. **Start over** removes the item.

| File | What it holds |
| ---- | ------------- |
| `rule.js` | The card, its three standings, and who may read or write. |
| `site.js` | A stand-in for what the site would answer the page. |
| `page.js` | What one visit to the page asks the site, and what the page is then given to draw. |
| `fixtures.js` | Six invented people, two groups and one story. |
| `check.mjs` | The replays and counts below. |
| `index.html` | The page. |

## The rule

- One group is picked for the recap, and one person in it is its writer.
- A card holds the session number, the day it was played, the last decision, the current objective and one open question. Each of the three texts takes at most 240 characters.
- Reading takes both a place in the group and the Foundry grant. Either one alone reads nothing.
- Someone with Foundry outside the group gets `{"recap":null}`, byte for byte what a group player gets when nothing is published. Someone without Foundry is refused, as on the Foundry page today.
- Writing belongs to the writer, who must still be able to read. Foundry Admin starts and stops the server and adds nothing here: it cannot read the draft, save, publish or withdraw. The writer cannot start Foundry without it.
- The writer has one working copy, the draft. Saving it changes nothing that players get. Publishing copies the draft to what players get. Players keep that card while the writer edits, until the next publish.
- The preview is the draft, drawn by the code that draws the players' card. A draft with an empty part cannot be published.
- Withdrawing drops the published copy. Players get nothing after that, and only the draft is kept. A draft that was not edited since it was published still holds the same words, and one press publishes them again. If the draft was edited, the withdrawn card is gone, and publishing sends the edited draft as the preview shows it.
- The card is its own request. A page view makes reads only. A recap that answers with a failure leaves the status and Open Foundry as they were, and a request that meets the failure changes nothing.
- When the recap cannot be read, the site cannot tell who is in the group. So every Foundry player sees a note that it could not be loaded, also those who never have a recap. The note names no group.
- On the page the card comes after Join in Foundry, so nothing above it moves.

## What the check showed

All of these come from `node prototypes/foundry-recap/check.mjs` on 2026-12-24, which held 50 expectations. The check asks the stand-in site, and `visit` in `page.js`, which makes the requests of one page view. It never loads `index.html`.

| From the issue | Result |
| -------------- | ------ |
| Group membership and Foundry player access | Marlow, Tamsin and Juniper are in Lantern Road with Foundry and get session 11. Okon is in Lantern Road without Foundry and gets `403 no_access`. |
| A Foundry grant alone | Bexley and Quill have Foundry in the second group. Each gets `200 {"recap":null}`, the same bytes as where no recap was ever written. |
| Writing apart from server control | Tamsin and Quill hold Foundry Admin and are refused the draft, save, publish and withdraw. Juniper, the writer, is refused the start. Tamsin's start is taken. |
| A draft | Before the first publish, nobody who asks gets a word of the story. Each of 500 generated drafts was saved over a published card, a withdrawn one or none at all. A player who asked before it was published got what they had before the save, every time. "Sister Avel", the detail held back in the draft, is in 7 of 147 answers, all of them to the writer. |
| A withdrawn card | Marlow reads the card, the writer withdraws it, and Marlow's next read is `{"recap":null}`. With the draft already on session 12, the session 11 card is then in no answer to anyone. Withdrawn before its draft was edited, its words stay in the writer's draft and reach nobody else. |
| The preview | The page draws the preview from the draft the site answers with. That is the save's answer while the writer types, and the draft route's answer whenever the page is drawn again, as when it is opened or after a publish or a withdrawal. The two answers held the same draft for each of the 500. 335 were published, and each reached the group exactly as previewed. The other 165 had an empty part and were refused with every missing part named, and players kept what they had. |
| A stopped or unavailable host | With Foundry stopped, starting, responding or out of reach, a visit as Marlow is given the card and the join address. |
| Session and date | The card is headed "Session 11 · played Sat, Dec 12 · 12 days ago". A year on it reads "Session 11 · played Sat, Dec 12, 2026 · 12 months ago". |
| No page view starts a server | The requests of 168 page views came to 300, all of them reads. No start was sent and nothing changed. |
| A recap failure | With the recap answering `500`, the status and the join address were the same in all 20 page views that have them, and the visit was told that the recap could not be loaded. The failure's answer is `{"code":"internal"}` and nothing else. A publish sent while the recap was failing got that answer, and once the recap was back Marlow still had session 11. |

Two parts of the check go past single requests.

The first sends 3,600 requests in 300 seeded orders, by the writer and by everyone else. The recap was failing for 560 of them. After each request all six people and a Visitor ask for the recap, which makes 25,200 reads, and the writer asks for the draft. Along the way the writer saved 153 drafts, published 146, was refused 7 incomplete ones, withdrew 71 and met the failure 176 times. Four things held throughout:

- Every read gave what the rule says, and only the writer's publish or withdrawal changed what players got.
- The writer was answered with the draft as it is kept, whether the card was published, withdrawn or never published. That draft is what the page draws as the preview.
- A request that met the failing recap got `{"code":"internal"}` alone and changed nothing.
- Beside the draft, the stored record held card text only while a card was published, and then only that card's.

The second builds one invented person for every mix of grants, groups and writer, against every standing, host state and recap failure. That is 768 combinations and 5,376 answers. After each answer a group player asks for the recap, with the recap working again where it had been failing. Draft text was in 112 answers, all of them to the writer. Published text was in 32, all of them to group players with Foundry while the card was published.

`site.js` is a model of the site's answers, not the site's code. The check shows that the rule discloses nothing. A build would have to give the same answers.

How the page is drawn is outside the check. The page was driven in headless Chrome before this folder was merged, and the pull request that added it says what that showed.

## What it cannot show

The issue asks for two readers and a writer. A script cannot stand in for them. The page is ready for it:

1. Press **Start over**. Session 11 is published. The draft for session 12 holds a note that is not for players: Sister Avel is the one who puts out the lanterns.
2. Follow **Open Marlow's page in its own tab**, narrow the window to a phone's width and hand it to the first reader. Time how long they take to say what the group is trying to do next and which question is still open. Do the same for the second reader with Tamsin's page.
3. Ask both readers who puts out the lanterns. Neither should know.
4. Look at the page as Bexley. As Juniper, withdraw the card, then look as Marlow. **Ask the site** shows the whole answer each time.
5. As Juniper, take the note out of the draft, read the preview and press **Publish session 12**. That sends the draft as the preview shows it, not the card that was withdrawn. Note how long that took, and whether the same words went anywhere else.

Everything is in the one browser. Its files and its stored item hold the draft and the note, and a tab's address picks whose page it shows. So hand a reader the tab to read, and stay with them. The test says what a reader takes from the page, not what one could dig out of the browser. In a build the draft stays on the server and goes to the writer alone, which is the part the check covers.

The page is shorter than the real Foundry page, which has a header and artwork above Check availability. On the real page the card would sit further down.

The only failure in the model is an answer of `500`, and a request that gets it has done nothing. A recap request that fails on the way, or never answers, is not modelled. Neither is a change that is saved while its answer is lost.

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
- Saving, publishing and withdrawing check the revision, so two tabs cannot overwrite each other.
- The page asks for the recap apart from the status and does not wait for it. A recap request that fails on the way, or never answers, is handled as the `500` is here. After a save, publish or withdrawal whose answer is lost, the page reads where the card stands again and does not assume that nothing changed.

Four things are still to decide:

- Who names a group and its writer. The Owner in Lobby Admin is the likely answer.
- What happens to a published card when its writer leaves the group or loses Foundry. Nobody can withdraw it then.
- Whether a withdrawn card is kept so that the writer can put it back. Here it is dropped, and only the draft is left.
- Whether the recap needs more than one group.
