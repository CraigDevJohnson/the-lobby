# Let's Plan Soccer

Let's Plan Soccer puts a Team's games in a person's calendar, with no sign-in. A Visitor finds Teams by name, by Team ID or by division, chooses the games they want, and takes them away as a one-time calendar file or as a Session link their calendar keeps reading.

## Sub-features

- `soccer-open` shows the page to a Visitor with Find a team and nothing chosen.
- `soccer-find-name` finds Teams by part of a name.
- `soccer-find-id` finds one Team by its Team ID.
- `soccer-find-division` lists a division's Teams.
- `soccer-find-checks` refuses a name under 2 letters and a Team ID that is not 6 numbers, without asking the server.
- `soccer-select` adds a Team to Selected teams with its game count, folds the matches to one Added line, with focus on the button that shows them again or on that line, and removes it again with focus on Selected teams.
- `soccer-no-games` adds a Team the league has posted no games for.
- `soccer-games` checks a Team's remaining games, shows earlier ones under All games, counts what is selected, and shows a game between two chosen Teams once.
- `soccer-download` downloads a calendar file with exactly the checked games.
- `soccer-link` makes a Session link with every game of the chosen Teams, which a calendar app can fetch once the page has made it, and which the site's log records without its token.
- `soccer-provider-links` offers Add to Google Calendar or Add to Outlook.com once a Session link is made, with the link in its address.
- `soccer-member-link-unknown` refuses a calendar app that asks for a Member link the site does not know, without asking the backend, and logs the request without the link's secret.
- `soccer-next-session` offers the Teams that may carry on a Team from an ended Session.
- `soccer-team-link` opens the page from a Team link with its Teams chosen and their remaining games checked, and makes such a link with Share these teams.
- `soccer-team-link-ten` loads all ten Teams within the page's five-slot budget without a press of Retry, including on return from sign-in.
- `soccer-results` shows Won, Lost or Drew with the score on an earlier game whose answer carries a result, and leaves a game without one, with one the page cannot read, or still to play as it was.
- `soccer-overlap` lists checked games that overlap in time under the count, opens each one's group and focuses its checkbox, leaves every game checked, and clears when a game is unchecked or its Team removed.
- `soccer-no-games-left` marks a chosen Team whose games are all played, warns before a Session link for it, and looks up next Session's team.
- `soccer-league-down` says the league's schedule service is not answering, for a name search and for a Team ID, and keeps what was chosen.
- `soccer-league-warning` warns as the page opens while the league is down, keeps warning over a search the backend answers from its kept Team list, and stops once the league answers.
- `soccer-last-known` shows a Team's last known games with the date they were checked while the league is down, offers no calendar meanwhile, and goes back to live games once the league answers.
- `soccer-tool-down` says Let's Plan Soccer is not answering when the site cannot reach its backend.

## How to get to it (user POV)

- Choose `Let's Plan Soccer` in the Landing page's footer, or open `/soccer`.
- Follow the notice an ended Session's calendar shows. It opens `/soccer?after=` with the Team ID, once for each Team.
- Open a Team link that someone shared. It opens `/soccer?team=` with the Team ID, once for each Team.
- Add a Session link to a calendar app, which then fetches `/soccer/link/` and the link's token.
- Add a Member link to a calendar app, which then fetches `/soccer/link/member/` and the link's secret. In a plain launch the only Member link it can fetch is one the site does not know.
- Choose the Let's Plan Soccer card in The VIP Lobby. [Let's Plan Soccer for a Member](./soccer-my-calendar.md) covers it.

## Driving it with lobby-verify

Preconditions:

- Use a plain `launch` unless the walk calls for `--sign-in`. Run `lobby-verify doctor` and require exit 0. Its `soccer backend` line names the skill's stand-in.
- Its played games end 7-5 (field 1, Rovers at home), 3-3 (field 2) and with a result the page cannot read (field 3). Field 4, still to play, has a score the real backend would never send. The ended Session's games have none. Only `GET /teams/{id}` carries a result, as the real backend does, goals by that Team first.
- The stand-in knows four Teams: Verify Rovers (Team ID 910101) and Verify Comets (910102) in Stand-in Coed A, and Verify Rovers Two (910201) and Verify Newcomers (910299) in Stand-in Coed B. Stand-in Coed C has six more, used by Flag overlapping games and the ten-Team link: Verify Falcons (910301), Herons (910302), Kestrels (910303), Larks (910304), Martins (910305) and Newts (910306). Stand-in Coed D has four, used by [Next games](./lobby-next-games.md) and the ten-Team link: Verify Otters (910401), Pikes (910402), Quails (910403) and Ravens (910404). Stand-in Coed E has two: Verify Siskins (910501) and Terns (910502). Next Session's Verify Siskins (920501) are signed up already, so a search for `siskins` finds two Teams. [Next games](./lobby-next-games.md) and [Let's Plan Soccer for a Member](./soccer-my-calendar.md) use them.
- It knows seven games, each on a field of its own, so `Field 4` names one game whatever the date. Fields 1, 2 and 3 were played 14, 7 and 6 days ago. Fields 4, 5, 6 and 7 are played in 7, 14, 15 and 21 days. Rovers play on fields 1, 2, 4, 5 and 7, Comets on 1, 3, 4, 6 and 7, Rovers Two on 2, 3, 5 and 6, and Newcomers have no games. Stand-in Coed C has three more, 28 days out on one evening: Falcons v Herons on field 11 from 6:00 to 6:45 pm, Kestrels v Larks on field 12 from 6:30 to 7:15 pm and Martins v Newts on field 13 from 6:40 to 7:25 pm. Each overlaps the other two. Stand-in Coed D has four, all within eight days: in two days at 7:00 pm, Otters v Pikes on field 21 and Quails v Ravens on field 22; in six days at 9:15 pm, Pikes v Ravens on field 24; in seven days at 7:00 pm, Otters v Quails on field 23. Stand-in Coed E has one: in three days at 7:00 pm, Siskins v Terns on field 31. Next Session's Siskins have none.
- Team IDs 900101, 900102 and 900201 are from an ended Session. The league no longer lists those Teams, still answers for them by Team ID, and gives them games played 77 and 84 days ago. The Team name `league down` and the Team ID 999503 answer as the league's outage.
- The stand-in serves a Session link only after the page has made it in this run. A run starts with none.

- **Open.** Go to the page. Run `lobby-verify browser open /soccer`, then `lobby-verify browser expect --role heading --name "Let's Plan Soccer" --title "Let's Plan Soccer · The Lobby" --url /soccer`, `lobby-verify browser expect --role region --name "Find a team"` and `lobby-verify browser expect --role link --name "Sign in" --href "/signin?next=%2Fsoccer"`.
- **Control.** Nothing is chosen yet. Run `lobby-verify browser expect --role region --name "Selected teams" --absent --timeout 1000` and `lobby-verify browser expect --role region --name "Get your calendar" --absent --timeout 1000`.
- **Name too short.** Search for one letter. Run `lobby-verify browser fill --role textbox --name "Team name" --value "a"` and `lobby-verify browser click --role button --name "Search"`. The click's output has no requests line. Run `lobby-verify browser expect --role alert --text "Enter at least 2 letters of the Team name."` and `lobby-verify browser expect --role textbox --name "Team name" --state invalid`.
- **Find by name.** Search for `rovers` and press Enter. Run `lobby-verify browser fill --role textbox --name "Team name" --value "rovers"` and `lobby-verify browser press --key Enter`. The requests line shows `200 GET /api/soccer/teams?q=rovers`. Run `lobby-verify browser expect --role status --text "2 teams found"`, `lobby-verify browser expect --role button --name "Add team : Verify Rovers, Team ID 910101"` and `lobby-verify browser expect --role button --name "Add team : Verify Rovers Two, Team ID 910201"`. The backend saw the search: `lobby-verify file soccer-stand-in.log --match '"path":"/teams?q=rovers"'`.
- **Add a Team.** Run `lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 910101"`. The requests line shows `200 GET /api/soccer/teams/910101?last_known=true`. Run `lobby-verify browser expect --role status --text "Verify Rovers added with 5 games."`, `lobby-verify browser expect --role region --name "Selected teams"`, `lobby-verify browser expect --role button --text "Verify Rovers Stand-in Coed A" --in "region=Selected teams" --state expanded`, `lobby-verify browser expect --role paragraph --text "Added Verify Rovers" --in "region=Find a team"`, `lobby-verify browser expect --role button --name "Show 2 matching teams" --state focused` and `lobby-verify browser expect --role region --name "Get your calendar"`. Focus went on from the pressed button, which folded away, to the way back to the matches.
- **Remaining games are checked.** Run `lobby-verify browser expect --role status --text "3 of 5 games selected for your download"`, `lobby-verify browser expect --role checkbox --text "Field 4" --state checked`, `lobby-verify browser expect --role checkbox --text "Field 5" --state checked`, `lobby-verify browser expect --role checkbox --text "Field 7" --state checked` and `lobby-verify browser expect --role checkbox --text "Field 1" --absent --timeout 1000`.
- **All games.** Show the earlier games too. Run `lobby-verify browser click --role button --name "All games"`, then `lobby-verify browser expect --role checkbox --text "Earlier game Won 7-5 vs Verify Comets" --state unchecked` and `lobby-verify browser expect --role checkbox --text "Field 2" --state unchecked`.
- **Uncheck a game.** Run `lobby-verify browser click --role checkbox --text "Field 4"`, then `lobby-verify browser expect --role status --text "2 of 5 games selected"` and `lobby-verify browser expect --role checkbox --text "Field 4" --state unchecked`.
- **Choose a calendar.** Run `lobby-verify browser click --role radio --name "Apple Calendar"`, then `lobby-verify browser expect --text "Choose how you want your games added."`.
- **Download control.** No file yet. Run `lobby-verify file downloads/verify-rovers.ics --missing`.
- **Download the file.** Choose the one-time copy and download it. Run `lobby-verify browser click --role radio --name "Download .ics"`, `lobby-verify browser expect --role status --text "Apple Calendar · Download .ics"`, `lobby-verify browser expect --text "2 games · one-time copy"` and `lobby-verify browser click --role button --name "Download .ics" --download`. The requests line shows `200 POST /api/soccer/calendar`, and the output names the file `verify-rovers.ics`. Run `lobby-verify browser expect --role status --text "Download started."`.
- **Check the file.** It holds the two checked games and not the unchecked one. Run `lobby-verify file downloads/verify-rovers.ics --match BEGIN:VEVENT --count 2`, `lobby-verify file downloads/verify-rovers.ics --match "LOCATION:Field 5"`, `lobby-verify file downloads/verify-rovers.ics --match "LOCATION:Field 7"` and `lobby-verify file downloads/verify-rovers.ics --match "LOCATION:Field 4" --none`. The backend was told which games to leave out: `lobby-verify file soccer-stand-in.log --match '"path":"/calendar"' --match 770004`.
- **Link control.** No link yet, on the page or anywhere else. Run `lobby-verify browser click --role button --name "Change"`, `lobby-verify browser expect --role radio --name "Apple Calendar" --state focused`, then `lobby-verify browser click --role radio --name "Session link"`, then `lobby-verify browser expect --role textbox --name "Session link for Verify Rovers" --absent --timeout 1000`. A calendar app that asks for the link now is refused, because nobody has made it: `lobby-verify http GET /soccer/link/WyI5MTAxMDEiXQ.ics --expect-status 404 --expect-body '"code":"invalid_link"'`. The backend has not been asked to make one: `lobby-verify file soccer-stand-in.log --match '"path":"/links"' --none`.
- **Make the Session link.** Run `lobby-verify browser click --role button --name "Copy Session link"`. The requests line shows `201 POST /api/soccer/links`. The field now holds the link, which is this run's address and then `/soccer/link/WyI5MTAxMDEiXQ.ics`: `lobby-verify browser expect --role textbox --name "Session link for Verify Rovers" --value-contains "/soccer/link/WyI5MTAxMDEiXQ.ics"`. Run `lobby-verify browser expect --role status --text "Copying didn't work in this browser."`. Open the choices with `lobby-verify browser click --role button --name "Change"`. Check `lobby-verify browser expect --role radio --name "Apple Calendar" --state focused` and `lobby-verify browser expect --role radio --name "Session link" --state checked`. Press `lobby-verify browser press --key Tab` and `lobby-verify browser press --key Space`. Check `lobby-verify browser expect --role button --name "Change" --state focused`, `lobby-verify browser expect --role button --name "Change" --state collapsed` and `lobby-verify browser expect --role textbox --name "Session link for Verify Rovers" --value-contains "/soccer/link/"`.
- **Fetch the link.** Ask for the link in the field as a calendar app does. Run `lobby-verify http GET /soccer/link/WyI5MTAxMDEiXQ.ics --expect-status 200 --expect-header "Content-Type: text/calendar; charset=utf-8" --expect-body "X-TEAMS:910101" --save verify-rovers-link.ics`. The same request was refused in the Link control step. It holds all five games, the unchecked and earlier ones too: `lobby-verify file http/verify-rovers-link.ics --match BEGIN:VEVENT --count 5`. The site asked the backend for every game: `lobby-verify file soccer-stand-in.log --match '"path":"/links"' --match 2000-01-01T00:00:00Z`.
- **The log keeps no token.** The site logged the fetch that worked under its route: `lobby-verify file site.log --match '"path":"/soccer/link/{token}"' --match '"status":200'`. The token is nowhere in the log: `lobby-verify file site.log --match WyI5MTAxMDEiXQ --none`. A link that cannot be one is refused: `lobby-verify http GET "/soccer/link/not*valid.ics" --expect-status 404 --expect-body '"code":"invalid_link"'`.
- **A Member link the site does not know.** A plain launch has no Member, so no Member link works. Ask for one as a calendar app does. The secret in these commands, 43 letters `A`, is invented. First the control, that nobody has asked yet: `lobby-verify file site.log --match '"path":"/soccer/link/member/{secret}"' --none`. Run `lobby-verify http GET /soccer/link/member/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.ics --expect-status 404 --expect-body '"code":"invalid_link"'`. A secret that cannot be one gets the same answer: `lobby-verify http GET /soccer/link/member/not-a-secret.ics --expect-status 404 --expect-body '"code":"invalid_link"'`. The site logged both under their route: `lobby-verify file site.log --match '"path":"/soccer/link/member/{secret}"' --count 2`. The secret is nowhere in the log: `lobby-verify file site.log --match AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA --none`. The backend was not asked for a Member's calendar: `lobby-verify file soccer-stand-in.log --match '"path":"/feeds"' --none`.
- **Team ID checks.** Go on to a second Team. Run `lobby-verify browser click --role button --name "Add another team"`, `lobby-verify browser expect --role textbox --name "Team name" --state focused` and `lobby-verify browser click --role button --name "Use a Team ID"`. Try letters: `lobby-verify browser fill --role textbox --name "Team ID" --value "12ab"`, `lobby-verify browser click --role button --name "Find team"` and `lobby-verify browser expect --role alert --text "Enter a Team ID using numbers."`. The click's output has no requests line. Try five numbers: `lobby-verify browser fill --role textbox --name "Team ID" --value "91010"`, `lobby-verify browser click --role button --name "Find team"` and `lobby-verify browser expect --role alert --text "A Team ID has 6 numbers."`. Again the click's output has no requests line. The site was asked for neither: `lobby-verify file site.log --match '"path":"/api/soccer/teams/12ab"' --none` and `lobby-verify file site.log --match '"path":"/api/soccer/teams/91010"' --none`. Try a Team ID nobody has: `lobby-verify browser fill --role textbox --name "Team ID" --value "123456"`, `lobby-verify browser click --role button --name "Find team"` and `lobby-verify browser expect --role status --text "No Team has that Team ID."`. This one does ask the server. The click's requests line shows `404 GET /api/soccer/teams/123456?last_known=true`, and the site logged it: `lobby-verify file site.log --match '"path":"/api/soccer/teams/123456"'`.
- **Find by Team ID.** Run `lobby-verify browser fill --role textbox --name "Team ID" --value "910102"` and `lobby-verify browser click --role button --name "Find team"`, then `lobby-verify browser expect --role status --text "1 team found"` and `lobby-verify browser click --role button --name "Add team : Verify Comets, Team ID 910102"`. Run `lobby-verify browser expect --role status --text "Verify Comets added with 5 games."`. The one match folds away and its line takes focus: `lobby-verify browser expect --role paragraph --name "Added Verify Comets" --state focused`.
- **A shared game counts once and appears under each Team.** The two Teams play each other on fields 1, 4 and 7. Run `lobby-verify browser expect --role button --text "Verify Rovers Stand-in Coed A" --in "region=Selected teams" --state collapsed`, `lobby-verify browser expect --role button --text "Verify Comets Stand-in Coed A" --in "region=Selected teams" --state collapsed`, `lobby-verify browser click --role button --text "Verify Rovers Stand-in Coed A" --in "region=Selected teams"`, `lobby-verify browser click --role button --text "Verify Comets Stand-in Coed A" --in "region=Selected teams"`, then `lobby-verify browser expect --role status --text "3 of 7 games selected"` and `lobby-verify browser expect --role checkbox --text "Field 7 One game, also under Verify Comets" --state checked`. Field 4 stays unchecked, as it was left: `lobby-verify browser expect --role checkbox --text "Field 4 One game, also under Verify Comets" --state unchecked`. Check the other row with `lobby-verify browser expect --role checkbox --text "Field 4 One game, also under Verify Rovers" --state unchecked`.
- **Find by division.** Run `lobby-verify browser click --role button --name "Browse divisions"` and `lobby-verify browser select --role combobox --name "Division" --option "Stand-in Coed B"`. The requests line shows `200 GET /api/soccer/divisions/9102/teams`. Run `lobby-verify browser expect --role status --text "2 teams found"`.
- **A Team with no games.** Run `lobby-verify browser click --role button --name "Add team : Verify Newcomers, Team ID 910299"`, then `lobby-verify browser expect --text "No games posted yet"`, `lobby-verify browser expect --role status --text "3 of 7 games selected"` and `lobby-verify browser expect --role button --name "Show 2 matching teams" --state focused`. Check that Verify Rovers stayed open with `lobby-verify browser expect --role button --text "Verify Rovers Stand-in Coed A" --in "region=Selected teams" --state expanded`.
- **Remove a Team.** Run `lobby-verify browser click --role button --name "Remove Verify Newcomers"`, then `lobby-verify browser expect --role status --text "Verify Newcomers removed."`, `lobby-verify browser expect --role button --name "Remove Verify Newcomers" --absent --timeout 1000` and `lobby-verify browser expect --role heading --name "Selected teams" --state focused`. Focus is on the heading, not on another Team's Remove, so a second press of Enter removes nothing.
- **The league is down.** Run `lobby-verify browser click --role button --name "Search by Team name"`, `lobby-verify browser fill --role textbox --name "Team name" --value "league down"` and `lobby-verify browser press --key Enter`. The requests line shows `503 GET /api/soccer/teams?q=league%20down`. Run `lobby-verify browser expect --role alert --text "The league's schedule service isn't answering."`, `lobby-verify browser expect --role link --name "Let's Play Soccer" --href "https://www.letsplaysoccer.com/"` and `lobby-verify browser expect --role button --name "Retry"`. What was chosen is still there: `lobby-verify browser expect --role button --name "Remove Verify Rovers"` and `lobby-verify browser expect --role button --name "Remove Verify Comets"`.
- **The league is down for a Team ID.** A lookup by Team ID gets the same notice. Run `lobby-verify browser click --role button --name "Use a Team ID"`, then `lobby-verify browser expect --role alert --absent --timeout 1000`: changing the way to search takes the notice away. Run `lobby-verify browser fill --role textbox --name "Team ID" --value "999503"` and `lobby-verify browser click --role button --name "Find team"`. The requests line shows `503 GET /api/soccer/teams/999503?last_known=true`. Run `lobby-verify browser expect --role alert --text "The league's schedule service isn't answering."` and `lobby-verify browser expect --role button --name "Retry"`. The site passed the lookup on to the backend: `lobby-verify file soccer-stand-in.log --match '"path":"/teams/999503?last_known=true"'`. What was chosen is still there: `lobby-verify browser expect --role button --name "Remove Verify Rovers"` and `lobby-verify browser expect --role button --name "Remove Verify Comets"`.
- **Next Session.** Arrive as an ended Session's notice sends a person. Run `lobby-verify browser open "/soccer?after=900101&after=900102&after=900201"`, then `lobby-verify browser expect --role region --name "Next Session"`, `lobby-verify browser expect --role status --text "Verify Rovers: Same name and coach as last Session"`, `lobby-verify browser expect --role status --text "Verify Rovers: More than one possible match"`, `lobby-verify browser expect --role status --text "Verify Meteors: Not signed up for next Session yet."` and `lobby-verify browser expect --role list --name "Same coach, new name"`. Nothing is chosen until the person chooses: `lobby-verify browser expect --role region --name "Selected teams" --absent --timeout 1000`. Choose one: `lobby-verify browser click --role button --name "Add team : Verify Comets, Team ID 910102"`, then `lobby-verify browser expect --role status --text "Verify Comets added with 5 games."`, `lobby-verify browser expect --role region --name "Selected teams"` and `lobby-verify browser expect --role paragraph --text "Added" --in "region=Next Session" --state focused`.
- **No games left.** A Team from an ended Session, found by its Team ID. Run `lobby-verify browser open /soccer`, `lobby-verify browser click --role button --name "Use a Team ID"`, `lobby-verify browser fill --role textbox --name "Team ID" --value "900101"` and `lobby-verify browser click --role button --name "Find team"`, then `lobby-verify browser expect --text "No games left" --in "region=Find a team"`. Add it: `lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 900101"`. The one match folds away and its line takes focus: `lobby-verify browser expect --role paragraph --name "Added Verify Rovers" --state focused`. Run `lobby-verify browser expect --text "No games left" --in "region=Selected teams"` and `lobby-verify browser expect --text "No remaining games. The Session may be finished."`. Control: `lobby-verify browser expect --role region --name "Next Session" --absent --timeout 1000` and `lobby-verify browser expect --text "has no games left right now" --absent --timeout 1000`. Ask for a Session link: `lobby-verify browser click --role radio --name "Apple Calendar"` and `lobby-verify browser click --role radio --name "Session link"`, then `lobby-verify browser expect --role status --text "Verify Rovers has no games left right now. If its Session is over, a Session link won't follow it into the next one."`. Follow it: `lobby-verify browser click --role button --name "Find next Session's team" --in "region=Get your calendar"`. The requests line shows `200 GET /api/soccer/teams/900101/next`. Run `lobby-verify browser expect --role heading --name "Next Session" --state focused --url "/soccer?after=900101"`.
- **The league is down as the page opens** (`soccer-league-warning`). Make the league fail: `SOCCER="$(node -p 'require(process.argv[1]).soccer.url' "$(lobby-verify where)/run.json")"`, then `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/league-down"`. Like a fixture, this is not a person's path. Run `lobby-verify browser device --width 390 --height 844` and `lobby-verify browser open /soccer`. The requests line shows `200 GET /api/soccer/league`. Run `lobby-verify browser expect --role status --text "The league's schedule service isn't answering." --in "region=Find a team"` and look at the picture: the Team name field and **Search** are in view above the warning. Run `lobby-verify browser fill --role textbox --name "Team name" --value "rovers"`, `lobby-verify browser click --role button --name "Search"` and `lobby-verify browser expect --role status --text "2 teams found"`. The page asks `/api/soccer/league` again. Check `lobby-verify browser expect --role status --text "The league's schedule service isn't answering." --in "region=Find a team"` and press `lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 910101"`. Run `lobby-verify browser expect --role alert --text "You can check Let's Play Soccer"`. Let the league answer: `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/league-up"`, then `lobby-verify browser click --role button --name "Retry Verify Rovers"` and `lobby-verify browser expect --text "The league's schedule service isn't answering." --absent --timeout 1000`. Control: `lobby-verify browser open "/soccer?team=910299"`, a Team with no games posted, shows no warning. Run `lobby-verify browser device --reset`.
- **Last known games** (`soccer-last-known`). With `SOCCER` set as in the step before, make the league fail and give the backend an archive last checked eight days ago: `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/league-down"` and `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/archive?days=8"`. Run `lobby-verify browser device --width 390 --height 844` and `lobby-verify browser open "/soccer?team=910101"`. That is too old, so nothing is shown and nothing says the Team has no games: `lobby-verify browser expect --role alert --text "didn't load"` and `lobby-verify browser expect --text "No games posted" --absent --timeout 1000`. Now make it two days: `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/archive?days=2"` and `lobby-verify browser open "/soccer?team=910101&team=910102"`. The requests line shows `200 GET /api/soccer/teams/910101?last_known=true`. Run `lobby-verify browser expect --role heading --text "3 games, last checked" --count 2`, `lobby-verify browser expect --role group --text "Times may have changed and newer games may be missing."` and `lobby-verify browser expect --text "Calendars wait until the league is back." --in "region=Get your calendar"`. Both lists start closed. Run `lobby-verify browser expect --role button --text "Verify Rovers Stand-in Coed A" --in "region=Selected teams" --state collapsed`, `lobby-verify browser click --role button --text "Verify Rovers Stand-in Coed A" --in "region=Selected teams"` and `lobby-verify browser expect --role listitem --text "Field 4" --in "region=Selected teams"`. Check that the live choices are absent with `lobby-verify browser expect --role group --name "Games shown" --absent --timeout 1000`, `lobby-verify browser expect --text "games selected" --absent --timeout 1000`, `lobby-verify browser expect --role checkbox --absent --timeout 1000` and `lobby-verify browser expect --role radio --absent --timeout 1000`. Retry while the league is still down: `lobby-verify browser click --role button --name "Retry last known games"` asks for both Teams, and `lobby-verify browser expect --role status --text "Still no answer. Try again in a few minutes."` passes with the games still there. Games that turn seven days old on an open page go: `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/archive?days=6.9999"` leaves them under nine seconds, so `lobby-verify browser open "/soccer?team=910101"` shows them, and `lobby-verify browser expect --role alert --text "didn't load" --timeout 15000` passes without a press. A failed read keeps games that are young enough: `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/archive?days=2"`, `lobby-verify browser open "/soccer?team=910101&team=910299"`, then `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/archive"` and `lobby-verify browser click --role button --name "Retry last known games"`. `lobby-verify browser expect --role heading --text "3 games, last checked" --count 1` still passes. Verify Newcomers has no last known games, so it didn't load, and with nothing to choose there is no count: `lobby-verify browser expect --text "games selected" --absent --timeout 1000`. Let the league answer: `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/league-up"`, then `lobby-verify browser click --role button --name "Retry last known games"`, `lobby-verify browser expect --role heading --text "Selected teams" --state focused`, `lobby-verify browser expect --role radio --name "Session link"`, `lobby-verify browser expect --text "last checked" --absent --timeout 1000` and `lobby-verify browser expect --text "didn't load" --absent --timeout 1000`, since that Retry asked for Verify Newcomers too. The page says when it hears the league again, and changes nothing by itself: `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/league-down"`, `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/archive?days=2"`, `lobby-verify browser open "/soccer?team=910101"`, `lobby-verify browser expect --role heading --text "3 games, last checked"`, `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/league-up"` and `lobby-verify browser return`. Run `lobby-verify browser expect --role group --text "is answering again."`, `lobby-verify browser expect --role status --text "Press Retry for live games."`, `lobby-verify browser expect --text "Calendars wait until you press Retry under Games." --in "region=Get your calendar"` and `lobby-verify browser expect --role heading --text "3 games, last checked"`. Then `lobby-verify browser click --role button --name "Retry last known games"` and `lobby-verify browser expect --role radio --name "Session link"`. A Team found by its ID during the outage is read again when it is added: `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/league-down"`, `lobby-verify browser open /soccer`, `lobby-verify browser click --role button --name "Use a Team ID"`, `lobby-verify browser fill --role textbox --name "Team ID" --value "910101"`, `lobby-verify browser click --role button --name "Find team"`, `lobby-verify browser expect --role button --name "Add team : Verify Rovers, Team ID 910101"`, `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/league-up"`, `lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 910101"`, `lobby-verify browser expect --role radio --name "Session link"` and `lobby-verify browser expect --text "last checked" --absent --timeout 1000`. Put the archive back with `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/archive?days=2"`. Control: `lobby-verify browser open "/soccer?team=910101"` with the archive still there shows no `last checked`. Put things back: `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/archive"` and `lobby-verify browser device --reset`.
- **Live and last known games together.** Give only Verify Falcons last known games with `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/archive?days=2"` and `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/team-down?team=910301"`. Run `lobby-verify browser open "/soccer?team=910101&team=910301"` and `lobby-verify browser expect --role button --text "1 game, last checked" --state collapsed`. Only Verify Rovers has live games. Check `lobby-verify browser expect --role status --text "3 of 5 games selected for your download"` and `lobby-verify browser expect --role radio --absent --timeout 1000`. Open both lists with `lobby-verify browser click --role button --text "1 game, last checked"` and `lobby-verify browser click --role button --text "Verify Rovers Stand-in Coed A"`. Run `lobby-verify browser expect --role checkbox --count 3`, `lobby-verify browser click --role button --name "All games"`, `lobby-verify browser expect --role checkbox --count 5`, `lobby-verify browser click --role checkbox --text "Earlier game Won 7-5 vs Verify Comets"` and `lobby-verify browser expect --role status --text "4 of 5 games selected for your download"`. Restore the Team with `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/team-up?team=910301"`. Run `lobby-verify browser click --role button --name "Retry last known games"`, `lobby-verify browser expect --role heading --name "Selected teams" --state focused`, `lobby-verify browser expect --role checkbox --text "Earlier game Won 7-5 vs Verify Comets" --state checked`, `lobby-verify browser expect --role status --text "5 of 6 games selected for your download"` and `curl -fsS -X POST "$SOCCER/cdn-cgi/stand-in/archive"`.
- **No backend.** This state needs a run of its own, launched without a backend. Run `lobby-verify launch --no-soccer`. If it exits 1, leave out the rest of this step, its cleanup too: commands still go to the first run, and the cleanup would stop it. Run `lobby-verify doctor`. Its `run` line gives the id that `launch` just printed and its `soccer backend` line reads `none, as launched`, so commands now reach the new run. The server says the same: `lobby-verify http GET /api/soccer/divisions --expect-status 503 --expect-body '"code":"tool_unavailable"'`. If that check fails with `got 200`, commands are reaching a run that has a backend: leave out the rest of this step, and read its last two sentences. Run `lobby-verify browser open /soccer` and `lobby-verify browser expect --role alert --absent --timeout 1000`, then `lobby-verify browser fill --role textbox --name "Team name" --value "rovers"` and `lobby-verify browser press --key Enter`. The requests line shows `503 GET /api/soccer/teams?q=rovers`. Run `lobby-verify browser expect --role alert --text "Let's Plan Soccer isn't answering right now."` and `lobby-verify browser click --role button --name "Retry"`, which asks again and gets the same answer: `lobby-verify browser expect --role alert --text "Let's Plan Soccer isn't answering right now."`. Divisions cannot load either: `lobby-verify browser click --role button --name "Browse divisions"` and `lobby-verify browser expect --role combobox --name "Division" --state disabled`. End that run with `lobby-verify cleanup`. Its last line names the run that commands with no run named go to now: the first run again, when no other run was launched since. If you name your run with `--run` or `LOBBY_VERIFY_RUN`, name the new run instead on every command of this step, the cleanup too. `launch` prints the new id and the option to use.
- **Proof.** For `soccer-download`, report the click's saved files, the downloaded file and the checks that read it. For `soccer-link`, report four things: the files of the Link control step, where the field is absent and the fetch answers 404; the files of Make the Session link, where the field holds the link; the saved answer of Fetch the link with its five games; and the `/links` line in `soccer-stand-in.log` that carries `2000-01-01T00:00:00Z`. For `soccer-member-link-unknown`, report the two saved `http` answers and the three log checks. For the rest, report the files of the action and of the check after it. Say that the stand-in answered. For `soccer-no-games-left`, report the files of the warning and of the press that follows it.

### Open Google Calendar or Outlook.com with the Session link

Run `soccer-provider-links` in a plain run. No such link shows before the Session link is made.

```sh
lobby-verify browser open "/soccer?team=910101&team=910102"
lobby-verify browser click --role radio --name "Google Calendar"
lobby-verify browser click --role radio --name "Session link"
lobby-verify browser expect --role link --text "Add to" --absent --timeout 1000
lobby-verify browser click --role button --name "Change"
lobby-verify browser expect --role radio --name "Google Calendar" --state focused
lobby-verify browser expect --role radio --name "Session link" --state checked
lobby-verify browser click --role button --name "All games"
lobby-verify browser expect --role status --text "Shared games count once in the total. 3 earlier games included."
lobby-verify browser expect --role button --name "Done" --state expanded
lobby-verify browser click --role button --name "Remaining games"
lobby-verify browser expect --role status --text "Shared games count once in the total. 3 earlier games hidden."
lobby-verify browser click --role radio --name "Outlook"
lobby-verify browser expect --role status --text "Outlook · Session link"
lobby-verify browser expect --role button --name "Change" --state collapsed
lobby-verify browser expect --role button --name "Change" --state focused
lobby-verify browser expect --text "Use Outlook on the web on a computer"
lobby-verify browser expect --role link --text "Add to" --absent --timeout 1000
```

Make the link. Each address holds it whole, and Outlook.com's holds the Teams' names. The numbered steps stay below.

```sh
lobby-verify browser click --role button --name "Copy Session link"
site="$(sed -n 's/.*"SITE_ADDR": "\(.*\):\(.*\)".*/\1%3A\2/p' "$(lobby-verify where)/run.json")"
link="%2F%2F$site%2Fsoccer%2Flink%2FWyI5MTAxMDEiLCI5MTAxMDIiXQ.ics"
lobby-verify browser expect --role textbox --name "Session link for Verify Rovers and Verify Comets" --value-contains "/soccer/link/WyI5MTAxMDEiLCI5MTAxMDIiXQ.ics"
lobby-verify browser expect --role link --name "Add to Outlook.com (opens in a new tab)" --href "https://outlook.live.com/calendar/0/addfromweb?url=http%3A$link&name=Verify%20Rovers%20and%20Verify%20Comets"
lobby-verify browser expect --role listitem --text "Paste the Session link and finish adding it."
lobby-verify browser click --role button --name "Change"
lobby-verify browser click --role radio --name "Google Calendar"
lobby-verify browser expect --role button --name "Change" --state focused
lobby-verify browser expect --role status --text "Google Calendar · Session link"
lobby-verify browser expect --text "Setup needs a computer"
lobby-verify browser expect --role link --name "Add to Google Calendar (opens in a new tab)" --href "https://calendar.google.com/calendar/r?cid=webcal%3A$link"
lobby-verify browser expect --role listitem --text "Paste the Session link and add the calendar."
lobby-verify browser expect --text "The Google Calendar phone app cannot add a calendar from a link or import this file."
```

Neither shows for a one-time copy, for Apple Calendar, or once the Teams change.

```sh
lobby-verify browser click --role button --name "Change"
lobby-verify browser click --role radio --name "Download .ics"
lobby-verify browser expect --role link --text "Add to" --absent --timeout 1000
lobby-verify browser click --role button --name "Change"
lobby-verify browser click --role radio --name "Session link"
lobby-verify browser expect --role link --text "Add to Google Calendar"
lobby-verify browser click --role button --name "Change"
lobby-verify browser click --role radio --name "Apple Calendar"
lobby-verify browser expect --role status --text "Apple Calendar · Session link"
lobby-verify browser expect --role link --text "Add to" --absent --timeout 1000
lobby-verify browser click --role button --name "Change"
lobby-verify browser click --role radio --name "Google Calendar"
lobby-verify browser expect --role status --text "Google Calendar · Session link"
lobby-verify browser click --role button --name "Remove Verify Comets" --in "region=Selected teams"
lobby-verify browser expect --role link --text "Add to" --absent --timeout 1000
```

### Open and share a Team link

Run `soccer-team-link` in any run, with or without sign-in. The first link names two Teams, with a repeat and a word that is no Team ID, and one Team ID the league doesn't list.

```sh
lobby-verify browser open "/soccer?team=910102&team=12ab&team=910101&team=910102&team=123456"
lobby-verify browser expect --role status --text "4 of 7 games selected"
lobby-verify browser expect --role button --text "Remove" --in "region=Selected teams" --count 3
lobby-verify browser expect --role button --name "Remove Verify Comets" --in "region=Selected teams"
lobby-verify browser expect --role button --name "Remove Verify Rovers" --in "region=Selected teams"
lobby-verify browser expect --role heading --text "Team ID 123456 No longer listed by the league" --in "region=Selected teams"
```

Checking a game leaves the link in the address. Removing a Team takes it out.

```sh
lobby-verify browser click --role button --text "Verify Comets Stand-in Coed A" --in "region=Selected teams"
lobby-verify browser click --role checkbox --text "Field 6"
lobby-verify browser expect --role status --text "3 of 7 games selected" --url "/soccer?team=910102&team=12ab&team=910101&team=910102&team=123456"
lobby-verify browser click --role button --name "Remove Team ID 123456" --in "region=Selected teams"
lobby-verify browser expect --role heading --name "Selected teams" --state focused --url /soccer
```

Share the two Teams left. The browser refuses the clipboard, so the page selects the link.

```sh
lobby-verify browser expect --role textbox --name "Team link" --absent --timeout 1000
lobby-verify browser click --role button --name "Share these teams"
lobby-verify browser expect --role status --text "Copying didn't work in this browser. The Team link is selected below"
lobby-verify browser expect --role textbox --name "Team link" --value-contains "/soccer?team=910102&team=910101" --state focused
```

Open the link from the field as another person. The same Teams are chosen, with all their remaining games checked.

```sh
lobby-verify browser fresh
lobby-verify browser open "/soccer?team=910102&team=910101"
lobby-verify browser expect --role status --text "4 of 7 games selected"
lobby-verify browser expect --role button --text "Remove" --in "region=Selected teams" --count 2
lobby-verify browser expect --role button --name "Remove Verify Comets" --in "region=Selected teams"
lobby-verify browser expect --role button --name "Remove Verify Rovers" --in "region=Selected teams"
```

Adding a Team takes the link out of the address and leaves an `after` there.

```sh
lobby-verify browser open "/soccer?after=900101&team=910102"
lobby-verify browser expect --role button --name "Remove Verify Comets" --in "region=Selected teams" --url "/soccer?after=900101&team=910102"
lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 910101" --in "region=Next Session"
lobby-verify browser expect --role button --name "Remove Verify Rovers" --in "region=Selected teams" --url "/soccer?after=900101"
```

A link with eleven Teams opens with the first ten.

```sh
lobby-verify browser open "/soccer?team=910101&team=100001&team=100002&team=100003&team=100004&team=100005&team=100006&team=100007&team=100008&team=100009&team=910102"
lobby-verify browser expect --role button --text "Remove" --in "region=Selected teams" --count 10
lobby-verify browser expect --role button --name "Remove Verify Rovers" --in "region=Selected teams"
lobby-verify browser expect --role button --name "Remove Verify Comets" --absent --timeout 1000
```

A request for a download with eleven Teams is refused. The site does that itself, because the backend takes 20 Team IDs for a Member's daily update.

```sh
lobby-verify http POST /api/soccer/calendar --header "Content-Type: application/json" --data '{"team_ids":["910101","910102","910201","910299","910301","910302","910303","910304","910305","910306","910401"]}' --expect-status 400 --expect-body "at most 10 teams can be combined"
```

### Open a Team link of ten Teams while the site is busy

Run `soccer-team-link-ten` in a fresh `lobby-verify launch --sign-in` run. Check that `lobby-verify doctor` names the Access stand-in. Open the page first so its files are already here. The site can answer ten requests at a time. Give the page half that capacity by setting the stand-in to forward five at a time. Hold each request for a second.

```sh
lobby-verify cli -- site member add ten@example.test soccer
lobby-verify browser open /soccer
lobby-verify browser expect --role link --name "Sign in"
lobby-verify browser expect --role region --name "Selected teams" --absent --timeout 1000
CF="$(node -p 'require(process.argv[1]).access.url' "$(lobby-verify where)/run.json")"
curl -fsS -X POST "$CF/cdn-cgi/stand-in/limit?at=5&hold=1000"
teams="/soccer?team=910102&team=910201&team=910301&team=910302&team=910303&team=910304&team=910305&team=910306&team=910401&team=910402"
```

Use the same shell throughout. For each visit, count the Teams with games as in [Choose these teams](./soccer-my-calendar.md#remember-ten-teams). The log counts successful Team reads across visits. Leave every **Retry** alone. The four slots cover every read on the page, so a refusal is no longer required. `lobby-verify guards --read-matrix` also checks the first visit with no files cached and forces two refusals per read in a separate visit.

```sh
check_ten_teams() {
  lobby-verify browser expect --role button --text " selected" --state collapsed --in "region=Selected teams" --count 10 --timeout 10000 &&
  lobby-verify browser expect --text "Games didn't load" --absent --timeout 1000 &&
  lobby-verify browser snapshot --full-page &&
  lobby-verify file access-stand-in.log --match '"path":"/api/soccer/teams/' --match '"status":200' --count "$1"
}
lobby-verify browser open "$teams"
check_ten_teams 10
lobby-verify browser expect --role status --text "10 of 13 games selected"
lobby-verify file access-stand-in.log --match '"path":"/api/soccer/league"' --match '"status":200' --match '"taken"'
```

Uncheck a game and sign in. The same ten Teams come back with that game still unchecked.

```sh
lobby-verify browser click --role button --text "Verify Rovers Two Stand-in Coed B" --in "region=Selected teams"
lobby-verify browser click --role checkbox --text "Field 5"
lobby-verify browser expect --role status --text "9 of 13 games selected"
lobby-verify browser click --role link --name "Sign in"
lobby-verify browser fill --role textbox --name "Email" --value "ten@example.test"
lobby-verify browser click --role button --name "Sign in"
lobby-verify browser expect --role region --name "Remembered teams" --url "$teams" --timeout 10000
check_ten_teams 20
lobby-verify browser click --role button --text "Verify Rovers Two Stand-in Coed B" --in "region=Selected teams"
lobby-verify browser expect --role checkbox --text "Field 5" --state unchecked
lobby-verify browser expect --role status --text "9 of 13 games selected"
```

Open the link as a Member. All remaining games start checked again. Nothing was saved to My calendar.

```sh
lobby-verify browser open "$teams"
lobby-verify browser expect --role region --name "Remembered teams" --url "$teams" --timeout 10000
check_ten_teams 30
for route in me google icloud; do
  lobby-verify file access-stand-in.log --match "\"path\":\"/api/soccer/$route\"" --match '"status":200' --count 2
done
lobby-verify browser expect --role button --text "Retry" --absent --timeout 1000
lobby-verify browser expect --role status --text "10 of 13 games selected"
lobby-verify browser click --role button --text "Verify Rovers Two Stand-in Coed B" --in "region=Selected teams"
lobby-verify browser expect --role checkbox --text "Field 5" --state checked
lobby-verify file site.log --match '"method":"POST"' --match '/api/soccer/' --none
curl -fsS -X POST "$CF/cdn-cgi/stand-in/limit-off"
```

### Show the final score of an earlier game

Run `soccer-results` in a plain run. The Teams are added one at a time, since each Team's answer gives the score from its own side.

```sh
lobby-verify browser open "/soccer?team=910101"
lobby-verify browser click --role button --name "All games"
lobby-verify browser expect --role checkbox --text "Earlier game Won 7-5 vs Verify Comets"
lobby-verify browser expect --role checkbox --text "Earlier game Drew 3-3 vs Verify Rovers Two"
lobby-verify browser expect --role checkbox --text "Field 4" --state checked
lobby-verify browser expect --role checkbox --text "Won 2-1" --absent --timeout 1000
```

Field 4 is still to play and the stand-in gives it a score, which the row ignores. Verify Comets, the other side of field 1, reads the score from its own side. Field 3 has a result the page cannot read, so its row stays as it was.

```sh
lobby-verify browser open "/soccer?team=910102"
lobby-verify browser click --role button --name "All games"
lobby-verify browser expect --role checkbox --text "Earlier game Lost 5-7 vs Verify Rovers"
lobby-verify browser expect --role checkbox --text "Earlier game vs Verify Rovers Two Field 3"
```

A played game the answer gives no result for reads as it always did.

```sh
lobby-verify browser open "/soccer"
lobby-verify browser click --role button --name "Use a Team ID"
lobby-verify browser fill --role textbox --name "Team ID" --value "900101"
lobby-verify browser click --role button --name "Find team"
lobby-verify browser click --role button --name "Add team : Verify Rovers, Team ID 900101"
lobby-verify browser click --role button --name "All games"
lobby-verify browser expect --role checkbox --text "Earlier game vs Verify Meteors"
```

### Flag overlapping games

Run `soccer-overlap` in a plain run. Falcons and Herons play each other, so one chosen game never overlaps itself.

```sh
lobby-verify browser open "/soccer?team=910301&team=910302"
lobby-verify browser expect --role status --text "1 of 1 game selected"
lobby-verify browser expect --role group --name "1 pair of selected games overlaps" --absent --timeout 1000
```

Falcons and Kestrels play different games at overlapping times. Check that Kestrels start closed. The overlap link opens their list and focuses the checkbox without making a request.

```sh
lobby-verify browser open "/soccer?team=910301&team=910303"
lobby-verify browser expect --role group --name "1 pair of selected games overlaps"
lobby-verify browser expect --role status --text "1 pair of selected games overlaps."
lobby-verify browser expect --role button --text "Verify Kestrels Stand-in Coed C" --in "region=Selected teams" --state collapsed
lobby-verify browser expect --role checkbox --text "Field 12" --absent --timeout 1000
lobby-verify browser click --role button --text "Field 12" --in "group=1 pair of selected games overlaps"
lobby-verify browser expect --role checkbox --text "Field 12" --state focused
lobby-verify browser expect --role checkbox --text "Field 12" --state checked
```

Unchecking a game clears the notice and the status says so. Checking it again brings both back.

```sh
lobby-verify browser click --role checkbox --text "Field 12"
lobby-verify browser expect --role group --name "1 pair of selected games overlaps" --absent --timeout 1000
lobby-verify browser expect --role status --text "No selected games overlap now."
lobby-verify browser click --role checkbox --text "Field 12"
lobby-verify browser expect --role status --text "1 pair of selected games overlaps."
```

Three games that overlap one another make three pairs, and removing a Team recalculates them.

```sh
lobby-verify browser open "/soccer?team=910301&team=910303&team=910305"
lobby-verify browser expect --role group --name "3 pairs of selected games overlap"
lobby-verify browser click --role button --name "Remove Verify Martins"
lobby-verify browser expect --role group --name "1 pair of selected games overlaps"
```

## Gotchas

- The stand-in is not the soccer backend. This recipe proves what the page and the site do with a backend's answers: what they ask for, what they show, what they pass on. It proves nothing about the league lookups, the real calendar files or real link tokens. Those belong to the soccer repo.
- To drive the real backend, start it from the soccer repo and launch with `--soccer-backend` and its address. It calls the league, its Teams are real, and the names and Team IDs in this recipe will not match.
- The stand-in serves a Session link only after the site asked it to make that link in this run, and it forgets every link when the run ends. Its token for Verify Rovers is always `WyI5MTAxMDEiXQ`, which is why the recipe can name it. A token it never made gets `404 invalid_link`, however well formed. So the fetch that works shows that the page made the link first.
- Some checks hold only the first time in a run: the Download control, the Link control and the Member link's control. After Copy Session link, the Link control's fetch answers 200. To do the recipe again, clean up and launch again.
- Game dates move with the day the run is made. Name a game by its field, not its date.
- A game's checkbox is named by its date, time, opponent and field in one line. Use `--text` with a part of it.
- One Team starts open. Several start closed. Open both Teams to see a shared game twice, once under each. Use `One game, also under` with the other Team's name to distinguish their checkboxes. A press on either changes both.
- A way to get the games is named by its title alone, such as `Session link` or `Download .ics`. Its description is the radio's description, so the name does not repeat it.
- After Add team the matches fold to one line, `Added` and the Team's name. `Show 2 matching teams` brings the list back when there was more than one match. A new search or another way to search brings it back too.
- The name of an Add team button has a space before its colon: `Add team : Verify Rovers, Team ID 910101`. Copy it from the snapshot.
- Under Next Session, Verify Rovers is offered twice, once for each ended Team ID, so its Add team button is not one. Verify Comets is offered once.
- Copy Session link shows `Copying didn't work in this browser.` here, because the helper refuses the page the clipboard. The link is in the field below. The copied outcome is not covered.
- Share these teams shows its link for copying by hand for the same reason. The copied outcome and a real share sheet are not covered.
- `Open in Apple Calendar` hands a `webcal:` address to the computer. A headless browser has nothing to open it with. Not covered.
- Add to Google Calendar and Add to Outlook.com lead to other sites, so a run checks only their addresses. What Google and Microsoft do with them is not covered.
- The steps under Your calendar differ for Apple Calendar, Google Calendar and Outlook. The first recipe chooses Apple Calendar. The steps for a downloaded file in the other two are not driven.
- What a Member gets here is in [Let's Plan Soccer for a Member](./soccer-my-calendar.md): Remembered teams and an old Member link. A Connected calendar and the daily update are not covered. The page for a Visitor has none of it. The recipe fetches only a Member link the site does not know, which shows the refusal and the log, not a Member's calendar.
