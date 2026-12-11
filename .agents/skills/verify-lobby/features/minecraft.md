# Minecraft Launcher and Minecraft Admin

A Member with the Minecraft grant sees each World's status, starts a stopped World, and stops a ready one when nobody is playing. A Member with the Minecraft Admin grant switches mods, and changes the allowlist, the operators and the backups.

## Sub-features

- `mc-status` shows each World with its state and its address.
- `mc-join` chooses a device from a radio group, and names each Copy button by its own words first.
- `mc-start` starts a stopped World, and shows it ready once the backend says so.
- `mc-stop` stops a World after a confirmation.
- `mc-stop-refused` says someone is playing, and changes nothing.
- `mc-mods` switches a mod for one World.
- `mc-players` adds and removes a player, and says when no account has the name.
- `mc-operators` makes a player an operator.
- `mc-restore` restores a backup of a stopped World after a confirmation.

## How to get to it (user POV)

- Choose `Open Minecraft Launcher` or `Open Minecraft Admin` in The VIP Lobby.
- Open `/minecraft` or `/minecraft/admin`, signed in.

## Driving it with lobby-verify

Preconditions:

- The run was launched with `lobby-verify launch --sign-in` and no `--minecraft-backend`, and `lobby-verify doctor` exits 0. Its `sign-in` line reads `on, as launched`.
- Its `minecraft backend` line names the skill's stand-in. Never run this recipe against a NAMED BACKEND: it starts and stops Worlds, changes players and restores a backup, and the checks of the stand-in's log fail there, because there is no such log. It holds two Worlds: Survival, stopped, and Creative, ready with someone playing. VerifyPlayer is on the allowlist, and no account is named NobodyByThatName.
- `miner@example.test` is not a Member yet, and no Minecraft step has run in this run.

- **Control.** miner@example.test is a Member, and the browser is nobody's. Run `lobby-verify cli -- site member add miner@example.test minecraft minecraft-admin`, `lobby-verify browser fresh` and `lobby-verify browser open /minecraft`, then `lobby-verify browser expect --role alert --text "Sign in to use the Minecraft Launcher."`.
- **Sign in.** Press Sign in, say who is signing in, and come back to the page. Run `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "miner@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role button --name "Start Survival" --url /minecraft` and `lobby-verify browser expect --role button --name "Stop Creative"`.
- **Join.** The device choice is a radio group: `lobby-verify browser expect --role radio --name "Java Edition" --state checked`. Each Copy button's name starts with its own words: `lobby-verify browser expect --role button --name "Copy address, Java, Creative"`. Run `lobby-verify browser click --role radio --name "Bedrock"`, `lobby-verify browser expect --role radio --name "Bedrock" --state checked` and `lobby-verify browser expect --role button --name "Copy port, Creative"`.
- **Start.** First the control: `lobby-verify file minecraft-stand-in.log --match '"path":"/server/start"' --none`. Run `lobby-verify browser click --role button --name "Start Survival"`. The requests line shows `202 POST /api/minecraft/server/start`. Run `lobby-verify browser expect --role button --name "Stop Survival" --timeout 20000`: the page asks again every 5 seconds until the World is ready. The backend was asked for that World, in the Member's name: `lobby-verify file minecraft-stand-in.log --match '"path":"/server/start"' --match '"member":"miner@example.test"' --match survival`.
- **Stop refused.** Run `lobby-verify browser click --role button --name "Stop Creative"`, `lobby-verify browser expect --text "Stop Creative? It stops only if nobody is playing in it."`, `lobby-verify browser click --role button --name "Stop Creative"` (the question's own button, in the first one's place) and `lobby-verify browser expect --role status --text "Someone is still playing in Creative. Ask them to leave first."`. The requests line shows `409 POST /api/minecraft/server/stop`. The World is as it was: `lobby-verify browser expect --role button --name "Stop Creative"`.
- **Stop.** First the control, that a press alone sends nothing: `lobby-verify browser click --role button --name "Stop Survival"` and `lobby-verify file minecraft-stand-in.log --match '"path":"/server/stop"' --match survival --none`. Run `lobby-verify browser click --role button --name "Stop Survival"` again, which is now the question's own button. The requests line shows `202 POST /api/minecraft/server/stop`. Run `lobby-verify browser expect --role button --name "Start Survival" --timeout 20000`.
- **Mods.** Run `lobby-verify browser open /minecraft/admin`, `lobby-verify browser expect --role switch --name "Stand-in Builder in Survival" --state checked` and `lobby-verify browser click --role switch --name "Stand-in Builder in Survival"`. The requests line shows `200 POST /api/minecraft/mods`. Run `lobby-verify browser expect --role status --text "Stand-in Builder is off in Survival from its next start."`, `lobby-verify browser open /minecraft/admin` and `lobby-verify browser expect --role switch --name "Stand-in Builder in Survival" --state unchecked`. Creative keeps it: `lobby-verify browser expect --role switch --name "Stand-in Builder in Creative" --state checked`.
- **Players.** Run `lobby-verify browser fill --role textbox --name "Java account name" --value "NobodyByThatName"`, `lobby-verify browser click --role button --name "Add player"` and `lobby-verify browser expect --role status --text "No Java account is named NobodyByThatName."`. Control: `lobby-verify browser expect --role button --name "Remove SecondPlayer" --absent --timeout 1000`. Run `lobby-verify browser fill --role textbox --name "Java account name" --value "SecondPlayer"`, `lobby-verify browser click --role button --name "Add player"` and `lobby-verify browser expect --role button --name "Remove SecondPlayer"`.
- **Operators.** Control, on the page: `lobby-verify browser expect --role button --name "Remove SecondPlayer as an operator in Survival" --absent --timeout 1000`. Run `lobby-verify browser select --role combobox --name "Player to make an operator in Survival" --option "SecondPlayer (Java)"`, `lobby-verify browser click --role button --name "Make operator" --nth 1`, `lobby-verify browser expect --role status --text "SecondPlayer is an operator in Survival."` and `lobby-verify browser expect --role button --name "Remove SecondPlayer as an operator in Survival"`.
- **A player off the allowlist is no operator.** Control: `lobby-verify http GET /api/minecraft/admin/operators --as-browser --expect-status 200 --expect-body '"name":"SecondPlayer"'`. Run `lobby-verify browser click --role button --name "Remove SecondPlayer"` and `lobby-verify browser click --role button --name "Yes, remove"`, then `lobby-verify browser expect --role status --text "SecondPlayer is off the allowlist."`, `lobby-verify browser open /minecraft/admin` and `lobby-verify browser expect --role button --name "Remove SecondPlayer as an operator in Survival" --absent --timeout 1000`. A second view: `lobby-verify http GET /api/minecraft/admin/operators --as-browser --expect-status 200 --expect-body '{"id":"survival","operators":[]}'`.
- **Remove a player.** Run `lobby-verify browser click --role button --name "Remove VerifyPlayer"`. Nothing is removed until it is confirmed: `lobby-verify file minecraft-stand-in.log --match 'remove' --match VerifyPlayer --none`. Run `lobby-verify browser click --role button --name "Yes, remove"`, `lobby-verify browser expect --role status --text "VerifyPlayer is off the allowlist."` and `lobby-verify browser expect --role button --name "Remove VerifyPlayer" --absent --timeout 1000`.
- **Restore.** Run `lobby-verify browser click --role button --name "Show backups of Survival"`, `lobby-verify browser click --role button --text "Restore the backup"` and, as the control, `lobby-verify file minecraft-stand-in.log --match '"path":"/server/restore"' --none`. Run `lobby-verify browser click --role button --name "Yes, restore"`. The requests line shows `202 POST /api/minecraft/admin/restore`. Run `lobby-verify browser expect --role status --text "Restoring Survival."` and `lobby-verify file minecraft-stand-in.log --match '"path":"/server/restore"' --match 20261016T031500Z`.
- **Proof.** For each action, report its control, the files of the action and of the check after it, and the request in `minecraft-stand-in.log`.

## Gotchas

- The stand-in is not the Launcher. The recipe shows what the pages and the site ask for and what they do with the answers. The real Launcher is the minecraft repo's, and its own verification skill drives it. `--minecraft-backend` names one you already run on this computer. Doctor then checks only that it answers, and warns that whatever that program can reach, the run can change.
- The stand-in moves a start or a stop on with each status check that names a Member. An `http GET /api/minecraft/server --as-browser` in between is one of them.
- The `/mods` and Minecraft Admin requests name no Member to the backend, on purpose.
- A slow start, `failed`, `maintenance`, `unknown`, Bedrock players and removing an operator are not driven.
- The stand-ins are not what they stand in for. Name the ones `lobby-verify doctor` lists when you report.
