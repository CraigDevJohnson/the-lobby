# The Lobby verification map

This folder is the maintained source for verifying what a person can do on The Lobby. Read this index before driving the site, then use the matching feature file as the recipe. [../SKILL.md](../SKILL.md) explains the helper and its commands.

## Baseline preconditions

- Put the helper on `PATH` from the root of the checkout: `export PATH="$PWD/.agents/skills/verify-lobby/scripts:$PATH"`.
- Start a run with `lobby-verify launch`. A plain launch serves the recipes for a Visitor, except the steps a recipe marks as needing `--no-profiles` or `--no-soccer`. The recipes under Signed in need `lobby-verify launch --sign-in`. A recipe's preconditions say which. Do not run a plain recipe in a run with sign-in unless they say any launch will do.
- Run `lobby-verify doctor` and require exit 0. It proves the address is this run's own instance and that the build matches the checkout.
- A plain run is a Visitor's site: the store is memory and empty, and sign-in is disabled. A run with sign-in starts with no Member, and each recipe adds its own.
- Every address is invented and ends in `.test`. In every run the helper refuses to type, send or give the Owner command any other. In a run with sign-in the stand-ins refuse it too.
- Launch with no named backend, unless the request is about one. [../SKILL.md](../SKILL.md#launch) says what a backend you name can do. `tool-access.md`, `lobby-lines.md`, `lobby-next-games.md`, `lobby-admin.md`, `minecraft.md` and `foundry.md` must never run against one.
- Let's Plan Soccer is answered by the skill's stand-in backend. Its Teams, games and Team IDs are invented and fixed. They are listed in [lets-plan-soccer.md](./lets-plan-soccer.md).
- Never drive an instance that this skill did not launch.
- If another agent may launch from this checkout, name your run on every command with `--run` or `LOBBY_VERIFY_RUN`. [../SKILL.md](../SKILL.md#two-runs-side-by-side) says how, and what changes in a step that launches a run of its own.

## Driving conventions

- Treat every command as literal. Keep quoted names and options unchanged.
- Start each recipe from its first step. Recipes do not depend on each other, and each opens its own page.
- Run a recipe once in a run. A check that reads a file, a log or the stand-in can hold only the first time: there is no file before the run's first download of that name, and no link before its first Session link. A recipe's Gotchas name such checks. To repeat a recipe, clean up and launch again.
- Name elements by role and name, as the snapshot prints them. Use `--text` for part of a long name, and for a paragraph or a definition, which has no name: `--name` there matches nothing, so an `--absent` check with it can never fail. Avoid `--nth`.
- Before `--absent`, show that the page is the right one, with something that is on it. `expect` fails on a blank page, but not on the wrong one.
- Every command in a recipe exits 0 when the feature works. A step that could not be done, or a check that did not hold, exits 1 and prints the page as it was. Stop at the first command that exits 1 and find out why before going on.
- Sign in by pressing Sign in and answering the Access stand-in's page. Never by `http` and never with a cookie of your own making: those are controls and second views.
- Become a second person with `lobby-verify browser fresh`.
- Wait with `lobby-verify browser expect`, which waits for the page to get there. Do not sleep.
- Check the run's logs and files with `lobby-verify file`, which says what it found, and fails when the file is not there. Read one yourself through `"$(lobby-verify where)"`. It names the evidence folder of the run your commands go to, whether you named a run or not.
- A run keeps nothing between launches, so there is no data to restore. To start over, clean up and launch again.
- Use only the links this run made and the invented ones a recipe gives. Never paste a real Session link, Member link or Share link into a command: the evidence files would keep it.

## Proof and skip reporting

- Capture the action and the resulting state, not only the last screen. Each recipe has a **Control** step that passes only before the action, and a check that passes only after it. What has to be hidden from somebody is shown to somebody else first.
- Page proof is the two files the step saved. The snapshot, `.aria.txt`, starts with the address and the title, then the page. The screenshot, `.png`, shows what a person sees in the window: no address bar, and after a scroll often no header. Report both. For a whole page in one picture, run `lobby-verify browser snapshot --full-page`.
- Download proof is the file in the `downloads/` folder of the run's evidence, opened and checked.
- A second view backs each side effect: an `http` answer, a `cli` result, `site.log` or `soccer-stand-in.log`.
- In `site.log`, the helper's own requests carry the name `lobby-verify/` and the run id, and `doctor` makes several. The browser's carry a name that starts with `Mozilla/`. Only the browser's line backs what was done in the page.
- Record the sub-feature ID and the entry point with each piece of evidence you report.
- Report a path you could not reach with the command you tried and the precondition that was missing.
- Do not report a skipped entry point as verified through another one.
- Say which program made a refusal. The stand-in for Cloudflare refuses before the site is asked, and the cookie is gone after a sign-out, so `lobby-verify guards` is what shows the site's own refusals of a token and of a Sign-in session.
- In `lobby-verify guards`, the `shift:` lines measure how far a Visitor's first view moves on a phone while the site checks access. A missing answer or a first paint after the answer invalidates the measurement.
- Name every stand-in that answered, from the run's `stand-ins.txt`, with any `NAMED BACKEND` line, and give doctor's `binary` line. Stand-ins show the site and its screens. They prove nothing about Cloudflare, AWS, the real backends or the real filter. Name any fixture you used.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph that says what a person can do. It then has exactly four H2 sections, in this order.

1. `Sub-features` lists short IDs, one line for each behavior.
2. `How to get to it (user POV)` lists every way a person arrives.
3. `Driving it with lobby-verify` starts with `Preconditions:` and then pairs each action with an exact command and what to observe.
4. `Gotchas` lists what can waste or spoil a run, and what the recipe does not cover.

Keep implementation details out of the map. Name only the person's paths, stable handles, required state, commands and what can be observed.

## Features

- [Landing page](./landing-page.md) covers the public welcome at `/lobby`, the `/` and `/vip` redirects for a Visitor, Home Screen icons and sign-in guidance, sign-in failures, the footer's links and Privacy.
- [Let's Plan Soccer](./lets-plan-soccer.md) covers finding Teams three ways, choosing games, the final score of an earlier game, the calendar download, the Session link, the links that open Google Calendar or Outlook.com with it, a Team link opened and shared, the Next Session card, the outage notices, and the refusal of a Member link the site does not know.
- [Not found](./not-found.md) covers the page an unknown address gets, the redirect of a page address with a slash or the wrong case, the addresses that must not redirect, and the answers that keep their plain or JSON form.
- [Cabinets and Lobby Admin for a Visitor](./tool-pages-for-a-visitor.md) covers the pages and routes behind sign-in, which must ask a Visitor to sign in and give nothing away.
- [Shared wish list](./shared-wish-list.md) covers what a Share link's page shows when the link is not active.
- [Family devices](./family-devices.md) covers the page at `/admin`, both profile downloads, the Owner command that writes the same files, and the page before the profiles are configured.

Signed in, after `lobby-verify launch --sign-in`:

- [Signing in](./signing-in.md) covers being turned away, the Owner command, the Sign-in session, landing on `/vip` and the `/` and `/lobby` redirects for a Member, coming back to a page, an ended session's cookie at `/vip` without a bounce, removal, signing out and the minute after it.
- [Cabinet access for a Member](./tool-access.md) covers The VIP Lobby's one collection, Manage Lobby on a change of access, its Retry when access can't be checked, the refusal of a Cabinet not given on its page and on every route of it, a Cabinet given and taken, and Cabinets with no server.
- [Live lines in The VIP Lobby](./lobby-lines.md) covers each Cabinet's line under its name, the hidden status that says them, a Remembered team's next game, no line for a Cabinet not given, new lines on coming back, and a backend that doesn't answer.
- [Next games in The VIP Lobby](./lobby-next-games.md) covers the button on the Let's Plan Soccer tile for a Member who holds its grant, no read before the press, a week across Remembered teams with a shared game once, a Team that can't be read and a Retry of that Team alone, the Remembered teams read failing, another time zone, a phone's width by keyboard, the grant or the sign-in going, and a Remembered team that has moved to its next Session with a game still to play, in the sheet and in the tile's live line.
- [The lights in The VIP Lobby](./lobby-lights.md) covers the lights that chase while nobody acts, Pause lights and Play lights, the choice kept in that browser, the control by keyboard and at a phone's width, and a device with reduced motion.
- [Lobby Admin](./lobby-admin.md) starts at Manage Lobby in the header and covers the Members with the asker first, Lobby Admin left to the Owner command on the page and at the server, an invite and one for a listed Member, a Cabinet given and taken and said in its row, a Minecraft player refused and then added from a row, Sign out everywhere, a removal, where focus goes after each, the Foundry recap's group and writer, warnings about losing a card or draft, the limits of Lobby Admin access, a save from a page that is behind, and the Site card.
- [Your devices](./your-devices.md) covers `/account`: a Visitor asked to sign in, each device a Member is signed in on by its system and browser, signing out one of them or all the others while this one stays signed in, the refusal from another site, and the header's link to it.
- [Wish Lists](./wish-lists.md) covers a Member's list, moves between editable lists, the Owner choosing who else edits a managed list, a save from a page that is behind, list notes and their optional visibility on a Share link, when each wish was added and sorting newest first, with dates from other days through a fixture, a Member's Purchase mark from `/wish` and its undoing in Your purchases, a 24-hour hold on one unit with a fixture for its end, two active Share links, a shopper's Purchase marks and their undoing, what the owner does not see, turning sharing off, external wish lists shown as store logos to the editor, the family and a shopper, and where keyboard focus goes when a panel closes, while a save waits and after a refused Purchase mark.
- [Let's Plan Soccer for a Member](./soccer-my-calendar.md) covers Remembered teams, one chosen after it has moved to its next Session, chosen Teams that stay through sign-in, from a Team link too, who else sees a Member's Teams, an old Member link through a fixture, with Teams, with a Team that is gone and with none, remembering next Session's Team, ten Remembered teams with an eleventh refused, all ten chosen with a page budget of five requests at a time, half the site's limit of ten, and retrying a Google or iCloud Calendar status check that failed.
- [Minecraft and its Admin tab](./minecraft.md) covers a World's start and stop, family goals, mods, players, operators and a restore against the stand-in, and Minecraft Admin's reads when the site takes only a few requests at a time and when the backend is slow.
- [Foundry](./foundry.md) covers joining, sharing, a group’s recap and the admin controls on one page. It checks the old bookmark, the single Foundry tile, the admin-only fixture, failed identity checks and revoked access. A Foundry Admin outside the group picks the writer and campaign, shares the draft and loses a published card when the grant ends.
- [Family devices behind Access](./family-devices-access.md) covers who the stand-in lets through to `/admin`, and which token the site takes there.

## Not covered by a local run

A plain launch is a Visitor's site: a signed-out page is not proof of anything behind a sign-in. Use `--sign-in` for that.

Reachable after `--sign-in`, with no recipe yet. Drive them as a person would, and say in the report that no recipe covers them:

- Wish Lists: saving a rename, editing a wish beyond its title, removing a Member's own list, individual wish notes, tags, filters and the sorts by a tag, Replace link, a managed list beyond adding and removing one and choosing its editors, Purchase marks made from `/wish` beyond one mark, its undoing and the refusals the recipe drives, the limits on external wish lists, returning to a tab with an open draft or on a Share link, and the skip link.
- Minecraft: the other states, Bedrock and console help, removing an operator.
- Foundry: `unresponsive` and a failed stop. The controls guard simulates a failed stop and an offline agent in the browser.
- Lobby Admin: adding a Minecraft player with an invite, the problem panels when the Members can't be read, and the Site card under them.

Not covered by any local run. The Go tests (`task test`) and the screens' logic tests (`task ui:test`) cover their rules, and only the deployed dev site shows them:

- Cloudflare and Cloudflare Access: the sign-in page, the emailed code, the policies, who is on the real `/admin` list, and the sign-in of its own that lets a person it knows into a second application without asking.
- A change of Access's signing keys. The stand-in has one key for as long as it runs. Cloudflare has two at a time, changes them every few weeks, and the site must fetch the new one.
- The end of an Access token. The stand-in's last 24 hours, and nothing here moves the clock.
- The 20 to 30 seconds in which Access still takes a token that was logged out. The stand-in clears the browser's cookie and keeps no list of tokens that were logged out. The site's hold on Sign in after a sign-out is there for that time, and only that the hold is made, and that it ends, is driven.
- DynamoDB and the site role's permissions. The site's DynamoDB code runs, against a stand-in.
- Writes that race: two changes of one record at the same moment, a transaction that DynamoDB cancels because another is under way (`TransactionConflict`), and the store's second attempts after one. The stand-in does one thing at a time.
- DynamoDB when it is busy or slow: throttling, time-outs, the SDK's second attempts. The stand-in always answers.
- Size limits, beyond a key's and an item's: a transaction's 4 MB, a page's 1 MB, an expression's own limits.
- The removal of an expired session by the table itself (TTL).
- A Connected calendar in Google or iCloud, and the daily update. The site calls Google and Apple at their own addresses, and takes its settings from AWS.
- How a Member link is made. The site no longer makes one, so a fixture does.
- How a wish comes to be dated another day, or not at all. A run dates every wish it adds today, so a fixture writes those dates.
- A wish's picture. The site asks the page at a wish's Product link for it and follows only a public address, so no stand-in can answer. The browser here cannot load a picture from another site. [wish-lists.md](./wish-lists.md) says why its wishes have no Product link.
- The invite email and the emails about a moved game and a stopped daily update. The site sends them through Fastmail with a login from AWS.
- A Sign-in session's renewal after a day and its end after 90 days.
- The real soccer, minecraft and foundry backends, the league, the games and the hosts. Nothing tells a stand-in that its backend has changed: [../SKILL.md](../SKILL.md#sign-in) says when to compare them.
- The soccer backend being slow, a Foundry one beyond the pause in [Live lines](./lobby-lines.md), or any backend answering in halves. The soccer stand-in answers at once. The Minecraft one can hold every answer for a set time, or only those of some routes, and `mc-slow` in [Minecraft](./minecraft.md) uses that. A change to the Minecraft allowlist or operators can take minutes while a World runs, and the site then gives up waiting.
- The limit of the site's real Lambda, what API Gateway really answers past it, and how long a real answer takes. The Access stand-in can hold every request for a set time and refuse those past a limit, and `mc-busy` in [Minecraft](./minecraft.md) uses that.
- Anything that exists only once deployed: signed requests to a Cabinet's backend, the API Gateway adapter, the Lambda runtime.
