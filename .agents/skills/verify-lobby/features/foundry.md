# Foundry and Foundry Admin

A Member with the Foundry grant sees whether Foundry is up and opens it. A Member with the Foundry Admin grant starts it, and stops it once they say nobody is playing. A group's players read their recap there, whatever Foundry is doing, and the group's one writer writes it.

## Sub-features

- `fd-status` shows the server's state and the way in.
- `fd-tell` lets a player share that the table is up while Foundry responds, except when it confirms no game is open. The join address is optional.
- `fd-no-world` hides the link and sharing during setup. The Cabinet tile and both pages say no game is open. Admin keeps Stop and its confirmation.
- `fd-start` starts a stopped server from Foundry Admin, and both pages show it responding.
- `fd-stop` shows the count when Foundry reports one, asks whether anyone is playing even at zero, and stops only after confirmation.
- `fd-times` shows on Foundry Admin when the host came on and when it will stop by itself, each only when Foundry reports it.
- `fd-player` keeps counts and the host's times off the player page, says that Foundry stops by itself, and offers neither Start nor Stop.
- `fd-recap` shows a group's published card after Join in Foundry, to the group's players only. Everyone else's page has nothing of it.
- `fd-recap-write` saves the writer's draft as they type, shows it as the group will see it, publishes it and withdraws it.
- `fd-recap-fail` keeps the status and the way in as they are when the recap can't be read, and the writer's words when they can't be saved.

## How to get to it (user POV)

- Choose `Open Foundry` or `Open Foundry Admin` in The VIP Lobby.
- Open `/foundry` or `/foundry/admin`, signed in.

## Driving it with lobby-verify

Preconditions:

- The run was launched with `lobby-verify launch --sign-in` and no `--foundry-backend`, and `lobby-verify doctor` exits 0. Its `sign-in` line reads `on, as launched`.
- Its `foundry backend` line names the skill's stand-in, whose one server is stopped. Never run this recipe against a NAMED BACKEND: it starts and stops the server, and the checks of the stand-in's log fail there, because there is no such log.
- `gm@example.test` is not a Member yet, and no Foundry step has run in this run.

- **Control.** gm@example.test is a Member, and the browser is nobody's. Run `lobby-verify cli -- site member add gm@example.test foundry foundry-admin`, `lobby-verify browser fresh` and `lobby-verify browser open /foundry/admin`, then `lobby-verify browser expect --role alert --text "Sign in to use Foundry Admin."`.
- **Sign in.** Press Sign in, say who is signing in, and come back to the page. Run `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "gm@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role status --text "Foundry is stopped." --url /foundry/admin`.
- **Start control.** Nothing has been asked: `lobby-verify file foundry-stand-in.log --match '"path":"/server/start"' --none` and `lobby-verify browser expect --role button --name "Stop Foundry" --absent --timeout 1000`. The player page offers no Start: `lobby-verify browser open /foundry`, `lobby-verify browser expect --role button --text "Start" --absent --timeout 1000` and `lobby-verify browser expect --role link --name "Open Foundry" --href "https://foundry.example.test/join"`.
- **Stopped** (`fd-tell`). Check the player page with `lobby-verify browser expect --role paragraph --text "Foundry is stopped"` and `lobby-verify browser expect --role button --name "Copy message" --absent --timeout 600`.
- **Start.** Run `lobby-verify browser open /foundry/admin` and `lobby-verify browser click --role button --name "Start Foundry"`. The requests line shows `202 POST /api/foundry/server/start`. Run `lobby-verify browser expect --role status --text "Foundry is starting."`, `lobby-verify browser click --role button --name "Check again"`, `lobby-verify browser click --role button --name "Check again"` and `lobby-verify browser expect --role paragraph --text "Foundry is responding"`. Check that Foundry Admin has no message button with `lobby-verify browser expect --role button --name "Copy message" --absent --timeout 600`. The backend was asked in the Member's name: `lobby-verify file foundry-stand-in.log --match '"path":"/server/start"' --match '"member":"gm@example.test"'`. The player page agrees, and offers no Stop: `lobby-verify browser open /foundry`, `lobby-verify browser expect --role paragraph --text "Foundry is responding"`, `lobby-verify browser expect --role button --name "Stop Foundry" --absent --timeout 1000` and `lobby-verify browser expect --role button --text "Stop" --absent --timeout 1000`.
- **Tell someone** (`fd-tell`). On the responding player page, the browser offers **Copy message** and refuses the clipboard. Check the selected message. It links to the player page and adds the join link only after you tick **Include the address** and copy again.

```sh
SITE="$(node -p 'require(process.argv[1]).access.url' "$(lobby-verify where)/run.json")"
lobby-verify browser expect --role button --name "Copy message"
lobby-verify browser expect --role checkbox --name "Include the address" --state unchecked
lobby-verify browser expect --role paragraph --text "The table is up." --absent --timeout 600
lobby-verify browser click --role button --name "Copy message"
lobby-verify browser expect --role status --text "The message is selected below"
lobby-verify browser expect --role paragraph --text "The table is up. Join from The Lobby: $SITE/foundry"
lobby-verify browser expect --role paragraph --text "Address: " --absent --timeout 600
lobby-verify browser click --role checkbox --name "Include the address"
lobby-verify browser expect --role paragraph --text "The table is up." --absent --timeout 600
lobby-verify browser click --role button --name "Copy message"
lobby-verify browser expect --role paragraph --text "The table is up. Join from The Lobby: $SITE/foundry Address: https://foundry.example.test/join"
```

- **No game open** (`fd-no-world`). Leave the message with the address selected. Report setup on the stand-in and recheck without reloading the player page. The message, address, link and sharing controls must all disappear. Check the Cabinet line and cancel a stop on Foundry Admin. Clear the sample and check again on the player page to restore the link.

```sh
FD="$(node -p 'require(process.argv[1]).foundry.url' "$(lobby-verify where)/run.json")"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/no-world/true"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role status --text "Foundry is on. No game is open."
lobby-verify browser expect --title "No game open · Foundry · The Lobby"
lobby-verify browser expect --role link --name "Open Foundry" --absent
lobby-verify browser expect --text "foundry.example.test" --absent
lobby-verify browser expect --text "The table is up." --absent
lobby-verify browser expect --role button --name "Copy message" --absent
lobby-verify browser expect --role checkbox --name "Include the address" --absent
lobby-verify browser open /
lobby-verify browser expect --role status --text "Foundry: No game open."
lobby-verify browser click --role link --name "Open Foundry Admin"
lobby-verify browser expect --role paragraph --text "Foundry is on. No game is open"
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser expect --text "Is anyone playing or preparing a game in Foundry?"
lobby-verify browser click --role button --name "Keep it running"
lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --none
lobby-verify browser open /foundry
lobby-verify browser expect --role paragraph --text "Foundry is on. No game is open"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/no-world/false"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role status --text "Foundry is responding."
lobby-verify browser expect --role link --name "Open Foundry" --href "https://foundry.example.test/join"
lobby-verify browser expect --role button --name "Copy message"
lobby-verify browser expect --role checkbox --name "Include the address" --state unchecked
```

- **Stop asks first.** Set the count to two on the stand-in. Only the stop question should show it. Check that Foundry Admin calls `GET /admin/server` and that the same Member sees no count on the player page, which calls `GET /server`.

```sh
FD="$(node -p 'require(process.argv[1]).foundry.url' "$(lobby-verify where)/run.json")"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/2"
lobby-verify browser open /foundry/admin
lobby-verify browser expect --role button --name "Stop Foundry"
lobby-verify browser expect --text "Foundry reports" --absent
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser expect --text "Foundry reports 2 connected. Is anyone playing or preparing a game in Foundry? Stopping disconnects them."
lobby-verify browser click --role button --name "Keep it running"
lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --none
lobby-verify file foundry-stand-in.log --match '"method":"GET"' --match '"path":"/admin/server"' --match '"member":"gm@example.test"' --last '"state":"ready"'
lobby-verify browser open /foundry
lobby-verify browser expect --role paragraph --text "Foundry is responding"
lobby-verify browser expect --text "connected" --absent
lobby-verify file foundry-stand-in.log --match '"method":"GET"' --match '"path":"/server"' --match '"member":"gm@example.test"' --last '"state":"ready"'
```

- **Zero still needs confirmation.** Use both links in The VIP Lobby. Check that the player page stays count-free. On Foundry Admin, choose **Keep it running** and check that nothing stopped.

```sh
lobby-verify browser open /
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/0"
lobby-verify browser click --role link --name "Open Foundry"
lobby-verify browser expect --role paragraph --text "Foundry is responding"
lobby-verify browser expect --text "connected" --absent
lobby-verify browser open /
lobby-verify browser click --role link --name "Open Foundry Admin"
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser expect --text "Foundry reports nobody connected. Is anyone playing or preparing a game in Foundry? Stopping disconnects them."
lobby-verify browser expect --role button --name "Nobody is, stop"
lobby-verify browser click --role button --name "Keep it running"
lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --none
```

- **No count.** Clear the count and check again on the same page. The previous zero must disappear. The original question and both answers stay.

```sh
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/none"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser expect --text "Is anyone playing or preparing a game in Foundry? Stopping disconnects them."
lobby-verify browser expect --text "Foundry reports" --absent
lobby-verify browser click --role button --name "Keep it running"
lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --none
```

- **The host's times** (`fd-times`, `fd-player`). Clear both times on the stand-in. Foundry Admin shows neither line. Then set a start time and an idle stop 50 minutes away. Both lines appear on Foundry Admin, in this computer's time zone, and neither appears on the player page. Last, set an idle stop that has passed. Its line goes and **On since** stays.

```sh
curl -fsS -X POST "$FD/cdn-cgi/stand-in/started-at/none"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/idle-stop-at/none"
lobby-verify browser open /foundry/admin
lobby-verify browser expect --role button --name "Stop Foundry"
lobby-verify browser expect --text "On since" --absent
lobby-verify browser expect --text "Stops by itself" --absent
at() { node -p 'new Date(Date.now() + process.argv[1] * 60000).toISOString().slice(0, 19) + "Z"' -- "$1"; }
curl -fsS -X POST "$FD/cdn-cgi/stand-in/started-at/$(at -90)"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/idle-stop-at/$(at 50)"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "On since"
lobby-verify browser expect --role paragraph --text "Stops by itself around"
lobby-verify browser open /foundry
lobby-verify browser expect --role paragraph --text "Foundry stops by itself after an hour with nobody in it."
lobby-verify browser expect --text "On since" --absent
lobby-verify browser expect --text "if nobody joins" --absent
lobby-verify http GET /api/foundry/server --as-browser --expect-status 200
curl -fsS -X POST "$FD/cdn-cgi/stand-in/idle-stop-at/$(at -1)"
lobby-verify browser open /foundry/admin
lobby-verify browser expect --role paragraph --text "On since"
lobby-verify browser expect --text "Stops by itself" --absent
```

- **Stop and check the player page** (`fd-stop`, `fd-tell`). Run the block together so you return to the player page before the next automatic check. Check for `202 POST /api/foundry/server/stop` after you confirm. The message button disappears while Foundry shuts down and stays gone once it stops. Finish back on Foundry Admin.

```sh
lobby-verify browser expect --role button --name "Stop Foundry"
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser click --role button --name "Nobody is, stop"
lobby-verify browser open /foundry
lobby-verify browser expect --role paragraph --text "Foundry is shutting down"
lobby-verify browser expect --role button --name "Copy message" --absent --timeout 600
lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --match nobody_playing
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry is stopped"
lobby-verify browser expect --role button --name "Copy message" --absent --timeout 600
lobby-verify browser open /foundry/admin
lobby-verify browser expect --role button --name "Start Foundry"
```
- **A recap's group** (`fd-recap`). Foundry is stopped, and nobody in this run is in a group yet. The Owner names the players and the writer. Every Member here is invented, and so is the story.

```sh
lobby-verify cli -- site member add owner@example.test foundry foundry-admin lobby-admin
lobby-verify cli -- site member add juniper@example.test foundry
lobby-verify cli -- site member add marlow@example.test foundry
lobby-verify cli -- site member add bexley@example.test foundry
become() {
  lobby-verify browser fresh
  lobby-verify browser open /foundry
  lobby-verify browser click --role link --name "Sign in"
  lobby-verify browser fill --role textbox --name "Email" --value "$1"
  lobby-verify browser click --role button --name "Sign in"
  lobby-verify browser expect --role paragraph --text "Foundry is" --url /foundry
}
become owner@example.test
lobby-verify http GET /api/lobby/recap --as-browser --expect-status 200 --expect-body '"revision":0'
lobby-verify http POST /api/lobby/recap --as-browser --header "Content-Type: application/json" --data '{"revision":0,"name":"Lantern Road","members":["juniper@example.test","marlow@example.test"],"writer":"juniper@example.test"}' --expect-status 200
```

- **Nothing before a publish** (`fd-recap`). A player of the group sees the page without a recap, and is refused the draft. The page as it is served holds nothing of a recap, whoever asks.

```sh
become marlow@example.test
lobby-verify browser expect --text "Previously on" --absent
lobby-verify browser expect --text "recap" --absent --timeout 600
lobby-verify http GET /api/foundry/recap --as-browser --expect-status 200 --expect-body '{"recap":null}'
lobby-verify http GET /api/foundry/recap/draft --as-browser --expect-status 403 --expect-body '"code":"no_access"'
lobby-verify http GET /foundry --as-browser --expect-status 200 --save foundry.html
lobby-verify file http/foundry.html --match "Join in Foundry"
lobby-verify file http/foundry.html --match "Previously" --none
lobby-verify file http/foundry.html --match "recap" --none
```

- **Write** (`fd-recap-write`). The writer publishes too early, and is told what is missing. Each part is saved as it is typed, and the preview follows. The date is typed one key at a time, from the field before it.

```sh
become juniper@example.test
lobby-verify browser expect --role heading --name "Write the recap"
lobby-verify browser expect --role paragraph --text "Not published. Your group sees no recap."
lobby-verify browser expect --role definition --text "Not written yet" --count 3
lobby-verify browser click --role button --name "Publish"
lobby-verify browser expect --role paragraph --text "Still to fill in: session, date played, last decision, current objective, open question." --state focused
lobby-verify browser fill --role textbox --name "Session" --value "11"
lobby-verify browser press --key Tab
for KEY in 1 2 1 2 2 0 2 6; do lobby-verify browser press --key $KEY; done
lobby-verify browser fill --role textbox --name "Last decision" --value "You gave the brass key to the lamplighters instead of selling it to Master Vane."
lobby-verify browser fill --role textbox --name "Current objective" --value "Reach the Hollow Bell before the new moon and find out what the key opens."
lobby-verify browser fill --role textbox --name "Open question" --value "Who has been putting out the lanterns on the road north of Brindle?"
lobby-verify browser expect --role definition --text "Who has been putting out the lanterns"
lobby-verify browser expect --role paragraph --text "Draft saved."
lobby-verify browser expect --role paragraph --text "Session 11 · played Sat, Dec 12"
```

- **Publish** (`fd-recap-write`, `fd-recap`). The requests line shows `200 POST /api/foundry/recap/publish`. The players' card comes above the form, and focus is on the line that says where the card stands.

```sh
lobby-verify browser click --role button --name "Publish session 11"
lobby-verify browser expect --role paragraph --text "Your group sees exactly this." --state focused
lobby-verify browser expect --role heading --name "Previously on…"
lobby-verify browser expect --role definition --text "You gave the brass key" --count 2
lobby-verify browser expect --role button --text "Publish" --absent --timeout 600
```

- **Change the draft** (`fd-recap-write`). Players keep the published card until the change is published.

```sh
lobby-verify browser fill --role textbox --name "Current objective" --value "Follow the map to the drowned chapel before the lamplighters get there."
lobby-verify browser expect --role paragraph --text "Your group still sees that card, without the changes in your draft."
lobby-verify browser expect --role definition --text "Follow the map" --count 1
lobby-verify browser expect --role definition --text "Reach the Hollow Bell" --count 1
lobby-verify browser click --role button --name "Publish these changes"
lobby-verify browser expect --role definition --text "Follow the map" --count 2
```

- **Another tab saved first** (`fd-recap-write`). A second request, as the same writer, saves other words behind the page. The page reads the draft again, keeps the writer's words and asks which to keep.

```sh
N="$(lobby-verify http GET /api/foundry/recap/draft --as-browser | sed -n 's/.*"revision":\([0-9]*\).*/\1/p' | tail -1)"
lobby-verify http PUT /api/foundry/recap/draft --as-browser --header "Content-Type: application/json" --data '{"revision":'"$N"',"draft":{"session":11,"played_on":"2026-12-12","last_decision":"You gave the brass key to the lamplighters instead of selling it to Master Vane.","objective":"Ask the ferryman.","open_question":"Who has been putting out the lanterns on the road north of Brindle?"}}' --expect-status 200
lobby-verify browser fill --role textbox --name "Open question" --value "Who drew the map?"
lobby-verify browser expect --role paragraph --text "Your draft was changed in another tab or on another device."
lobby-verify browser expect --role textbox --name "Open question" --value "Who drew the map?"
lobby-verify browser expect --role definition --text "Ask the ferryman."
lobby-verify browser click --role button --name "Save my words over it"
lobby-verify browser expect --role paragraph --text "Draft saved."
lobby-verify browser expect --role definition --text "Who drew the map?"
lobby-verify browser click --role button --name "Publish these changes"
lobby-verify browser expect --role paragraph --text "Your group sees exactly this."
```

- **A save that fails** (`fd-recap-fail`). The Access stand-in answers the draft's route with an error page, as Cloudflare does when the site fails. The words stay in the form, and **Try again** saves them once the site answers.

```sh
CF="$(node -p 'require(process.argv[1]).access.url' "$(lobby-verify where)/run.json")"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/draft-page?status=502"
lobby-verify browser fill --role textbox --name "Open question" --value "Who drew the map, and why was it left in the bell?"
lobby-verify browser expect --role status --text "We couldn't save your draft. Your words are still here."
lobby-verify browser expect --role textbox --name "Open question" --value "Who drew the map, and why was it left in the bell?"
lobby-verify browser expect --role button --name "Publish these changes" --state disabled
curl -fsS -X POST "$CF/cdn-cgi/stand-in/draft-forwarded"
lobby-verify browser click --role button --name "Try again"
lobby-verify browser expect --role paragraph --text "Draft saved." --state focused
lobby-verify browser click --role button --name "Publish these changes"
lobby-verify browser expect --role paragraph --text "Your group sees exactly this."
```

- **Withdraw asks first** (`fd-recap-write`). Escape keeps the card. After **Yes, withdraw** the card is gone and the draft stays. Publish it again for the players.

```sh
lobby-verify browser click --role button --name "Withdraw"
lobby-verify browser expect --role paragraph --text "Withdraw the recap? Your group will see nothing, and only your draft is kept." --state focused
lobby-verify browser press --key Escape
lobby-verify browser expect --role button --name "Withdraw" --state focused
lobby-verify browser click --role button --name "Withdraw"
lobby-verify browser click --role button --name "Yes, withdraw"
lobby-verify browser expect --role paragraph --text "Your group sees no recap. Only your draft is kept, and publishing sends it as the preview shows." --state focused
lobby-verify browser expect --role heading --name "Previously on…" --absent --timeout 600
lobby-verify browser click --role button --name "Publish session 11"
lobby-verify browser expect --role heading --name "Previously on…"
```

- **Who sees the card** (`fd-recap`). A Member with Foundry outside the group sees the page without a recap. A player of the group sees the card and no form, on a stopped, a starting and a responding Foundry. Foundry Admin has no recap.

```sh
become bexley@example.test
lobby-verify browser expect --text "recap" --absent
lobby-verify browser expect --text "Previously on" --absent --timeout 600
become marlow@example.test
lobby-verify browser expect --role paragraph --text "Foundry is stopped"
lobby-verify browser expect --role definition --text "Who drew the map, and why was it left in the bell?" --count 1
lobby-verify browser expect --role heading --name "Write the recap" --absent --timeout 600
become owner@example.test
lobby-verify http POST /api/foundry/server/start --as-browser --expect-status 202
become marlow@example.test
lobby-verify browser expect --role heading --name "Previously on…"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry is responding"
lobby-verify browser expect --role heading --name "Previously on…"
become owner@example.test
lobby-verify browser open /foundry/admin
lobby-verify browser expect --role button --name "Stop Foundry"
lobby-verify browser expect --text "recap" --absent --timeout 600
```

- **A recap that can't be read** (`fd-recap-fail`). The recap's route fails. The status, **Open Foundry** and **Copy message** are as they were, and a Member outside the group gets the same note as a player. A tab shown again reads the recap again. A failure after that keeps the card.

```sh
curl -fsS -X POST "$CF/cdn-cgi/stand-in/recap-page?status=502"
become bexley@example.test
lobby-verify browser expect --role paragraph --text "We couldn't load the recap just now. You can still check Foundry's status."
become marlow@example.test
lobby-verify browser expect --role paragraph --text "We couldn't load the recap just now. You can still check Foundry's status."
lobby-verify browser expect --role paragraph --text "Foundry is responding"
lobby-verify browser expect --role link --name "Open Foundry" --href "https://foundry.example.test/join"
lobby-verify browser expect --role button --name "Copy message"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/recap-forwarded"
lobby-verify browser return
lobby-verify browser expect --role definition --text "Who drew the map"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/recap-page?status=502"
lobby-verify browser return
lobby-verify browser expect --text "We couldn't load the recap" --absent
lobby-verify browser expect --role definition --text "Who drew the map"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/recap-forwarded"
```

- **Out of reach** (`fd-recap`). Do this last. It stops the Foundry stand-in, which the run can't start again, so `lobby-verify doctor` fails after it.

```sh
kill "$(node -p 'require(process.argv[1]).foundry.pid' "$(lobby-verify where)/run.json")"
lobby-verify browser open /foundry
lobby-verify browser expect --role paragraph --text "We can't check Foundry right now"
lobby-verify browser expect --role definition --text "Who drew the map"
```

- **Proof.** For each action, report its control, the files of the action and of the check after it, and the request in `foundry-stand-in.log`.

## Gotchas

- This browser can show the selected message. It cannot verify a phone’s share sheet or a successful clipboard write.
- The stand-in is not the controller, and nothing here reaches the Foundry host. The real controller is the foundry repo's, and its own verification skill drives it. `--foundry-backend` names one you already run on this computer. Doctor then checks only that it answers, and warns that whatever that program can reach, the run can change.
- `browser fill` can't set a date field. The recipe reaches the date with Tab and types its digits with `browser press`, month first.
- On the Access stand-in, `POST /cdn-cgi/stand-in/recap-page?status=502` and `draft-page?status=502` answer the recap's and the draft's routes with an error page, until `recap-forwarded` and `draft-forwarded`. The site never sees those requests. Its own answers for a record it can't read are `internal/recap`'s tests.
- A recap that never answers ends in the same note after 12 seconds, and a Member who stops being the writer loses that part of the page. The recipe drives neither. `web/src/foundry/recapRequests.test.ts` and `recap.test.ts` do.
- `Open Foundry` leads to an invented address, and the browser cannot follow it. Check its address.
- Only the stand-in accepts `POST /cdn-cgi/stand-in/no-world/true` and `/cdn-cgi/stand-in/no-world/false`. They set and clear the sample. The flag appears on ready status reads unless the count is positive.
- On the Foundry stand-in only, `POST /cdn-cgi/stand-in/users/2` sets a count, `/cdn-cgi/stand-in/users/0` reports zero and `/cdn-cgi/stand-in/users/none` returns to the default of no count. Each answers `204`. The next status check picks up the change.
- On the Foundry stand-in only, `POST /cdn-cgi/stand-in/started-at/2026-12-24T02:02:00Z` sets when the host came on, and `/cdn-cgi/stand-in/idle-stop-at/2026-12-24T06:40:00Z` sets the idle stop. `none` clears either. Each answers `204`, and `400` to anything but a UTC time in whole seconds. Only the admin route gives the idle stop, and only while the server responds with nobody connected. The next start sets its own start time and clears the idle stop.
- The stand-in moves a start or a stop on with each status check that names a Member. The page makes one every 10 seconds while one is under way, so `Check again` can find it already done.
- The stand-in never answers `unresponsive`, `unknown` or a failed stop, so the recipe does not drive Foundry Admin's words for them. Its 409 answers can be made by changing its server behind the page between the page's own checks, as another Member would: with Foundry Admin showing Responding, send `lobby-verify http POST /api/foundry/server/stop --as-browser --header 'Content-Type: application/json' --data '{"nobody_playing":true}'`, then `lobby-verify http GET /api/foundry/admin/server --as-browser` and `lobby-verify http POST /api/foundry/server/start --as-browser`, and press Stop Foundry and Nobody is, stop in the page. The refusal checks the status at once, which finds Foundry starting, so the refusal goes with Stop Foundry and the status line says both: `lobby-verify browser expect --role status --text "so it wasn’t stopped. Foundry is starting."`.
- The stand-ins are not what they stand in for. Name the ones `lobby-verify doctor` lists when you report.
