# Foundry

Members check the status and join at `/foundry`. A Member with Foundry Admin access can also start the server and confirm a stop in the same card. A group’s players read their recap here, whatever Foundry is doing, and the group’s writer and Foundry Admins share a draft. Foundry Admins can also change the group and its campaign.

## Sub-features

- `fd-entry` brings the Foundry tile, the old bookmark and sign-in returns to the same page.
- `fd-access` separates players, admins, old admin-only records and Members without access. A failed identity check leaves the player page working.
- `fd-revoked` removes controls, host details and the stop question on a lost grant. The page says so once and keeps joining and the recap.
- `fd-status` shows the server's state and the way in.
- `fd-tell` lets a player share that the table is up while Foundry responds, except when it confirms no game is open. The join address is optional.
- `fd-campaign` shows and announces the open campaign for players and admins when the site knows its name.
- `fd-no-world` hides the link and sharing during setup. The tile and the page say no game is open. Admins can still stop Foundry.
- `fd-start` starts a stopped server in Check availability and shows it responding.
- `fd-count` shows admins the current connected count before they press Stop Foundry. Changes to the count stay out of announcements.
- `fd-stop` shows the count when Foundry reports one, asks whether anyone is playing even at zero, and stops only after confirmation.
- `fd-times` shows admins when the host came on and when it will stop by itself, each only when Foundry reports it.
- `fd-keep-on` lets an admin put off the idle stop by an hour with one press beside the line that names its time. The page announces the new time. A press that did not work ends in one status check and a notice with that check's time. A player never sees the control.
- `fd-last-run` shows admins on a stopped card when Foundry last ran and, when known, what stopped it. The page never announces it, and the site takes it out of every player answer.
- `fd-player` checks a Member with only `foundry`. The page explains automatic stops and requests no admin status. It shows no count, host times, last run or controls to change the server.
- `fd-recap` shows a group's published card after Join in Foundry, to the group's players and Foundry Admins. Only Foundry Admins see Group settings.
- `fd-recap-write` saves the shared draft as the writer or a Foundry Admin types, shows it as the group will see it, publishes it and withdraws it.
- `fd-recap-fail` keeps the status and the way in as they are when the recap can't be read, and the writer's words when they can't be saved. A failed group read has its own retry.
- `fd-party` shows a group's campaign party before the recap for players in the group, lets the Owner and Foundry Admins pick or clear the campaign, and omits the strip for non-admins outside the group, missing exports, failures and invalid answers.

## How to get to it (user POV)

- Choose `Open Foundry` under Your Cabinets in The VIP Lobby. Admins use the same tile.
- Open `/foundry` or follow an old `/foundry/admin` link. Sign in if asked.

## Driving it with lobby-verify

Preconditions:

- The run was launched with `lobby-verify launch --sign-in` and no `--foundry-backend`, and `lobby-verify doctor` exits 0. Its `sign-in` line reads `on, as launched`.
- Its `foundry backend` line names the skill's stand-in, whose one server is stopped. Never run this recipe against a NAMED BACKEND: it starts and stops the server, and the checks of the stand-in's log fail there, because there is no such log.
- Start with a fresh run, no Members and no group. Run the blocks in order in one shell so the addresses and `become` stay available.

- **Old bookmark and sign-in** (`fd-entry`). Check the redirect on both sides of sign-in. The address bar and the sign-in link should both use the one Foundry page. Also test an old sign-in URL directly.

```sh
lobby-verify cli -- site member add gm@example.test foundry foundry-admin
lobby-verify cli -- site member add player@example.test foundry
lobby-verify browser fresh
lobby-verify http GET /foundry/admin --expect-status 303 --expect-header "Location: /foundry"
lobby-verify browser open /foundry/admin
lobby-verify browser expect --role alert --text "Sign in to use Foundry." --url /foundry
lobby-verify browser expect --role link --name "Sign in" --href "/signin?next=/foundry"
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value gm@example.test
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role status --text "Foundry is stopped." --url /foundry
lobby-verify http GET /foundry/admin --as-browser --expect-status 303 --expect-header "Location: /foundry"
lobby-verify browser fresh
lobby-verify browser open "/signin?next=/foundry/admin"
lobby-verify browser fill --role textbox --name "Email" --value gm@example.test
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role button --name "Start Foundry" --url /foundry
```

- **Control and start** (`fd-status`, `fd-start`, `fd-tell`). Check that the requests line has `GET /api/me` before `GET /api/foundry/admin/server`. Start sends one `202 POST /api/foundry/server/start`. The join link stays in place.

```sh
lobby-verify file foundry-stand-in.log --match '"path":"/server/start"' --none
lobby-verify browser expect --role heading --name "Foundry" --title "Stopped · Foundry · The Lobby"
lobby-verify browser expect --role heading --name "Check availability"
lobby-verify browser expect --role heading --name "Join in Foundry"
lobby-verify browser expect --role paragraph --text "Players can't open it until you start it."
lobby-verify browser expect --role button --name "Stop Foundry" --absent
lobby-verify browser expect --role button --name "Copy message" --absent
lobby-verify browser expect --role link --name "Open Foundry" --href "https://foundry.example.test/join"
lobby-verify browser click --role button --name "Start Foundry"
lobby-verify browser expect --role status --text "Foundry is starting."
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry is responding"
lobby-verify browser expect --role button --name "Stop Foundry"
lobby-verify browser expect --role paragraph --text "Opens foundry.example.test"
lobby-verify file foundry-stand-in.log --match '"path":"/server/start"' --match '"member":"gm@example.test"' --count 1
```

- **Tell someone** (`fd-tell`). On the same page, the browser offers **Copy message** and refuses the clipboard. Check the selected message. It links to the player page and adds the join link only after you tick **Include the address** and copy again.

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

- **No game open** (`fd-no-world`). Leave the message with the address selected. Report setup on the stand-in and recheck without reloading. The message, address, link and sharing controls must all disappear. Check the Cabinet line and follow the Foundry tile to cancel a stop. Clear the sample and check again to restore the link.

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
lobby-verify browser open /vip
lobby-verify browser expect --role status --text "Foundry: No game open."
lobby-verify browser click --role link --name "Open Foundry" --in "region=Your Cabinets"
lobby-verify browser expect --role paragraph --text "Foundry is on. No game is open" --url /foundry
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

- **Cancel both ways** (`fd-stop`). The question repeats the count on the card. Check focus, the requests line and the stand-in log. Neither cancellation should send a stop.

```sh
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/2"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role button --name "Stop Foundry"
lobby-verify browser expect --role paragraph --text "Foundry reports 2 connected." --count 1
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser expect --role paragraph --text "Foundry reports 2 connected. Is anyone playing or preparing a game in Foundry? Stopping disconnects them." --state focused
lobby-verify browser click --role button --name "Keep it running"
lobby-verify browser expect --role button --name "Stop Foundry" --state focused
lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --none
lobby-verify browser press --key Enter
lobby-verify browser expect --role button --name "Nobody is, stop"
lobby-verify browser press --key Escape
lobby-verify browser expect --role button --name "Stop Foundry" --state focused
lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --none
lobby-verify file foundry-stand-in.log --match '"method":"GET"' --match '"path":"/admin/server"' --match '"member":"gm@example.test"' --last '"state":"ready"'
```

- **A player without admin access** (`fd-player`). Look for `GET /api/foundry/server` in the browser’s requests. There must be no `GET /api/foundry/admin/server`. The two POSTs below check the site independently.

```sh
become() {
  lobby-verify browser fresh
  lobby-verify browser open /foundry
  lobby-verify browser click --role link --name "Sign in"
  lobby-verify browser fill --role textbox --name "Email" --value "$1"
  lobby-verify browser click --role button --name "Sign in"
  lobby-verify browser expect --role paragraph --text "Foundry is" --url /foundry
}
become player@example.test
lobby-verify browser expect --role paragraph --text "Foundry is responding"
lobby-verify browser expect --role button --name "Stop Foundry" --absent
lobby-verify browser expect --text "connected" --absent
lobby-verify browser expect --text "On since" --absent
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify file foundry-stand-in.log --match '"path":"/server"' --match '"member":"player@example.test"' --last '"state":"ready"'
lobby-verify file foundry-stand-in.log --match '"path":"/admin/server"' --match '"member":"player@example.test"' --none
lobby-verify http POST /api/foundry/server/start --as-browser --expect-status 403 --expect-body '"code":"no_access"'
lobby-verify http POST /api/foundry/server/stop --as-browser --header "Content-Type: application/json" --data '{"nobody_playing":true}' --expect-status 403 --expect-body '"code":"no_access"'
lobby-verify file foundry-stand-in.log --match '"method":"POST"' --match '"member":"player@example.test"' --none
become gm@example.test
```

- **Open campaign** (`fd-campaign`). Start on the admin card. Check the name under the checked time, the announcement and the unchanged message. A second read of the same campaign should announce only the check result. The Cabinet still says Up. Check the player wording, then make the sample unknown. Neither route should give the browser the ID.

```sh
lobby-verify browser expect --role paragraph --text "Foundry is responding"
lobby-verify browser expect --text "Open now:" --absent
curl -fsS -X POST "$FD/cdn-cgi/stand-in/world/test-world"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Open now: The Test Campaign" --title "Responding · Foundry · The Lobby"
lobby-verify browser expect --role status --text "Foundry is responding. Open now: The Test Campaign"
lobby-verify browser expect --role paragraph --text "Stop Foundry once everyone is done."
lobby-verify browser expect --role paragraph --text "Foundry reports 2 connected."
lobby-verify http GET /api/foundry/admin/server --as-browser --expect-status 200 --save campaign-admin.json
lobby-verify file http/campaign-admin.json --match '"campaign":"The Test Campaign"'
lobby-verify file http/campaign-admin.json --match '"world"' --none
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role status --text "The status hasn't changed."
lobby-verify browser click --role button --name "Copy message"
lobby-verify browser expect --role paragraph --text "The table is up. Join from The Lobby: $SITE/foundry"
lobby-verify browser expect --role paragraph --text "The Test Campaign" --count 1
lobby-verify browser expect --role link --name "Back to Cabinets" --href /vip
lobby-verify browser click --role link --name "Back to Cabinets"
lobby-verify browser expect --role status --text "Foundry: Up." --url /vip
lobby-verify browser expect --text "The Test Campaign" --absent
become player@example.test
lobby-verify browser expect --role paragraph --text "Open now: The Test Campaign"
lobby-verify browser expect --role paragraph --text "Its join page is answering. Foundry stops by itself after an hour with nobody in it."
lobby-verify browser expect --text "Foundry reports" --absent
lobby-verify http GET /api/foundry/server --as-browser --expect-status 200 --save campaign-player.json
lobby-verify file http/campaign-player.json --match '"campaign":"The Test Campaign"'
lobby-verify file http/campaign-player.json --match '"world"' --none
for world in other-test-world none; do
  curl -fsS -X POST "$FD/cdn-cgi/stand-in/world/$world"
  lobby-verify browser click --role button --name "Check again"
  lobby-verify browser expect --role paragraph --text "Whether a game is open yet"
  lobby-verify browser expect --text "Open now:" --absent
  lobby-verify http GET /api/foundry/server --as-browser --expect-status 200 --save "$world.json"
  lobby-verify file "http/$world.json" --match '"world"' --none
  lobby-verify file "http/$world.json" --match '"campaign"' --none
done
become gm@example.test
```

- **Zero still needs confirmation.** The Foundry tile and the old bookmark lead to the same controls. Choose **Keep it running** and check that nothing stopped.

```sh
lobby-verify browser open /vip
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/0"
lobby-verify browser click --role link --name "Open Foundry"
lobby-verify browser expect --role button --name "Stop Foundry" --url /foundry
lobby-verify browser expect --role paragraph --text "Foundry reports nobody connected."
lobby-verify browser open /vip
lobby-verify browser expect --role link --name "Open Foundry" --href /foundry --count 1
lobby-verify browser expect --role link --name "Open Foundry Admin" --absent
lobby-verify browser open /foundry/admin
lobby-verify browser expect --role button --name "Stop Foundry" --url /foundry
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
lobby-verify browser expect --text "Foundry reports" --absent
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser expect --text "Is anyone playing or preparing a game in Foundry? Stopping disconnects them."
lobby-verify browser expect --text "Foundry reports" --absent
lobby-verify browser click --role button --name "Keep it running"
lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --none
```

- **Host times** (`fd-times`, `fd-player`). Check each time against the stand-in. The admin gets both, the player gets neither, and a past idle stop disappears.

```sh
curl -fsS -X POST "$FD/cdn-cgi/stand-in/started-at/none"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/idle-stop-at/none"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role button --name "Stop Foundry"
lobby-verify browser expect --text "On since" --absent
lobby-verify browser expect --text "Stops by itself" --absent
foundry_time() { node -p 'new Date(Date.now() + process.argv[1] * 60000).toISOString().slice(0, 19) + "Z"' -- "$1"; }
curl -fsS -X POST "$FD/cdn-cgi/stand-in/started-at/$(foundry_time -90)"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/idle-stop-at/$(foundry_time 50)"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "On since"
lobby-verify browser expect --role paragraph --text "Stops by itself around"
become player@example.test
lobby-verify browser expect --role paragraph --text "Foundry stops by itself after an hour with nobody in it."
lobby-verify browser expect --text "On since" --absent
lobby-verify browser expect --text "if nobody joins" --absent
lobby-verify http GET /api/foundry/server --as-browser --expect-status 200
curl -fsS -X POST "$FD/cdn-cgi/stand-in/idle-stop-at/$(foundry_time -1)"
become gm@example.test
lobby-verify browser expect --role paragraph --text "On since"
lobby-verify browser expect --text "Stops by itself" --absent
```

- **Keep it on for an hour** (`fd-keep-on`). Foundry is responding and `gm@example.test` is signed in. Give the stand-in nobody connected and an idle stop 20 minutes away. Press at three sizes. The site's answer is held for three seconds, so the picture of **Asking…** is taken while the press is on its way. Read each picture and snapshot: the button sits by the line, and nothing is cut off or scrolls sideways. One press sends one keep-on with no body, the line and the announcement name the stand-in's new time, and focus stays on the button.

```sh
keep_on() { curl -fsS -X POST "$FD/cdn-cgi/stand-in/keep-on/$1"; }
idle_in() { curl -fsS -X POST "$FD/cdn-cgi/stand-in/idle-stop-at/$(foundry_time "$1")"; }
keeps() { grep -c '"path":"/server/keep-on"' "$(lobby-verify where)/foundry-stand-in.log" || true; }
reads() { grep -c '"path":"/admin/server","member":"gm@example.test"' "$(lobby-verify where)/foundry-stand-in.log" || true; }
stops_at() { curl -fsS "$FD/admin/server" | node -p 'const at = Date.parse(JSON.parse(require("node:fs").readFileSync(0, "utf8")).idle_stop_at); new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Boise" }).format(Math.ceil(at / 300000) * 300000).replace(/\s+/g, " ")'; }
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/0"
lobby-verify file foundry-stand-in.log --match '"path":"/server/keep-on"' --none
lobby-verify browser device --time-zone America/Boise
for width in 1280 390 320; do
  case "$width" in 1280) height=900 ;; 390) height=844 ;; 320) height=568 ;; esac
  lobby-verify browser device --width "$width" --height "$height"
  idle_in 20
  lobby-verify browser click --role button --name "Check again"
  lobby-verify browser expect --role paragraph --text "Stops by itself around $(stops_at) if nobody joins"
  lobby-verify browser expect --role button --name "Keep it on for an hour" --state enabled
  lobby-verify browser snapshot
  KEEPS="$(keeps)"
  curl -fsS -X POST "$SITE/cdn-cgi/stand-in/limit?at=8&hold=3000"
  lobby-verify browser click --role button --name "Keep it on for an hour"
  lobby-verify browser expect --role button --name "Asking…" --state disabled
  curl -fsS -X POST "$SITE/cdn-cgi/stand-in/limit-off"
  lobby-verify browser expect --role status --text "Foundry stays on until around" --timeout 10000
  lobby-verify browser expect --role status --text "Foundry stays on until around $(stops_at) if nobody joins." --count 1
  lobby-verify browser expect --role paragraph --text "Stops by itself around $(stops_at) if nobody joins"
  lobby-verify browser expect --role button --name "Keep it on for an hour" --state focused
  lobby-verify browser snapshot
  lobby-verify file foundry-stand-in.log --match '"path":"/server/keep-on"' --match '"member":"gm@example.test"' --match '"body":""' --count "$((KEEPS + 1))"
done
lobby-verify browser device --width 320 --height 568 --text 32
lobby-verify browser expect --role button --name "Keep it on for an hour"
lobby-verify browser snapshot --full-page
lobby-verify browser device --width 1280 --height 900 --text 16
```

- **Keys, card order and an open question** (`fd-keep-on`, `fd-stop`). The control comes before **Stop Foundry** and **Check again**. Enter and Space each send one keep-on. A press while the stop question is open replaces the question and stops nothing. Check in the picture that the button is at least 44px high.

```sh
idle_in 20
lobby-verify browser click --role button --name "Check again"
lobby-verify browser press --key Shift+Tab
lobby-verify browser expect --role button --name "Stop Foundry" --state focused
lobby-verify browser press --key Shift+Tab
lobby-verify browser expect --role button --name "Keep it on for an hour" --state focused
lobby-verify browser press --key Tab
lobby-verify browser expect --role button --name "Stop Foundry" --state focused
lobby-verify browser press --key Shift+Tab
KEEPS="$(keeps)"
lobby-verify browser press --key Enter
lobby-verify browser expect --role status --text "Foundry stays on until around $(stops_at) if nobody joins."
lobby-verify browser press --key Space
lobby-verify browser expect --role button --name "Keep it on for an hour" --state focused
lobby-verify file foundry-stand-in.log --match '"path":"/server/keep-on"' --count "$((KEEPS + 2))"
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser expect --role button --name "Nobody is, stop"
lobby-verify browser click --role button --name "Keep it on for an hour"
lobby-verify browser expect --role button --name "Nobody is, stop" --absent
lobby-verify browser expect --role button --name "Stop Foundry" --state enabled
lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --none
```

- **A press that did not work** (`fd-keep-on`). The stand-in refuses, fails, never answers, then has no such route. The idle stop moves just before each press, so the notice must name the time of the check after it and not the one the card showed. Each ends in one status check. The next check takes the notice away. While the silent one is on its way, Stop Foundry and Check again wait.

```sh
for way in refuse fail silent missing; do
  keep_on contract
  idle_in 20
  lobby-verify browser click --role button --name "Check again"
  lobby-verify browser expect --role paragraph --text "Stops by itself around $(stops_at) if nobody joins"
  keep_on "$way"
  idle_in 40
  READS="$(reads)"
  KEEPS="$(keeps)"
  lobby-verify browser click --role button --name "Keep it on for an hour"
  if [ "$way" = silent ]; then
    lobby-verify browser expect --role button --name "Asking…" --state disabled
    lobby-verify browser expect --role button --name "Stop Foundry" --state disabled
    lobby-verify browser expect --role button --name "Check again" --state disabled
  fi
  lobby-verify browser expect --role status --text "That didn't work. Foundry still stops by itself around $(stops_at)." --timeout 15000
  lobby-verify browser expect --role paragraph --text "That didn't work. Foundry still stops by itself around $(stops_at)." --count 1
  lobby-verify browser expect --role button --name "Keep it on for an hour" --state focused
  lobby-verify browser snapshot
  lobby-verify file foundry-stand-in.log --match '"path":"/server/keep-on"' --count "$((KEEPS + 1))"
  lobby-verify file foundry-stand-in.log --match '"path":"/admin/server","member":"gm@example.test"' --count "$((READS + 1))"
  lobby-verify browser click --role button --name "Check again"
  lobby-verify browser expect --text "That didn't work" --absent
done
```

- **The line goes** (`fd-keep-on`, `fd-times`). Somebody joins before a refused press, so the check finds no idle stop and the page says nothing more. Then let the time pass with focus on the button. Both times focus moves to the state line.

```sh
keep_on refuse
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/2"
lobby-verify browser click --role button --name "Keep it on for an hour"
lobby-verify browser expect --role paragraph --text "Foundry reports 2 connected."
lobby-verify browser expect --role button --name "Keep it on for an hour" --absent
lobby-verify browser expect --text "That didn't work" --absent
lobby-verify browser expect --role paragraph --text "Foundry is responding" --state focused
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/0"
keep_on contract
idle_in 0.25
lobby-verify browser click --role button --name "Check again"
lobby-verify browser press --key Shift+Tab
lobby-verify browser press --key Shift+Tab
lobby-verify browser expect --role button --name "Keep it on for an hour" --state focused
lobby-verify browser expect --role button --name "Keep it on for an hour" --absent --timeout 20000
lobby-verify browser expect --role paragraph --text "Foundry is responding" --state focused
lobby-verify browser expect --role button --name "Stop Foundry"
```

- **Who may press it** (`fd-keep-on`, `fd-revoked`, `fd-player`). Take admin access just before a press. The site answers `403` and the backend hears nothing. A request from another site is refused too. A player has no control, gets `403`, and never sees the idle stop.

```sh
idle_in 20
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role button --name "Keep it on for an hour"
KEEPS="$(keeps)"
lobby-verify http POST /api/foundry/server/keep-on --as-browser --header "Sec-Fetch-Site: cross-site" --expect-status 403 --expect-body '"code":"cross_site"'
lobby-verify cli -- site member add gm@example.test foundry
lobby-verify browser click --role button --name "Keep it on for an hour"
lobby-verify browser expect --role status --text "You can no longer start or stop Foundry." --count 1
lobby-verify browser expect --role paragraph --text "You can no longer start or stop Foundry." --count 1
lobby-verify browser expect --role button --name "Keep it on for an hour" --absent
lobby-verify browser expect --role alert --absent
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify file site.log --match '"path":"/api/foundry/server/keep-on"' --last '"status":403'
lobby-verify file foundry-stand-in.log --match '"path":"/server/keep-on"' --count "$KEEPS"
lobby-verify cli -- site member add gm@example.test foundry foundry-admin
become player@example.test
lobby-verify browser expect --role paragraph --text "Foundry is responding"
lobby-verify browser expect --role button --name "Keep it on for an hour" --absent
lobby-verify http POST /api/foundry/server/keep-on --as-browser --expect-status 403 --expect-body '"code":"no_access"'
lobby-verify file foundry-stand-in.log --match '"path":"/server/keep-on"' --count "$KEEPS"
lobby-verify http GET /api/foundry/server --as-browser --expect-status 200 --save keep-on-player.json
lobby-verify file http/keep-on-player.json --match idle_stop_at --none
become gm@example.test
lobby-verify browser device --reset
curl -fsS -X POST "$FD/cdn-cgi/stand-in/idle-stop-at/none"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/none"
```

- **Connected count** (`fd-count`). Check the same admin card before pressing **Stop Foundry**. Read each screenshot and accessibility snapshot. The count comes after the meaning and before **On since**. Only the check result belongs in the status announcement. The last check removes the count without a reload.

```sh
lobby-verify browser device --width 1280 --height 900
for users in 2 1 0 none; do
  curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/$users"
  lobby-verify browser click --role button --name "Check again"
  lobby-verify browser expect --role paragraph --text "Foundry is responding"
  lobby-verify browser expect --role button --name "Stop Foundry" --state enabled
  case "$users" in
    2|1) lobby-verify browser expect --role paragraph --text "Foundry reports $users connected." --count 1 ;;
    0) lobby-verify browser expect --role paragraph --text "Foundry reports nobody connected." --count 1 ;;
    none) lobby-verify browser expect --text "Foundry reports" --absent ;;
  esac
  lobby-verify browser expect --role status --text "The status hasn't changed."
  lobby-verify browser expect --role status --text "Foundry reports" --absent
done
```

- **Count without host times, then with both** (`fd-count`, `fd-times`). Check that the count fits on its own. With all three lines, check their order on desktop and at each phone width. At both text sizes the words must wrap without sideways scrolling. Check that **Stop Foundry**, **Check again** and **Open Foundry** remain usable.

```sh
curl -fsS -X POST "$FD/cdn-cgi/stand-in/started-at/none"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/0"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry reports nobody connected."
lobby-verify browser expect --text "On since" --absent
lobby-verify browser expect --text "Stops by itself" --absent
curl -fsS -X POST "$FD/cdn-cgi/stand-in/started-at/$(foundry_time -90)"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/idle-stop-at/$(foundry_time 50)"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Stops by itself around"
lobby-verify browser snapshot
for size in 16 32; do
  for width in 390 320; do
    case "$width" in 390) height=844 ;; 320) height=568 ;; esac
    lobby-verify browser device --width "$width" --height "$height" --text "$size"
    lobby-verify browser expect --role paragraph --text "Foundry reports nobody connected."
    lobby-verify browser expect --role paragraph --text "On since"
    lobby-verify browser expect --role paragraph --text "Stops by itself around"
    lobby-verify browser snapshot
    lobby-verify browser snapshot --full-page
  done
done
lobby-verify browser device --reset
```

- **No game open** (`fd-count`). Leave zero set. The card should keep the host times and drop the count until the next Responding status.

```sh
curl -fsS -X POST "$FD/cdn-cgi/stand-in/no-world/true"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry is on. No game is open"
lobby-verify browser expect --role paragraph --text "On since"
lobby-verify browser expect --text "Foundry reports" --absent
curl -fsS -X POST "$FD/cdn-cgi/stand-in/no-world/false"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry reports nobody connected."
```

- **The same counts as a player** (`fd-count`, `fd-player`). Give this browser a distinct name in the log. Each check should request only the player status. Check that neither the card nor the player response contains a count.

```sh
become player@example.test
lobby-verify browser device --width 1280 --height 900 --user-agent "Mozilla/5.0 (Foundry player)"
for users in 2 1 0 none; do
  curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/$users"
  lobby-verify browser click --role button --name "Check again"
  lobby-verify browser expect --role paragraph --text "Foundry is responding"
  lobby-verify browser expect --text "Foundry reports" --absent
  lobby-verify browser expect --role button --name "Stop Foundry" --absent
  lobby-verify http GET /api/foundry/server --as-browser --expect-status 200 --save "player-$users.json"
  lobby-verify file "http/player-$users.json" --match '"users"' --none
done
lobby-verify file site.log --match 'Mozilla/5.0 (Foundry player)' --match '"/api/foundry/server"' --last '"status":200'
lobby-verify file site.log --match 'Mozilla/5.0 (Foundry player)' --match '"/api/foundry/admin/server"' --none
lobby-verify browser device --reset
become gm@example.test
```

- **Confirm a stop** (`fd-stop`, `fd-tell`). Look for `202 POST /api/foundry/server/stop` only after confirmation. The message button disappears while Foundry shuts down. The join link stays.

```sh
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser click --role button --name "Nobody is, stop"
lobby-verify browser expect --role status --text "Foundry is shutting down."
lobby-verify browser expect --role button --name "Copy message" --absent
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --match nobody_playing --count 1
lobby-verify browser click --role button --name "Check again"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry is stopped"
lobby-verify browser expect --role button --name "Copy message" --absent
lobby-verify browser expect --role button --name "Start Foundry"
become player@example.test
lobby-verify browser expect --role paragraph --text "Craig starts it"
lobby-verify browser expect --role button --name "Start Foundry" --absent
```

- **The last run stays with admins** (`fd-last-run`, `fd-player`). Foundry is stopped and the player is signed in. Make the stand-in send the last run on the player route too. Check the stand-in’s answer directly. The site’s answer and the page must hold none of it, and the page must not ask for the admin status.

```sh
last_run() { curl -fsS -X POST "$FD/cdn-cgi/stand-in/last-run/$1"; }
last_run 2026-10-14T01:02:00Z/2026-10-14T05:41:00Z/idle
curl -fsS -X POST "$FD/cdn-cgi/stand-in/last-run-leak/true"
curl -fsS "$FD/server" -o "$(lobby-verify where)/http/last-run-backend.json"
lobby-verify file http/last-run-backend.json --match '"last_run"' --match '"stopped_by":"idle"'
lobby-verify browser device --width 1280 --height 900 --user-agent "Mozilla/5.0 (Foundry last run)"
become player@example.test
lobby-verify browser expect --role paragraph --text "Craig starts it"
lobby-verify browser expect --text "Last on" --absent
lobby-verify browser expect --text "Last started" --absent
lobby-verify browser expect --text "It stopped by itself" --absent
lobby-verify http GET /api/foundry/server --as-browser --expect-status 200 --save last-run-player.json
lobby-verify file http/last-run-player.json --match '"state":"stopped"'
lobby-verify file http/last-run-player.json --match last_run --none
lobby-verify file site.log --match 'Mozilla/5.0 (Foundry last run)' --match '"/api/foundry/server"' --last '"status":200'
lobby-verify file site.log --match 'Mozilla/5.0 (Foundry last run)' --match '"/api/foundry/admin/server"' --none
curl -fsS -X POST "$FD/cdn-cgi/stand-in/last-run-leak/false"
lobby-verify browser device --reset
```

- **When Foundry last ran** (`fd-last-run`). Check both causes, a stop without a cause, a start alone, and removal without a reload. Check one run in Boise and Auckland. On desktop the line comes after the meaning and before **Start Foundry**. Only the check result belongs in the status announcement.

```sh
lobby-verify browser device --width 1280 --height 900 --time-zone America/Boise
become gm@example.test
lobby-verify browser expect --role paragraph --text "Last on Oct 13, 7:02 PM to 11:41 PM." --count 1
lobby-verify browser expect --role paragraph --text "It stopped by itself after an hour with nobody in it." --count 1
lobby-verify browser snapshot
last_run 2026-10-14T01:02:00Z/2026-10-14T06:41:00Z/lobby
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Last on Oct 13, 7:02 PM to Oct 14, 12:41 AM." --count 1
lobby-verify browser expect --role paragraph --text "It was stopped from The Lobby." --count 1
lobby-verify browser expect --role status --text "The status hasn't changed."
lobby-verify browser expect --role status --text "Last on" --absent
last_run 2026-10-14T01:02:00Z/2026-10-14T05:41:00Z
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Last on Oct 13, 7:02 PM to 11:41 PM." --count 1
lobby-verify browser expect --text "It was stopped from" --absent
lobby-verify browser expect --text "It stopped by itself" --absent
last_run 2026-10-14T01:02:00Z
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Last started Oct 13 at 7:02 PM." --count 1
last_run "$(foundry_time -4320)"
DAY="$(node -p 'new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "America/Boise" }).format(Date.now() - 3 * 86400000)')"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Last started $DAY at" --count 1
last_run "$(foundry_time 0)"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Last started today at" --count 1
last_run none
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role button --name "Start Foundry" --state enabled
lobby-verify browser expect --text "Last started" --absent
last_run 2026-10-14T01:02:00Z/2026-10-14T05:41:00Z/idle
lobby-verify browser device --time-zone Pacific/Auckland
lobby-verify browser open /foundry
lobby-verify browser expect --role paragraph --text "Last on Oct 14, 2:02 PM to 6:41 PM." --count 1
```

- **The last run at every size** (`fd-last-run`). Use an overnight run with an idle stop. Read each screenshot and accessibility snapshot. The words must wrap without sideways scrolling. At 320 × 568 with 16px text, check that the whole **Start Foundry** label fits the first screen and the run appears below the controls.

```sh
last_run 2026-10-14T01:02:00Z/2026-10-14T06:41:00Z/idle
lobby-verify browser device --time-zone America/Boise
lobby-verify browser open /foundry
for size in 16 32; do
  for width in 1280 390 320; do
    case "$width" in 1280) height=900 ;; 390) height=844 ;; 320) height=568 ;; esac
    lobby-verify browser device --width "$width" --height "$height" --text "$size"
    lobby-verify browser expect --role paragraph --text "Last on Oct 13, 7:02 PM to Oct 14, 12:41 AM."
    lobby-verify browser expect --role paragraph --text "It stopped by itself after an hour with nobody in it."
    lobby-verify browser expect --role button --name "Start Foundry" --state enabled
    lobby-verify browser snapshot
    lobby-verify browser snapshot --full-page
  done
done
last_run none
lobby-verify browser device --reset
```

- **Neither grant** (`fd-access`). A Member with another Cabinet gets a refusal even at the old bookmark.

```sh
lobby-verify cli -- site member add other@example.test wish
lobby-verify browser fresh
lobby-verify browser open /foundry/admin
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value other@example.test
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role alert --text "You don't have access to this Cabinet." --url /foundry
lobby-verify browser expect --role link --name "Open Foundry" --absent
lobby-verify browser expect --role button --text "Foundry" --absent
```

- **Old record and uncertain access** (`fd-access`). The fixture removes the ordinary grant. Check that this Member can start and join, with no recap read. For a Member with both grants, make only the identity check fail. The page should fall back to the player’s status until the next tab return.

```sh
lobby-verify cli -- site member add legacy@example.test foundry-admin
lobby-verify fixture admin-only legacy@example.test
become legacy@example.test
lobby-verify browser expect --role button --name "Start Foundry"
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify browser expect --text "recap" --absent
lobby-verify http GET /api/foundry/recap --as-browser --expect-status 403 --expect-body '"code":"no_access"'
become gm@example.test
lobby-verify browser expect --role button --name "Start Foundry"
curl -fsS -X POST "$SITE/cdn-cgi/stand-in/me-page?status=502"
lobby-verify browser open /foundry
lobby-verify browser expect --role paragraph --text "Craig starts it"
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify browser expect --role button --name "Start Foundry" --absent
lobby-verify browser expect --role alert --absent
lobby-verify browser expect --text "You can no longer" --absent
curl -fsS -X POST "$SITE/cdn-cgi/stand-in/me-forwarded"
lobby-verify browser return
lobby-verify browser expect --role button --name "Start Foundry"
```

- **A recap's group** (`fd-recap`). Foundry is stopped, and nobody in this run is in a group yet. The Owner starts the group. A Foundry Admin will pick the writer. Every Member here is invented, and so is the story.

```sh
lobby-verify cli -- site member add owner@example.test foundry foundry-admin lobby-admin
lobby-verify cli -- site member add juniper@example.test foundry
lobby-verify cli -- site member add marlow@example.test foundry
lobby-verify cli -- site member add bexley@example.test foundry
become owner@example.test
lobby-verify http GET /api/lobby/recap --as-browser --expect-status 200 --expect-body '"revision":0'
lobby-verify http POST /api/lobby/recap --as-browser --header "Content-Type: application/json" --data '{"revision":0,"name":"Lantern Road","members":["marlow@example.test","gm@example.test"],"writer":"marlow@example.test"}' --expect-status 200
```

- **Change the group on Foundry** (`fd-recap`). Give Rowan Foundry Admin. That includes Foundry. Leave Rowan outside the group. The choices omit the Member with only Wish Lists and the old admin-only record. Confirm the change on Lobby Admin.

```sh
lobby-verify cli -- site member add rowan@example.test foundry-admin
become rowan@example.test
lobby-verify browser expect --role textbox --name "Group name" --value "Lantern Road" --in "region=Group settings"
lobby-verify browser expect --role checkbox --name "rowan@example.test" --state unchecked --in "region=Group settings"
lobby-verify browser expect --role checkbox --count 7 --in "region=Group settings"
lobby-verify http GET /api/foundry/recap/group --as-browser --expect-status 200 --expect-body '"roster":["bexley@example.test","gm@example.test","juniper@example.test","marlow@example.test","owner@example.test","player@example.test","rowan@example.test"]'
lobby-verify http GET /api/lobby/recap --as-browser --expect-status 403 --expect-body '"code":"no_access"'
lobby-verify browser fill --role textbox --name "Group name" --value "The Lantern Company"
lobby-verify browser click --role checkbox --name "juniper@example.test" --in "region=Group settings"
lobby-verify browser select --role combobox --name "Writer" --option "juniper@example.test"
lobby-verify browser click --role button --name "Save group"
lobby-verify browser expect --role status --text "Group saved." --in "region=Group settings"
become owner@example.test
lobby-verify browser open /lobby/admin
lobby-verify browser expect --role textbox --name "Group name" --value "The Lantern Company"
lobby-verify browser expect --role combobox --name "Writer" --value "juniper@example.test"
lobby-verify http GET /api/lobby/recap --as-browser --expect-status 200 --expect-body '"members":["gm@example.test","juniper@example.test","marlow@example.test"],"writer":"juniper@example.test"'
```

- **Nothing before a publish** (`fd-recap`). A player of the group sees the page without a recap, and is refused the draft. The HTML the site serves holds no recap, group or roster.

```sh
become marlow@example.test
lobby-verify browser expect --text "Previously on" --absent
lobby-verify browser expect --text "recap" --absent --timeout 600
lobby-verify http GET /api/foundry/recap --as-browser --expect-status 200 --expect-body '{"recap":null}' --save no-card.json
no_settings() {
  lobby-verify browser expect --role region --name "Group settings" --absent
  lobby-verify http GET /api/foundry/recap/group --as-browser --expect-status 403 --expect-body '"code":"no_access"'
  lobby-verify http POST /api/foundry/recap/group --as-browser --header "Content-Type: application/json" --data '{}' --expect-status 403 --expect-body '"code":"no_access"'
}
no_settings
lobby-verify http GET /api/foundry/recap/draft --as-browser --expect-status 403 --expect-body '"code":"no_access"'
lobby-verify http GET /foundry --as-browser --expect-status 200 --save foundry.html
lobby-verify file http/foundry.html --match "Join in Foundry"
lobby-verify file http/foundry.html --match "Previously" --none
node -e 'const html = require("node:fs").readFileSync(process.argv[1], "utf8"); if (/recap|Group settings|The Lantern Company|@example\.test/i.test(html)) throw Error("Private content in the served page")' "$(lobby-verify where)/http/foundry.html"
```

- **Write** (`fd-recap-write`). The writer publishes too early, and is told what is missing. Each part is saved as it is typed, and the preview follows. The date is typed one key at a time, from the field before it.

```sh
become juniper@example.test
lobby-verify browser expect --role heading --name "Write the recap"
no_settings
lobby-verify http GET /api/foundry/recap --as-browser --expect-status 200 --expect-body '{"recap":null,"writer":true}'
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
lobby-verify http GET /foundry --as-browser --expect-status 200 --save writer.html
cmp "$(lobby-verify where)/http/foundry.html" "$(lobby-verify where)/http/writer.html"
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
lobby-verify browser expect --role paragraph --text "The draft was changed somewhere else after this page read it."
lobby-verify browser expect --role textbox --name "Open question" --value "Who drew the map?"
lobby-verify browser expect --role definition --text "Ask the ferryman."
lobby-verify browser click --role button --name "Save my words over it"
lobby-verify browser expect --role paragraph --text "Draft saved."
lobby-verify browser expect --role definition --text "Who drew the map?"
lobby-verify browser click --role button --name "Publish these changes"
lobby-verify browser expect --role paragraph --text "Your group sees exactly this."
```

- **A save that fails** (`fd-recap-fail`). The Access stand-in answers the draft's route with an error page, as Cloudflare does when the site fails. On two tab returns the identity check also fails. The page hides the writer’s form until it knows who is back. The same writer gets the unsaved words back and can save them with **Try again**.

```sh
CF="$(node -p 'require(process.argv[1]).access.url' "$(lobby-verify where)/run.json")"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/draft-page?status=502"
lobby-verify browser fill --role textbox --name "Open question" --value "Who drew the map, and why was it left in the bell?"
lobby-verify browser expect --role status --text "We couldn't save your draft. Your words are still here."
lobby-verify browser expect --role textbox --name "Open question" --value "Who drew the map, and why was it left in the bell?"
lobby-verify browser expect --role button --name "Publish these changes" --state disabled
curl -fsS -X POST "$CF/cdn-cgi/stand-in/draft-forwarded"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/me-page?status=502"
lobby-verify browser return
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify browser expect --role heading --name "Write the recap" --absent
lobby-verify browser return
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify browser expect --role heading --name "Write the recap" --absent
curl -fsS -X POST "$CF/cdn-cgi/stand-in/me-forwarded"
lobby-verify browser return
lobby-verify browser expect --role textbox --name "Open question" --value "Who drew the map, and why was it left in the bell?"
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

- **Who sees the card** (`fd-recap`). On a fresh page, the writer can read the card while the identity check fails. The editor waits until the page knows whose draft to open. A player in the group sees only the card. A player outside the group sees neither. Check an old admin-only record too.

```sh
curl -fsS -X POST "$CF/cdn-cgi/stand-in/me-page?status=502"
lobby-verify browser open /foundry
lobby-verify browser expect --role heading --name "Previously on…"
lobby-verify browser expect --role heading --name "Write the recap" --absent
curl -fsS -X POST "$CF/cdn-cgi/stand-in/me-forwarded"
lobby-verify browser return
lobby-verify browser expect --role textbox --name "Open question" --value "Who drew the map, and why was it left in the bell?"
become bexley@example.test
lobby-verify browser expect --text "recap" --absent
lobby-verify browser expect --text "Previously on" --absent
no_settings
lobby-verify http GET /api/foundry/recap/draft --as-browser --expect-status 403 --expect-body '"code":"no_access"'
lobby-verify http GET /api/foundry/recap --as-browser --expect-status 200 --save outsider.json
cmp "$(lobby-verify where)/http/no-card.json" "$(lobby-verify where)/http/outsider.json"
become legacy@example.test
no_settings
lobby-verify browser expect --role button --name "Start Foundry"
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify browser expect --text "Previously on" --absent
become marlow@example.test
lobby-verify browser expect --role paragraph --text "Foundry is stopped"
lobby-verify browser expect --role definition --text "Who drew the map, and why was it left in the bell?" --count 1
lobby-verify browser expect --role heading --name "Write the recap" --absent
```

- **A player cannot change the card** (`fd-recap`). Stay signed in as Marlow. A published card gives no access to the draft or the roster.

```sh
no_settings
lobby-verify http GET /api/foundry/recap --as-browser --expect-status 200 --save player-card.json
lobby-verify file http/player-card.json --match "Who drew the map"
lobby-verify file http/player-card.json --match "@" --none
lobby-verify http PUT /api/foundry/recap/draft --as-browser --header "Content-Type: application/json" --data '{}' --expect-status 403 --expect-body '"code":"no_access"'
for action in publish withdraw; do
  lobby-verify http POST "/api/foundry/recap/$action" --as-browser --header "Content-Type: application/json" --data '{}' --expect-status 403 --expect-body '"code":"no_access"'
done
```

- **A refused start** (`fd-revoked`). Take admin access just before the press. Look for `403 POST /api/foundry/server/start` then `200 GET /api/foundry/server`. Check the visible notice and the announcement separately. The next check clears the notice.

```sh
become gm@example.test
lobby-verify browser expect --role heading --name "Previously on…"
lobby-verify browser expect --role button --name "Start Foundry"
lobby-verify browser expect --role region --name "Group settings"
lobby-verify cli -- site member add gm@example.test foundry
lobby-verify browser click --role button --name "Start Foundry"
lobby-verify browser expect --role status --text "You can no longer start or stop Foundry." --count 1
lobby-verify browser expect --role paragraph --text "You can no longer start or stop Foundry." --count 1
lobby-verify browser expect --role paragraph --text "Craig starts it"
lobby-verify browser expect --role button --name "Start Foundry" --absent
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify browser expect --role heading --name "Previously on…"
lobby-verify browser expect --role region --name "Group settings" --absent
lobby-verify browser expect --role heading --name "Write the recap" --absent
lobby-verify browser expect --role alert --absent
lobby-verify file foundry-stand-in.log --match '"path":"/server/start"' --count 1
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --text "You can no longer" --absent
```

- **Admin access returns** (`fd-start`, `fd-recap`). Start on the page with the recap. Check joining and the recap as the server starts.

```sh
lobby-verify cli -- site member add gm@example.test foundry foundry-admin
lobby-verify browser return
lobby-verify browser expect --role button --name "Start Foundry"
lobby-verify browser click --role button --name "Start Foundry"
lobby-verify browser expect --role status --text "Foundry is starting."
lobby-verify browser expect --role heading --name "Previously on…"
lobby-verify browser expect --role link --name "Open Foundry"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/0"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/idle-stop-at/$(foundry_time 50)"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry is responding"
lobby-verify browser expect --role paragraph --text "On since"
lobby-verify browser expect --role paragraph --text "Stops by itself around"
lobby-verify browser expect --role button --name "Copy message"
lobby-verify browser expect --role heading --name "Previously on…"
```

- **Revoke with the stop question open** (`fd-revoked`). The first time, return to the tab. Then repeat before pressing the confirmation. Finally let **Check again** discover the loss. Each refusal should leave the player’s card and one announcement. No second stop should reach the stand-in.

```sh
for way in return confirm check; do
  lobby-verify browser expect --role button --name "Stop Foundry"
  lobby-verify browser click --role button --name "Stop Foundry"
  lobby-verify browser expect --role paragraph --text "Foundry reports nobody connected. Is anyone playing" --state focused
  lobby-verify cli -- site member add gm@example.test foundry
  case "$way" in
    return) lobby-verify browser return ;;
    confirm) lobby-verify browser click --role button --name "Nobody is, stop" ;;
    check) lobby-verify browser click --role button --name "Check again" ;;
  esac
  lobby-verify browser expect --role status --text "You can no longer start or stop Foundry." --count 1
  lobby-verify browser expect --role paragraph --text "You can no longer start or stop Foundry." --count 1
  lobby-verify browser expect --role paragraph --text "Foundry stops by itself after an hour"
  lobby-verify browser expect --role button --name "Stop Foundry" --absent
  lobby-verify browser expect --role region --name "Group settings" --absent
  lobby-verify browser expect --role heading --name "Write the recap" --absent
  lobby-verify browser expect --text "Is anyone playing" --absent
  lobby-verify browser expect --text "connected" --absent
  lobby-verify browser expect --text "On since" --absent
  lobby-verify browser expect --text "if nobody joins" --absent
  lobby-verify browser expect --role alert --absent
  lobby-verify browser expect --role link --name "Open Foundry"
  lobby-verify browser expect --role button --name "Copy message"
  lobby-verify browser expect --role definition --text "Who drew the map"
  lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --count 1
  lobby-verify cli -- site member add gm@example.test foundry foundry-admin
  lobby-verify browser return
  lobby-verify browser expect --text "You can no longer" --absent
done
```

- **A stop refused while starting** (`fd-stop`). Leave the responding page open. Use a second view to stop and start the stand-in again before a press. The page’s stop should get a 409, recheck the status and announce the refusal and the new state together.

```sh
lobby-verify browser expect --role button --name "Stop Foundry"
lobby-verify http POST /api/foundry/server/stop --as-browser --header "Content-Type: application/json" --data '{"nobody_playing":true}' --expect-status 202
lobby-verify http GET /api/foundry/admin/server --as-browser --expect-status 200
lobby-verify http POST /api/foundry/server/start --as-browser --expect-status 202
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser click --role button --name "Nobody is, stop"
lobby-verify browser expect --role status --text "so it wasn’t stopped. Foundry is starting."
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry is responding"
```

- **Stop with the recap on screen** (`fd-stop`, `fd-recap`). Check that joining and the recap stay. Start it again and check the player’s view as it comes up.

```sh
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser click --role button --name "Nobody is, stop"
lobby-verify browser expect --role status --text "Foundry is shutting down."
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify browser expect --role definition --text "Who drew the map"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry is stopped"
lobby-verify browser expect --role definition --text "Who drew the map"
lobby-verify browser click --role button --name "Start Foundry"
become marlow@example.test
lobby-verify browser expect --role heading --name "Previously on…"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry is responding"
lobby-verify browser expect --role heading --name "Previously on…"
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

- **No party before a campaign is picked** (`fd-party`). With no campaign chosen, a group player and an outsider both see no strip and receive identical `{"party":null}` bytes. An old admin-only record without `foundry` is refused. The prerendered page holds no party text or portrait address.

```sh
become marlow@example.test
lobby-verify browser expect --role heading --name "Your party" --absent --timeout 600
lobby-verify http GET /api/foundry/party --as-browser --expect-status 200 --save party-no-campaign.json
lobby-verify file http/party-no-campaign.json --match '{"party":null}'
become bexley@example.test
lobby-verify browser expect --role heading --name "Your party" --absent --timeout 600
lobby-verify http GET /api/foundry/party --as-browser --expect-status 200 --save party-outsider-before.json
cmp "$(lobby-verify where)/http/party-no-campaign.json" "$(lobby-verify where)/http/party-outsider-before.json"
become legacy@example.test
lobby-verify browser expect --role heading --name "Your party" --absent --timeout 600
lobby-verify http GET /api/foundry/party --as-browser --expect-status 403 --expect-body '"code":"no_access"'
lobby-verify file http/foundry.html --match "Your party" --none
lobby-verify file http/foundry.html --match "portraits" --none
```

- **Pick the group's campaign in Lobby Admin** (`fd-party`). The Owner selects the invented campaign on Lobby Admin's group form. The answer holds campaign names only, never a world ID.

```sh
become owner@example.test
lobby-verify browser open /lobby/admin
lobby-verify browser expect --role combobox --name "Campaign" --in "region=Foundry recap" --value "None"
lobby-verify browser select --role combobox --name "Campaign" --in "region=Foundry recap" --option "The Test Campaign"
lobby-verify browser click --role button --name "Save group" --in "region=Foundry recap"
lobby-verify browser expect --role status --text "Group saved."
lobby-verify http GET /api/lobby/recap --as-browser --expect-status 200 --save group-campaign.json
lobby-verify file http/group-campaign.json --match '"campaign":"The Test Campaign"'
lobby-verify file http/group-campaign.json --match '"campaigns":["The Test Campaign"]'
lobby-verify file http/group-campaign.json --match "test-world" --none
```

- **Party strip for a group player and an outsider** (`fd-party`). Check the strip directly before **Previously on…**, the date in the reader's time zone, member order, optional summary, companions and portrait headers. An outsider still gets the exact `{"party":null}` bytes and `404` for a copied portrait address.

```sh
become marlow@example.test
lobby-verify browser device --time-zone America/Boise
lobby-verify browser expect --role heading --name "Your party"
lobby-verify browser expect --role paragraph --text "As of Sat, Dec 26"
lobby-verify browser expect --role paragraph --text "Brindle Oakhollow"
lobby-verify browser expect --role paragraph --text "Level 5 dwarf cleric"
lobby-verify browser expect --text "Pebble" --in "region=Your party"
lobby-verify browser expect --role paragraph --text "Skylark"
lobby-verify browser expect --role paragraph --text "Coriander Moss"
lobby-verify browser expect --text "Bramble" --in "region=Your party"
lobby-verify browser expect --role paragraph --text "Tamsin Finch"
lobby-verify browser expect --role heading --name "Previously on…"
lobby-verify browser device --time-zone Pacific/Auckland
lobby-verify browser expect --role paragraph --text "As of Sun, Dec 27"
lobby-verify browser device --reset
lobby-verify http GET /api/foundry/party --as-browser --expect-status 200 --save party-player.json
lobby-verify file http/party-player.json --match '"name":"Brindle Oakhollow"'
lobby-verify file http/party-player.json --match "test-world" --none
PORTRAIT="$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")).party.members[0].portrait' "$(lobby-verify where)/http/party-player.json")"
lobby-verify http GET "$PORTRAIT" --as-browser --expect-status 200 --expect-header "Content-Type: image/jpeg" --expect-header "X-Content-Type-Options: nosniff" --expect-header "Cache-Control: private, max-age=86400, immutable"
become bexley@example.test
lobby-verify browser expect --role heading --name "Your party" --absent --timeout 600
lobby-verify browser expect --text "Brindle Oakhollow" --absent --timeout 600
lobby-verify http GET /api/foundry/party --as-browser --expect-status 200 --save party-outsider.json
cmp "$(lobby-verify where)/http/party-no-campaign.json" "$(lobby-verify where)/http/party-outsider.json"
lobby-verify http GET "$PORTRAIT" --as-browser --expect-status 404
```

- **Edge modes, broken portrait and long names** (`fd-party`). Missing export, empty party, malformed answer and backend failure each hide the strip without an error, retry or moved control. A failed portrait keeps the character's name with the drawn placeholder. Check a party of one and an 80-character name at 320px with 32px text.

```sh
become marlow@example.test
for mode in none empty malformed fail; do
  curl -fsS -X POST "$FD/cdn-cgi/stand-in/party/$mode"
  lobby-verify browser return
  lobby-verify browser expect --role heading --name "Your party" --absent --timeout 600
  lobby-verify browser expect --role link --name "Open Foundry"
  lobby-verify browser expect --role heading --name "Previously on…"
  lobby-verify http GET /api/foundry/party --as-browser --expect-status 200 --save "party-$mode.json"
  cmp "$(lobby-verify where)/http/party-no-campaign.json" "$(lobby-verify where)/http/party-$mode.json"
done
curl -fsS -X POST "$FD/cdn-cgi/stand-in/party/broken-portrait"
lobby-verify browser return
lobby-verify browser expect --role heading --name "Your party"
lobby-verify browser expect --role paragraph --text "Brindle Oakhollow"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/party/one"
lobby-verify browser return
lobby-verify browser expect --role heading --name "Your party"
lobby-verify browser expect --role paragraph --text "Brindle Oakhollow"
lobby-verify browser expect --text "Skylark" --absent --timeout 600
curl -fsS -X POST "$FD/cdn-cgi/stand-in/party/long"
lobby-verify browser device --width 320 --height 568 --text 32
lobby-verify browser expect --role heading --name "Your party"
lobby-verify browser expect --role paragraph --text "Bartholomeus-Windwalker"
lobby-verify browser snapshot
lobby-verify browser device --reset
curl -fsS -X POST "$FD/cdn-cgi/stand-in/party/default"
lobby-verify browser return
lobby-verify browser expect --role paragraph --text "Tamsin Finch"
```

- **Party reads never touch the host and work while Foundry is stopped** (`fd-party`). Stop Foundry and confirm the strip stays while stopped, starting and responding. Count stand-in requests around a tab return: party reads call only `/parties/{world}` (and portraits), never `/server`, `/admin/server`, `/server/start` or `/server/stop`.

```sh
become gm@example.test
lobby-verify browser expect --role heading --name "Your party"
lobby-verify browser click --role button --name "Stop Foundry"
lobby-verify browser click --role button --name "Nobody is, stop"
lobby-verify browser expect --role status --text "Foundry is shutting down."
lobby-verify browser expect --role heading --name "Your party"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry is stopped"
lobby-verify browser expect --role heading --name "Your party"
STARTS="$(grep -c '"/server/start"' "$(lobby-verify where)/foundry-stand-in.log" || true)"
STOPS="$(grep -c '"/server/stop"' "$(lobby-verify where)/foundry-stand-in.log" || true)"
lobby-verify http GET /api/foundry/party --as-browser --expect-status 200
lobby-verify file foundry-stand-in.log --match '"/server/start"' --count "$STARTS"
lobby-verify file foundry-stand-in.log --match '"/server/stop"' --count "$STOPS"
lobby-verify file foundry-stand-in.log --match '"/parties/test-world"'
lobby-verify browser click --role button --name "Start Foundry"
lobby-verify browser expect --role status --text "Foundry is starting."
lobby-verify browser expect --role heading --name "Your party"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry is responding"
lobby-verify browser expect --role heading --name "Your party"
```

- **Clearing the campaign removes the strip** (`fd-party`). Setting Campaign back to **None** removes **Your party** on the next read while leaving the recap alone.

```sh
become owner@example.test
lobby-verify browser open /lobby/admin
lobby-verify browser select --role combobox --name "Campaign" --in "region=Foundry recap" --option "None"
lobby-verify browser click --role button --name "Save group" --in "region=Foundry recap"
lobby-verify browser expect --role status --text "Group saved."
become marlow@example.test
lobby-verify browser expect --role heading --name "Your party" --absent --timeout 600
lobby-verify browser expect --role heading --name "Previously on…"
```

- **The group fails to load** (`fd-recap-fail`, `fd-recap-write`). Rowan can still check the server, join, read the card and edit the draft. Only the group's **Check again** should restore the roster.

```sh
curl -fsS -X POST "$CF/cdn-cgi/stand-in/group-page?status=502"
become rowan@example.test
lobby-verify browser expect --role paragraph --text "We couldn't read the group just now." --in "region=Group settings"
lobby-verify browser expect --role textbox --name "Group name" --absent
lobby-verify browser click --role button --name "Check again" --in "region=Check availability"
lobby-verify browser expect --role button --name "Stop Foundry"
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify browser expect --role definition --text "Who drew the map" --in "region=Previously on…"
lobby-verify browser expect --role textbox --name "Open question" --value "Who drew the map, and why was it left in the bell?"
lobby-verify http GET /api/foundry/recap --as-browser --expect-status 200 --expect-body '"writer":true,"admin":true'
lobby-verify browser fill --role textbox --name "Open question" --value "Who drew the map on the back of the bell?"
lobby-verify browser expect --role paragraph --text "Draft saved."
curl -fsS -X POST "$CF/cdn-cgi/stand-in/group-forwarded"
lobby-verify browser click --role button --name "Check again" --in "region=Group settings"
lobby-verify browser expect --role checkbox --name "rowan@example.test" --state unchecked --in "region=Group settings"
lobby-verify browser expect --role textbox --name "Open question" --value "Who drew the map on the back of the bell?"
```

- **Publish outside the group** (`fd-recap-write`, `fd-party`). Leave the campaign choice open while publishing. Save it, check the party on return, then withdraw and publish again. The group answer must omit the story and the world ID.

```sh
lobby-verify browser select --role combobox --name "Campaign" --option "The Test Campaign"
lobby-verify browser click --role button --name "Publish these changes"
lobby-verify browser expect --role definition --text "Who drew the map on the back" --count 2
lobby-verify browser expect --role combobox --name "Campaign" --value "The Test Campaign"
lobby-verify browser click --role button --name "Save group"
lobby-verify browser expect --role status --text "Group saved." --in "region=Group settings"
lobby-verify http GET /api/foundry/recap/group --as-browser --expect-status 200 --save admin-group.json
lobby-verify file http/admin-group.json --match '"campaign":"The Test Campaign"'
lobby-verify file http/admin-group.json --match "test-world" --none
lobby-verify file http/admin-group.json --match "Who drew" --none
lobby-verify browser return
lobby-verify browser expect --role paragraph --text "Brindle Oakhollow" --in "region=Your party"
lobby-verify browser click --role button --name "Withdraw"
lobby-verify browser click --role button --name "Yes, withdraw"
lobby-verify browser expect --role paragraph --text "No card is published." --in "region=Group settings"
lobby-verify browser expect --role heading --name "Previously on…" --absent
lobby-verify browser click --role button --name "Publish session 11"
lobby-verify browser expect --role paragraph --text "A card is published." --in "region=Group settings"
become marlow@example.test
lobby-verify browser expect --role definition --text "Who drew the map on the back" --count 1
```

- **The publisher loses admin access** (`fd-revoked`, `fd-recap`). Rowan keeps Foundry. The card comes down for Marlow, the roster disappears and Juniper keeps the shared draft. Publish it again as Juniper.

```sh
become rowan@example.test
lobby-verify browser expect --role checkbox --name "juniper@example.test" --in "region=Group settings"
lobby-verify cli -- site member add rowan@example.test foundry
lobby-verify browser return
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify browser expect --role button --name "Stop Foundry" --absent
lobby-verify browser expect --role heading --name "Previously on…" --absent
lobby-verify browser expect --role heading --name "Your party" --absent
lobby-verify browser expect --role textbox --name "Open question" --absent
no_settings
become marlow@example.test
lobby-verify http GET /api/foundry/recap --as-browser --expect-status 200 --save after-revocation.json
cmp "$(lobby-verify where)/http/no-card.json" "$(lobby-verify where)/http/after-revocation.json"
lobby-verify browser expect --role heading --name "Previously on…" --absent
become juniper@example.test
lobby-verify browser expect --role textbox --name "Open question" --value "Who drew the map on the back of the bell?"
lobby-verify browser click --role button --name "Publish session 11"
lobby-verify browser expect --role heading --name "Previously on…"
```

- **Out of reach** (`fd-campaign`, `fd-count`, `fd-recap`). Do this last. It stops the Foundry stand-in, which the run can't start again, so `lobby-verify doctor` fails after it. The stale card loses its campaign, count and Stop control. A fresh page has no count either. The recap stays.

```sh
curl -fsS -X POST "$FD/cdn-cgi/stand-in/users/2"
curl -fsS -X POST "$FD/cdn-cgi/stand-in/world/test-world"
become gm@example.test
lobby-verify browser expect --role paragraph --text "Open now: The Test Campaign"
lobby-verify browser expect --role paragraph --text "Foundry reports 2 connected."
lobby-verify browser expect --role button --name "Stop Foundry"
kill "$(node -p 'require(process.argv[1]).foundry.pid' "$(lobby-verify where)/run.json")"
lobby-verify browser click --role button --name "Check again"
lobby-verify browser expect --role paragraph --text "Foundry was responding"
lobby-verify browser expect --text "Open now:" --absent
lobby-verify browser expect --text "Foundry reports" --absent
lobby-verify browser expect --role button --name "Stop Foundry" --absent
lobby-verify browser expect --role link --name "Open Foundry"
lobby-verify browser expect --role definition --text "Who drew the map"
lobby-verify browser open /foundry
lobby-verify browser expect --role paragraph --text "We can't check Foundry right now"
lobby-verify browser expect --text "Foundry reports" --absent
lobby-verify browser expect --role definition --text "Who drew the map"
```

- **Proof.** For each action, report its control and the files of the action and the check after it. Use `foundry-stand-in.log` for the server and party. For the recap, report the group, draft and card answers and both comparisons to `no-card.json`.

## Gotchas

- This browser can show the selected message. It cannot verify a phone’s share sheet or a successful clipboard write.
- The stand-in is not the controller, and nothing here reaches the Foundry host. The real controller is the foundry repo's, and its own verification skill drives it. `--foundry-backend` names one you already run on this computer. Doctor then checks only that it answers, and warns that whatever that program can reach, the run can change.
- `browser fill` can't set a date field. The recipe reaches the date with Tab and types its digits with `browser press`, month first.
- On the Access stand-in, `me-page?status=502` returns an error page for `/api/me` until `me-forwarded`. Likewise, `POST /cdn-cgi/stand-in/recap-page?status=502`, `draft-page?status=502` and `group-page?status=502` answer the recap, draft and group routes with an error page until `recap-forwarded`, `draft-forwarded` and `group-forwarded`. The site never sees those requests. Its own answers for a record it can't read are `internal/recap`'s tests.
- A recap that never answers ends in the same note after 12 seconds, and a Member who stops being the writer loses that part of the page. The recipe drives neither. `web/src/foundry/recapRequests.test.ts` and `recap.test.ts` do.
- `Open Foundry` leads to an invented address, and the browser cannot follow it. Check its address.
- On the Foundry stand-in, `POST /cdn-cgi/stand-in/world/test-world` opens the invented campaign. Other valid IDs have no name. Use `none` to clear the ID. A new start clears it too. A no-world sample takes precedence over the ID.
- Only the stand-in accepts `POST /cdn-cgi/stand-in/no-world/true` and `/cdn-cgi/stand-in/no-world/false`. They set and clear the sample. The flag appears on ready status reads unless the count is positive.
- On the Foundry stand-in only, `POST /cdn-cgi/stand-in/users/<n>` sets the count to a number such as `2`, `1` or `0`. Use `none` to clear it. Each answers `204`. The next status check picks up the change.
- On the Foundry stand-in only, `POST /cdn-cgi/stand-in/started-at/2026-12-24T02:02:00Z` sets when the host came on, and `/cdn-cgi/stand-in/idle-stop-at/2026-12-24T06:40:00Z` sets the idle stop. `none` clears either. Each answers `204`, and `400` to anything but a UTC time in whole seconds. Only the admin route gives the idle stop, and only while the server responds with nobody connected. The next start sets its own start time and clears the idle stop.
- On the Foundry stand-in only, `POST /cdn-cgi/stand-in/keep-on/<mode>` sets how a keep-on answers. `contract`, the default, answers as the controller does: where the admin status has an idle stop, `200` with one an hour after the request, and `409` `not_idle` otherwise. `refuse` is `409` `not_idle` whatever the state, `fail` is `503` `keep_on_failed`, `silent` never answers, so the site gives up after its own 7 seconds, and `missing` is the `404` of a controller without the route. Each answers `204`, and a start goes back to `contract`.
- On the Foundry stand-in only, `POST /cdn-cgi/stand-in/last-run/<start>`, `<start>/<stop>` or `<start>/<stop>/<cause>` sets the last run. The times are UTC in whole seconds, and the cause is `idle` or `lobby`. `none` clears it, and so does the next start. Each answers `204`, and `400` to anything else, including a stop before its start. The stand-in gives the run only while stopped, and only on the admin route.
- `POST /cdn-cgi/stand-in/last-run-leak/true` is a deliberate fault. The stand-in’s player route then gives the last run too, so that a check can see the site take it out. Set it back to `false` straight after.
- On the Foundry stand-in only, `POST /cdn-cgi/stand-in/party/<mode>` switches what `GET /parties`, `GET /parties/{world}` and `GET /parties/{world}/{export}/portraits/{id}` answer: `default` (four invented characters, one without a portrait, two with companions), `one` (one character), `empty` (empty party), `none` (no export), `malformed` (invalid export payload), `fail` (`503 unavailable`), `broken-portrait` (`m1` portrait returns `404`), or `long` (80-character name and summary). Each mode with an export uses its own export ID and draws 384 by 384 JPEGs in code. Party reads never change host state.
- The stand-in moves a start or a stop on with each status check that names a Member. The page makes one every 10 seconds while one is under way, so `Check again` can find it already done.
- The stand-in never answers `unresponsive`, `unknown` or a failed stop. The controls guard supplies a failed stop and a 409 for an offline agent in the browser. The starting refusal above comes from the stand-in.
- The stand-ins are not what they stand in for. Name the ones `lobby-verify doctor` lists when you report.
