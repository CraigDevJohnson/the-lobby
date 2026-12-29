# Let's Plan Soccer for a Member

A Member with the soccer grant has My calendar on Let's Plan Soccer: the Teams the site remembers for them. A Member who still has an old Member link can keep reading it in a calendar app, and can stop it.

## Sub-features

- `mine-signin-keeps` brings the Teams and checked games a Visitor chose back after Sign in, once, and remembers none of them.
- `mine-signin-team-link` signs in from a Team link and comes back to the same Teams and checked games, with none remembered.
- `mine-remember` remembers a chosen Team from Selected teams, which is still there on the next visit.
- `mine-choose` chooses a Remembered team into Selected teams.
- `mine-choose-all` chooses every Remembered team at once with Choose these teams.
- `mine-choose-previous` also chooses the Team of the Session before when it has a game still to play, says so, and leaves it out when its games are over or the league has dropped it. When that Team can't be read, the page says so and offers Retry.
- `mine-ten` remembers ten Teams, refuses an eleventh on the screen and at the route, and serves every Team from an old Member link.
- `mine-choose-ten` loads the games of all ten Remembered teams within the page's five-slot budget after one press of **Choose these teams**.
- `mine-forget` forgets a Team, with focus on Remembered teams and not on another Team's Forget.
- `mine-next-session` remembers next Session's Team from an ended Session's notice, with focus on the line that says so.
- `mine-private` gives a Member's calendar to nobody else: not to a Visitor, and not to another Member who has the soccer grant.
- `mine-link` serves the Member's calendar to a calendar app that has an old Member link, and logs no secret.
- `mine-link-empty` serves an empty calendar, and no error, when the league knows none of the Member's Teams any more, and when they remember none.
- `mine-link-follow` moves a Remembered team on when its Session has ended and the backend finds one clear match.
- `mine-link-stop` stops an old Member link after a confirmation, and keeps the Remembered teams.
- `mine-calendar-retry` offers Retry Google Calendar or Retry iCloud Calendar under Remembered teams when that status check fails, and recovers it with one retry while keeping the chosen Teams, checked games, the other calendar and the calendar choice. A calendar that answers it is turned off offers no retry.
- `mine-connected` shows how a Connected calendar fits on the page with an invented Google or iCloud status.

## How to get to it (user POV)

- Choose `Open Let's Plan Soccer` in The VIP Lobby, or open `/soccer` while signed in.
- Press `Sign in` on `/soccer`.
- Keep a Member link from before 2026-11-25 in a calendar app.

## Driving it with lobby-verify

Preconditions:

- The run was launched with `lobby-verify launch --sign-in`, and `lobby-verify doctor` exits 0. Its `sign-in` line reads `on, as launched`.
- Its `soccer backend` line names the skill's stand-in. The Teams are the ones in [Let's Plan Soccer](./lets-plan-soccer.md).
- `player@example.test` and `other@example.test` are not Members yet.

- **Control.** player@example.test is a Member, and the browser is nobody's. Run `lobby-verify cli -- site member add player@example.test soccer`, `lobby-verify browser fresh` and `lobby-verify browser open /soccer`, then `lobby-verify browser expect --role region --name "Remembered teams" --absent --timeout 1000` and `lobby-verify http GET /api/soccer/me --as-browser --expect-status 401 --expect-body '"code":"signed_out"'`.
- **Sign in.** Press Sign in, say who is signing in, and come back to the page. Run `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "player@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role region --name "Remembered teams" --url /soccer`, `lobby-verify browser expect --text "Boise · Signed in"` and `lobby-verify browser expect --role button --name "Sign out"`.
- **Remember control.** Run `lobby-verify browser fill --role textbox --name "Team name" --value "rovers"`, `lobby-verify browser click --role button --name "Search"` and `lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 910101"`. The Team is chosen, not remembered: `lobby-verify browser expect --role button --name "Forget Verify Rovers" --absent --timeout 1000` and `lobby-verify http GET /api/soccer/me --as-browser --expect-status 200 --expect-body '{"teams":[]}'`. The backend has not been asked: `lobby-verify file soccer-stand-in.log --match '"path":"/schedule' --none`.
- **Remember.** Remember sits under Selected teams. Run `lobby-verify browser click --role button --name "Remember 1 selected team" --in "region=Selected teams"`. The requests line shows `200 POST /api/soccer/me/teams`. Run `lobby-verify browser expect --role status --text "Remembered 1 Team."`, `lobby-verify browser expect --role heading --name "Selected teams" --state focused`, `lobby-verify browser expect --text "Remembered" --in "region=Selected teams"`, `lobby-verify file soccer-stand-in.log --match '"path":"/schedule?team=910101"'`, then visit again: `lobby-verify browser open /soccer` and `lobby-verify browser expect --role button --name "Forget Verify Rovers" --in "region=Remembered teams"`.
- **Choose.** Nothing is chosen on the new visit: `lobby-verify browser expect --role region --name "Selected teams" --absent --timeout 1000`. Run `lobby-verify browser click --role button --name "Choose : Verify Rovers, Team ID 910101"`. The requests line shows `200 GET /api/soccer/teams/910101?last_known=true`. Run `lobby-verify browser expect --role status --text "Verify Rovers added with 5 games."`, `lobby-verify browser expect --role region --name "Selected teams"`, `lobby-verify browser expect --role button --name "Remembered teams · 1 of 10" --state collapsed`, `lobby-verify browser click --role button --name "Remembered teams · 1 of 10"` and `lobby-verify browser expect --role paragraph --text "Added" --in "region=Remembered teams"`.
- **Somebody else.** Another Member with the same grant looks, in a browser of their own. Run `lobby-verify cli -- site member add other@example.test soccer`, `lobby-verify browser fresh`, `lobby-verify browser open /soccer`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "other@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role region --name "Remembered teams" --url /soccer`, `lobby-verify browser expect --role button --name "Forget Verify Rovers" --absent --timeout 1000` and `lobby-verify http GET /api/soccer/me --as-browser --expect-status 200 --expect-body '{"teams":[]}'`. They cannot take it away either: `lobby-verify http DELETE /api/soccer/me/teams/910101 --as-browser --expect-status 200 --expect-body '{"teams":[]}'`. Come back as the first Member, who still has it: `lobby-verify browser fresh`, `lobby-verify browser open /soccer`, `lobby-verify browser click --role link --name "Sign in"`, `lobby-verify browser fill --role textbox --name "Email" --value "player@example.test"` and `lobby-verify browser click --role button --name "Sign in"`, then `lobby-verify browser expect --role button --name "Forget Verify Rovers" --in "region=Remembered teams"`.
- **Member link control.** Nothing to stop yet, and nothing fetched: `lobby-verify browser expect --role button --name "Stop old Member link..." --absent --timeout 1000` and `lobby-verify file soccer-stand-in.log --match '"path":"/feeds"' --none`.
- **Fixture.** The site no longer makes Member links, so the helper writes the two records of one straight into the table stand-in. Run `lobby-verify fixture member-link player@example.test`, `lobby-verify browser open /soccer` and `lobby-verify browser expect --role button --name "Stop old Member link..."`. This step proves nothing by itself.
- **A calendar app fetches it.** Run `lobby-verify http GET "$(cat "$(lobby-verify where)/member-link.route")" --expect-status 200 --expect-header "Content-Type: text/calendar; charset=utf-8" --expect-body "X-TEAMS:910101"`. The site asked the backend for exactly the Remembered team: `lobby-verify file soccer-stand-in.log --match '"path":"/feeds"' --match 910101`. The log keeps the route and not the secret: `lobby-verify file site.log --match '"path":"/soccer/link/member/{secret}"' --match '"status":200'`, and the secret is in neither log: `lobby-verify file site.log --match "$(basename "$(cat "$(lobby-verify where)/member-link.route")" .ics)" --none` and `lobby-verify file access-stand-in.log --match "$(basename "$(cat "$(lobby-verify where)/member-link.route")" .ics)" --none`.
- **Follow.** A Session ends. The fixture makes the Remembered team one from an ended Session: `lobby-verify fixture member-link player@example.test 900101`. First the control: `lobby-verify browser open /soccer`, `lobby-verify browser expect --text "Previous Session" --absent --timeout 1000` and `lobby-verify browser expect --text "900101" --in "region=Remembered teams"`. A calendar app fetches the new link: `lobby-verify http GET "$(cat "$(lobby-verify where)/member-link.route")" --expect-status 200 --expect-body "X-TEAMS:910101"`. The site kept the Team the backend moved on to: `lobby-verify browser open /soccer` and `lobby-verify browser expect --text "Previous Session" --in "region=Remembered teams"`. The calendar keeps the games of the Session before beside the new ones: `lobby-verify http GET "$(cat "$(lobby-verify where)/member-link.route")" --expect-status 200 --expect-body "LOCATION:Field 8" --save followed.ics` and `lobby-verify file http/followed.ics --match BEGIN:VEVENT --count 6`.
- **Choose once the Session before is over** (`mine-choose-previous`). All of 900101's games are played. Run `lobby-verify browser click --role button --name "Choose : Verify Rovers, Team ID 910101"`. The requests line shows `200 GET /api/soccer/teams/910101?last_known=true` and `200 GET /api/soccer/teams/900101?last_known=true`. Only the newest Team is chosen: `lobby-verify browser expect --role status --text "Verify Rovers added with 5 games."` and `lobby-verify browser expect --role button --name "Remove Verify Rovers" --in "region=Selected teams" --count 1`.
- **A Team that is gone.** The fixture makes the Remembered team one the league does not know: `lobby-verify fixture member-link player@example.test 900999`. The calendar app is given an empty calendar, and no error that would make it keep old games: `lobby-verify http GET "$(cat "$(lobby-verify where)/member-link.route")" --expect-status 200 --expect-header "Content-Type: text/calendar; charset=utf-8" --expect-body "BEGIN:VCALENDAR" --save gone.ics` and `lobby-verify file http/gone.ics --match BEGIN:VEVENT --none`. The site keeps the Team as it was: `lobby-verify browser open /soccer` and `lobby-verify browser expect --text "900999" --in "region=Remembered teams"`.
- **Keep it.** The safe choice takes focus, and Escape backs out. Run `lobby-verify browser click --role button --name "Stop old Member link..."`, `lobby-verify browser expect --role button --name "Keep link" --state focused` and `lobby-verify browser press --key Escape`. The press's output has no requests line. Run `lobby-verify browser expect --role button --name "Stop old Member link..." --state focused`.
- **Stop it.** Run `lobby-verify browser click --role button --name "Stop old Member link..."`, `lobby-verify browser expect --role button --name "Keep link" --state focused` and `lobby-verify browser click --role button --name "Stop Member link permanently"`. The requests line shows `200 DELETE /api/soccer/me/link`. Run `lobby-verify browser expect --role status --text "Your old Member link has stopped working. Your remembered teams stay here." --state focused` and `lobby-verify browser expect --role button --name "Forget Verify Rovers"`. The calendar app is refused: `lobby-verify http GET "$(cat "$(lobby-verify where)/member-link.route")" --expect-status 404 --expect-body '"code":"invalid_link"'`.
- **Forget.** First a second Team, so a Forget button stays after the first: `lobby-verify browser fill --role textbox --name "Team name" --value "rovers"`, `lobby-verify browser click --role button --name "Search"`, `lobby-verify browser click --role button --name "Add team : Verify Rovers Two, Team ID 910201"`, `lobby-verify browser click --role button --name "Remember 1 selected team"`, `lobby-verify browser click --role button --name "Remembered teams · 2 of 10"` and `lobby-verify browser expect --role button --name "Forget Verify Rovers Two"`. Run `lobby-verify browser click --role button --name "Forget Verify Rovers"`. The requests line shows `200 DELETE /api/soccer/me/teams/900999`. Run `lobby-verify browser expect --role status --text "Verify Rovers removed from your remembered teams."` and `lobby-verify browser expect --role heading --text "Remembered teams" --state focused`: focus is not on the Forget button that stays. Forget that one too: `lobby-verify browser click --role button --name "Forget Verify Rovers Two"`, `lobby-verify browser expect --role status --text "Verify Rovers Two removed from your remembered teams."` and `lobby-verify browser expect --role heading --text "Remembered teams" --state focused`. Run `lobby-verify browser open /soccer`, `lobby-verify browser expect --role button --name "Forget Verify Rovers" --absent --timeout 1000` and `lobby-verify http GET /api/soccer/me --as-browser --expect-status 200 --expect-body '{"teams":[]}'`.
- **No Teams left.** A Member who forgets every Team and still has an old Member link. Remember one again: `lobby-verify browser fill --role textbox --name "Team name" --value "comets"`, `lobby-verify browser click --role button --name "Search"`, `lobby-verify browser click --role button --name "Add team : Verify Comets, Team ID 910102"`, `lobby-verify browser click --role button --name "Remember 1 selected team"` and `lobby-verify browser expect --role status --text "Remembered 1 Team."`. The fixture gives them a link: `lobby-verify fixture member-link player@example.test`. Control: `lobby-verify http GET "$(cat "$(lobby-verify where)/member-link.route")" --expect-status 200 --expect-body "X-TEAMS:910102"`. Run `lobby-verify browser open /soccer`, `lobby-verify browser click --role button --name "Forget Verify Comets"` and `lobby-verify browser expect --role status --text "Verify Comets removed from your remembered teams."`. The calendar app is given an empty calendar: `lobby-verify http GET "$(cat "$(lobby-verify where)/member-link.route")" --expect-status 200 --expect-body "BEGIN:VCALENDAR" --save forgotten.ics` and `lobby-verify file http/forgotten.ics --match BEGIN:VEVENT --none`. The site told the backend so: `lobby-verify file soccer-stand-in.log --match '"path":"/feeds"' --last '{\"teams\":[]}'`.
- **Next Session.** Arrive as an ended Session's notice sends a Member. Run `lobby-verify browser open "/soccer?after=900101"`, `lobby-verify browser expect --role status --text "Verify Rovers: Same name and coach as last Session"` and `lobby-verify browser click --role button --name "Remember this team : Verify Rovers, Team ID 910101"`. The requests line shows `200 POST /api/soccer/me/teams`. Run `lobby-verify browser expect --role status --text "Verify Rovers remembered for next Session."`, `lobby-verify browser expect --role button --name "Forget Verify Rovers" --in "region=Remembered teams"` and `lobby-verify browser expect --role paragraph --text "Remembered" --in "region=Next Session" --state focused`. Focus went on from the button to the line that took its place, so Tab reaches the Team's Add team: `lobby-verify browser press --key Tab` and `lobby-verify browser expect --role button --name "Add team : Verify Rovers, Team ID 910101" --state focused`. Forget it again, so the next step starts with no Remembered team: `lobby-verify browser click --role button --name "Forget Verify Rovers"`, `lobby-verify browser expect --role status --text "Verify Rovers removed from your remembered teams."` and `lobby-verify browser expect --role heading --name "Remembered teams" --state focused`.
- **Choose these teams.** Two Remembered teams, chosen in one press. Run `lobby-verify browser open /soccer`, `lobby-verify browser fill --role textbox --name "Team name" --value "rovers"`, `lobby-verify browser click --role button --name "Search"`, `lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 910101"`, `lobby-verify browser click --role button --name "Add another team"`, `lobby-verify browser fill --role textbox --name "Team name" --value "comets"`, `lobby-verify browser click --role button --name "Search"`, `lobby-verify browser click --role button --name "Add team : Verify Comets, Team ID 910102"`, `lobby-verify browser click --role button --name "Remember 2 selected teams"` and `lobby-verify browser expect --role status --text "Remembered 2 Teams."`. Visit again, with nothing chosen: `lobby-verify browser open /soccer`, `lobby-verify browser expect --role region --name "Selected teams" --absent --timeout 1000` and `lobby-verify browser click --role button --name "Choose these teams"`. Both are chosen, and the button is gone: `lobby-verify browser expect --role button --name "Remove Verify Rovers" --in "region=Selected teams"`, `lobby-verify browser expect --role button --name "Remove Verify Comets" --in "region=Selected teams"`, `lobby-verify browser expect --role button --name "Choose these teams" --absent --timeout 1000` and `lobby-verify browser expect --role button --name "Remembered teams · 2 of 10" --state focused` and `lobby-verify browser expect --role button --name "Remembered teams · 2 of 10" --state collapsed`.
- **Proof.** For `mine-remember`, report the files of Remember control and Remember, and the `/schedule` line. For `mine-choose`, report the files of Choose, and for `mine-choose-all` those of Choose these teams. For the Member link, report the fetch that worked and the one that was refused, and say that fixtures made the link and the ended Session.

## Keep the chosen Teams through sign-in

Run `mine-signin-keeps` in a fresh `lobby-verify launch --sign-in` run. Run `lobby-verify doctor` first and make sure the Access stand-in is on.

A Visitor chooses two Teams that play each other, unchecks the game on field 4, and arrives from an ended Session's notice, so the address has an `after` to keep.

```sh
lobby-verify cli -- site member add player@example.test soccer
lobby-verify browser open "/soccer?after=900101"
lobby-verify browser expect --role link --name "Sign in" --href "/signin?next=%2Fsoccer%3Fafter%3D900101"
lobby-verify browser fill --role textbox --name "Team name" --value "rovers"
lobby-verify browser click --role button --name "Search"
lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 910101" --in "region=Find a team"
lobby-verify browser click --role checkbox --text "Field 4"
lobby-verify browser fill --role textbox --name "Team name" --value "comets"
lobby-verify browser click --role button --name "Search"
lobby-verify browser click --role button --name "Add team : Verify Comets, Team ID 910102"
lobby-verify browser expect --role status --text "3 of 7 games selected"
```

Sign in. The requests line of the last click shows `303 GET /signin?next=` and `200 GET /soccer?after=900101&signin=` with a number, and no Team ID from the selection. The page then takes `signin` off its address.

```sh
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "player@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role button --name "Remember 2 selected teams" --in "region=Selected teams" --url "/soccer?after=900101"
lobby-verify browser expect --role status --text "3 of 7 games selected"
lobby-verify browser click --role button --text "Verify Rovers Stand-in Coed A" --in "region=Selected teams"
lobby-verify browser expect --role checkbox --text "Field 4 One game, also under Verify Comets" --state unchecked
lobby-verify browser expect --role checkbox --text "Field 7 One game, also under Verify Comets" --state checked
```

Nothing was remembered, and a reload brings nothing back.

```sh
lobby-verify http GET /api/soccer/me --as-browser --expect-status 200 --expect-body '{"teams":[]}'
lobby-verify file site.log --match '"method":"POST"' --match '/api/soccer/' --none
lobby-verify browser open "/soccer?after=900101"
lobby-verify browser expect --role region --name "Remembered teams"
lobby-verify browser expect --role region --name "Selected teams" --absent --timeout 1000
```

Another Visitor unchecks every game and then signs in.

```sh
lobby-verify browser fresh
lobby-verify browser open /soccer
lobby-verify browser fill --role textbox --name "Team name" --value "rovers"
lobby-verify browser click --role button --name "Search"
lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 910101"
lobby-verify browser click --role checkbox --text "Field 4"
lobby-verify browser click --role checkbox --text "Field 5"
lobby-verify browser click --role checkbox --text "Field 7"
lobby-verify browser expect --role status --text "0 of 5 games selected"
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "player@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role button --name "Remember 1 selected team" --url /soccer
lobby-verify browser expect --role status --text "0 of 5 games selected"
```

Only a press remembers the Team. This shows the earlier look in `site.log` could have found a save.

```sh
lobby-verify browser click --role button --name "Remember 1 selected team"
lobby-verify browser expect --role status --text "Remembered 1 Team."
lobby-verify file site.log --match '"method":"POST"' --match '/api/soccer/me/teams' --count 1
```

A sign-in that is left halfway replays nothing. The Visitor opens the page again in place of answering the stand-in.

```sh
lobby-verify browser fresh
lobby-verify browser open /soccer
lobby-verify browser fill --role textbox --name "Team name" --value "rovers"
lobby-verify browser click --role button --name "Search"
lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 910101"
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser expect --role heading --name "Sign in to The Lobby sign-in"
lobby-verify browser open /soccer
lobby-verify browser expect --role region --name "Find a team"
lobby-verify browser expect --role region --name "Selected teams" --absent --timeout 1000
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "player@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role region --name "Remembered teams" --url /soccer
lobby-verify browser expect --role region --name "Selected teams" --absent --timeout 1000
```

## Sign in from a Team link

Run `mine-signin-team-link` in a fresh `lobby-verify launch --sign-in` run. Run `lobby-verify doctor` first and make sure the Access stand-in is on.

A Visitor opens a link to two Teams, unchecks a game, and signs in. Each Team comes back once, with the game still unchecked and the link still in the address.

```sh
lobby-verify cli -- site member add player@example.test soccer
lobby-verify browser open "/soccer?team=910101&team=910102"
lobby-verify browser expect --role status --text "4 of 7 games selected"
lobby-verify browser click --role button --text "Verify Rovers Stand-in Coed A" --in "region=Selected teams"
lobby-verify browser click --role checkbox --text "Field 5"
lobby-verify browser expect --role status --text "3 of 7 games selected"
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "player@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role button --name "Remember 2 selected teams" --in "region=Selected teams" --url "/soccer?team=910101&team=910102"
lobby-verify browser expect --role button --name "Remove Verify Rovers" --in "region=Selected teams" --count 1
lobby-verify browser expect --role button --name "Remove Verify Comets" --in "region=Selected teams" --count 1
lobby-verify browser expect --role status --text "3 of 7 games selected"
lobby-verify browser click --role button --text "Verify Rovers Stand-in Coed A" --in "region=Selected teams"
lobby-verify browser expect --role checkbox --text "Field 5" --state unchecked
```

Nothing is remembered until the Member presses Remember.

```sh
lobby-verify http GET /api/soccer/me --as-browser --expect-status 200 --expect-body '{"teams":[]}'
lobby-verify file site.log --match '"method":"POST"' --match '/api/soccer/' --none
lobby-verify browser click --role button --name "Remember 2 selected teams"
lobby-verify browser expect --role status --text "Remembered 2 Teams."
lobby-verify file site.log --match '"method":"POST"' --match '/api/soccer/me/teams' --count 1
```

A sign-in whose kept Teams are gone still comes back to the link's Team. The mark in this address is invented.

```sh
lobby-verify browser open "/soccer?signin=1&team=910102"
lobby-verify browser expect --role button --name "Remove Verify Comets" --in "region=Selected teams" --url "/soccer?team=910102"
lobby-verify browser expect --role status --text "3 of 5 games selected"
```

## Choose a team that has moved to its next Session

Run `mine-choose-previous` in a fresh `lobby-verify launch --sign-in` run. Run `lobby-verify doctor` first and make sure the Access stand-in is on. The recipe makes the soccer stand-in fail for one Team, so never run it against a NAMED BACKEND.

A Member remembers Verify Siskins, who have one game left, on field 31. A calendar app's fetch of a Member link, which a fixture makes, moves the team on to next Session's Verify Siskins, who have no games yet.

```sh
lobby-verify cli -- site member add moved@example.test soccer
lobby-verify browser open /soccer
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "moved@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser fill --role textbox --name "Team name" --value "siskins"
lobby-verify browser click --role button --name "Search"
lobby-verify browser click --role button --name "Add team : Verify Siskins, Team ID 910501"
lobby-verify browser click --role button --name "Remember 1 selected team" --in "region=Selected teams"
lobby-verify browser expect --role status --text "Remembered 1 Team."
lobby-verify fixture member-link moved@example.test 910501
lobby-verify http GET "$(cat "$(lobby-verify where)/member-link.route")" --expect-status 200 --expect-body "X-TEAMS:920501,910501"
```

Nothing is chosen on a new visit. One press of Choose adds both Teams. The requests line of the click shows `200 GET /api/soccer/teams/920501?last_known=true` and then `200 GET /api/soccer/teams/910501?last_known=true`, each once.

```sh
lobby-verify browser open /soccer
lobby-verify browser expect --text "910501" --in "region=Remembered teams"
lobby-verify browser expect --role region --name "Selected teams" --absent --timeout 1000
lobby-verify browser click --role button --name "Choose : Verify Siskins, Team ID 920501"
lobby-verify browser expect --role status --text "Verify Siskins (previous Session) added too, with 1 game still to play."
lobby-verify browser expect --role button --name "Remove Verify Siskins" --in "region=Selected teams" --count 2
lobby-verify browser click --role button --text "Verify Siskins Stand-in Coed E 1 of 1 selected" --in "region=Selected teams"
lobby-verify browser expect --role checkbox --text "Field 31" --state checked
lobby-verify browser expect --role status --text "1 of 1 game selected"
lobby-verify browser expect --role button --text "Remembered" --in "region=Selected teams" --count 2
lobby-verify browser expect --role button --text "selected team" --in "region=Selected teams" --absent --timeout 1000
```

Choose these teams does the same. Remember a second Team first, then choose both on a new visit.

```sh
lobby-verify browser open /soccer
lobby-verify browser fill --role textbox --name "Team name" --value "comets"
lobby-verify browser click --role button --name "Search"
lobby-verify browser click --role button --name "Add team : Verify Comets, Team ID 910102"
lobby-verify browser click --role button --name "Remember 1 selected team" --in "region=Selected teams"
lobby-verify browser expect --role status --text "Remembered 1 Team."
lobby-verify browser open /soccer
lobby-verify browser click --role button --name "Choose these teams"
lobby-verify browser expect --role status --text "Verify Siskins (previous Session) added too, with 1 game still to play."
lobby-verify browser expect --role button --name "Remove Verify Siskins" --in "region=Selected teams" --count 2
lobby-verify browser expect --role button --name "Remove Verify Comets" --in "region=Selected teams" --count 1
lobby-verify browser click --role button --text "Verify Siskins Stand-in Coed E 1 of 1 selected" --in "region=Selected teams"
lobby-verify browser expect --role checkbox --text "Field 31" --state checked
```

Make the league fail for the Session before. The page adds that Team, says its games didn't load, and offers Retry. Then let the league answer.

```sh
SOCCER="$(node -p 'require(process.argv[1]).soccer.url' "$(lobby-verify where)/run.json")"
curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/team-down?team=910501"
lobby-verify browser open /soccer
lobby-verify browser click --role button --name "Choose : Verify Siskins, Team ID 920501"
lobby-verify browser expect --role alert --text "Games for Verify Siskins (previous Session) didn't load."
lobby-verify browser expect --role checkbox --text "Field 31" --absent --timeout 1000
curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/team-up?team=910501"
lobby-verify browser click --role button --name "Retry Verify Siskins (previous Session)"
lobby-verify browser click --role button --text "Verify Siskins Stand-in Coed E 1 of 1 selected" --in "region=Selected teams"
lobby-verify browser expect --role checkbox --text "Field 31" --state checked
lobby-verify browser expect --role alert --absent --timeout 1000
```

A Session before that the league has dropped adds nothing. The stand-in knows no Team 900999, and a request stands in for the press that carries the team on from it. The requests line of the click shows `404 GET /api/soccer/teams/900999?last_known=true`.

```sh
lobby-verify fixture member-link moved@example.test 900999
lobby-verify http POST /api/soccer/me/teams --as-browser --header "Content-Type: application/json" --data '{"team_ids":["920501"],"after":"900999"}' --expect-status 200 --expect-body '"team_ids":["920501","900999"]'
lobby-verify browser open /soccer
lobby-verify browser click --role button --name "Choose : Verify Siskins, Team ID 920501"
lobby-verify browser expect --role status --text "Verify Siskins added with 0 games."
lobby-verify file site.log --match '"path":"/api/soccer/teams/900999"' --match 'Mozilla/' --count 1
lobby-verify browser expect --role button --name "Remove Verify Siskins" --in "region=Selected teams" --count 1
lobby-verify browser expect --role alert --absent --timeout 1000
```

## Remember ten Teams

Run `mine-ten` and `mine-choose-ten` in a fresh `lobby-verify launch --sign-in` run. Run `lobby-verify doctor` first and make sure the Access stand-in is on.

A Team link chooses ten Teams, and one press remembers them all.

```sh
lobby-verify cli -- site member add ten@example.test soccer
lobby-verify browser open /soccer
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "ten@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role region --name "Remembered teams" --url /soccer
lobby-verify browser open "/soccer?team=910102&team=910201&team=910301&team=910302&team=910303&team=910304&team=910305&team=910306&team=910401&team=910402"
lobby-verify browser click --role button --name "Remember 10 selected teams" --in "region=Selected teams"
lobby-verify browser expect --role status --text "Remembered 10 Teams."
```

All ten are there on the next visit.

```sh
lobby-verify browser open /soccer
lobby-verify browser expect --role button --text "Forget " --in "region=Remembered teams" --count 10
lobby-verify browser snapshot --full-page
```

The site's Lambda can answer ten requests at a time. Set the Access stand-in to the page's budget of five, then choose all ten Teams in one press (`mine-choose-ten`). The page sends at most four reads at once. Check that the stand-in refuses none. The [Minecraft gotchas](./minecraft.md#gotchas) describe the limit.

```sh
CF="$(node -p 'require(process.argv[1]).access.url' "$(lobby-verify where)/run.json")"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/limit?at=5&hold=1000"
lobby-verify browser click --role button --name "Choose these teams"
lobby-verify browser expect --role button --text " selected" --state collapsed --in "region=Selected teams" --count 10 --timeout 10000
lobby-verify browser expect --text "Games didn't load" --absent --timeout 1000
lobby-verify browser snapshot --full-page
lobby-verify file access-stand-in.log --match '"path":"/api/soccer/teams/' --match '"taken"' --count 10
lobby-verify file access-stand-in.log --match "refused past the limit" --none
lobby-verify file access-stand-in.log --match '"taken":4'
lobby-verify file access-stand-in.log --match '"taken":5' --none
curl -fsS -X POST "$CF/cdn-cgi/stand-in/limit-off"
```

The screen refuses an eleventh Team chosen in the picker, before it asks the site.

```sh
lobby-verify browser open "/soccer?team=910101"
lobby-verify browser expect --role button --name "Remember 1 selected team" --in "region=Selected teams" --state disabled
lobby-verify browser expect --text "You can remember up to 10 Teams. Remove a selected or remembered Team to make room." --in "region=Selected teams"
lobby-verify browser snapshot --full-page
```

An ended Session's notice offers the same Team. There the site refuses it, and the page says so. The requests line of the click shows `409 POST /api/soccer/me/teams`.

```sh
lobby-verify browser open "/soccer?after=900101"
lobby-verify browser click --role button --name "Remember this team : Verify Rovers, Team ID 910101"
lobby-verify browser expect --text "You can remember up to 10 Teams. Forget one before adding this Team." --in "region=Next Session"
lobby-verify browser snapshot --full-page
lobby-verify http GET /api/soccer/me --as-browser --expect-status 200 --save ten.json
lobby-verify file http/ten.json --match 910101 --none
```

An old Member link serves all ten.

```sh
lobby-verify fixture member-link ten@example.test
lobby-verify http GET "$(cat "$(lobby-verify where)/member-link.route")" --expect-status 200 --expect-body "X-TEAMS:910102,910201,910301,910302,910303,910304,910305,910306,910401,910402"
```

Each of the ten can also hold the Team ID of the Session before, which makes 20. Requests stand in for the presses that would carry the ten on, and pair Teams that aren't really one team in two Sessions. The link serves all 20.

```sh
for pair in 910101,910102 910299,910201 910403,910301 910404,910302 910501,910303 910502,910304 920501,910305 900101,910306 900102,910401 900201,910402; do
  lobby-verify http POST /api/soccer/me/teams --as-browser --header "Content-Type: application/json" --data "{\"team_ids\":[\"${pair%,*}\"],\"after\":\"${pair#*,}\"}" --expect-status 200 --expect-body "\"team_ids\":[\"${pair%,*}\",\"${pair#*,}\"]"
done
lobby-verify http GET "$(cat "$(lobby-verify where)/member-link.route")" --expect-status 200 --expect-body "X-TEAMS:910101,910102,910299,910201,910403,910301,910404,910302,910501,910303,910502,910304,920501,910305,900101,910306,900102,910401,900201,910402"
lobby-verify browser open /soccer
lobby-verify browser expect --role button --text "Forget " --in "region=Remembered teams" --count 10
```

## Retry calendar checks

Run `mine-calendar-retry` in a fresh `lobby-verify launch --sign-in` run. Run `lobby-verify doctor` first and make sure the Access stand-in is on. These commands use only that stand-in and the local site. Save the screenshots, announcements, and request lines for both providers. A new request should go only to the provider you retry.

The local site has no calendar credentials. Both providers answer that they are disabled, so neither should offer a retry.

```sh
lobby-verify cli -- site member add player@example.test soccer
lobby-verify browser open /soccer
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "player@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role region --name "Remembered teams"
lobby-verify http GET /api/soccer/google --as-browser --expect-status 200 --expect-body '"available":false'
lobby-verify http GET /api/soccer/icloud --as-browser --expect-status 200 --expect-body '"available":false'
lobby-verify browser expect --role button --name "Retry Google Calendar" --absent --timeout 1000
lobby-verify browser expect --role button --name "Retry iCloud Calendar" --absent --timeout 1000
CF="$(node -p 'require(process.argv[1]).access.url' "$(lobby-verify where)/run.json")"
```

Make the Access stand-in return 502 for Google Calendar. Check that a second failure keeps the button focused. Then let the site answer and confirm that the game and calendar choices survive.

```sh
curl -fsS -X POST "$CF/cdn-cgi/stand-in/google-page?status=502"
lobby-verify browser open /soccer
lobby-verify browser expect --role button --name "Retry Google Calendar" --in "region=Remembered teams" --count 1
lobby-verify browser expect --role button --name "Retry iCloud Calendar" --absent --timeout 1000
lobby-verify browser fill --role textbox --name "Team name" --value "rovers"
lobby-verify browser click --role button --name "Search"
lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 910101"
lobby-verify browser click --role checkbox --text "Field 5"
lobby-verify browser click --role radio --name "Apple Calendar"
lobby-verify browser expect --role status --text "2 of 5 games selected"
lobby-verify browser expect --role radio --name "Session link"
lobby-verify browser expect --role radio --name "Download .ics"
lobby-verify browser click --role button --name "Retry Google Calendar"
lobby-verify browser expect --role status --text "Google Calendar still isn’t answering."
lobby-verify browser expect --role button --name "Retry Google Calendar" --state focused --count 1
lobby-verify browser press --key Enter
lobby-verify browser expect --role button --name "Retry Google Calendar" --state focused --count 1
curl -fsS -X POST "$CF/cdn-cgi/stand-in/google-forwarded"
lobby-verify browser press --key Enter
lobby-verify browser expect --role status --text "Google Calendar isn’t offered right now."
lobby-verify browser expect --role heading --name "Remembered teams" --state focused
lobby-verify browser expect --role alert --absent --timeout 1000
lobby-verify browser expect --role status --text "2 of 5 games selected"
lobby-verify browser expect --role checkbox --text "Field 5" --state unchecked
lobby-verify browser expect --role radio --name "Apple Calendar" --state checked
lobby-verify file soccer-stand-in.log --match '"path":"/teams/910101?last_known=true"' --count 1
lobby-verify file site.log --match '/daily' --none
lobby-verify file access-stand-in.log --match "answered in place of the site" --match '"status":502' --count 3
```

Make the Access stand-in return 503 for iCloud Calendar. Check that a second failure keeps the button focused. Then let the site answer and confirm that the game and calendar choices survive.

```sh
curl -fsS -X POST "$CF/cdn-cgi/stand-in/icloud-page?status=503"
lobby-verify browser open /soccer
lobby-verify browser expect --role button --name "Retry iCloud Calendar" --in "region=Remembered teams" --count 1
lobby-verify browser expect --role button --name "Retry Google Calendar" --absent --timeout 1000
lobby-verify browser fill --role textbox --name "Team name" --value "comets"
lobby-verify browser click --role button --name "Search"
lobby-verify browser click --role button --name "Add team : Verify Comets, Team ID 910102"
lobby-verify browser click --role checkbox --text "Field 6"
lobby-verify browser click --role radio --name "Google Calendar"
lobby-verify browser click --role radio --name "Session link"
lobby-verify browser expect --role status --text "2 of 5 games selected"
lobby-verify browser expect --role status --text "Google Calendar · Session link"
lobby-verify browser expect --role button --name "Change" --state collapsed
lobby-verify browser click --role button --name "Retry iCloud Calendar"
lobby-verify browser expect --role status --text "iCloud Calendar still isn’t answering."
lobby-verify browser expect --role button --name "Retry iCloud Calendar" --state focused --count 1
lobby-verify browser press --key Enter
lobby-verify browser expect --role button --name "Retry iCloud Calendar" --state focused --count 1
curl -fsS -X POST "$CF/cdn-cgi/stand-in/icloud-forwarded"
lobby-verify browser press --key Enter
lobby-verify browser expect --role status --text "iCloud Calendar isn’t offered right now."
lobby-verify browser expect --role heading --name "Remembered teams" --state focused
lobby-verify browser expect --role alert --absent --timeout 1000
lobby-verify browser expect --role status --text "2 of 5 games selected"
lobby-verify browser expect --role checkbox --text "Field 6" --state unchecked
lobby-verify browser expect --role status --text "Google Calendar · Session link"
lobby-verify browser click --role button --name "Change"
lobby-verify browser expect --role radio --name "Google Calendar" --state checked
lobby-verify browser expect --role radio --name "Session link" --state checked
lobby-verify file soccer-stand-in.log --match '"path":"/teams/910102?last_known=true"' --count 1
lobby-verify file site.log --match '/daily' --none
lobby-verify file access-stand-in.log --match "answered in place of the site" --match '"status":503' --count 3
```

## Show a Connected calendar

Run `mine-connected` in a fresh `lobby-verify launch --sign-in` run. Check `lobby-verify doctor` and use only the local stand-ins. The Access fixture answers the status GET with two invented calendars. It takes an account ending in `.test` and `daily=on` or `daily=off`. It changes no Member record. It proves only what the page shows. Never submit an Add, daily update or Disconnect with this fixture.

```sh
lobby-verify cli -- site member add player@example.test soccer
lobby-verify browser open /lobby
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "player@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role heading --name "The VIP Lobby" --url /vip
teams="/soccer?team=910101&team=910102&team=910201&team=910301"
lobby-verify browser open "$teams"
lobby-verify browser click --role button --name "Remember 4 selected teams"
lobby-verify browser expect --role status --text "Remembered 4 Teams."
lobby-verify browser expect --role button --name "Remembered teams · 4 of 10" --state collapsed
lobby-verify browser expect --role switch --absent --timeout 1000
lobby-verify browser click --role radio --name "Session link"
lobby-verify browser expect --role radio --name "Session link" --state checked
lobby-verify browser click --role radio --name "Apple Calendar"
lobby-verify browser expect --role status --text "Apple Calendar · Session link"
lobby-verify browser expect --role button --name "Change" --state focused
lobby-verify browser click --role button --name "Change"
lobby-verify browser click --role radio --name "Outlook"
lobby-verify browser expect --role status --text "Outlook · Session link"
lobby-verify browser expect --role button --name "Change" --state focused
lobby-verify browser click --role button --name "Change"
lobby-verify browser expect --role radio --name "Outlook" --state focused
lobby-verify browser expect --role radio --name "Session link" --state checked
lobby-verify browser click --role button --name "Done"
lobby-verify browser expect --role button --name "Change" --state collapsed
CF="$(node -p 'require(process.argv[1]).access.url' "$(lobby-verify where)/run.json")"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/google-connected?account=player%40example.test&daily=on"
lobby-verify browser device --width 1280 --height 900
lobby-verify browser open "$teams"
lobby-verify browser expect --role status --text "5 of 8 games selected to add now"
lobby-verify browser click --role radio --name "Google Calendar"
lobby-verify browser expect --role radio --name "Add to Google Calendar" --state checked
lobby-verify browser expect --role radio --name "Session link"
lobby-verify browser expect --role radio --name "Download .ics"
lobby-verify browser click --role button --name "Remembered teams · 4 of 10"
lobby-verify browser expect --role button --name "Done" --state expanded
lobby-verify browser click --role button --name "Remembered teams · 4 of 10"
lobby-verify browser click --role radio --name "Add to Google Calendar"
lobby-verify browser expect --role button --name "Change" --state focused
lobby-verify browser expect --text "Connected as player@example.test"
lobby-verify browser expect --role combobox --name "Add to" --value "Game days"
lobby-verify browser expect --role button --name "Add 5 games"
lobby-verify browser expect --role switch --name "Add new games every day" --state checked
lobby-verify browser expect --text "Updating a game the league moves can replace your notes and alerts."
lobby-verify browser expect --role button --name "More about daily updates" --state collapsed
lobby-verify browser snapshot --full-page
lobby-verify browser click --role button --name "More about daily updates"
lobby-verify browser expect --role button --name "More about daily updates" --state expanded
lobby-verify browser expect --text "stays deleted"
lobby-verify browser press --key Enter
lobby-verify browser expect --role button --name "More about daily updates" --state collapsed
lobby-verify browser expect --text "The Lobby gives up its access." --absent --timeout 1000
lobby-verify browser click --role button --name "Disconnect Google Calendar..."
lobby-verify browser expect --text "The Lobby gives up its access."
lobby-verify browser expect --role button --name "Keep connected" --state focused
lobby-verify browser press --key Escape
lobby-verify browser expect --role button --name "Disconnect Google Calendar..." --state focused
lobby-verify browser device --width 390 --height 844
lobby-verify browser open "$teams"
lobby-verify browser click --role radio --name "Google Calendar"
lobby-verify browser click --role radio --name "Add to Google Calendar"
lobby-verify browser expect --role switch --name "Add new games every day" --state checked
lobby-verify browser snapshot --full-page
```

With no Teams chosen, the Member can manage the calendar. Switch the fixture to iCloud Calendar and show the update off. Use each provider's `-forwarded` control to restore normal status reads.

```sh
lobby-verify browser open /soccer
lobby-verify browser expect --role heading --name "Connected calendar"
lobby-verify browser expect --role group --name "How you want it" --absent --timeout 1000
lobby-verify browser expect --role button --name "Change" --absent --timeout 1000
curl -fsS -X POST "$CF/cdn-cgi/stand-in/google-forwarded"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/icloud-connected?account=player%40example.test&daily=off"
lobby-verify browser open "$teams"
lobby-verify browser click --role radio --name "Apple Calendar"
lobby-verify browser click --role radio --name "Add to iCloud Calendar"
lobby-verify browser expect --text "Connected as player@example.test"
lobby-verify browser expect --role switch --name "Add new games every day" --state unchecked
lobby-verify browser expect --role button --name "Disconnect iCloud Calendar..."
lobby-verify browser expect --text "account.apple.com" --absent --timeout 1000
lobby-verify browser click --role button --name "Disconnect iCloud Calendar..."
lobby-verify browser expect --text "account.apple.com"
lobby-verify browser press --key Escape
curl -fsS -X POST "$CF/cdn-cgi/stand-in/icloud-forwarded"
lobby-verify browser open /soccer
lobby-verify browser expect --role heading --name "Remembered teams"
lobby-verify browser expect --role heading --name "Connected calendar" --absent --timeout 1000
lobby-verify file site.log --match '"method":"POST"' --match '/api/soccer/google' --none
lobby-verify file site.log --match '"method":"POST"' --match '/api/soccer/icloud' --none
```

## Gotchas

- The fixtures are not the site's path. They show what the site does with a link it already has. They show nothing about how one came to be.
- The backend decides which Team carries on, and what a calendar holds. The stand-in always moves 900101 on to 910101 and 910501 on to 920501, and knows no Team 900999. The notice a real calendar shows when a Session is over is not in the stand-in's.
- `POST /cdn-cgi/stand-in/google-page?status=N` and `icloud-page?status=N` on the Access stand-in's address make it answer that calendar's status check with an HTML page of that status in place of the site, as Cloudflare does when the site fails behind it, until `google-forwarded` or `icloud-forwarded`. A retry that recovers in a run finds the calendar turned off, so it shows the notice going and the outcome said, not Add to Google or iCloud Calendar coming back. The tests in `web/src/soccer/calendarRead.test.ts` cover a connected answer after a failure, and a check that stalls until its 12-second deadline.
- Only the Connected calendar fixture supplies a connected status. Google and Apple do not answer in this run. The fixture shows the layout and proves nothing about a provider, a calendar action, daily updates or disconnecting.
- The tests in `web/src/soccer/handoff.test.ts` cover what a run can't arrange for `mine-signin-keeps`: a Team that fails to load on the way back, a sign-in finished more than an hour later, and a browser that blocks the tab's storage.
- The name of a Choose button has a space before its colon, as Add team's does: `Choose : Verify Rovers, Team ID 910101`.
- The name of the Stop button ends in one character, `…`. The helper takes `...` for it.
- The stand-ins are not what they stand in for. Name the ones `lobby-verify doctor` lists when you report.
- `--as-browser` sends the cookies the browser holds from its own sign-in. It is a second view only. The sign-in itself is always the press of Sign in.
