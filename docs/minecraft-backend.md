# What the Minecraft page asks its backend

The Minecraft page at `/minecraft` shows each world's status in its own card, offers Start when a world is stopped and Stop when it is ready, and helps a Member join from their device ([brief](../.impeccable/surfaces/route-minecraft.md)). Each world (Survival, Creative, Adventure) runs on its own server at its own address, and starts and stops on its own; several can run at once. The site owns the page, sign-in and the access check; the Minecraft backend owns the server's status and starting and stopping it ([ADR 0001](adr/0001-one-site-separate-tool-backends.md)). The site never reaches the game host, its Crafty Controller or AWS on a Member's behalf.

The backend lives in the [minecraft](https://github.com/CraigDevJohnson/minecraft) repo (`lambda/launcher`, deployed by its `docs/operations/launcher.md`); this page is the contract the site's side (`internal/minecraft`) is built against. Until `MINECRAFT_BACKEND_URL` names a backend, the page says no server is set up for Minecraft, on a developer's computer too. Nothing is simulated.

## How the site calls it

The site checks the Member's grant first: `minecraft` for the `/server` routes and `minecraft-admin` for the `/mods` routes (neither route group accepts the other's grant, but giving a Member `minecraft-admin` also gives them `minecraft`, never the reverse, #356). Only then does it call the backend, signing each request outside a developer's computer as for Let's Plan Soccer ([ADR 0006](adr/0006-signed-requests-to-tool-backends.md)); `MINECRAFT_BACKEND_SIGNING` overrides that the same way `SOCCER_BACKEND_SIGNING` does. On the `/server` routes the Member is named in `X-Lobby-Member` (their email), which the backend can log as who started or stopped the server. The `/mods` routes carry no Member detail at all: the backend logs a switch as its world, mod and new setting only. The VIP Lobby's live line asks `GET /server` too, for a Member with the `minecraft` grant, signed and naming no Member ([The VIP Lobby's line](#the-vip-lobbys-line)). Lobby Admin's Site card also asks `GET /server`, signed and naming no Member, and shows only whether a `2xx` came back within 6 seconds, since this one takes four on its own while a world's game doesn't answer.

On Lambda, a new copy of the site opens a connection to the backend while it starts, before it takes a request, and keeps it for its first request. It sends no request on that connection, so the backend doesn't run ([ADR 0002](adr/0002-go-backends-on-aws-lambda.md)).

### `GET /server`

`200` with every world's status, in display order:

```json
{
  "name": "Survival",
  "state": "stopped",
  "connection": {
    "java": { "address": "survival.mc.example.net" },
    "bedrock": { "address": "survival.mc.example.net", "port": 19132 }
  },
  "worlds": [
    {
      "id": "survival",
      "name": "Survival",
      "state": "stopped",
      "connection": {
        "java": { "address": "survival.mc.example.net" },
        "bedrock": { "address": "survival.mc.example.net", "port": 19132 }
      }
    },
    {
      "id": "creative",
      "name": "Creative",
      "state": "ready",
      "idle_stop_at": "2030-01-16T02:40:00Z",
      "connection": {
        "java": { "address": "creative.mc.example.net" },
        "bedrock": { "address": "creative.mc.example.net", "port": 19132 }
      }
    }
  ]
}
```

- `worlds`: every world, in the order the page shows them. Each entry is one world's status in the shape described below, plus its `id`, which matches `^[a-z][a-z0-9-]{0,31}$` and is what the page sends to start or stop it. The page leaves out an entry without a usable id, reads an entry whose state it doesn't know as `unknown`, and keeps the first entry for an id listed twice.
- The top-level fields repeat the first world, so a page that does not read `worlds` keeps working. When `worlds` is absent, or holds no usable entry, the page shows the top-level status as one server, as it did before there were worlds, and starts and stops it without a body.
- The backend answers inside the site's 7 seconds, so it reads the worlds side by side.

Each world's status:

- `name`: what the page calls the world.
- `state`: one of
  - `stopped`: not running; the page offers Start server.
  - `starting`: a start is under way.
  - `ready`: players can join. This means the game itself accepts players, not that the host or Crafty is up. The page offers Stop server.
  - `stopping`: shutting down; the page offers nothing.
  - `maintenance`: not available to Members; the page offers nothing.
  - `failed`: a start was confirmed to have failed; the page offers to start again.
  - `unknown`: the backend can't confirm the state. It may add `last_known` (any state but `unknown`), which the page labels as not confirmed now.
- The optional `idle_stop_at` gives the RFC 3339 time when an empty, ready world can begin shutting down. The backend uses the first empty observation for this host launch plus the configured idle period. It omits the time if someone is playing, the idle stop is off, the record is missing or stale, or a drain is active or blocked. The page rounds to five minutes in the viewer’s time zone. In Boise, the example above reads “Nobody's playing. It turns itself off around 7:40 PM.” The check runs every five minutes. A missing or invalid time leaves the card unchanged. The next status without the field or a refused stop clears the line.
- `connection.java`: the Java address, with `port` only when it is not Java's default. Leave it out when there is no verified value; the page then says connection details are unavailable.
- `connection.bedrock`: the Bedrock address and port, both required. Leave it out when either is unverified.

`404` with `{"code": "no_server"}` when no server is configured. Any other answer is shown as "We can't confirm the server status". That includes a redirect, which the site never follows, and an answer that breaks off, runs past 64 KiB or isn't JSON: the site reads each answer whole before passing any of it on.

### The VIP Lobby's line

Minecraft's tile on The VIP Lobby carries one line about the worlds. The site reads them by the rules above and names each one as the backend does. It says which worlds are `ready` ("Survival and Creative are running"), or else which are `starting` ("Survival is starting"), or else, when every world is `stopped`, "All Worlds off". Any other state while none is ready or starting, a name of more than 32 characters, a refusal, or no answer within 6 seconds gives no line, and the tile stays as it was.

### Which world a start or stop is for

A start or stop names its world in a JSON body, `{"world": "creative"}`, with `Content-Type: application/json`. The site builds that body itself from the id the page sent, after checking it against the id rule, and signs it with the request; a page body that isn't a JSON object of at most 1 KiB, or names something that isn't a world id, gets `400` with `{"code": "bad_request"}` and the backend is never asked. Nothing else the browser sends reaches the backend, so `force` and `archive` stay with the operator workflows in the minecraft repo. Without a world the site sends no body, which the backend reads as its first world.

Each answers that one world's status, in the shape of one entry above, or one of the codes below. A world the backend doesn't have gets `409` with `{"code": "unknown_world"}`, and nothing changes; the page then reads the list again.

### `POST /server/start`

Starts the world if it is `stopped` or `failed`, then answers `202` (or `200`) with its status. It is idempotent: while the world starts or runs, a second request changes nothing and gets the current status back, so repeated taps, refreshes and several Members starting at once all end up on the same start. It never reports `ready` because a start was accepted.

### `POST /server/stop`

Stops the world if it is `ready`. It answers:

- `202` with its status, with `state` `stopping`, when the stop began. The page then asks every 5 seconds, as it does whenever a world is stopping.
- `200` with the world's current status when nothing changed: its host is already stopped or stopping, or a stop is already under way. As with starting, repeated taps and several Members stopping at once end up on the same stop.
- `409` with `{"code": "players_online", "players": N}` when N players are online. Nothing changes: the backend never kicks players, so until nobody is playing it refuses. The site passes on only the reason and the page says only that someone is playing, so how many never reaches the browser: the Minecraft page leaves player information out. The page never sends a force flag; that exists only for an operator workflow in the minecraft repo.
- `409` with `{"code": "players_unknown"}` when the game could not be asked who is online (the status ping failed). Nothing changes.
- `409` with `{"code": "starting"}` while a start is still under way. Nothing changes.
- `409` with `{"code": "unknown_world"}`, as above.
- `404` with `{"code": "no_server"}`, as the other routes.

Anything else means the stop could not be confirmed. A stop drains the world's server first (a Crafty save, an archive to S3, then the game stops), then stops its host and parks its DNS; it takes about ten minutes.

## Mods

Each world offers its own mods from a reviewed list, each on or off by default, and a Member with the `minecraft-admin` grant can switch any of them for one world. A switch applies the next time that world starts; a world that is running keeps the mods it started with.

### `GET /mods`

```json
{"worlds": [{"id": "creative", "name": "Creative", "mods": [
  {"id": "fawe", "name": "FastAsyncWorldEdit", "version": "2.16.2",
   "summary": "Bulk building tools: copy, paste, fill and brushes.",
   "source": "https://modrinth.com/mod/tFLdoQMh",
   "default": true, "enabled": false}]}]}
```

The worlds come in the same order as `GET /server`, each with the mods it offers in order of mod id. `default` is whether the mod is on in that world unless switched, and `enabled` whether it is on from the world's next start. World and mod ids follow the world id rule above. The page leaves out a world or mod without a usable id, and a mod without a clear `default` or `enabled`. `source` is the mod's own page and is left out when none is known; the page offers **Mod page** only for an `https` address on `modrinth.com` or `github.com`.

### `POST /mods`

The body is `{"world": "creative", "mod": "fawe", "enabled": false}`. As with a start, the site builds it itself from the ids and setting the page sent, after checking both ids against the id rule; anything else, or a body over 1 KiB, gets `400` with `{"code": "bad_request"}` and the backend is never asked. It answers `200` with the whole `GET /mods` shape as the backend now has it, or `409` with `{"code": "unknown_world"}` or `{"code": "unknown_mod"}` when that world doesn't exist or doesn't offer that mod; nothing changes then.

## Players, operators and backups

Minecraft Admin manages the shared allowlist, each World’s operators, backups and restore receipts. These routes require `minecraft-admin`. The site sends no Member identity to the Minecraft backend. It builds each request from checked values. A malformed body or one larger than 1 KiB gets `400 bad_request` before any backend call. The site logs no player names. The restore and release routes filter both success and refusal responses as described below. On the other routes the site passes on the code alone for a `409` and the backend response for a `404`.

| The page asks the site | The site asks the backend |
| --- | --- |
| `GET /api/minecraft/admin/players` | `GET /server/allowlist` |
| `POST /api/minecraft/admin/players` | `POST /server/allowlist` |
| `GET /api/minecraft/admin/archives?world=<id>` | `GET /server/archives?world=<id>` |
| `POST /api/minecraft/admin/archives/release` | `POST /server/archives/release` |
| `GET /api/minecraft/admin/restore?world=<id>` | `GET /server/restore?world=<id>` (optional `&check=1` on both) |
| `POST /api/minecraft/admin/restore` | `POST /server/restore` |
| `GET /api/minecraft/admin/operators` | `GET /server/operators` |
| `POST /api/minecraft/admin/operators` | `POST /server/operators` |

### The allowlist

`GET /server/allowlist` answers `{"players": [{"edition": "java", "name": "SomeName"}]}`, where `edition` is `java` or `bedrock` and `name` is the Java account name or the Bedrock gamertag as someone would type it. `POST /server/allowlist` takes `{"operation": "add", "edition": "java", "name": "SomeName"}` (`add` or `remove`); a Java name is 3 to 16 letters, digits or underscores, and a gamertag up to 16 letters, digits, spaces or underscores. It answers `200`, `404` with `player_not_found` when no account has the name, or `409` with `linked_account` for a gamertag linked to a Java account. Minecraft Admin reads the list again after every change. With a world running, the backend answers a change only once that world has taken it, which is usually 10 to 30 seconds and can be a couple of minutes, so the site waits up to 23 seconds for a change to the allowlist or to operators (7 for everything else). The backend saves the change before any world takes it and carries on after the site stops waiting, so when the wait runs out the page says it couldn't confirm the change and shows the list it read again. It says the list was read again only while the list on screen is from a read that started after the change's answer. Otherwise, as when that read fails or lands behind a newer one, it says the list couldn't be read again just now. The backend also saves the change and then answers an error while a world is starting, and that world takes the change at its next start. The page can't tell whether an unanswered change reached the backend at all, so the same line says that, if the change was saved, a running world can take a minute or two to catch up and a world that is starting takes it then. Lobby Admin's line says the same. After about 3 seconds of waiting, the page says a running world can take up to half a minute and that nothing needs pressing.

A player who is added can join a running or a stopped world straight away. A world that is starting when the change arrives takes it at its next start, and the page's outcome says both. A name the backend refuses (`player_not_found`, `linked_account`) or the page's own check refuses is said under the name field, which is marked invalid, and not in the section's status line. Sending a name clears that error, and it comes back only if the backend refuses the name again.

Taking a player off the allowlist also ends their operator status in every world. Before it acts, the Remove question names the worlds where the player is an operator ("X is also an operator in Survival and Creative, and stops being one."), or, when the operators couldn't be read, says they stop being an operator in any world. The outcome names those worlds again, or, when the operators couldn't be read before the removal, says the player is no longer an operator in any world. When a removal goes through but the operators can't be read again after it, Operators keeps the list it has without that player, and still says it may be out of date. Each world's line under Operators says what its last change did only while the operators as last read agree with it, so a removal here or in another tab takes away a line that no longer holds.

Lobby Admin also adds a player through `POST /api/minecraft/admin/players`, for a Member just given Minecraft, when the person using it holds `minecraft-admin`. It keeps no player name and reads no list back, so when the wait runs out it points to Players on Minecraft Admin, and taking a player off stays there.

### Archives and a restore

`GET /server/archives?world=<id>` answers `{"world":"survival","archives":[{"name":"20261016T031500Z.tar.gz","size":123456789,"modified":"2026-10-16T03:15:42Z"}]}`. The timestamp in the name gives the backup time. **Show backups** lists five at a time in the Member’s time zone. The page marks the newest ordinary backup.

Copies the backend kept before a loader upgrade come after the ordinary backups, as `{"name":"keep/20261008T110000Z.tar.gz","size":110000000,"modified":"2026-10-21T18:00:00Z","kept":true}`. The page lists all of them under the World’s own backups and never offers to restore one. It leaves out an archive whose name and `kept` disagree.

`GET /server/restore?world=survival` returns `{"world":"survival","receipt":null}` when the Minecraft backend has no receipt. Otherwise the object in `receipt` gives the latest accepted request for that World.

```json
{
  "archive": "20261129T120000Z.tar.gz",
  "accepted_at": "2026-12-23T10:00:00Z",
  "outcome": "restored"
}
```

The backup time and the request time are separate. An archive name can include the `keep/` prefix. The Minecraft backend distinguishes a recorded request (`accepted`), confirmation that the archive is in place (`restored`), a reported failure (`failed`), and a missing outcome (`unconfirmed`). The backend starts the game after the adapter confirms the backup is in place. Only the Worlds tab can tell you when the game is ready.

**Review restore** adds `&check=1` to the read. The reply also contains `eligible`. Only `true` with no pending restore opens the question. The check gives no start or stop access and reserves nothing. If the check fails, the admin can try the read again. A Member with Minecraft access can stop the World if necessary. Minecraft Admin checks the signed-in Member’s grants with `GET /api/me` before it requests any lists, on opening and on return. Only a confirmed `minecraft` grant enables links to the Worlds tab. The same answer settles `minecraft-admin` ([What the page does with it](#what-the-page-does-with-it)). Missing or unreadable grants leave the admin with instructions for getting help. The page never needs a World status read to check eligibility.

Only confirmation sends `POST /api/minecraft/admin/restore`. The site calls `POST /server/restore` with `{"world":"survival","archive":"20261129T120000Z.tar.gz"}`. The Minecraft backend checks the World and archive again. A concurrent start can still give `409 not_stopped`. A `202` means the backend recorded the request. The site returns only `{"accepted":true}` for that response and only the recognized code for a refusal. The site withholds the backend’s status and connection details from the browser. It never resends the restore automatically.

The site returns `503 tool_unavailable` when an older backend lacks this route, the reply is invalid, or the requested check is missing. A null receipt and an unavailable read have different meanings.

The browser reads one receipt per World when the page opens, on return and after a request for that World. These reads take their turn with the page's others, as [What the page does with it](#what-the-page-does-with-it) says. **Check for a result** reads it on demand. The receipt stays beside the World even with its list closed. Other admins see the same server record. Backups displays `accepted` as **Waiting** and the other outcomes as **Restored**, **Failed** or **Unconfirmed**. A lost response to a restore also appears as **Unconfirmed**, with wording that leaves acceptance open until a receipt confirms it. Each admin sees **Review restore** disabled while the outcome is `accepted`. Closing a list clears a refusal and leaves its receipt intact. A new request replaces the receipt only when the Minecraft backend accepts it. Deploy both Minecraft backends before the site. Their world records are shared, and an older writer can drop the receipt.

### Releasing a kept copy

**Release** appears beside a kept copy once the World has an ordinary backup made after it. It asks first. Only the confirmation sends `POST /api/minecraft/admin/archives/release`. The site calls `POST /server/archives/release` with `{"world":"survival","archive":"keep/20261008T110000Z.tar.gz"}`. The backend deletes the copy, and the Owner can bring it back for 14 days. The site accepts a `200` only when it is `{"world":"survival","released":"keep/20261008T110000Z.tar.gz"}` for the same World and copy, and answers the same.

| The backend answers | The page |
| --- | --- |
| `404 archive_not_found` | says someone else already released the copy and reads the list again |
| `409 no_newer_archive` or `409 restore_in_progress` | says why in the copy’s row and changes nothing |
| `409 unknown_world` | says the World isn’t there any more |
| anything else, or nothing | says it couldn’t confirm the release and reads the list again |

The site passes on those codes alone. The last row reaches the page as `503 tool_unavailable`. That covers the backend’s `502 release_unconfirmed` and `502 archives_unconfirmed`, and an older backend without the route.

The backend decides again. Its newer backup must have a checksum. After a restore from the kept copy, it must also be newer than that restore. So the page can offer **Release** and still be told `no_newer_archive`.

### Operators

Minecraft Admin calls the shared allowlist the **player list**. If the latest reads confirm the player list and every World’s operator list are empty, Operators offers one link to add a player. A failed read, a missing World or a pending operator change keeps the individual World rows when available.

After a successful addition, the current player and operator lists must confirm that player and role before the page offers the same player in other Worlds. Only a World with a known list that lacks that player gets a button. Each press uses the existing single-World request. Selections in the other menus stay independent.

`GET /server/operators` answers `{"worlds": [{"id": "survival", "operators": [{"edition": "java", "name": "SomeName"}]}]}`. `POST /server/operators` takes `{"world": "survival", "operation": "add", "edition": "java", "name": "SomeName"}` and answers `200`, or `409` with `not_allowlisted` (only a player on the allowlist can be an operator) or `unknown_world`.

## Family goals

A World can have one family goal. Minecraft Admin sets the activity, target, last day and leaderboard choice. The Lobby saves these settings, the starting stop and a revision. [Minecraft PR #164](https://github.com/CraigDevJohnson/minecraft/pull/164) implements the counters for [The Lobby #282](https://github.com/CraigDevJohnson/the-lobby/issues/282).

The editor checks an edited target or last day when the Member leaves that field. A valid date also appears in words, using the same Boise day as the saved summary. Submission checks all fields and focuses the first invalid one. The site still validates every write.

The editor keeps a draft for each World in memory while the page is open. With any unsaved draft, including a closed one, the page asks the browser to warn before navigation or reload. Sign out checks first, before it sends either logout request. A draft does not survive leaving the page.

A failed refresh leaves the last settings visible with a warning. If a later read or a rejected save reveals a newer revision, the editor keeps the draft separate from the newer settings. The notice shows the complete saved goal, including its audience, after a successful check. A failed check offers **Retry** in its place. The admin can discard the draft or choose **Keep editing my draft** to keep their edits and pick up changes to untouched settings. An activity and its target stay together. A World without a saved goal needs an explicit choice about showing usernames and scores.

**Blocks placed** shows Ledger’s setting for Creative’s next start from the latest successful mods response. A failed read leaves the setting unknown. The editor can reveal the switch in Mods without changing it. The settings and the placement reading answer different questions. Only the backend can confirm the reading needed to start a goal.

### What the backend answers

`GET /server/totals?world=survival` gives the counters at the latest confirmed ordinary stop. The site saves only the time of that stop, `taken_at`, as the starting point.

```json
{"world":"survival","taken_at":"2026-12-20T20:00:00Z","totals":{"diamond_ore":770,"logs":6800,"mob_kills":1440,"crafted":3450,"ender_dragon":3}}
```

For progress the site sends all four additional fields together. The request below counts gains through the last stop before December 28 at midnight in Boise. The stop at `start` supplies the baseline. The family total includes contributions from players who are no longer on the allowlist. Only the signed site role can request names. With `leaderboard=0` the backend omits `players`.

```http
GET /server/totals?world=survival&counter=diamond_ore&start=2026-12-20T20:00:00Z&before=2026-12-28T07:00:00Z&leaderboard=1
```

```json
{"world":"survival","counter":"diamond_ore","start":"2026-12-20T20:00:00Z","taken_at":"2026-12-22T04:15:00Z","total":45,"players":[{"edition":"java","name":"AlexTest","score":40,"rank":1}]}
```

The site checks the World, counter, start, timestamps, scores and ranks. It accepts whole numbers up to 2^53 − 1 and at most 200 named contributors. The scores together cannot exceed the family total. Equal scores share a rank, ordered by lowercase name and then edition. The next rank counts every player ahead.

Creative adds one more counter, `blocks_placed`: blocks players place by hand, never by a command. The unfiltered answer for `world=creative` may carry `"blocks_placed"` inside `totals`, a whole number from 0 up to 2^53 − 1, only when the backend has a trustworthy Creative placement reading. A missing key means no valid starting reading, as from a backend that predates the counter. `0` is a valid reading. The five original counters never depend on it. Asking for `counter=blocks_placed` in any other World is `400 bad_request`. With no placement reading at `start`, the answer is `404 no_totals`, and a later reading that is missing, unreadable or inconsistent is `502 totals_unconfirmed`. Rankings, ties, the cutoff and the allowlist filter are the same as for every counter. The site can ship before the backend: until the backend sends the key, a Blocks placed goal can't start and every other goal works as before.

The backend returns `400 bad_request` for invalid queries, `403 forbidden` for unauthorized name requests, `409 unknown_world` for an unknown World, `404 no_totals` for a missing baseline and `502 totals_unconfirmed` when it cannot confirm the reading. The [backend contract](https://github.com/CraigDevJohnson/minecraft/blob/fcf3de52bb55c213b540e3be8d8ca941b1a5a166/docs/operations/launcher.md#family-goals) covers permissions and rollout.

### What the site offers

- `GET /api/minecraft/goal?world=survival` requires `minecraft`. With no goal, the site returns `{"world":"survival","goal":null}` without calling Minecraft. Otherwise the response includes the goal and its progress. When the backend can’t confirm the score, `progress.status` is `unavailable` and there are no numbers or names. The site checks the grant, current goal revision and deadline again before sending scores.
- `GET /api/minecraft/admin/goal?world=survival` requires `minecraft-admin` and returns settings and a revision only. `POST /api/minecraft/admin/goal` saves a JSON body with `world`, `counter`, `target`, `end_date`, `leaderboard` and `revision`. `POST /api/minecraft/admin/goal/clear` needs `world` and `revision`. Both writes require the admin grant. Clearing advances the revision. Any stale write returns `409 conflict`. Starting again after the last day also requires `restart_ended: true`. If midnight passes in transit, an ordinary save returns a conflict and leaves the previous starting stop in place.

Choose `diamond_ore`, `logs`, `mob_kills`, `crafted` or `ender_dragon`, or in Creative alone `blocks_placed`. The site refuses `blocks_placed` in any other World with `400 bad_request` before it asks the backend anything. Starting a Blocks placed goal needs the backend's placement reading at the latest stop. Without one the site answers `409 no_placement`, saves nothing and leaves the World's current goal and revision as they were, and Minecraft Admin says that Creative needs a recorded stop with placement tracking. Editing the target, last day or leaderboard of a running Blocks placed goal needs no reading. Set a target from 1 to 1,000,000. The last day must be today or later in Boise, at most 60 days ahead and within 90 calendar days of the starting stop. Starting a goal, changing activity or saving an ended goal uses the latest confirmed stop. Changing the target, last day or leaderboard switch keeps the original starting stop. If no suitable reading exists the site explains why and leaves the previous goal intact.

The response includes `ends_at`, the UTC instant of midnight after the last day in Boise. At that instant, the Worlds tab hides names and requests the final count. The backend retains each reading for 120 days from its stop, even if it prunes the matching backup. An old goal can still show its settings after a reading expires, but its total becomes unavailable. The Lobby never stores or logs player names or scores from the leaderboard.

## What the page does with it

The page shows a column per World once `GET /api/me` confirms the Member's `minecraft` grant and `GET /api/minecraft/server` returns the Worlds. Each column shows that World's address for the chosen device, in the backend's order. Family goals load after the Worlds appear. A Visitor, a Member without access or a failed identity check gets no World details, even if status arrived first. The page discards that answer. It never saves Worlds between visits.

One status check serves every card. The visible page asks every 5 seconds while any world is starting or stopping, or was when a check got no answer, and every 30 seconds otherwise. The browser allows 12 seconds for each status GET, including the response body. A timeout leaves the status unconfirmed and lets the Member check again. The Worlds tab's goal reads and every read on Minecraft Admin have the same 12 seconds. A start or a stop has no deadline in the browser. If the first check gets no answer, the page says it can't confirm the server status and shows no world until one is heard from. A start's or stop's answer goes in the card of the world it was sent for. Start is offered only while a world can be started, and Stop only while a world is `ready`. Stop asks the Member to confirm in its card before anything is sent; a `409` is shown in that card with its reason and changes nothing. If a start or stop request gets no answer, that card says it couldn't tell whether the request arrived and offers a status check, never the same request again. After four minutes in `starting` a card says the start is slow and that nothing needs pressing; it never calls a slow start failed.

The Admin tab at `/minecraft/admin` lists the mods by name, with the worlds in the backend's order, each mod with its version, what it does, a link to its own page when the backend names one, and a switch for each world that offers it. **Mod page** opens the external link in a new tab. A common version appears beside the name. When at least two known versions differ, **Compare versions** lists versions in World order. When the description is shortened, **Details and versions** opens both. It skips Worlds without the mod and marks an unknown version as **Version not listed**. The header counts the mods enabled for each World’s next start. **Compare with** groups the mods enabled in one World, the other World, and both. The groups use the complete grid even when a search hides rows. Builds for different loaders can share a name. When a World lists the same name twice, the grid and comparison use mod IDs to keep the builds distinct. Following a link focuses the corresponding switch and clears a search only if it hides that switch. This sends no settings request. The page doesn’t show `default`. One switch is sent at a time, and the page then shows the backend's answer rather than what it asked for, and says in that world's section what changed and that it applies from that world's next start. A setting switched during the visit says "Changed this visit" under its switch until it is switched back or the page is reloaded; that compares only with what the page first loaded. If a switch is refused or gets no answer, the page reads the list again so it shows only what the backend has; if an unanswered switch's re-read fails too, the page says it can't tell whether the mod was switched until the list can be read. It never says which world is running; the Worlds tab does that.

Both addresses open the same Minecraft screen. On `/minecraft` the first script queues `GET /api/me` and `GET /api/minecraft/server` together, before the Minecraft screen finishes loading. Both use the page's four read slots and the usual retries for a gateway refusal. Only a `200` with the site's Visitor or Member response settles access. An unreadable answer offers Retry. Only the first confirmed Member can use the opening status answer, once. Polling, returning to the tab and checking again ask for fresh status. The site checks the grant on every action and read.

Opening `/minecraft/admin` starts with `GET /api/me` alone. Sign-in accepts either catalog path and recognized section or mod switch fragments on `/minecraft/admin`.

Opening **Worlds** starts no management requests. The page loads the Admin script only when the Member opens **Admin**. It checks `minecraft-admin` before asking for mods, players or operators. Each list loads independently. Goal settings and restore receipts wait for the World names. The five sections stay mounted across tab changes for the same admin, so a change can finish and a draft survives. A change is never sent again automatically.

On return, `GET /api/me` takes the next free slot. Queued reads and earlier replies wait for the answer. While the page is visible with admin access, it checks identity again every 30 seconds. A new Member starts with fresh data. A sign-out or an explicit grant refusal from any section cancels outstanding reads and removes the affected controls. A player who loses admin access or opens a management link sees a notice and the World controls. The old management data and announcements cannot return with a late answer.

When the mods can’t be read, Mods offers Retry. Goals, Players, Operators and Backups use their own routes. Goals, Operators and Backups name the worlds from the last mods answer of the visit, then any world only the operators answer lists, by its id; if the mods failed and never answered this visit, the operators' order is used. With neither, Goals and Backups both link to **Retry failed sections**. The shared action reads only failed lists, including failed receipt reads, and sends no changes. A section that read its list once this visit keeps it when a later read fails, and says in one quiet line, with Retry, that the list couldn't be read again just now and may be out of date. Only a section that has never read its list says it can't load it. Each time the page is shown again it refreshes mods, goal settings, players, operators and restore receipts, except a section with a change on its way.

Changing sections inside Admin sends no new request. With three Worlds, opening Admin asks for ten reads. The access check comes first, then three lists, then a goal and a restore receipt for each World. On a return, the page refreshes the lists after checking access, except where a change is pending. The browser keeps no answers (`cache: "no-store"`). Each document uses at most four read slots. Several documents together can exceed the site's limit of ten concurrent requests.

Both tabs of the Minecraft page use the same read queue as every other page (#430). The site marks API responses with `X-Lobby-Response: 1`, including responses it forwards. Only an unmarked `503` with the gateway’s JSON body `{"message":"Service Unavailable"}` earns another attempt. Each pause lasts 1 to 1.5 seconds and keeps the slot. The third refusal ends the read. Each attempt gets 12 seconds from dispatch through the body. A site error, a lost connection or a timeout ends the read at once. A change waits for no slot and is never automatically repeated. A failed list offers Retry.

The dev site and the production site call Minecraft backends that share the same hosts and records, so a start, a stop or a switch on dev is real.
