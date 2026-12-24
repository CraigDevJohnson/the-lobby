# Foundry and Foundry Admin

A Member with the Foundry grant sees whether Foundry is up and opens it. A Member with the Foundry Admin grant starts it, and stops it once they say nobody is playing.

## Sub-features

- `fd-status` shows the server's state and the way in.
- `fd-tell` lets a player share that the table is up only while Foundry responds. The join address is optional.
- `fd-start` starts a stopped server from Foundry Admin, and both pages show it responding.
- `fd-stop` shows the count when Foundry reports one, asks whether anyone is playing even at zero, and stops only after confirmation.
- `fd-times` shows on Foundry Admin when the host came on and when it will stop by itself, each only when Foundry reports it.
- `fd-player` keeps counts and the host's times off the player page, says that Foundry stops by itself, and offers neither Start nor Stop.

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
- **Proof.** For each action, report its control, the files of the action and of the check after it, and the request in `foundry-stand-in.log`.

## Gotchas

- This browser can show the selected message. It cannot verify a phone’s share sheet or a successful clipboard write.
- The stand-in is not the controller, and nothing here reaches the Foundry host. The real controller is the foundry repo's, and its own verification skill drives it. `--foundry-backend` names one you already run on this computer. Doctor then checks only that it answers, and warns that whatever that program can reach, the run can change.
- `Open Foundry` leads to an invented address, and the browser cannot follow it. Check its address.
- On the Foundry stand-in only, `POST /cdn-cgi/stand-in/users/2` sets a count, `/cdn-cgi/stand-in/users/0` reports zero and `/cdn-cgi/stand-in/users/none` returns to the default of no count. Each answers `204`. The next status check picks up the change.
- On the Foundry stand-in only, `POST /cdn-cgi/stand-in/started-at/2026-12-24T02:02:00Z` sets when the host came on, and `/cdn-cgi/stand-in/idle-stop-at/2026-12-24T06:40:00Z` sets the idle stop. `none` clears either. Each answers `204`, and `400` to anything but a UTC time in whole seconds. Only the admin route gives the idle stop, and only while the server responds with nobody connected. The next start sets its own start time and clears the idle stop.
- The stand-in moves a start or a stop on with each status check that names a Member. The page makes one every 10 seconds while one is under way, so `Check again` can find it already done.
- The stand-in never answers `unresponsive`, `unknown` or a failed stop, so the recipe does not drive Foundry Admin's words for them. Its 409 answers can be made by changing its server behind the page between the page's own checks, as another Member would: with Foundry Admin showing Responding, send `lobby-verify http POST /api/foundry/server/stop --as-browser --header 'Content-Type: application/json' --data '{"nobody_playing":true}'`, then `lobby-verify http GET /api/foundry/admin/server --as-browser` and `lobby-verify http POST /api/foundry/server/start --as-browser`, and press Stop Foundry and Nobody is, stop in the page. The refusal checks the status at once, which finds Foundry starting, so the refusal goes with Stop Foundry and the status line says both: `lobby-verify browser expect --role status --text "so it wasn’t stopped. Foundry is starting."`.
- The stand-ins are not what they stand in for. Name the ones `lobby-verify doctor` lists when you report.
