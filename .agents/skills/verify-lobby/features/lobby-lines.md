# Live lines in The VIP Lobby

A Member sees one short line under a Tool's name in The VIP Lobby: which Minecraft Worlds are running, whether Foundry is up, and the next game of their Remembered teams. The Tools come first and the lines fill in after them. A Tool whose backend can't say keeps its tile as it was.

## Sub-features

- `lines-show` puts each Tool's line under its name, in place of a tagline.
- `lines-soccer` shows the next game once the Member remembers a Team, and `LINK. PLAN. SCORE` before that.
- `lines-spoken` says each Tool's name and line in one hidden status, once.
- `lines-granted` has no line for a Tool the Member was not given, on the page or in the answer.
- `lines-return` asks again when the page is shown again.
- `lines-stalled` shows the Tools at once while a backend doesn't answer, then the other Tools' lines, and still opens the Tool.
- `lines-gone` takes every line away with the Tools once the person is no longer a Member, and asks for none for a Visitor.

## How to get to it (user POV)

- Sign in, or open The Lobby while signed in.
- Come back to a tab that has The VIP Lobby open.

## Driving it with lobby-verify

Preconditions:

- The run was launched with `lobby-verify launch --sign-in` and no named backend, and `lobby-verify doctor` exits 0. Its `sign-in` line reads `on, as launched`. Its `minecraft backend`, `foundry backend` and `soccer backend` lines name the skill's stand-ins: the recipe starts Foundry and pauses its backend. Never run it against a NAMED BACKEND.
- The Minecraft and Foundry recipes have not run in this run, so Creative is running and Foundry is stopped.
- `lines@example.test` is not a Member yet.

- **Control.** A Visitor gets no lines. Run `lobby-verify cli -- site member add lines@example.test soccer minecraft foundry-admin`, `lobby-verify fixture admin-only lines@example.test`, `lobby-verify browser fresh`, `lobby-verify browser open /`, `lobby-verify browser expect --role heading --name "Welcome to The Lobby"` and `lobby-verify http GET /api/lobby/glance --as-browser --expect-status 401 --expect-body '"code":"signed_out"'`. The page itself asks for none: `lobby-verify file site.log --match '"path":"/api/lobby/glance"' --match 'Mozilla/' --none`.
- **Sign in** (`lines-show`, `lines-spoken`). Run `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "lines@example.test"` and `lobby-verify browser click --role button --name "Sign in"`. The requests line shows `200 GET /api/lobby/glance` after `200 GET /api/me`. Run `lobby-verify browser expect --role paragraph --text "CREATIVE IS RUNNING" --in "region=Your Tools" --url /` and `lobby-verify browser expect --role status --text "Minecraft Launcher: Creative is running."`. Let's Plan Soccer has its tagline: `lobby-verify browser expect --role paragraph --text "LINK. PLAN. SCORE" --in "region=Your Tools"`. The lines move no focus: `lobby-verify browser expect --role heading --name "Your Tools" --state focused --absent --timeout 1000`.
- **Not given** (`lines-granted`). The fixture left Foundry Admin without Foundry, as a record from before 2026-12-25 may be, so Foundry has no line yet: `lobby-verify browser expect --role status --text "Foundry" --absent --timeout 1000` and `lobby-verify http GET /api/lobby/glance --as-browser --expect-status 200 --expect-body '{"lines":{"minecraft":"Creative is running"}}'`. Its backend was not asked for this Member: `lobby-verify file foundry-stand-in.log --match '"method":"GET"' --match '"path":"/server"' --none`.
- **Given, and coming back** (`lines-return`). The Owner gives Foundry while the page is open. Run `lobby-verify cli -- site member add lines@example.test soccer minecraft foundry foundry-admin` and `lobby-verify browser return`. The requests line shows `200 GET /api/me` and `200 GET /api/lobby/glance`. Run `lobby-verify browser expect --role status --text "Foundry: Off. Minecraft Launcher: Creative is running."` and `lobby-verify browser expect --role paragraph --text "OFF" --in "region=Your Tools"`.
- **A change while away** (`lines-return`). Foundry starts from another page, which this request stands in for. Run `lobby-verify http POST /api/foundry/server/start --as-browser --expect-status 202`. The page still says what it read: `lobby-verify browser expect --role status --text "Foundry: Off."`. Run `lobby-verify browser return` and `lobby-verify browser expect --role status --text "Foundry: Starting."`. The line's question names no Member, so it moves the start on for nobody: run `lobby-verify browser return` again, then `lobby-verify browser expect --role status --text "Foundry: Starting."` and `lobby-verify file foundry-stand-in.log --match '"method":"GET"' --match '"path":"/server"' --last '"member":""'`.
- **Remember a Team** (`lines-soccer`). Run `lobby-verify browser open /soccer`, `lobby-verify browser fill --role textbox --name "Team name" --value "rovers"`, `lobby-verify browser click --role button --name "Search"`, `lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 910101"`, `lobby-verify browser click --role button --name "Remember 1 selected team" --in "region=Selected teams"` and `lobby-verify browser expect --role status --text "Remembered 1 Team."`. Run `lobby-verify browser open /`, `lobby-verify browser expect --role status --text "Let's Plan Soccer: Next game"`, `lobby-verify browser expect --role paragraph --text "NEXT GAME" --in "region=Your Tools"` and `lobby-verify browser expect --role paragraph --text "LINK. PLAN. SCORE" --absent --timeout 1000`. The line's day, time and field are the first game under **Remaining games** when that Team is chosen on `/soccer`.
- **Whole page.** Run `lobby-verify browser snapshot --full-page`. The lines sit inside their tiles, and the tiles of a row are the same height.
- **A backend that doesn't answer** (`lines-stalled`). Pause Foundry's stand-in: `kill -STOP "$(node -p 'require(process.argv[1]).foundry.pid' "$(lobby-verify where)/run.json")"`. Like a fixture, this is not a person's path. Run `lobby-verify browser open /`. The requests line shows `200 GET /api/me` and no `/api/lobby/glance`, which has not answered yet. The Tools are there without lines: `lobby-verify browser expect --role link --name "Open Foundry" --in "region=Your Tools"` and `lobby-verify browser expect --role status --text "Minecraft Launcher:" --absent --timeout 500`. The site answers at six seconds with the lines it has: `lobby-verify browser expect --role status --text "Minecraft Launcher: Creative is running." --timeout 10000` and `lobby-verify browser expect --role status --text "Foundry:" --absent --timeout 500`. Open still works: `lobby-verify browser click --role link --name "Open Foundry"` and `lobby-verify browser expect --role heading --name "Foundry" --url /foundry`. Let the stand-in go on: `kill -CONT "$(node -p 'require(process.argv[1]).foundry.pid' "$(lobby-verify where)/run.json")"`, `lobby-verify browser open /` and `lobby-verify browser expect --role status --text "Foundry:"`.
- **Removed** (`lines-gone`). The Owner removes the Member while the page is open. Run `lobby-verify cli -- site member remove lines@example.test` and `lobby-verify browser return`. The requests line shows `200 GET /api/me` and no `/api/lobby/glance`. Run `lobby-verify browser expect --role heading --name "Welcome to The Lobby"`, `lobby-verify browser expect --text "NEXT GAME" --absent --timeout 1000` and `lobby-verify http GET /api/lobby/glance --as-browser --expect-status 401 --expect-body '"code":"signed_out"'`.
- **Proof.** For `lines-show` and `lines-soccer`, report the files of Sign in, Remember a Team and Whole page. For `lines-granted`, report the saved answer and the stand-in's log. For `lines-stalled`, report the files of the page before and after the six seconds and the page Open led to, and say that Foundry's stand-in was paused. For `lines-return` and `lines-gone`, report the files after each `return`.

## Gotchas

- The visible line is in capitals, as `CREATIVE IS RUNNING`, and `--text` matches capitals. The status keeps the words as the site sends them.
- The check that Foundry's backend was not asked, and the one that no browser asked for lines, hold only the first time, in a run where no Member with Foundry has opened The VIP Lobby.
- If a step stops while Foundry's stand-in is paused, run `kill -CONT "$(node -p 'require(process.argv[1]).foundry.pid' "$(lobby-verify where)/run.json")"` before anything else: `lobby-verify cleanup` cannot stop a paused stand-in.
- Foundry is left running, and `lines@example.test` is gone. Run the Foundry recipe in a run of its own.
- The recipe does not cover a phone's width, larger text, or that nothing moves above 35rem when the lines arrive. The page's least width and its targets are in `lobby-verify guards`. Compare the tiles' places with and without lines yourself after a change to them.
- Game times are invented. That a real World, Foundry or league game reads as it should is for the deployed site.
