# Minecraft and its Admin tab

A Member with the Minecraft grant sees each World's status, starts a stopped World, and stops a ready one when nobody is playing. A Member with the Minecraft Admin grant switches mods, sets family goals, manages players and operators, and restores backups.

## Sub-features

- `mc-views` switches between Worlds and Admin with both grants. It keeps drafts and section history for the same Member, restores a bookmark after sign-in and clears management on revocation.
- `mc-first-view` asks for access and status together on `/minecraft`, once each. No World appears before the grant.
- `mc-status` shows each World with its state and its address once both answers arrive. Later checks ask for fresh status.
- `mc-board` checks three and four Worlds, long values, special states, an unanswered status read, a slow start, a missing address and a fresh read after Retry.
- `mc-idle` shows the empty Creative world’s estimated stop time and drops it when someone joins.
- `mc-join` chooses a device from a radio group, and names each Copy button by its own words first.
- `mc-tell` offers a ready World’s message on all three devices. Only Java and Bedrock offer to include the address.
- `mc-start` starts a stopped World, and shows it ready once the backend says so.
- `mc-stop` stops a World after a confirmation.
- `mc-stop-refused` says someone is playing, and changes nothing.
- `mc-mods` switches a mod for one World, and says so under its switch for the rest of the visit.
- `mc-mods-down` keeps Goals, Players, Operators and Backups when the mods can't be read, and says so in the Mods section.
- `mc-access-page` opens `/minecraft/admin` with only an identity check. Neither status nor any management request starts before it answers. A player opening an admin bookmark gets the World controls and an explanation. A failed check on entry offers Retry.
- `mc-busy` opens Minecraft Admin and returns to its tab. Every section loads with five slots available. A read the gateway refuses gets up to two retries without a press. A section refused three times keeps its own Retry.
- `mc-slow` checks the Admin bookmark with a slow identity answer, then with a slow backend. The tabs and selected heading show without it, the Mods section says it is loading, and then the grid comes with no section failed. While only the mods are slow, the player and operator lists are there and no World is named by its id. A link to a switch goes to it once the mods arrive, and a sign-out in another tab takes the page as soon as this one is shown again.
- `mc-stale` keeps a list that can't be read again, with a quiet line and Retry, and says so in the outcome.
- `mc-access-lost` removes the Admin tab and sections when the grant is taken. A Member who keeps player access can still use the World controls.
- `mc-players` adds and removes a player, says under the name field when no account has the name, says which operator status a removal ends, and takes a removed player out of operators it can't read again. After a removal, focus moves to the result unless the admin already moved it elsewhere.
- `mc-operators` makes a player an operator in each World.
- `mc-restore` checks eligibility, asks before replacing a World, and shows the latest receipt across visits. A pending restore blocks another for that World.
- `mc-release` lists each World’s copies kept before an upgrade under its own backups, and releases one after a question. A copy with no newer backup says so in place of its button.
- `mc-jump` follows the phone picker or desktop tabs to each panel and checks that Back and Forward restore focus.
- `mc-goal-set` sets, edits, restarts, switches the leaderboard off and clears a family goal in Minecraft Admin's Goals section, and says when another change got there first.
- `mc-goal-read` shows each World's goal on the Worlds tab: the total against the target, shared ranks, and the line for the stop it was read at. Only a Member with `minecraft` sees it; `minecraft-admin` alone sees settings and no scores.
- `mc-goal-placed` chooses **Blocks placed** in Creative's goal: the old-backend refusal that keeps a saved goal, a present reading of 0, a start that gains 12 with ranks 1, 1, 3, and no such choice in any other World.
- `mc-goal-down` keeps the goal and says it can't confirm progress when the backend's totals can't be read, and refuses a new goal with no confirmed stop.

## How to get to it (user POV)

- Choose `Open Minecraft` under Your Cabinets in The VIP Lobby. Admins use the same tile.
- Open `/minecraft` for Worlds. With both grants, choose **Admin** to manage Worlds and **Worlds** to return.
- Follow a bookmark to `/minecraft/admin`, a section such as `/minecraft/admin#players`, or a switch such as `/minecraft/admin#mod-survival.fawe`. Sign in there when asked.

## Driving it with lobby-verify

Preconditions:

- The run was launched with `lobby-verify launch --sign-in` and no `--minecraft-backend`, and `lobby-verify doctor` exits 0. Its `sign-in` line reads `on, as launched`.
- Its `minecraft backend` line names the skill's stand-in. Never run this recipe against a NAMED BACKEND: it starts and stops Worlds, changes players and restores a backup, and the checks of the stand-in's log fail there, because there is no such log. It holds two Worlds: Survival, stopped, with seven backups and two older kept copies, and Creative, ready with someone playing, with one backup and one newer kept copy. VerifyPlayer is on the player list, and no account is named NobodyByThatName. Its one mod, Stand-in Builder, has a summary long enough to fold behind More where the grid stacks.
- `miner@example.test` is not a Member yet, and no Minecraft step has run in this run.

- **Control.** miner@example.test is a Member, and the browser is nobody's. Run `lobby-verify cli -- site member add miner@example.test minecraft minecraft-admin`, `lobby-verify browser fresh` and `lobby-verify browser open /minecraft`, then `lobby-verify browser expect --role alert --text "Sign in to use Minecraft."`.
- **A Visitor makes no management request** (`mc-access-page`). Set `CF="$(node -p 'require(process.argv[1]).access.url' "$(lobby-verify where)/run.json")"`. Run `lobby-verify browser open /minecraft/admin`. Expect **Sign in to use Minecraft Admin.** Check that the only API request is `GET /api/me`. Run `lobby-verify browser expect --role tab --name Admin --absent`, then `lobby-verify browser open /minecraft`.
- **Sign in** (`mc-status`). Press Sign in, say who is signing in, and come back to the page. Run `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "miner@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role button --name "Start Survival" --url /minecraft` and `lobby-verify browser expect --role button --name "Stop Creative"`.
- **First view** (`mc-first-view`). With Survival stopped, hold the identity answer for one second and the status answer for a second and a half. Time **Start Survival** on a fresh navigation in the browser's clock. Keep the run ID with the result.

```sh
MC="$(node -p 'require(process.argv[1]).minecraft.url' "$(lobby-verify where)/run.json")"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/me-slow?ms=1000"
curl -fsS -X POST "$MC/cdn-cgi/stand-in/slow?ms=1500&path=/server"
node .agents/skills/verify-lobby/scripts/minecraft-first-view.js
curl -fsS -X POST "$MC/cdn-cgi/stand-in/slow-off"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/me-slow-off"
lobby-verify browser expect --role button --name "Start Survival" --url /minecraft
lobby-verify browser expect --role button --name "Copy address, Java, Creative"
```

Expect one successful request each for `/api/me` and `/api/minecraft/server`. Compare the latest `/server` line’s `arrived` in `minecraft-stand-in.log` with the latest `/api/me` line’s `time` in `access-stand-in.log`. The Minecraft arrival must precede the Access reply. The command appends the timing and both request intervals to `minecraft-first-view.jsonl` in the run folder. For a comparison, sign in on both builds, keep both delays set and alternate the Node command eight times per run with `LOBBY_VERIFY_RUN` set to each ID. Compare the medians. Expect at most 1,900 ms on the new build and at least 2,500 ms before #347. Clear both delays on each run.

`lobby-verify guards` also gives the browser a successful status before a signed-out, denied or unreadable identity answer. It checks the page, live announcements, title and both storage areas for World details.

- **Ready first** (`mc-join`). Creative comes before Survival. On a fresh visit, the Java hint says Default and the bar names the account needed. Switching editions removes Default without moving the controls. Run `lobby-verify browser click --role link --name "Creative, go to address"`, `lobby-verify browser press --key Tab` and `lobby-verify browser expect --role button --name "Copy address, Java, Creative" --state focused`. Run `lobby-verify browser click --role link --name "How to join with Java Edition"`. Check `lobby-verify browser expect --role heading --name "Join from your device" --state focused`. The guide comes before any Family goals. Expand **Can’t join?** and check the advice about the account and edition. **Back to Creative** returns to its state. Tab reaches Copy address again. Bedrock shows a reminder by its port.
- **Three and four Worlds** (`mc-board`). While Survival is stopped and Creative is ready, run `node .agents/skills/verify-lobby/scripts/minecraft-worlds.js`. It signs in as `miner@example.test` in fresh tabs. Look for ten passes per count and `worlds-3-*` and `worlds-4-*` pictures and trees in `lobby-verify where`. It changes only successful reads in those tabs. The stand-in still has two Worlds. Repeat after `lobby-verify browser device --width 390 --height 844`, then run `lobby-verify browser device --reset`.
  - **Edition** remembers Bedrock and lets status beat the grant check. Both ready Worlds have only Java addresses. The checked radio, lead and first announcement must agree. No message should say those Worlds are ready to join on Bedrock.
  - **Long and trouble** show an uncut hostname and port, a failed start and maintenance. The guide links back to the ready World. Check that the title and lead both name the failed start. Four Worlds also show stopping. **Mixed** has one status retry in Survival. **Unknown** has one for the whole board.
  - **Later** fails the next poll after the board appeared. Every World becomes unconfirmed. **First** fails on arrival and shows **Check again** without inventing a World.
  - **Missing** says Creative is up without an address. No World can start and no message is offered. **Access** gives the browser a private status before an unreadable identity. No details appear. **Retry** reads fresh status. **Slow** advances the page clock by 245 seconds while polls keep answering Starting. Check that the longer-than-usual notice replaces the normal waiting line.

- **From The VIP Lobby** (`mc-views`). Run `lobby-verify browser open /vip`, `lobby-verify browser expect --role link --name "Open Minecraft" --href /minecraft --url /vip --count 1`, `lobby-verify browser expect --role link --name "Open Minecraft Admin" --absent` and `lobby-verify browser click --role link --name "Open Minecraft" --in "region=Your Cabinets"`. Check `lobby-verify browser expect --role tab --name Worlds --state selected --url /minecraft`, `lobby-verify browser expect --role tab --name Admin` and `lobby-verify browser expect --role heading --name "Minecraft"`.
- **Switch views** (`mc-views`). Expect **Worlds** selected and no request to `/api/minecraft/mods` or `/api/minecraft/admin/`. Run `lobby-verify browser click --role tab --name Worlds`, `lobby-verify browser press --key ArrowRight` and `lobby-verify browser expect --role tab --name Admin --state focused --url /minecraft`. Press Space. Expect **Admin** selected at `/minecraft/admin`. The heading above both tabs stays, and the tab title names the view: `lobby-verify browser expect --role heading --name "Minecraft" --title "Minecraft Admin · The Lobby"`. The site must answer `/api/me` before the lists load. Select Players, type a name without submitting, switch to Worlds, then return to Admin. Expect the draft in Players. Check Back and Forward with `lobby-verify guards`. Return to Worlds for the next steps.
- **Bookmark through sign-in** (`mc-views`). In a separate fresh run give an invented Member both grants. Run `lobby-verify browser open /minecraft/admin#players`, sign in there and check `lobby-verify browser expect --role heading --name Players --state focused --url /minecraft/admin#players`. Try the same address as a player with only `minecraft`. Expect a notice, **Start Survival**, no Admin tab and no management reads, even while the page checks access. Repeat with no Minecraft grants and expect the denial without World controls.
- **Change Members** (`mc-views`). Open Players as an admin and type a name without submitting. Use `lobby-verify browser return --as builder@example.test` after giving that Member admin access. Expect an empty field. Take away admin access with `lobby-verify cli -- site member add builder@example.test minecraft`. Return to the tab or leave it visible for the next access check. Expect the notice and the World controls. Give both grants back, return and select Admin. Verify the old name is gone. Repeat at 390 × 844 and at 320 × 640 with 32 px text.
- **Late Start and Stop replies** (`mc-views`). Run `lobby-verify guards`. It holds a Start refusal after sign-out and a Stop refusal after the Member loses access. In each case the next Member must keep the World controls when the reply arrives.
- **Idle stop** (`mc-idle`). After signing in, Creative is ready with a player. Check that it has no time. Have the last player leave, then have someone join again. Only the local stand-in accepts these controls.

```sh
MC="$(node -p 'require(process.argv[1]).minecraft.url' "$(lobby-verify where)/run.json")"
lobby-verify browser expect --text "turns itself off around" --absent --timeout 600
AT="$(node -p 'new Date("2030-01-16T02:40:00Z").toLocaleTimeString("en-US", {hour:"numeric",minute:"2-digit",hour12:true})')"
curl -fsS -X POST "$MC/cdn-cgi/stand-in/creative-empty"
lobby-verify browser open /minecraft
lobby-verify browser expect --text "turns itself off around $AT." --in "region=Creative"
curl -fsS -X POST "$MC/cdn-cgi/stand-in/creative-busy"
lobby-verify browser expect --text "turns itself off around" --absent --timeout 40000
lobby-verify browser expect --role button --name "Stop Creative"
curl -fsS -X POST "$MC/cdn-cgi/stand-in/creative-empty"
lobby-verify browser open /minecraft
lobby-verify browser expect --text "turns itself off around $AT." --in "region=Creative"
curl -fsS -X POST "$MC/cdn-cgi/stand-in/creative-busy"
lobby-verify browser click --role button --name "Stop Creative"
lobby-verify browser expect --role button --name "Keep playing"
lobby-verify browser click --role button --name "Stop Creative"
lobby-verify browser expect --role status --text "Someone is still playing in Creative. Ask them to leave first."
lobby-verify browser click --role button --name "Stop Creative"
lobby-verify browser expect --text "turns itself off around" --absent --timeout 600
lobby-verify browser click --role button --name "Keep playing"
lobby-verify browser expect --text "turns itself off around" --absent --timeout 600
lobby-verify browser open /minecraft
lobby-verify browser expect --role button --name "Stop Creative"
lobby-verify browser expect --text "turns itself off around" --absent --timeout 600
```

The fixture sends `2030-01-16T02:40:00Z`. Expect **7:40 PM** in Boise or the equivalent in the browser’s time zone. On the first join, leave the page open. The next regular check clears the time and Creative stays ready. On the second join, try to stop Creative before that check. The refusal clears the time, even when you open the confirmation again.

- **Tell someone** (`mc-tell`). Start on Java Edition. The browser offers **Copy message** and refuses the clipboard, so the page selects the message for manual copying. Check that only Creative offers it. The first message has just the link to the Minecraft page. Tick **Include the address** and copy again to add the Java address.

```sh
SITE="$(node -p 'require(process.argv[1]).access.url' "$(lobby-verify where)/run.json")"
lobby-verify browser expect --role button --name "Start Survival"
lobby-verify browser expect --role button --name "Copy message, Survival" --absent --timeout 600
lobby-verify browser expect --role button --name "Copy message, Creative"
lobby-verify browser expect --role checkbox --name "Include the address, Creative" --state unchecked
lobby-verify browser expect --role paragraph --text "Creative is up. Join from The Lobby:" --absent --timeout 600
lobby-verify browser click --role button --name "Copy message, Creative"
lobby-verify browser expect --role status --text "The message is selected below"
lobby-verify browser expect --role paragraph --text "Creative is up. Join from The Lobby: $SITE/minecraft"
lobby-verify browser expect --role paragraph --text "Address: " --absent --timeout 600
lobby-verify browser click --role checkbox --name "Include the address, Creative"
lobby-verify browser expect --role paragraph --text "Creative is up. Join from The Lobby:" --absent --timeout 600
lobby-verify browser click --role button --name "Copy message, Creative"
lobby-verify browser expect --role paragraph --text "Address: creative.mc.example.test"
lobby-verify browser expect --role paragraph --text ", port " --absent --timeout 600
```

Bedrock starts unchecked and includes its port when ticked. Console help has no address option. Return to Java Edition for the next step.

```sh
lobby-verify browser click --role radio --name "Bedrock"
lobby-verify browser expect --role checkbox --name "Include the address, Creative" --state unchecked
lobby-verify browser click --role checkbox --name "Include the address, Creative"
lobby-verify browser click --role button --name "Copy message, Creative"
lobby-verify browser expect --role paragraph --text "Creative is up. Join from The Lobby: $SITE/minecraft Address: creative.mc.example.test, port 19132"
lobby-verify browser click --role radio --name "Console help"
lobby-verify browser expect --role checkbox --name "Include the address, Creative" --absent --timeout 600
lobby-verify browser click --role button --name "Copy message, Creative"
lobby-verify browser expect --role paragraph --text "Creative is up. Join from The Lobby: $SITE/minecraft"
lobby-verify browser expect --role paragraph --text "Address: " --absent --timeout 600
lobby-verify browser click --role radio --name "Java Edition"
```

- **Copy by hand** (`mc-tell`). Run `lobby-verify browser click --role button --name "Copy address, Java, Creative"` and `lobby-verify browser expect --role status --text "selected above"`. Then run `lobby-verify browser click --role button --name "Copy message, Creative"` and `lobby-verify browser expect --role status --text "The message is selected below"`. Check `lobby-verify browser expect --role status --text "selected above" --absent`. Only the message should be selected.
- **Join.** The device choice is a radio group: `lobby-verify browser expect --role radio --name "Java Edition" --state checked`. Each Copy button's name starts with its own words: `lobby-verify browser expect --role button --name "Copy address, Java, Creative"`. Run `lobby-verify browser click --role radio --name "Bedrock"`, `lobby-verify browser expect --role radio --name "Bedrock" --state checked` and `lobby-verify browser expect --role button --name "Copy port, Creative"`.
- **Start.** First the control: `lobby-verify file minecraft-stand-in.log --match '"path":"/server/start"' --none`. Run `lobby-verify browser click --role button --name "Start Survival"`. The requests line shows `202 POST /api/minecraft/server/start`. Run `lobby-verify browser expect --role button --name "Stop Survival" --timeout 20000`: the page asks again every 5 seconds until the World is ready. The backend was asked for that World, in the Member's name: `lobby-verify file minecraft-stand-in.log --match '"path":"/server/start"' --match '"member":"miner@example.test"' --match survival`.
- **Survival is ready** (`mc-tell`). Creative stays first. Both Worlds now offer a message. Run `lobby-verify browser expect --role button --name "Copy message, Survival"`, `lobby-verify browser expect --role checkbox --name "Include the address, Survival" --state unchecked` and `lobby-verify browser expect --role button --name "Copy message, Creative"`.
- **Stop refused.** Run `lobby-verify browser click --role button --name "Stop Creative"`, `lobby-verify browser expect --text "Stop Creative? It stops only if nobody is playing in it. Stopping takes about ten minutes."`, `lobby-verify browser click --role button --name "Stop Creative"` (the question's own button, in the first one's place) and `lobby-verify browser expect --role status --text "Someone is still playing in Creative. Ask them to leave first."`. The requests line shows `409 POST /api/minecraft/server/stop`. The World is as it was: `lobby-verify browser expect --role button --name "Stop Creative"`.
- **Stop.** First the control, that a press alone sends nothing: `lobby-verify browser click --role button --name "Stop Survival"` and `lobby-verify file minecraft-stand-in.log --match '"path":"/server/stop"' --match survival --none`. Run `lobby-verify browser click --role button --name "Stop Survival"` again, which is now the question's own button. The requests line shows `202 POST /api/minecraft/server/stop`. Run `lobby-verify browser expect --role button --name "Copy message, Survival" --absent --timeout 600` as Survival shuts down, then `lobby-verify browser expect --role button --name "Start Survival" --timeout 20000`.
- **Survival has stopped** (`mc-tell`). Only Creative still offers a message. Run `lobby-verify browser expect --role button --name "Copy message, Survival" --absent --timeout 600` and `lobby-verify browser expect --role button --name "Copy message, Creative"`.
- **Admin navigation.** On desktop, select the named tab before working in its panel, for example `lobby-verify browser click --role tab --name "Players"`. On phones open **Sections** and follow the named link. For a direct opening use the section fragment, for example `/minecraft/admin#players`. Only one panel is visible. Check Home, End, Left and Right, then Enter or Space. Type a player name, switch to Goals and back, and check the value survives. Go Back and Forward to check the selection. Do not submit the name.
- **Mods.** Run `lobby-verify browser open /minecraft/admin`, `lobby-verify browser expect --role switch --name "Stand-in Builder in Survival" --state checked` and `lobby-verify browser click --role switch --name "Stand-in Builder in Survival"`. The requests line shows `200 POST /api/minecraft/mods`. Run `lobby-verify browser expect --role status --text "Stand-in Builder is off in Survival from its next start."` and `lobby-verify browser expect --text "Changed this visit" --count 1`, `lobby-verify browser open /minecraft/admin` and `lobby-verify browser expect --role switch --name "Stand-in Builder in Survival" --state unchecked`. Creative keeps it: `lobby-verify browser expect --role switch --name "Stand-in Builder in Creative" --state checked`. A reload starts a new visit: `lobby-verify browser expect --text "Changed this visit" --absent --timeout 1000`. The row's header is the mod's name alone: `lobby-verify browser expect --role rowheader --name "Stand-in Builder"`. The title stays plain. Check `lobby-verify browser expect --role link --text "Mod page" --href https://modrinth.com/mod/stand-in-builder`. The accessible name includes the mod and says it opens in a new tab. On a phone, **More** opens the rest of the description.
- **Mods down.** The stand-in answers `GET /mods` as the Launcher does when it can't read them, until told otherwise. Its control route is at its own address, which the run records: `MC="$(node -p 'require(process.argv[1]).minecraft.url' "$(lobby-verify where)/run.json")"`, then `curl -sS -X POST "$MC/cdn-cgi/stand-in/mods-down"`, which answers `204`. Run `lobby-verify browser open /minecraft/admin`. The requests line shows `503 GET /api/minecraft/mods`. Run `lobby-verify browser expect --role alert --text "We can’t load the mods right now."` and `lobby-verify browser expect --role switch --absent --timeout 1000`. Choose Players and check for **Add player**. Select Goals, Operators and Backups in turn. Check the headings **survival goal**, **survival operators** and **survival backups** in their own panels. The IDs come from Operators. Select Mods again. Run `lobby-verify browser click --role button --name "Retry the mods"` and `lobby-verify browser expect --text "Checked just now. We still can’t load the mods."`. Then `curl -sS -X POST "$MC/cdn-cgi/stand-in/mods-up"`, `lobby-verify browser click --role button --name "Retry the mods"`, `lobby-verify browser expect --role heading --name "Mods" --state focused` and `lobby-verify browser expect --role switch --name "Stand-in Builder in Survival"`. The stand-in's log shows both answers: `lobby-verify file minecraft-stand-in.log --match '"path":"/mods"' --match '"status":502'`.
- **No list of Worlds.** With both `mods-down` and `operators-down`, open `/minecraft/admin` from scratch. In both Goals and Backups, check “We can’t load the worlds right now.” Follow **Go to Retry failed sections** from each section. Check `lobby-verify browser expect --role button --name "Retry failed sections" --state focused`. Look for **Retry the mods** and **Retry the operators** on the page. Backups has no separate retry for the same World list. Use the shared action once while both are down. Expect one GET each for mods and operators and none for players. Restore `mods-up`, try again and check that Operators is still named. Restore `operators-up` and use the individual action. Check for **Set goal in Survival**. Repeat with both restored at once. The result “Mods and Operators loaded.” should have focus.
- **Retry during edits.** Type a Target. Fail both goal reads, the Players read and an open list of backups, then return to the page. Restore the reads and press **Retry failed sections**. Verify one GET per failed resource and no POST. Keep the editor open with the typed value. Close a failed backup list and check that Retry leaves it closed. Switch tabs during a delayed retry and check for one GET per pending resource. During player removal, the removal itself refreshes both lists. Keep focus in any field the admin moved to.
- **Keyboard during a retry.** Delay the Mods and Operators reads. Use **Retry failed sections** and Tab to a local retry while it says Checking. Release the reads. The heading for that control should have visible focus. Repeat for Mods and Operators, then focus the link to the shared retry in Goals or Backups. Each link hands focus to its own heading. During recovery the reading width must stay stable and the result ring must clear the sticky links. Leave focus on the shared button after a failed attempt, then switch tabs. When all lists recover on return, the Sections navigation takes focus. Fail one open backup list. Once it is available, retry that list and check that the first date and the focused **Review restore** button both fit below the picker, including at 320 × 640 with doubled text.
- **Empty and previous lists.** A successful read of no Worlds says “No worlds are listed yet.” When both sources fail after a good read, Goals and Backups keep known Worlds and say the list may be out of date. An earlier empty result is identified as the last check.
- **Mods behind an error page.** Run `curl -sS -X POST "$CF/cdn-cgi/stand-in/mods-page?status=502"` and `lobby-verify browser open /minecraft/admin`. The requests line shows `502 GET /api/minecraft/mods` and `200 GET /api/minecraft/admin/players`. Run `lobby-verify browser expect --role alert --text "We can’t load the mods right now." --in "tabpanel=Mods"`, `lobby-verify browser expect --role tab --name "Players"`, `lobby-verify browser click --role tab --name "Players"` and `lobby-verify browser expect --role button --name "Remove VerifyPlayer"`. The stand-in for Cloudflare answered, not the site: `lobby-verify file access-stand-in.log --match "answered in place of the site" --match '"status":502'`. Then `curl -sS -X POST "$CF/cdn-cgi/stand-in/mods-forwarded"`, `lobby-verify browser click --role tab --name "Mods"`, `lobby-verify browser click --role button --name "Retry the mods" --in "tabpanel=Mods"` and `lobby-verify browser expect --role switch --name "Stand-in Builder in Survival"`.
- **Players.** For a missing account, check that the correction names the spelling and the other edition. At 1440 px it should span the form under the controls. Try a malformed Java name and Bedrock gamertag. Expect one explanation for each, no duplicate format hint and no request. Edit to a valid name and check that the example returns. Open Players with `lobby-verify browser click --role tab --name "Players"`. Before adding a player, check both status lines with `lobby-verify browser expect --role status --in "tabpanel=Players" --count 2`. One reports the list read. The other is ready to announce the first change. Run `lobby-verify browser fill --role textbox --name "Java account name" --value "NobodyByThatName"`, `lobby-verify browser click --role button --name "Add player"`, `lobby-verify browser expect --role alert --text "No Java account is named NobodyByThatName."` and `lobby-verify browser expect --role textbox --name "Java account name" --state invalid`. Check `lobby-verify browser expect --role textbox --name "Java account name" --state focused` and the problem mark. If you move on during the request, the response leaves focus where you put it. Control: `lobby-verify browser expect --role button --name "Remove SecondPlayer" --absent --timeout 1000`. Run `lobby-verify browser fill --role textbox --name "Java account name" --value "SecondPlayer"`, `lobby-verify browser click --role button --name "Add player"`, `lobby-verify browser expect --role status --text "SecondPlayer is on the player list and can join running and stopped worlds now."` and `lobby-verify browser expect --role button --name "Remove SecondPlayer"`. Check that the name error and the invalid state cleared. Run `lobby-verify browser expect --role alert --text "No Java account is named NobodyByThatName." --absent --timeout 1000` and `lobby-verify browser expect --role textbox --name "Java account name" --state invalid --absent --timeout 1000`.
- **Operators.** Before choosing a name, check `lobby-verify browser expect --role button --name "Make operator" --state disabled --count 2` and the prompt to choose a player. In a narrow window with doubled text, check that the selected name and edition appear in full. Control, on the page: `lobby-verify browser expect --role button --name "Remove operator SecondPlayer in Survival" --absent --timeout 1000`. Run `lobby-verify browser select --role combobox --name "Player to make an operator in Survival" --option "SecondPlayer (Java)"`, `lobby-verify browser click --role button --name "Make operator" --nth 1`, `lobby-verify browser expect --role status --text "SecondPlayer is an operator in Survival."` and `lobby-verify browser expect --role button --name "Remove operator SecondPlayer in Survival"`. Verify that Creative still has its own selection and the log has one operator POST. Run `lobby-verify browser click --role button --name "Make operator in Creative for SecondPlayer (Java)"`, `lobby-verify browser expect --role status --text "SecondPlayer is an operator in Creative."` and `lobby-verify browser expect --role status --text "SecondPlayer is an operator in" --count 2`. Verify exactly two operator POSTs, one per World. Choose **Remove operator** to open the question. Run `lobby-verify browser click --role button --name "Remove operator SecondPlayer in Survival"`, `lobby-verify browser expect --role group --name "Remove SecondPlayer as an operator in Survival?"` and `lobby-verify browser click --role button --name "Keep"`. Nothing was sent, and the operator is still there: `lobby-verify file minecraft-stand-in.log --match '"method":"POST"' --match '"path":"/server/operators"' --match remove --none` and `lobby-verify http GET /api/minecraft/admin/operators --as-browser --expect-status 200 --expect-body '"name":"SecondPlayer"'`.
- **Reuse the last player.** In a separate run, choose another player in Creative before giving VerifyPlayer the role in Survival. Use **Make operator in Creative** for VerifyPlayer. Check that Creative’s prior selection survives. While a change is pending, repeated presses must send no extra requests. Fail the list refresh after an addition. Check that the shortcut disappears until the current lists confirm the addition again.
- **Operators can't be read again.** The Minecraft stand-in can fail the operators' read while a change still goes through. Run `curl -sS -X POST "$MC/cdn-cgi/stand-in/operators-down"`, `lobby-verify browser select --role combobox --name "Player to make an operator in Creative" --option "VerifyPlayer (Java)"` and `lobby-verify browser click --role button --name "Make operator" --nth 2`. The requests line shows `200 POST /api/minecraft/admin/operators` and `503 GET /api/minecraft/admin/operators`. The list stays, with one quiet line over it: `lobby-verify browser expect --text "We couldn’t read the operators again just now, so this may be out of date."`, `lobby-verify browser expect --text "load the operators" --absent --timeout 1000`, `lobby-verify browser expect --role button --name "Remove operator SecondPlayer in Survival"` and `lobby-verify browser expect --role heading --name "Survival operators"`. The outcome stays too: `lobby-verify browser expect --role status --text "VerifyPlayer is an operator in Creative."`. Run `lobby-verify browser click --role button --name "Retry the operators" --in "tabpanel=Operators"` and `lobby-verify browser expect --text "Checked just now. We still can’t read the operators."`. Then `curl -sS -X POST "$MC/cdn-cgi/stand-in/operators-up"`, `lobby-verify browser click --role button --name "Retry the operators" --in "tabpanel=Operators"`, `lobby-verify browser expect --role heading --name "Operators" --state focused`, `lobby-verify browser expect --text "may be out of date" --absent --timeout 1000` and `lobby-verify browser expect --role button --name "Remove operator VerifyPlayer in Creative"`.
- **A player off the player list is no operator.** Control: `lobby-verify http GET /api/minecraft/admin/operators --as-browser --expect-status 200 --expect-body '"name":"SecondPlayer"'`. Run `lobby-verify browser click --role button --name "Remove SecondPlayer"`. The question says what else happens, and the last outcome is gone: `lobby-verify browser expect --text "Remove SecondPlayer? SecondPlayer will also lose operator status in Survival and Creative."` and `lobby-verify browser expect --role status --text "SecondPlayer is on the player list" --absent --timeout 1000`. Run `lobby-verify browser click --role button --name "Yes, remove"`, then `lobby-verify browser expect --role status --text "SecondPlayer is off the player list and is no longer an operator in Survival and Creative." --state focused`: the row and its buttons are gone, and focus is on the line that says why. And no operator line is left saying otherwise: `lobby-verify browser expect --role status --text "SecondPlayer is an operator in" --absent --timeout 1000`. Run `lobby-verify browser open /minecraft/admin` and `lobby-verify browser expect --role button --name "Remove operator SecondPlayer in Survival" --absent --timeout 1000`. A second view: `lobby-verify http GET /api/minecraft/admin/operators --as-browser --expect-status 200 --expect-body '{"id":"survival","operators":[]}'`.
- **A removal the operators can't be read after.** SecondPlayer is on the player list again and an operator in Survival: run `lobby-verify browser fill --role textbox --name "Java account name" --value "SecondPlayer"`, `lobby-verify browser click --role button --name "Add player"`, `lobby-verify browser select --role combobox --name "Player to make an operator in Survival" --option "SecondPlayer (Java)"`, `lobby-verify browser click --role button --name "Make operator" --nth 1` and `lobby-verify browser expect --role status --text "SecondPlayer is an operator in Survival."`. Then the operators' reads fail: `curl -sS -X POST "$MC/cdn-cgi/stand-in/operators-down"`. Control: `lobby-verify browser expect --role button --name "Remove operator SecondPlayer in Survival"`. Run `lobby-verify browser click --role button --name "Remove SecondPlayer"` and `lobby-verify browser click --role button --name "Yes, remove"`. The requests line shows `200 POST /api/minecraft/admin/players` and `503 GET /api/minecraft/admin/operators`. Run `lobby-verify browser expect --role status --text "SecondPlayer is off the player list and is no longer an operator in Survival." --state focused`. Operators keeps its list without SecondPlayer, and still says it may be out of date: `lobby-verify browser expect --text "We couldn’t read the operators again just now, so this may be out of date."`, `lobby-verify browser expect --role button --name "Remove operator SecondPlayer in Survival" --absent --timeout 1000`, `lobby-verify browser expect --role status --text "SecondPlayer is an operator in" --absent --timeout 1000` and `lobby-verify browser expect --role button --name "Remove operator VerifyPlayer in Creative"`. Then `curl -sS -X POST "$MC/cdn-cgi/stand-in/operators-up"`.
- **Remove a player, with the operators unread.** VerifyPlayer is an operator in Creative, and this visit can't read the operators. Run `curl -sS -X POST "$MC/cdn-cgi/stand-in/operators-down"`, `lobby-verify browser open /minecraft/admin`, `lobby-verify browser click --role tab --name "Operators"` and `lobby-verify browser expect --role status --text "We can’t load the operators right now."`. Run `lobby-verify browser click --role tab --name "Players"`, `lobby-verify browser click --role button --name "Remove VerifyPlayer"` and `lobby-verify browser expect --text "Remove VerifyPlayer? This also removes any operator roles VerifyPlayer has."`. Nothing is removed until it is confirmed: `lobby-verify file minecraft-stand-in.log --match 'remove' --match VerifyPlayer --none`. Run `lobby-verify browser click --role button --name "Yes, remove"`, `lobby-verify browser expect --role status --text "VerifyPlayer is off the player list and is no longer an operator in any world." --state focused` and `lobby-verify browser expect --role button --name "Remove VerifyPlayer" --absent --timeout 1000`. Then `curl -sS -X POST "$MC/cdn-cgi/stand-in/operators-up"`, and a second view: `lobby-verify http GET /api/minecraft/admin/operators --as-browser --expect-status 200 --expect-body '{"id":"creative","operators":[]}'`.
- **Check a World first.** With only `minecraft-admin` (`lobby-verify fixture admin-only EMAIL`), verify that a receipt read is allowed and `GET /api/minecraft/server` returns 403. Expect no links to the Worlds tab in Backups or after a mod change. Verify help for each World and a direct request to ask someone with access to stop Creative when its review is refused. Give the same invented Member both grants and return to the tab. Check `lobby-verify browser expect --role link --name "Check Survival on the Worlds tab" --href /minecraft`. Take away only `minecraft`, with the fixture again, and return again. Links should disappear with the help still available. Check the log for zero restore POSTs.
- **A late backup list.** Use a fresh run with VerifyPlayer still on the list. In a fresh tab of that run’s browser, add three seconds of request latency after the page loads. Choose Backups and press `Show backups of Survival`, then switch to Players and press `Remove VerifyPlayer` before the backups arrive. After the list request settles, check that the removal question still has focus. Escape returns to `Remove VerifyPlayer`. Select Backups again and check for five **Review restore** buttons. Check that neither a removal nor a restore was sent. Reset latency and close that tab.
- **Backups, five at a time.** Check for one **Dates and times are local to this device.** line before opening a list. Run `lobby-verify browser click --role button --name "Show backups of Survival"`, `lobby-verify browser expect --role button --text "Review restore of the backup" --in "tabpanel=Backups" --count 5` and `lobby-verify browser click --role button --name "Show 2 more backups of Survival"`. The rest are shown, and focus is on the first of them: `lobby-verify browser expect --role button --text "Review restore of the backup" --in "tabpanel=Backups" --count 7`, `lobby-verify browser expect --role button --text "Review restore of the backup" --state focused` and `lobby-verify browser expect --role button --text "more backups of Survival" --absent --timeout 1000`. The names hold the time in this computer's own time zone, so the recipe doesn't name one.
- **Restore.** Above the lists, verify that Review restore checks the World first and nothing changes until confirmation. Survival’s first row is marked **Newest**. Its UTC backup stamp is `20261016T031500Z`. At 390 px check that the time stays together above the size. Choose **Review restore**. Check that the site sends a receipt GET with `check=1`, that no POST is sent, and that the question names the same World and local timestamp. Verify the loss warning, automatic restart and the second check. Escape returns to the same button. Choose it again and press **Yes, restore**. Verify a single 202 POST to `/api/minecraft/admin/restore` and a new GET. The selected backup’s row has an outline, its date and a separate acceptance time. The result receives focus and starts with **Waiting**. Verify that the date stays with the question and the result whenever both fit. At 320 × 640 with doubled text, check that the first line clears the picker and Tab reaches the answers. Repeat with a goal draft and Escape, which should return to the original button with the draft intact.
- **Pending and repeated visits.** Expect all seven review buttons disabled while the request is pending. Reload before opening the Worlds tab. Survival shows the dated acceptance above its closed list. Reopen the list and verify the lock. In a second sign-in with only `minecraft-admin` (the fixture), compare the same dates and check **Check for a result**. Verify no second POST. A status check from the Worlds tab that names a Member advances the stand-in’s game.
- **A refused review.** Open Creative’s only ordinary backup while it runs. **Review restore** returns guidance and no confirmation. Check that the number of restore POSTs has not changed. Close the list and make its next archive read fail. Verify the old refusal is gone. Reopen it after recovery and confirm that another review requests a fresh check.
- **A hidden receipt.** In a fresh run, accept the sixth Survival backup. Close and reopen the list. Its dated acceptance stays with Survival above the first five. Press **Show 2 more** and verify the receipt moves to its outlined row. At 320 px with doubled text check the date and the actions. Repeat with forced colors.
- **Unavailable and completed reads.** Use `POST "$MC/cdn-cgi/stand-in/restore-down"` to fail receipt reads. A failed review must offer no confirmation. Restore reads with `restore-up`. On a pending restore, try each of `restore-restored`, `restore-failed` and `restore-unconfirmed` in separate runs. Send `POST "$MC/cdn-cgi/stand-in/restore-failed?world=survival"` or the corresponding outcome before checking the Worlds tab. Choose **Check for a result**. Verify **Restored**, **Failed** and **Unconfirmed** with the backup date on reload. Check for the problem icon only on **Failed** and **Unconfirmed**, including in forced colors. A lost submission response must leave acceptance uncertain. Confirm that a failed receipt read keeps the earlier date with a warning and **Retry Survival’s last restore**.
- **Race after review.** With a separate sign-in that can use the local Worlds tab, start the stopped World after the first admin opens the question. Confirm the restore. The server must refuse it. Check for one 409 restore POST, no second POST and no new receipt.
- **Kept copies** (`mc-release`). In a fresh run, signed in as miner@example.test with both grants. Both Worlds list their kept copies under their own backups, with no Review restore beside one. Survival’s two can be released. Creative’s can’t yet, and says why. The dates in these commands are right in any time zone from UTC−11 to UTC+12.

```sh
MC="$(node -p 'require(process.argv[1]).minecraft.url' "$(lobby-verify where)/run.json")"
lobby-verify browser open /minecraft/admin#backups
lobby-verify browser click --role button --name "Show backups of Survival"
lobby-verify browser click --role button --name "Show backups of Creative"
lobby-verify browser expect --role button --text "Review restore of the backup" --count 6
lobby-verify browser expect --role button --text "Release Survival’s copy from" --in "list=Kept before an upgrade of Survival" --count 2
lobby-verify browser expect --role button --text "Review restore" --in "list=Kept before an upgrade of Survival" --absent --timeout 1000
lobby-verify browser expect --role paragraph --text "This copy can be released once Creative has a newer backup." --in "list=Kept before an upgrade of Creative"
lobby-verify browser expect --role button --text "Release Creative’s copy" --absent --timeout 1000
```

- **A release asks first.** The question takes focus. Escape puts it back on the same button, and nothing was sent.

```sh
lobby-verify browser click --role button --text "Release Survival’s copy from Oct 12, 2026"
lobby-verify browser expect --role paragraph --text "The Owner can bring it back for 14 days. After that it’s gone." --state focused
lobby-verify browser press --key Escape
lobby-verify browser expect --role button --text "Release Survival’s copy from Oct 12, 2026" --state focused
lobby-verify file minecraft-stand-in.log --match '"path":"/server/archives/release"' --none
```

- **An unconfirmed release.** The result says so with focus, and the list read again still has both copies.

```sh
curl -fsS -X POST "$MC/cdn-cgi/stand-in/release-down"
lobby-verify browser click --role button --text "Release Survival’s copy from Oct 12, 2026"
lobby-verify browser click --role button --name "Yes, release"
lobby-verify browser expect --role paragraph --text "We couldn’t confirm that Survival’s copy from Oct 12, 2026" --state focused
lobby-verify browser expect --role button --text "Release Survival’s copy from" --count 2
curl -fsS -X POST "$MC/cdn-cgi/stand-in/release-up"
```

- **A release.** One request goes out. The copy leaves the list, which is read again, and the result has focus.

```sh
lobby-verify browser click --role button --text "Release Survival’s copy from Oct 12, 2026"
lobby-verify browser click --role button --name "Yes, release"
lobby-verify browser expect --role paragraph --text "Released Survival’s copy from Oct 12, 2026" --state focused
lobby-verify browser expect --role button --text "Release Survival’s copy from" --count 1
lobby-verify file minecraft-stand-in.log --match '"path":"/server/archives/release"' --match '"status":200' --count 1
```

- **A refused release.** Restore the other copy at the stand-in, as an operator could from a workstation. The page has not heard of it, so Release is still there. The refusal is in the copy’s row, with focus, and the copy stays. Once that restore is done, the copy needs a backup newer than the restore.

```sh
curl -fsS "$MC/server/restore" --json '{"world":"survival","archive":"keep/20261008T110000Z.tar.gz"}'
lobby-verify browser click --role button --text "Release Survival’s copy from Oct 8, 2026"
lobby-verify browser click --role button --name "Yes, release"
lobby-verify browser expect --role status --text "Nothing was released. Survival is being restored from this copy." --in "list=Kept before an upgrade of Survival" --state focused
curl -fsS -X POST "$MC/cdn-cgi/stand-in/restore-restored?world=survival"
lobby-verify browser click --role button --text "Release Survival’s copy from Oct 8, 2026"
lobby-verify browser click --role button --name "Yes, release"
lobby-verify browser expect --role status --text "Nothing was released. Survival needs a newer backup first. It saves one when it stops." --in "list=Kept before an upgrade of Survival" --state focused
lobby-verify browser expect --role button --text "Release Survival’s copy from Oct 8, 2026" --count 1
```

- **Someone else released it first.** In another fresh run, signed in the same way, release the copy at the stand-in while its question is open. The page says so and reads the list again. After the last copy is released, Survival’s heading for kept copies goes too.

```sh
MC="$(node -p 'require(process.argv[1]).minecraft.url' "$(lobby-verify where)/run.json")"
lobby-verify browser open /minecraft/admin#backups
lobby-verify browser click --role button --name "Show backups of Survival"
lobby-verify browser click --role button --text "Release Survival’s copy from Oct 12, 2026"
curl -fsS "$MC/server/archives/release" --json '{"world":"survival","archive":"keep/20261012T110000Z.tar.gz"}'
lobby-verify browser click --role button --name "Yes, release"
lobby-verify browser expect --role paragraph --text "Someone else already released Survival’s copy from Oct 12, 2026" --state focused
lobby-verify browser click --role button --text "Release Survival’s copy from Oct 8, 2026"
lobby-verify browser click --role button --name "Yes, release"
lobby-verify browser expect --role paragraph --text "Released Survival’s copy from Oct 8, 2026" --state focused
lobby-verify browser expect --role heading --text "Kept before an upgrade" --absent --timeout 1000
```

- **Enabled mods.** In a fresh local run, click **Survival 1 of 1 on**. Follow **Stand-in Builder in Survival** as a link. The switch for Survival receives focus and remains on. Verify `lobby-verify file minecraft-stand-in.log --match '"path":"/mods"' --match '"method":"POST"' --none`. Press Space. Once the switch finishes, check for **0 of 1 on** as plain text while Creative still offers its link. Switch Survival back on.
- **Compare two Worlds.** In a read-only check with the full catalog, search for Ledger and open Survival’s count. Choose Creative under **Compare with**. Expect Sit in Survival, WorldEdit in Creative, and Flan and Ledger in both. At 1440 × 900 with the counts pinned, all four links should fit without internal scrolling. In a shorter window scroll through the list and check that **Compare with** stays in reach. Compare with Adventure, which offers a different build of Flan. Verify the distinction between **Off** and **Not offered**. Reopen the list and check that the selection stays. Clear it with **None**. Follow a name hidden by search, verify focus on the correct enabled switch and check for zero switch requests.
- **Entry and shortcuts.** Press Tab at the top of the page for **Skip to Mods**. Enter should focus Mods without a new history entry. At 390 px, check that the picker says **Sections** and **See all 5**. With large text and a keyboard, verify that the shortcut remains visible next to Find a mod and the search clears with Escape. Click the native clear mark in normal and forced colors.
- **Mod links and search.** In a separate read-only catalog check, search for Chunky. Open Creative’s count, then follow Ledger. The search clears and **Ledger in Creative** takes focus. Repeat with a matching search and check that it stays. Open the link in a new tab. Once the site confirms access, the same switch must be visible and focused.
- **Repeat a jump on a phone.** Use the same read-only three-World catalog at 390 × 844 and 320 × 640. Follow **Ledger in Creative**. Without scrolling back, open Survival’s count and follow **Sit in Survival**. Check focus and confirm no setting changed. Tab and Shift+Tab through links, switches and **More**. Swipe across a count and a switch. They must scroll without activating. Check that the counts leave with the grid. At 720 × 390 and with double text at 320 × 640, the stacked counts scroll away.
- **Versions.** In that catalog, search for Flan. At 390 × 844 choose **Details and versions for Flan**. Check the full description and all three versions. Widen the window to 1440 px. **Compare versions for Flan** should still be expanded. At 320 px with double text, the versions sit below the World names and the disclosure label wraps from the left edge. With the search cleared, check that Essential Commands wraps between words and FallingTree fits on one line. Close the list with the same button. A search for Ledger should show the common version once.
- **One switch at a time.** In a fresh run with the built-in stand-in, delay the mod update. Turn off **Stand-in Builder in Survival**. Before it finishes, try **Stand-in Builder in Creative** by touch and keyboard. It stays on. The note names Survival and says to try again. Check that just one mod update went out and the wait message clears once the first change finishes. On the long grid, check that a switch near the bottom stays visible above the note. Dismiss the note and check that focus returns to that switch. In a fresh run, focus a switch and set `mods-down` before you press Space. If both the update and the list fail, focus goes to the notice. Tab reaches Retry. If you moved to the player name field while waiting, focus stays there. Set `mods-up` and retry.
- **Desktop navigation.** At 1440 × 900 check that the header controls, tabs and grid end at the same edge. Goals should stay within 44rem. Scroll through the mod grid. The five tabs stay above the world names. Check the marked section after following a link, scrolling to the bottom and using Back and Forward. Tab through the counts, mod links and switches. Their focus rings stay visible. Repeat on a short window where the section links scroll away. At the taller size, check that each jump leaves a gap between the new section’s top border and the link row.
- **Jump links.** For each of Mods, Goals, Players, Operators and Backups, run `lobby-verify browser click --role tab --name "Players" --in "navigation=Sections"` and `lobby-verify browser expect --role tab --name "Players" --state selected --url /minecraft/admin#players`. Press Tab to reach **Back to sections** with `lobby-verify browser press --key Tab`. Run `lobby-verify browser expect --role link --name "Back to sections" --state focused`, `lobby-verify browser press --key Enter` and `lobby-verify browser expect --role navigation --name "Sections" --state focused`. Open a different page with `lobby-verify browser open /vip`, then `lobby-verify browser open /minecraft/admin#backups`. Check `lobby-verify browser expect --role heading --name "Backups" --state focused`.
- **Phone picker** (`mc-jump`). At 390 × 844 open `/minecraft/admin`. Check for one link home, **Your devices** and **Sign out**. Open **Sections**, select **Goals**, then select **Backups**. Each heading takes focus below the picker. The picker marks the section on a jump, manual scroll, Back and Forward. From a heading, Tab shows **Back to sections**. Open the picker and press Escape. Focus returns to its button. Repeat with 32 px text at 320 × 640. At 320 × 640 with doubled text, check that the entire picker fits on the first screen. Switch back to 390 × 844 with normal text. Tap the picker and check that the page stays at the same scroll position.
- **Editor focus** (`mc-jump`). At 390 × 844 choose Goals. Open the first editor and check that its first field has focus. Type a target, then choose Mods. Return to Goals. The editor and target remain, and the picker says Goals.
- **Focus across sections.** In a fresh signed-in run, open the player removal question. Check that the marker says Players. Cancel. Close a goal with a typed edit. When Resume receives focus, check that the marker says Goals. Select Mods and check that the marker changes. Scrolling alone leaves it on Mods. Repeat with the first backup, the player name field and a menu under Operators.
- **Return from the Worlds tab** (`mc-jump`). With both `minecraft-admin` and `minecraft`, choose Backups in the picker. Follow **Check Survival on the Worlds tab** and use the browser’s Back button. Check that Backups takes focus. Repeat after selecting Backups and opening a list. Backups should take focus with its lists closed. Verify no restore POST. In a separate admin-only session (the fixture), open `/minecraft` directly. On the denied Minecraft page, follow **Back to Minecraft Admin**. Check `lobby-verify browser expect --role heading --name "Backups" --state focused --url /minecraft/admin#backups` and `lobby-verify browser expect --role button --name "Show backups of Survival"`.
- **Empty Operators.** In a separate fresh run with `VerifyPlayer` removed, check for one **Add a player first** link and no operator rows. Follow the link to the Java name field. Add a player and assign them as an operator. Set `operators-down`, then remove the player. The old lists have an out-of-date warning and keep their World headings. Set `operators-up` and retry. Only the link remains once both reads confirm all lists are empty.
- **Search shortcut.** The one-mod stand-in has no search. Check that `lobby-verify browser press --key Alt+/` has no effect there. In a separate read-only run with the three-World catalog, press Alt+/ (Option+/ on a Mac) from a heading or mod switch. **Find a mod** takes focus. Press Tab for **Skip to Goals** and Enter. The Goals heading takes focus. Repeat the shortcut and Tab twice to continue into the grid. Check all 45 switches in both directions. Check that the shortcut leaves the player name, activity, date and target fields alone.
- **The grant taken away** (`mc-access-lost`). Start a fresh run with Survival stopped and sign in as miner@example.test with both grants. A restore in an earlier step starts Survival. Open `/minecraft/admin#players`. Fill **Java account name** with `SecondPlayer`. Run `lobby-verify cli -- site member add miner@example.test minecraft`, then press **Add player** before the next access check. Expect a 403 on the POST and no new mods request. Check `lobby-verify browser expect --role alert --text "You don’t have access to Minecraft Admin." --state focused` and `lobby-verify browser expect --role button --name "Start Survival" --url /minecraft`. Neither the Admin tab nor Players should remain. A previous retry announcement must be gone too. Restore both grants and return. Admin opens a fresh copy.
- **A refusal with a failed Mods list.** Repeat the previous step with `curl -fsS -X POST "$CF/cdn-cgi/stand-in/mods-page?status=502"` before opening Players. Check that the failure in Mods did not block Players and that the refusal still removed all admin content. Run `curl -fsS -X POST "$CF/cdn-cgi/stand-in/mods-forwarded"` afterward.

### Many reads at once (`mc-busy`)

The site's Lambda can answer ten requests at a time. The Access stand-in gives the page five slots, then fewer to test retries. Use a fresh run, launched with `lobby-verify launch --sign-in`.

- **How many reads.** The first read checks `/api/me`. Once the grant is known the page asks for mods, players and operators. Goal settings and restore receipts follow for each World. With two Worlds, expect eight reads on opening Admin and eight on a return. Check counts before the next 30-second identity check. Only the identity check repeats on its own.
- **The numbers.** `at=5` tests the page budget, half the site's limit. With a one-second hold, reads sent together overlap. At three slots the fourth read is refused. Its slot stays taken in the page while it waits 1 to 1.5 seconds. A 60 ms hold leaves time for the other requests to finish before the retry. At one slot, a 10-second hold keeps that slot busy through three groups of retries, below the 12-second read deadline.
- **Without the page's limit.** The browser opens at most six connections to one address, and that still shows the fault. With `at=5`, a page that sends every read at once has three refused on the return to the tab.

```sh
CF="$(node -p 'require(process.argv[1]).access.url' "$(lobby-verify where)/run.json")"
lobby-verify cli -- site member add miner@example.test minecraft minecraft-admin
lobby-verify browser fresh
lobby-verify browser open /minecraft/admin
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "miner@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser click --role tab --name "Players"
lobby-verify browser expect --role button --name "Remove VerifyPlayer"
# The page opens within its five-slot budget. Nothing is refused.
curl -fsS -X POST "$CF/cdn-cgi/stand-in/limit?at=5&hold=1000"
lobby-verify browser open /minecraft/admin
lobby-verify browser click --role tab --name "Backups"
lobby-verify browser expect --role link --name "Check Survival on the Worlds tab" --href /minecraft --timeout 10000
lobby-verify browser expect --role link --name "Check Creative on the Worlds tab" --href /minecraft --timeout 10000
lobby-verify browser click --role tab --name "Players"
lobby-verify browser expect --role button --name "Remove VerifyPlayer"
lobby-verify browser click --role tab --name "Operators"
lobby-verify browser expect --role heading --name "Creative operators"
lobby-verify browser click --role tab --name "Goals"
lobby-verify browser expect --role button --name "Set goal in Creative"
lobby-verify browser expect --role button --text "Retry" --absent --timeout 1000
lobby-verify browser snapshot --full-page
lobby-verify file access-stand-in.log --match '"path":"/api/' --match '"taken"' --count 8
# The Member goes to another tab and comes back.
lobby-verify browser return
lobby-verify file access-stand-in.log --match '"path":"/api/' --match '"taken"' --count 16 --timeout 10000
lobby-verify browser expect --role button --text "Retry" --absent --timeout 1000
lobby-verify browser expect --text "may be out of date" --absent --timeout 1000
lobby-verify browser snapshot --full-page
lobby-verify file access-stand-in.log --match "refused past the limit" --none
lobby-verify file access-stand-in.log --match '"taken":4'
lobby-verify file access-stand-in.log --match '"taken":5' --none
# With three slots, the page retries refusals without a press.
curl -fsS -X POST "$CF/cdn-cgi/stand-in/limit?at=3&hold=60"
lobby-verify browser open /minecraft/admin
lobby-verify browser click --role tab --name "Backups"
lobby-verify browser expect --role link --name "Check Survival on the Worlds tab" --href /minecraft --timeout 10000
lobby-verify browser expect --role link --name "Check Creative on the Worlds tab" --href /minecraft --timeout 10000
lobby-verify browser click --role tab --name "Players"
lobby-verify browser expect --role button --name "Remove VerifyPlayer"
lobby-verify browser click --role tab --name "Operators"
lobby-verify browser expect --role heading --name "Creative operators"
lobby-verify file access-stand-in.log --match '"path":"/api/' --match '"did":"forwarded"' --match '"taken"' --count 24 --timeout 10000
lobby-verify browser expect --role button --text "Retry" --absent --timeout 1000
lobby-verify file access-stand-in.log --match "refused past the limit"
# With one slot, reads refused three times fail and each section keeps its own Retry.
curl -fsS -X POST "$CF/cdn-cgi/stand-in/limit?at=1&hold=10000"
lobby-verify browser return
lobby-verify browser expect --role button --name "Retry failed sections" --timeout 20000
lobby-verify browser click --role tab --name "Mods"
lobby-verify browser expect --role button --name "Retry the mods"
lobby-verify browser click --role tab --name "Players"
lobby-verify browser expect --role button --name "Retry the players"
lobby-verify browser click --role tab --name "Operators"
lobby-verify browser expect --role button --name "Retry the operators"
lobby-verify browser snapshot --full-page
# Restore the page's five slots. Try one section's Retry, then the shared one.
curl -fsS -X POST "$CF/cdn-cgi/stand-in/limit?at=5&hold=1000"
lobby-verify browser click --role tab --name "Players"
lobby-verify browser click --role button --name "Retry the players"
lobby-verify browser expect --role heading --name "Players" --state focused --timeout 10000
lobby-verify browser expect --role button --name "Retry the players" --absent --timeout 1000
lobby-verify browser click --role tab --name "Operators"
lobby-verify browser expect --role button --name "Retry the operators"
lobby-verify browser click --role button --name "Retry failed sections"
lobby-verify browser expect --role status --text "Operators and Backups loaded." --state focused --timeout 10000
lobby-verify browser expect --role button --text "Retry" --absent --timeout 1000
lobby-verify browser click --role tab --name "Mods"
lobby-verify browser expect --role switch --name "Stand-in Builder in Survival"
lobby-verify file access-stand-in.log --match '"method":"POST"' --match '"path":"/api/' --none
curl -fsS -X POST "$CF/cdn-cgi/stand-in/limit-off"
```

### A slow backend (`mc-slow`)

After a quiet spell the first request to the backend has to start it, which takes seconds. The Minecraft stand-in can be as slow. `/api/me` is answered by the site alone, so the page knows the grant long before the mods arrive. Use a fresh run, launched with `lobby-verify launch --sign-in`.

- **The wait.** `ms=5000` leaves time to look at the page before the mods answer, and `ms=6500` a little more. The site gives up on these reads after 7 seconds, so a longer wait shows failed sections.
- **Still loading.** The stand-in writes a log line when it answers, including the arrival time. One line for `/mods` means only the read from signing in has finished.
- **Before `/api/me` answers** (`mc-access-page`). Hold the identity answer on the Admin bookmark. Expect only **Checking your access…**. The controls appear after the grant. `lobby-verify guards` also checks that a failed check offers Retry without sending any management request.
- **Another tab.** `lobby-verify http POST /signout --as-browser` ends the browser's Sign-in session at the site, as a sign-out in another tab does. Returning to the tab checks access immediately. An open Admin tab also checks every 30 seconds.

```sh
MC="$(node -p 'require(process.argv[1]).minecraft.url' "$(lobby-verify where)/run.json")"
lobby-verify cli -- site member add miner@example.test minecraft minecraft-admin
lobby-verify browser fresh
lobby-verify browser open /minecraft/admin
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "miner@example.test"
# Hold identity on the return to the bookmark. No World or management read may start yet.
CF="$(node -p 'require(process.argv[1]).access.url' "$(lobby-verify where)/run.json")"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/me-slow?ms=3000"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role status --text "Checking your access…" --timeout 1000
lobby-verify file access-stand-in.log --match '"path":"/api/minecraft/' --none
curl -fsS -X POST "$CF/cdn-cgi/stand-in/me-slow-off"
lobby-verify browser expect --role tab --name "Players"
lobby-verify browser click --role tab --name "Players"
lobby-verify browser expect --role button --name "Remove VerifyPlayer"
lobby-verify browser click --role tab --name "Operators"
lobby-verify browser select --role combobox --name "Player to make an operator in Survival" --option "VerifyPlayer (Java)"
lobby-verify browser click --role button --name "Make operator" --nth 1
lobby-verify browser expect --role status --text "VerifyPlayer is an operator in Survival."
# Each answer from the backend takes five seconds. The tabs are there before the first.
curl -fsS -X POST "$MC/cdn-cgi/stand-in/slow?ms=5000"
lobby-verify browser open /minecraft/admin
lobby-verify browser expect --role tab --name "Backups" --in "navigation=Sections" --timeout 1000
lobby-verify browser expect --role tab --name "Players" --timeout 1000
lobby-verify browser expect --text "Loading the mods…" --in "tabpanel=Mods" --timeout 1000
lobby-verify file minecraft-stand-in.log --match '"path":"/mods"' --count 1
# Then the grid comes, and every section has what it asked for.
lobby-verify browser expect --role switch --name "Stand-in Builder in Survival" --timeout 10000
lobby-verify browser click --role tab --name "Operators"
lobby-verify browser expect --role heading --name "Creative operators" --timeout 10000
lobby-verify file minecraft-stand-in.log --match '"path":"/server/restore' --count 4 --timeout 10000
lobby-verify browser expect --text "Loading" --absent --timeout 1000
lobby-verify browser expect --role button --text "Retry" --absent --timeout 1000
lobby-verify browser snapshot --full-page
# Only the mods are slow. The players and the operators have answered, and no World is shown, named by its id or said to be missing.
curl -fsS -X POST "$MC/cdn-cgi/stand-in/slow?ms=6500&path=/mods"
lobby-verify browser open /vip
lobby-verify browser open /minecraft/admin#players
lobby-verify browser click --role button --name "Remove VerifyPlayer"
lobby-verify browser expect --text "This also removes any operator roles VerifyPlayer has." --in "tabpanel=Players" --timeout 1000
lobby-verify browser click --role tab --name "Operators"
lobby-verify browser expect --text "Loading the worlds…" --in "tabpanel=Operators" --timeout 1000
lobby-verify browser expect --text "Loading the operators…" --absent --timeout 1000
lobby-verify browser expect --text "survival" --absent --timeout 1000
lobby-verify browser expect --text "lists no worlds" --absent --timeout 1000
lobby-verify file minecraft-stand-in.log --match '"path":"/mods"' --count 2
lobby-verify browser expect --role heading --name "Survival operators" --timeout 10000
lobby-verify browser click --role tab --name "Players"
lobby-verify browser expect --text "VerifyPlayer will also lose operator status in Survival." --in "tabpanel=Players"
# A link to a switch goes to it when the mods bring it, and not once the Member has done something else.
curl -fsS -X POST "$MC/cdn-cgi/stand-in/slow?ms=5000&path=/mods"
lobby-verify browser open /vip
lobby-verify browser open "/minecraft/admin#mod-survival.fawe"
lobby-verify browser expect --role switch --name "Stand-in Builder in Survival" --state focused --timeout 10000
lobby-verify browser open /vip
lobby-verify browser open "/minecraft/admin#mod-survival.fawe"
lobby-verify browser press --key PageDown
lobby-verify file minecraft-stand-in.log --match '"path":"/mods"' --count 4
lobby-verify browser expect --role switch --name "Stand-in Builder in Survival" --timeout 10000
lobby-verify browser expect --role switch --state focused --absent --timeout 1000
# A sign-out in another tab while every read is on its way. Coming back asks /api/me again, and its answer takes the page and focus at once.
curl -fsS -X POST "$MC/cdn-cgi/stand-in/slow?ms=6500"
lobby-verify browser open /minecraft/admin
lobby-verify browser click --role tab --name "Players"
lobby-verify http POST /signout --as-browser --expect-status 303
lobby-verify browser return
lobby-verify browser expect --role paragraph --text "Sign in to use Minecraft Admin." --state focused --timeout 1000
lobby-verify browser expect --role heading --name "Players" --absent --timeout 1000
lobby-verify file minecraft-stand-in.log --match '"path":"/mods"' --count 5
# The reads from before the sign-out answer, and nothing in them is shown. Had the sections come back for a moment, their own reads would have been refused.
lobby-verify file minecraft-stand-in.log --match '"path":"/mods"' --count 6 --timeout 10000
lobby-verify browser expect --role paragraph --text "Sign in to use Minecraft Admin." --state focused --timeout 1000
lobby-verify browser expect --role heading --name "Mods" --absent --timeout 1000
lobby-verify file access-stand-in.log --match '"path":"/api/minecraft/admin/' --match '"status":401' --none
curl -fsS -X POST "$MC/cdn-cgi/stand-in/slow-off"
```

### Family goals (`mc-goal-*`)

The stand-in also answers `GET /server/totals` from invented stops of AlexTest, Bedrock Two, BuilderTest and LoneMiner (Bedrock Two and BuilderTest tie). Each World has one confirmed stop an hour old. `POST "$MC/cdn-cgi/stand-in/totals-stop?world=survival"` adds a later stop for that World. Four counters increase and Ender Dragons stay at zero. `totals-down` and `totals-up` make the route answer `502` `totals_unconfirmed` and recover; `totals-missing?world=` and `totals-found?world=` make a World answer `404` `no_totals`. The clock tests in `internal/minecraft/goals_test.go` and `web/src/minecraft/goals.test.ts` cover the end of the last Boise day.

Members: owner@example.test with `minecraft` and `minecraft-admin`, player@example.test with `minecraft`, builder@example.test with `minecraft-admin` alone, from `lobby-verify fixture admin-only builder@example.test`. Scope a control to one World with `--in "form=Survival goal"` and a card with `--in "article=Mine 100 diamond ore blocks"`.

- **Open one editor** (`mc-goal-set`). Open `/minecraft/admin#goals` with neither goal set. Check `lobby-verify browser expect --role paragraph --text "Progress updates on the Worlds tab when that world stops."`, `lobby-verify browser expect --role heading --name "Survival goal"` and `lobby-verify browser expect --role form --in "tabpanel=Goals" --absent`. Run `lobby-verify browser click --role button --name "Set goal in Survival"`. Choose `Ender Dragons defeated` under `Activity`. The target changes to 1. Type 100, then choose `Diamond ore mined`. The target stays 100.
- **Resume a draft.** Run `lobby-verify browser click --role button --name "Set goal in Creative"` and `lobby-verify browser expect --role form --in "tabpanel=Goals" --count 1`. The Survival draft names `Mine 100 diamond ore blocks` and asks you to choose what Members see. Click `Resume Survival goal editor` and check `lobby-verify browser expect --role textbox --name "Target" --value "100" --in "form=Survival goal"`. No change has been sent.
- **Start a goal.** With a mouse, submit before choosing an audience. Check the focus ring on the invalid radio. Enter an invalid Target. On a wide screen the message should use the form width. Under **What Members see**, check for `Only signed-in Members with Minecraft access see the goal on the Worlds tab. Choose one.` Neither option should be selected. Press `Start new goal` before choosing an audience. Check `lobby-verify browser expect --role radio --name "Family total only" --state focused`. Run `lobby-verify browser click --role radio --name "Family total, usernames and scores"`, then `lobby-verify browser click --role button --name "Start new goal"`. Check for `200 POST /api/minecraft/admin/goal` and `lobby-verify browser expect --role status --text "A new goal started in Survival."`. Click `Edit goal in Survival`, type 0 for the target and press `Save goal`. The field takes focus and says `Enter a whole number from 1 to 1,000,000.` No request goes out. Choose `Discard changes`.
- **Edited fields.** In a fresh run, open Survival’s goal. Use the lower **Close** with `lobby-verify browser click --role button --name "Close Survival goal editor" --in "form=Survival goal"`. Focus returns to the opener without a write or discard notice. Reopen, enter 0 and Tab to **Last day**. Check for the marked range error without a focus change. The quieter draft reminder names **Start new goal**. Close the editor. Check for **Resume** and the marked Target error. Resume and continue editing. Enter a past date and leave the date. Both errors appear. Correct the date and check that the target error remains and the date appears in words. Submit and check focus returns to Target. Repeat with a mouse, selecting **Family total only** directly after typing 0. The first click selects the option.
- **Closed errors and old notices.** Enter 0 as a target and submit. Open a different World. The closed draft names the activity and says `Resume to fix Target.` Its error names Target too. Return to the draft and discard it. Reopen the editor and check that `Discarded changes` has gone. After a failed refresh, discarding a draft must leave the stale-data warning in place.
- **Leaving with a draft.** Edit both Worlds and close the editors without saving. Changing sections must not prompt. Discard one draft. Follow **The VIP Lobby** or reload and cancel the browser warning. The remaining draft survives. Choose **Sign out**. The question takes focus on the page. Tab reaches **Stay signed in** first. Escape returns focus to **Sign out**. Repeat with **Stay signed in**. Neither cancellation should send a sign-out request. Discard the last draft and check that reload needs no warning.
- **Confirm sign-out.** In a fresh run, close a draft, choose **Sign out**, then **Yes, sign out**. Check for one `POST /signout` and no browser prompt. With no draft, **Sign out** should still submit immediately. To test an interruption in Chromium, pause both sign-out requests in the run’s browser. After three seconds, check that the message says the sign-out may already have happened and suggests checking The Lobby in a new tab. Stop loading. The header should offer **Sign out** again with focus. Cancel a reload and check that the draft still holds its value.
- **Read before and after a stop** (`mc-goal-read`). `/minecraft` shows `The first contributions will appear after the World stops.`. After `totals-stop`, reopen the page. It shows `98 of 100`, `2 to go` and the list `Contributors` with `Rank 1, AlexTest, Java, 40`, two `Rank 2` rows and `Rank 4, LoneMiner, Java, 3`. The requests line holds one `GET /api/minecraft/goal?world=survival`, not two.
- **Edit keeps progress, a new activity asks.** Choose `Edit goal in Survival` and change the target to 60. Saving keeps `98 of 60` on the Worlds tab. Open the editor again and choose `Ender Dragons defeated`. Press `Start new goal`. The focused question names both `Mine 60 diamond ore blocks` and `Defeat 1 Ender Dragon`. Press Escape immediately and check `lobby-verify browser expect --role button --name "Start new goal" --state focused`. Neither Escape nor `Keep current goal` sends a request. Use `Discard changes` to return to the saved goal. Answering `Yes, replace goal` instead starts at zero.
- **Narrow screens.** With two goals and at least one later stop, verify both `Contributors` lists at 320 and 390 px, including with double text. Check the activity and full date in Admin. At a width of 24 rem or less, use the `Ender Dragons defeated` radio in `form=Survival goal`. Check that starting over asks first, then keep the current goal.
- **Family total only.** Open the editor, select `Family total only` and save. The admin summary repeats `Family total only`. The World's goal card says `The family total is visible. The leaderboard is off.`, has no `Contributors` list, `GET /api/minecraft/goal` has no `players`, and `minecraft-stand-in.log` shows `leaderboard=0` for it.
- **Clear.** In the editor, `Clear goal in Survival` asks first. Verify that it names the goal, its visible leaderboard and any draft that Members or the editor would lose. It must not promise to keep progress. At 320 px with doubled text, the opening words must clear the picker. Escape returns to that button. `Keep goal` sends nothing. `Yes, clear goal` sends `POST /api/minecraft/admin/goal/clear`, and the World's goal card goes.
- **Another change got there first.** Read `revision` from `GET /api/minecraft/admin/goal?world=creative --as-browser`, send a valid `POST` with it by `lobby-verify http`, then press Save in the open page. Send JSON writes with `--header "Content-Type: application/json"`. Check for `409 POST`. The notice shows the saved activity, target, last day, audience and counting start. The editor keeps the draft and withholds Save until you choose **Keep editing my draft**. That choice sends no update. Verify that it keeps your target and adopts a concurrent change to an untouched sharing choice. Choosing `Discard changes` leaves the latest saved goal in place. The same revision sent twice by `http` answers `409` `conflict`.
- **Keep a draft without saving.** With the leaderboard on, change only the target. From another tab, switch to `Family total only` and save. Return to the first tab. If it hasn’t refreshed, press Save to see the conflict. The notice shows the entire saved goal. Under **Stays in your draft**, check the typed target and activity. Under **Updates from the saved goal**, check that **What Members see** changes to `Family total only`. Even if you retype your old target, the warning stays. Type the new target again. `Keep editing my draft` must send no POST, keep the typed target, select `Family total only` and focus Save. Check that the resulting **What Members see** line sits beside **Save goal** and describes it. Close and resume the draft. The line stays until you edit another value. Save and reopen to check that the leaderboard stayed off. Repeat for a change to usernames and scores, including above **Start new goal** when the activity changed. The replacement question should emphasize “Progress starts over.”
- **Cleared in a second tab.** Edit a target and clear the saved goal in another tab. The notice should say the goal was cleared. Check the activity, target and last day under **Stays in your draft**. Choose **Keep editing my draft**. Check that neither audience option is selected, starting requires a fresh choice and the action has sent no save. The line by **Start new goal** should say “Not chosen yet.”
- **Submit with the keyboard.** Choose an audience and press Enter with the radio still focused. After a successful save, check that the World’s Edit button has focus. With a delayed, conflicting Clear, close the editor before the response. The warning must remain beside the World.
- **Return to a draft.** Edit the target and tab to **Save goal**. Save a different value in a second tab, then return. When the action disappears, focus lands on the conflict notice. Repeat with **Clear goal** focused. Then edit the target, type its original value back and focus **Close** beside **Save goal**. A competing save replaces **Close** with **Discard changes** and moves focus to the notice. Repeat with focus on **Discard changes** and in Target. Those controls keep focus and the typed value stays. Block the settings read on a subsequent refresh. The comparison disappears until **Retry** succeeds. If the other tab cleared the goal, keeping the draft requires a fresh sharing choice.
- **Stale settings.** Block the browser’s settings GET for one World, then switch away and back. The saved goal stays visible, a warning says it may be out of date and Retry names the World. Retry once while blocked and check the failure message. Unblock the request and retry. The warning goes away, the draft survives and no POST was sent.
- **Failed reads** (`mc-goal-down`). After `totals-down`, the card names the goal but says `We can’t confirm the family’s progress right now.` with `Try again` and no rows, and `GET /api/minecraft/goal` answers `200` with `"status":"unavailable"`. While totals are still down, press **Try again for Survival’s goal** and run `lobby-verify browser return`. Check that the retry has focus when the goal returns. After `totals-up`, run `lobby-verify browser click --role button --name "Try again for Survival’s goal"`. The rows return and the goal heading has focus. If the Member moved on before the reply, focus stays where they put it. Also try a background recovery. With Survival stopping and its totals down, press **Try again** and scroll back to the board without moving focus. Restore totals before the next status poll answers with Survival stopped. When the ranks return, the goal heading has focus and the board stays in view. With `totals-down`, `Start new goal` on a World with no goal answers `503` and `no goal was saved`; with `totals-missing?world=survival` it answers `409` and says the World has no recorded totals yet.
- **Grants.** player@: `GET /api/minecraft/goal` is `200` with `players`, and `GET`/`POST /api/minecraft/admin/goal` and `/clear` are `403` `no_access`. builder@: the goal read is `403`, the settings read is `200` with `revision` and no `progress`, `total`, `players` or `score`, and the page shows no `Family goals`. Signed out, both are `401` `signed_out`. Taking `minecraft` from owner@ with `lobby-verify fixture admin-only owner@example.test` makes the next goal read `403`; giving it back makes it `200`.
- **Privacy and logs.** `/privacy` says `A Minecraft family goal can list the usernames of the players who contributed and their scores.` `site.log`, `table-stand-in.log` and `minecraft-stand-in.log` hold no `AlexTest` and no `Bedrock Two`.

## Gotchas

- This browser can show the selected message. It cannot verify a phone’s share sheet or a successful clipboard write.
- The stand-in is not the Launcher. The recipe shows what the pages and the site ask for and what they do with the answers. The real Launcher is the minecraft repo's, and its own verification skill drives it. `--minecraft-backend` names one you already run on this computer. Doctor then checks only that it answers, and warns that whatever that program can reach, the run can change.
- The stand-in moves a start or a stop on with each status check that names a Member. An `http GET /api/minecraft/server --as-browser` in between is one of them.
- The `/mods` and Minecraft Admin requests name no Member to the backend, on purpose.
- Bedrock players, removing an operator, the wait note after 3 seconds, a refused name sent again unchanged, an unconfirmed change, a Retry that a newer read overtakes, a restore's lock after its world is drawn again or after the grant is lost and given back, focus leaving a world's operator line that a later read empties, a world whose id is `constructor`, and an operator line made untrue in another tab or by a late answer are not driven. Several need the page shown again at the right moment. `lobby-verify browser return` shows it again, and `mc-views`, `mc-busy` and `mc-slow` use it. Their words and choices are the unit tests' (`web/src/minecraft/*.test.ts`), and the pure functions that decide them are tested there.
- `POST /cdn-cgi/stand-in/mods-down` and `mods-up` on the Minecraft stand-in's own address turn its `GET /mods` and `POST /mods` into the Launcher's `502` with `mods_unconfirmed`, and back. `operators-down` and `operators-up` do the same for `GET /server/operators`, with `operators_unconfirmed`; a change to the operators still goes through. The site answers the page `503` with `tool_unavailable` for either. A run starts with both up. Like every stand-in route, they answer only a request to `127.0.0.1` with no `Origin`.
- `POST /cdn-cgi/stand-in/slow?ms=N` on the Minecraft stand-in's address holds the answer of every backend route for N milliseconds, until `slow-off`. With `&path=/mods` it holds only the routes whose path begins with that, so quote the address. The newest `slow` replaces the one before. It answers `400` to a wait that isn't a whole number from 1 to 2147483647, and to a path no route begins with. What the site answers by itself is as quick as ever: the page, its files, `/api/me` and the goals' settings. A change is made when the request arrives, not when its answer does. The site gives up and answers `503` after 7 seconds, or after 23 for a change to the allowlist or the operators.
- The site never passes a backend's error page on, so a page that isn't the site's comes from the Access stand-in, which is Cloudflare in a run. `POST /cdn-cgi/stand-in/mods-page?status=N` on its address makes it answer `/api/minecraft/mods` with an HTML page of that status in place of the site, until `mods-forwarded`. It takes the request only with no `Origin`, and nothing else is answered that way.
- `POST /cdn-cgi/stand-in/me-slow?ms=N` on the Access stand-in holds only the site's answer to `GET /api/me` for at least N milliseconds. Use a whole number from 1 to 2147483647. Like `limit`, it rejects a page's Origin. A held request still takes a slot under a limit. `me-slow-off` restores normal speed for new requests. The Minecraft log records `arrived` before its own delay and `time` when it answers.
- `POST /cdn-cgi/stand-in/limit?at=N&hold=MS` on the Access stand-in's address makes it forward N requests at a time and answer none of them before MS milliseconds have passed, until `limit-off`. It refuses any other request at once with `503` and `{"message":"Service Unavailable"}`, which stands for API Gateway in front of a Lambda at its limit. AWS documents that status. The body is not confirmed on the deployed site. Every request it forwards takes a slot, the page itself and the screens' files too, so open the page once before setting a limit: the browser then has the files. It takes the request only with no `Origin`. Its log says `refused past the limit` for each refusal, and `taken` for how many slots were in use. With `&warm=MS` a slot takes `hold` only for its first answer, as a Lambda that has to start does, and `warm` for each one after. With `&jitter=MS` each request arrives up to that much late, and any four in a row spread over more than half of it.
- `POST /cdn-cgi/stand-in/file-refused?path=/assets/NAME` on the Access stand-in's address makes it answer that file with the same `503`, for good, or as many times as `&times=N` says. The other ways to spoil a file answer `200` and are sent the same way: `file-page` with a page of the stand-in's own, `file-text` with a comment as `text/plain`, `file-empty` with that comment as a file of the right type, and `file-part` with a file that never ends. `file-silent` never answers. Ways sent for the same file take effect one after another, so `file-refused` with `&times=2` and then `file-text` refuses it twice first. `file-forwarded` ends them all for every file. The page's HTML names its files: `curl -s "$CF/minecraft/admin" | grep -o '/assets/[^"]*'`. The run's browser keeps a file it has had, after `browser fresh` too, so do this before the run opens a page. Only `lobby-verify guards` checks what a page does then, in Chrome and in WebKit.
- Of what Minecraft Admin does while its answers are on their way, `mc-slow` doesn't drive: a removal whose operators are slower to read than the rest, as a busy Launcher's can be; the panel for access that couldn't be checked, and `/api/me` putting the sections in its place; a grant taken away in place of a sign-out; and a Member who types or drags while an answer lands. `lobby-verify guards` checks where things are on the screen, which `browser expect` can't: that what is in use stays put as each answer arrives, that only the selected panel appears while Mods loads, and that a Member without `minecraft-admin` is never shown a section. It also drives a return after a sign-out while four reads are on their way and more wait, a restore check that answers after the panel has come, and a sign-in elsewhere before the first read of the mods has answered. The unit tests check which panel each pair of answers leaves.
- The stand-ins are not what they stand in for. Name the ones `lobby-verify doctor` lists when you report.
- **Blocks placed** (`mc-goal-placed`). Creative's goal alone offers `Blocks placed` in `Activity`. The stand-in reports `blocks_placed` for Creative only, and a stop adds 5 for AlexTest, 5 for BuilderTest and 2 for LoneMiner, so every stop gains 12, with ranks 1, 1, 3. The first stop reads 0, so a goal started at once begins at a present zero.
  - **Old backend.** `POST "$MC/cdn-cgi/stand-in/placement-down"` makes the stand-in an older backend: no `blocks_placed` in its totals and `400 bad_request` for the counter. Open `Set goal in Creative`, choose `Items crafted`, select `Family total, usernames and scores` and save the suggested 300. Open `Edit goal in Creative`, choose `Blocks placed`, and change the suggested 1000 to 300. Press `Start new goal`, then `Yes, replace goal`. The requests line shows `409 POST /api/minecraft/admin/goal`, the page's alert starts `Nothing changed. There’s no placement count from the last time Creative stopped.`, the summary still says `Craft 300 items`, and `GET /api/minecraft/admin/goal?world=creative --as-browser` shows the same `revision` and `"counter":"crafted"`. `placement-up` ends it, and the same save then answers `200` and starts the goal at `0 of 300`.
  - **Rankings.** After `POST "$MC/cdn-cgi/stand-in/totals-stop?world=creative"` and a reload, `/minecraft` shows `Place 300 blocks`, `12 of 300`, and `Rank 1, AlexTest, Java, 5`, `Rank 1, BuilderTest, Java, 5` and `Rank 3, LoneMiner, Java, 2`. Two reads of `GET /api/minecraft/goal?world=creative --as-browser` give the same body. Choosing `Family total only` drops the rows and keeps the total, and taking `minecraft` from owner@ makes the read `403`.
  - **Other Worlds.** `form=Survival goal` has no `Blocks placed` in the menu. At 384 px wide or less the activities are radios: `form=Survival goal` has five and no `Blocks placed`, `form=Creative goal` has six. The helper's window is 1280 px, so resize a copy of the page with `Emulation.setDeviceMetricsOverride` on the run's own browser. `lobby-verify http` sends `POST /api/minecraft/admin/goal` with `world` `survival` and `counter` `blocks_placed` and gets `400` `bad_request` with `Blocks placed can only be counted in Creative.`, and `minecraft-stand-in.log` shows no totals request for it.
  - **Setting and count.** The single-mod stand-in does not list Ledger. Check that its next setting is unknown. Separately, on the isolated verify-minecraft catalog, confirm the editor reports the Creative setting for the next start. With Ledger off and a search hiding it, **Go to Ledger in Mods** reveals and focuses the Creative switch. Check that the draft survives and following the link sends no mod update. The next setting cannot establish a previous count.
  - **Words.** Choose `Blocks placed` to replace an active goal. Check that only hand placements count, that a missing Ledger count leaves the saved goal in place and that the instructions call for a Creative start with Ledger on followed by a stop. The next-start setting appears separately. For an active Blocks placed goal, changing only the target needs no new count.
