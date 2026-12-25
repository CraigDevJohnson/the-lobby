# Game Night prototype

A throwaway model for [issue #242](https://github.com/CraigDevJohnson/the-lobby/issues/242). It answers one question: does tying a group's time poll to an existing Tool save the follow-up message that confirms the time or the place to play?

It is not part of the site. Nothing in `web/`, `internal/` or `infra/` reads it, nothing builds or deploys it, and it keeps nothing after the page reloads. Everyone in it is invented and nobody has an address. Delete the folder once the decision is made.

## Run it

```sh
node prototypes/game-night/check.mjs          # replays the cases, about 30 seconds
python3 -m http.server 4173 --bind 127.0.0.1 --directory prototypes/game-night
```

Then open <http://127.0.0.1:4173/>. Choose a prepared poll, choose whom to look at it as, and follow the line that starts with "Try this". Any Node from 20 runs the check.

| File | What it holds |
| ---- | ------------- |
| `rule.js` | The voting rule and what each person may see. |
| `fixtures.js` | Six invented people, three times and seven prepared polls. |
| `check.mjs` | The replays and counts below. |
| `index.html` | The page. |

## The rule

- The host offers one to three times and a minimum turnout that counts the host.
- Each invited person answers yes, maybe or no for each time.
- A time is playable when the host is a yes and the firm yeses reach the minimum. A maybe counts for nothing.
- With one playable time ahead on yeses, the poll points at it. With a tie among playable times it points at nothing, and the host chooses. A time that is not playable is never pointed at.
- Only the host confirms, and only a playable time. The count is taken again from the votes at that moment.
- A confirmed session stays where it is. If someone drops out afterwards, everyone sees that it is short, and the host keeps it or cancels it.
- Cancelling ends the poll. No other time takes its place.
- Someone who is not invited gets the answer they would get for a poll that does not exist.
- After confirmation, an invited person who holds the Tool's own grant gets its path, `/foundry` or `/minecraft`. An invited person without the grant sees the time and is told to ask the Owner. The path is a plain link to the screen they already have, so following it starts nothing.

## What the check showed

All of these come from `node prototypes/game-night/check.mjs --all` on 2026-12-24.

| Case from the issue | Result |
| ------------------- | ------ |
| Four votes without the host against three with | An ordinary poll announces Friday. Game Night refuses Friday and points at Saturday. |
| Missing host | Four yeses and no host: nothing is playable. |
| Tie | Nothing is pointed at. The host can confirm either. |
| No playable time | Every confirmation is refused, and the host is offered none. |
| Vote changed just before confirmation | The host's screen offered Saturday, Marlow changed to no, and the confirmation was refused as one short. The poll stayed open. |
| Cancellation | A confirmed Saturday went one short while Sunday was still playable. It stayed on Saturday until the host cancelled, and Sunday was not taken. |
| Invited only, no addresses | The uninvited person's view is empty. No view contains an `@`. |
| Destination grant | Checked apart from the invitation, both ways round, for Foundry and for Minecraft. |
| Two time zones | New York read "Sat, Jan 16, 3:00 PM EST" and London "Sat, Jan 16, 8:00 PM GMT+0". Both read back to the same instant. |

The script also repeats the issue's count. Of 32,768 yes or no patterns for five people and three times, 21,798 have one most popular time, and in 828 of those that time is not playable while another is. Both numbers match the issue. Another 10,970 patterns tie, where an ordinary poll gives no answer at all.

Last, it runs every yes, maybe or no pattern for five people and three times, with each minimum from 1 to 5. That is 71,744,535 polls. In none was a time offered, pointed at or confirmed without the host and enough firm yeses.

These patterns weigh every combination of votes equally. Real groups do not vote that way, so 828 in 21,798 says the failure is possible, not how often a real group would meet it.

## What it cannot show

The issue asks two real people in different time zones to find the same confirmed time and reach the right player screen, and to compare that with an ordinary poll and a pasted link. A script cannot stand in for that. The page is ready for it: load "Confirmed, then someone drops out", and have each person look at it as a different invited person.

The path to the player screen is shown, not followed, because this page is served apart from the site.

## If it advances

Game Night would be a Tool of its own with its own grant, following [Adding a Tool](../../AGENTS.md#adding-a-tool). The smallest data it needs, under [ADR 0001](../../docs/adr/0001-one-site-separate-tool-backends.md):

- One record per poll: the host, the Tool it leads to, the minimum, up to three instants in UTC, the invited Members, each one's answers, the outcome and a revision.
- Members are held by the site's own record of each Member, and screens get names. No address is stored in the poll or sent to a screen.
- Confirmation is one conditional write against the revision, so the count is taken on what is stored and a vote that lands first makes it fail.
- Game Night never calls the Foundry or Minecraft backends. It holds a Tool ID and reads the viewer's grants, which the site already has. It does not start a server, change a grant or copy a server address.

That data is about Members and their grants, which is the site's side of ADR 0001, so the site's table is the likely home, as for Wish Lists in ADR 0019. That needs its own ADR. Calendars and notifications stay out until the poll has shown it is worth having.
