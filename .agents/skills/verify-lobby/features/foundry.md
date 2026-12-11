# Foundry and Foundry Admin

A Member with the Foundry grant sees whether Foundry is up and opens it. A Member with the Foundry Admin grant starts it, and stops it once they say nobody is playing.

## Sub-features

- `fd-status` shows the server's state and the way in.
- `fd-start` starts a stopped server from Foundry Admin, and both pages show it responding.
- `fd-stop` asks whether anyone is playing, sends nothing until it is answered, and then stops the server.
- `fd-player` shows the player page no Start while the server is stopped and no Stop while it runs.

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
- **Start.** Run `lobby-verify browser open /foundry/admin` and `lobby-verify browser click --role button --name "Start Foundry"`. The requests line shows `202 POST /api/foundry/server/start`. Run `lobby-verify browser expect --role status --text "Foundry is starting."`, `lobby-verify browser click --role button --name "Check again"`, `lobby-verify browser click --role button --name "Check again"` and `lobby-verify browser expect --role paragraph --text "Foundry is responding"`. The backend was asked in the Member's name: `lobby-verify file foundry-stand-in.log --match '"path":"/server/start"' --match '"member":"gm@example.test"'`. The player page agrees, and offers no Stop: `lobby-verify browser open /foundry`, `lobby-verify browser expect --role paragraph --text "Foundry is responding"`, `lobby-verify browser expect --role button --name "Stop Foundry" --absent --timeout 1000` and `lobby-verify browser expect --role button --text "Stop" --absent --timeout 1000`.
- **Stop asks first.** Run `lobby-verify browser open /foundry/admin`, `lobby-verify browser click --role button --name "Stop Foundry"` and `lobby-verify browser expect --text "Is anyone playing or preparing a game in Foundry?"`. Keep it running: `lobby-verify browser click --role button --name "Keep it running"`. Nothing was sent: `lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --none`.
- **Stop.** Control, on the page that offers it: `lobby-verify browser expect --role button --name "Stop Foundry"`. Run `lobby-verify browser click --role button --name "Stop Foundry"` and `lobby-verify browser click --role button --name "Nobody is, stop"`. The requests line shows `202 POST /api/foundry/server/stop`. The backend got the Member's word: `lobby-verify file foundry-stand-in.log --match '"path":"/server/stop"' --match nobody_playing`. Run `lobby-verify browser click --role button --name "Check again"`, `lobby-verify browser click --role button --name "Check again"` and `lobby-verify browser expect --role button --name "Start Foundry"`.
- **Proof.** For each action, report its control, the files of the action and of the check after it, and the request in `foundry-stand-in.log`.

## Gotchas

- The stand-in is not the controller, and nothing here reaches the Foundry host. The real controller is the foundry repo's, and its own verification skill drives it. `--foundry-backend` names one you already run on this computer. Doctor then checks only that it answers, and warns that whatever that program can reach, the run can change.
- `Open Foundry` leads to an invented address, and the browser cannot follow it. Check its address.
- The stand-in moves a start or a stop on with each status check that names a Member. The page makes one every 10 seconds while one is under way, so `Check again` can find it already done.
- The stand-in never answers `unresponsive`, `unknown` or a failed stop, so the recipe does not drive Foundry Admin's words for them. Its 409 answers can be made by changing its server behind the page between the page's own checks, as another Member would: with Foundry Admin showing Responding, send `lobby-verify http POST /api/foundry/server/stop --as-browser --header 'Content-Type: application/json' --data '{"nobody_playing":true}'`, then `lobby-verify http GET /api/foundry/admin/server --as-browser` and `lobby-verify http POST /api/foundry/server/start --as-browser`, and press Stop Foundry and Nobody is, stop in the page. The refusal checks the status at once, which finds Foundry starting, so the refusal goes with Stop Foundry and the status line says both: `lobby-verify browser expect --role status --text "Try stopping it again in a minute. Foundry is starting."`.
- The stand-ins are not what they stand in for. Name the ones `lobby-verify doctor` lists when you report.
