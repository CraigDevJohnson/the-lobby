# What Foundry asks its backend

Foundry at `/foundry` shows the status and the way into Craig’s Foundry Virtual Tabletop server. Members with admin access start and stop it from the same status card (#440), and put off its idle stop there (#459). Old bookmarks still use `/foundry/admin`. The site answers that address with a 303 to `/foundry` and sends sign-in returns there too.

The site owns the page, sign-in and access checks. The Foundry backend owns the server’s status and changes it ([ADR 0001](adr/0001-one-site-separate-tool-backends.md)). The site never reaches the Foundry host or AWS on a Member’s behalf.

The backend lives in the [foundry](https://github.com/CraigDevJohnson/foundry) repo: its controller, one Lambda per site environment named `foundry-<environment>-controller`, deployed by that repo's Deploy workflow (`infra/README.md`, The controller). Its `docs/status-api.md` is the backend's own copy of this contract; this page is the contract the site's side (`internal/foundry` and `internal/party`) is built against. Until `FOUNDRY_BACKEND_URL` names a backend, a Member with the `foundry` grant is told Foundry has no server configured; there is no local default. Nothing is simulated. The controller can be tried on its own: the foundry repo's `task run` serves it at `http://127.0.0.1:8083` (it needs AWS read credentials), and `curl http://127.0.0.1:8083/server` reads the status (its `docs/status-api.md`). It can't be reached through the site on a developer's computer: sign-in is disabled there, so `/api/foundry/server` answers `401 signed_out` and never calls the backend.

## How the site calls it

The site checks the stored grant on every request. Either `foundry` or `foundry-admin` allows the player status and join link. Only `foundry-admin` allows the admin status, start, stop and keep-on. Giving a Member `foundry-admin` also gives them `foundry`, never the reverse (#356). An older record with only `foundry-admin` still allows joining and server controls. The group’s recap, its settings and its party require `foundry` itself, also for a Foundry Admin ([ADR 0027](adr/0027-foundry-admins-share-the-recap-and-group.md)).

After the check, the site calls the backend. Outside a developer’s computer it signs each request, body included, as for Let’s Plan Soccer ([ADR 0006](adr/0006-signed-requests-to-tool-backends.md)); `FOUNDRY_BACKEND_SIGNING` overrides that the same way `SOCCER_BACKEND_SIGNING` does. The controller's Function URL uses `AWS_IAM` auth and lets only `site-<environment>-server` call it. The Member is named in `X-Lobby-Member` (their email). Reading the status does not use it, and the backend never logs it for a read; a start, stop or keep-on logs it as who asked, with the site role AWS verified for the signature.

### `GET /server`

`200` with the server's status:

```json
{
  "state": "ready",
  "join_url": "https://foundry.craigdevjohnson.com/join",
  "started_at": "2026-10-13T18:00:00Z",
  "checked_at": "2026-10-13T18:03:12Z",
  "checks": {
    "host": "running",
    "agent": "online",
    "foundry": "responding",
    "stop": "none"
  }
}
```

- `state`: one of
  - `stopped`: the host is stopped.
  - `starting`: the host is starting, or it is running and Foundry's join page has not answered yet, less than 10 minutes after the host started.
  - `ready`: the host is running, no stop is under way, and Foundry's join page answered 200. This includes setup, when no game is open.
  - `stopping`: the host is shutting down, or it is still running while a stop sent through The Lobby shuts Foundry down and powers it off (`checks.stop` is `in_progress`, or `succeeded`, less than 15 minutes after the stop was sent). The page shows `stopping` on a running host then, whatever the join page answers.
  - `unresponsive`: the host is running but Foundry's join page has not answered 200, 10 minutes or more after the host started (or the backend can't tell when it started). A license screen or crash can cause this.
  - `unknown`: the backend could not read the host's state, or the host is running and the stop recorded on it could not be read, so a stop may be under way. It never guesses one.
- `join_url`: the join page players open. Always present.
- `started_at`: when the host last started, in UTC (RFC 3339). Present only while `checks.host` is `pending` or `running` and EC2 gave a start time; the page must not count on it. Only admins see **On since 7:02 PM**, and only while `state` is `ready` or `unresponsive`.
- `checked_at`: when the backend finished looking, in UTC (RFC 3339).
- `checks` records what the controller observed.
  - `host`: the EC2 instance's state: `pending`, `running`, `stopping`, `stopped`, `shutting-down` or `unknown`.
  - `agent`: whether Systems Manager can reach the host: `online`, `offline`, `unknown` or `not_checked`.
  - `foundry`: what the join page answered: `responding`, `unexpected_response`, `unreachable`, `unknown` or `not_checked`.
  - `stop`: the latest stop sent since the host last started: `none` (also when its record has expired, long after it ended), `in_progress`, `succeeded` (Foundry is down and the host powers off a minute later), `failed` (it failed, timed out or was cancelled, and the host stays on), `unknown` or `not_checked`.
  - `world`: the open world's ID, when known on a `ready` host. The site removes it before answering the browser.
  - `no_world`: only the boolean `true`, only on a `ready` host when the controller knows that no world is open. The two world fields are mutually exclusive.

Both status routes use the controller's observation from this launch, at most 30 seconds old. A missing, invalid or stale sample leaves both world fields out. A fresh positive count overrides a conflicting no-world sample. Zero alone says nothing about whether a game is open. Start and stop responses omit both fields.

On a confirmed `ready` response with `checks.no_world` set to `true`, the page says **Foundry is on. No game is open.** For admins, a failed stop still takes precedence. Stop and its confirmation stay available to them.

The page hides **Open Foundry**, the address and sharing, including any message already on screen. The URL stays in the response and in the page's memory. A new reading without the flag restores ordinary behavior. A failed or stale check still offers the known link with a warning, without sharing.

The Lobby can ship first. An older controller leaves out the flag. An older page ignores it and keeps offering the link.

`GET /server` never carries player counts, `idle_stop_at` or `last_run`. Neither status route includes player names, world titles, provider errors, the join page's content, instance IDs or IP addresses.

`404` with `{"code": "no_server"}` when the host is terminated or gone, for example in the middle of a rebuild. Any other answer is shown as "Foundry's status can't be checked right now".

The backend looks for at most 6 seconds. The site gives up on it after 7 and answers within 8, so a slow look is reported as unavailable, never cut off. The backend also answers `GET /healthz` with `204` for its own post-deploy check. Lobby Admin's Site card asks it too, signed and naming no Member, and shows only whether a `2xx` came back within 6 seconds.

The VIP Lobby's live line asks `GET /server` for a Member with the `foundry` grant, signed and naming no Member. For `ready`, the Cabinet tile says "No game open" when `checks.no_world` is `true` and "Up" otherwise. The other lines are "Off", "Starting" and "Stopping". Any other state, a refusal, or no answer within 6 seconds gives no line, and Foundry's tile stays as it was. So a backend that uses all its 6 seconds to look gives no line, though Foundry’s page still waits for it.

### `GET /admin/server`

This route can add `checks.users`, `idle_stop_at` and `last_run` to the status from `GET /server`. When `state` is `ready`, `checks.users` counts people connected to the active world, including the GM. The controller omits the count unless it has a valid reading from this launch at most 30 seconds old. Start and stop responses never include it; a keep-on response can, as it has this route's shape.

Only admins see the count. The page accepts non-negative safe integers, including an explicit `0`. When the card confirms **Foundry is responding**, it shows the count before the host times. A stale or unconfirmed status, any other displayed state, or a missing or invalid count removes the line.

The stop question still includes the count for a confirmed `ready` response that carries one, even after a failed stop. Zero reads **Foundry reports nobody connected.** The Member must still confirm the stop.

The backend stops the host after 60 minutes with nobody connected or no world open. `idle_stop_at`, at the top level, is when that is due, in UTC (RFC 3339, whole seconds):

```json
"idle_stop_at": "2026-10-13T19:40:00Z"
```

It is present only while the host is running, the backend's idle timer is counting, no stop is under way and nobody is connected. So its presence says that nobody is connected, which players are never told (foundry#78). `GET /server` and the start and stop responses never carry it. The answer to [`POST /server/keep-on`](#post-serverkeep-on) carries the new time.

Admins see **Stops by itself around 11:40 PM if nobody joins**, in the Member's time zone, rounded up to five minutes. A missing or invalid time, one before `started_at` or one that has passed shows no line. Without a confirmed `ready` or `unresponsive` status there is no line either.

The optional `last_run` object describes the last run of a stopped host (#458). The controller sends it only when EC2 reports `stopped` and supplies a start time. Both times use UTC in RFC 3339 with whole seconds.

```json
{
  "state": "stopped",
  "join_url": "https://foundry.example.test/join",
  "checked_at": "2026-10-14T15:00:00Z",
  "last_run": {
    "started_at": "2026-10-14T01:02:00Z",
    "stop_requested_at": "2026-10-14T05:41:00Z",
    "stopped_by": "idle"
  }
}
```

- `started_at` always gives the start of that run.
- `stop_requested_at` records when the controller requested a stop. Shutdown can still fail. A stop through the EC2 console or `task host:stop` leaves this field absent unless the controller requested a stop earlier in the same run.
- `stopped_by` can accompany the stop time. The controller sends `idle` for its own idle check or `lobby` for a request from this environment's site. It omits other values and never names a Member.

`GET /server` and the start and stop responses never carry `last_run`. Players are never told when Foundry last ran or what stopped it.

On a confirmed `stopped` status, admins see the run in their own time zone. A run across midnight names both days. A start alone gives **Last started Tuesday at 7:02 PM.** The [Foundry brief](../.impeccable/surfaces/route-foundry.md#last-run-on-the-admin-card-2026-12-31-458) gives each sentence and the calendar rules.

The page needs a readable `started_at` and `checked_at` with the start no later than the check. It shows a stop and its cause only when the stop time falls between them, inclusive. Missing or invalid details leave the status and controls unchanged. The page never announces the run. A stale or unconfirmed status shows no run, as with an older controller that omits the field.

Only the configured site's IAM role session can read this route. The controller returns `404` with `{"code":"not_found"}` for other callers, including its local listener.

### `POST /server/start`

Starts a stopped host. The site sends no body.

- `202` with the status, in the shape of `GET /server`, when EC2 accepted the start: `state` `starting`, the checks it could not take yet `not_checked`, and no `started_at` yet. Foundry starts with the host.
- `200` with the current status when there is nothing to start: the host is already starting or running with no stop under way. A start never restarts Foundry.
- `409` with `{"code": "stopping"}` while the host is stopping or a stop is under way. It can be started once it is `stopped`.
- `404` with `{"code": "no_server"}` as for `GET /server`.
- `503` with `{"code": "status_unknown"}` or `{"code": "start_failed"}` when the backend could not read the host or EC2 refused the start. Nothing is retried.

### `POST /server/stop`

Shuts Foundry down as the foundry repo's `task host:stop` does, then powers the host off. EC2 stops it a minute later. Even when Foundry reports zero connections, the Member must confirm that nobody is playing or preparing a game. Only then does the site send `{"nobody_playing": true}`.

- `202` with the status, `state` `stopping` and `checks.stop` `in_progress`, when the stop was sent. The status follows it from there: `stopping`, then `stopped`. If the shutdown fails, the host stays on and `checks.stop` turns `failed`; Craig gets an alert.
- `200` with the current status when there is nothing to stop: the host is already stopped or stopping, or a stop is under way. So a stop asked for after another was sent sends nothing; two at the same moment can each send one, and the second finds Foundry already down.
- `409` with `{"code": "starting"}` while EC2 reports the host `pending` (`checks.host`), or `{"code": "agent_offline"}` when the host's Systems Manager agent is not connected yet, for example in the first minute after it booted. Nothing was sent; the page can ask again shortly.
- `400` with `{"code": "confirmation_required"}` without the confirmation. The site never sends a stop without it.
- `404` with `{"code": "no_server"}` as for `GET /server`.
- `503` with `{"code": "status_unknown"}` or `{"code": "stop_failed"}` when the backend could not read the host or the stop recorded on it, or Systems Manager refused the command. Nothing is retried.

A stop takes no backup; it is not a game session's end. Both site environments' backends act on the one host, so a Member on the dev site stops the host production shows.

### `POST /server/keep-on`

Starts the idle stop's 60 minutes again from this request (#459, CraigDevJohnson/foundry#113). The site sends no body, and the backend ignores one.

- `200` with the status in the shape of `GET /admin/server`, when the backend wrote the new time. `idle_stop_at` is 60 minutes after the request. Each request gives another hour from its own time, and there is no cap.
- `409` with `{"code": "not_idle"}` when there is no idle stop to put off: the host is not running, a stop is under way, somebody is connected, no timer runs yet, or the backend can't tell whether anyone is connected. Nothing is written.
- `404` with `{"code": "no_server"}` as for `GET /server`.
- `503` with `{"code": "status_unknown"}` when the backend can't read the host or the recorded stop, or `{"code": "keep_on_failed"}` when EC2 refuses the write or doesn't answer in time. After a timeout the timer may or may not have moved.

Only the configured site's IAM role session can use this route, as for `GET /admin/server`; other callers get `404` with `{"code":"not_found"}`. The backend logs which Member asked, as for a start or stop. An idle check that had already decided to stop the host when the request arrived still stops it, even after a `200`.

The Lobby can ship first. A backend without the route answers `404` `not_found`, the site answers `tool_unavailable`, and the page says the press didn't work.

### Party routes (`GET /parties`, `GET /parties/{world}`, `GET /parties/{world}/{export}/portraits/{id}`)

The site also reads exported party data through three read-only backend routes ([ADR 0026](adr/0026-foundry-party-from-backend.md)). None of these routes can observe, start, or stop the host. They read only the last shutdown exports stored by the Foundry controller, so they answer whether the host is stopped, starting, or ready. Only the configured site's IAM role session can call them; other callers receive `404` `not_found`. `internal/party` calls them through `*foundry.Tool.Get`, which can send only a signed `GET`, and bounds each request at 5 seconds.

- `GET /parties`: `200` with `{"worlds":["<world-id>"]}` listing each world ID with a current export, or `{"worlds":[]}`. The group's settings routes, on Lobby Admin and on the Foundry page, use it to build the selectable `campaigns` list.
- `GET /parties/{world}`: `200` with `export` (1 to 40 ASCII letters, digits, or hyphens), `exported_at` (RFC 3339 UTC), and `members` (0 to 12 entries). Each member carries `id` (`m1` to `m12`), `name`, optional `summary`, boolean `portrait`, and 0 to 4 `companions` (`id` `m1c1` to `m12c4`, `name`, and boolean `portrait`). The route returns `404` `{"code":"no_party"}` when the world has no export and `503` `{"code":"unavailable"}` on store errors.
- `GET /parties/{world}/{export}/portraits/{id}`: `200` with `Content-Type: image/jpeg` and a 384 by 384 pixel JPEG of at most 100,000 bytes. The route returns `404` `{"code":"no_portrait"}` for an invalid segment, older export, unknown character, or unusable image, and `503` `{"code":"unavailable"}` on store errors.

## What the site answers the page

Every route always answers JSON with `Cache-Control: no-store`. Nothing about the server reaches anyone without the route's grant, and the backend is never called for them.

The page reads `/api/me` before its first status check and again when its tab returns. With confirmed admin access it asks for the admin status. Otherwise it uses the player route and omits host times, the last run, counts and failed stops. A failed identity read leaves the player page available and makes no claim about lost access.

When the Member loses admin access, or an admin request returns `403 no_access`, the page closes any stop question and checks the player route. The card says **You can no longer start or stop Foundry.** once. Only a refusal on the player route denies the whole page. A `401 signed_out` asks the person to sign in.

### Campaign names

Both status reads and the answers to start, stop and keep-on strip `checks.world` and any `checks.campaign` the controller sent. Only the site can set `checks.campaign`. It sends the campaign name chosen by the Owner when the state is `ready`, the ID is a string in the map and `checks.no_world` is not `true`. With no fields to change, the answer passes through byte for byte.

The optional GitHub secret `FOUNDRY_CAMPAIGNS` supplies the same Lambda setting in dev and production. Use a JSON object such as `{"test-world":"The Test Campaign"}` with 1 to 16 distinct keys matching `^[a-z0-9][a-z0-9-]{0,63}$`. Each name must have 1 to 60 characters after trimming spaces. Control characters and line breaks are invalid.

The site reads the map once at startup. An empty or missing setting gives no names. A malformed setting disables the whole map and logs one warning without the value. The site logs neither IDs nor names. Deploy again after changing the secret.

The shared card shows **Open now: &lt;name&gt;** only on a fresh **Foundry is responding** reading. The Cabinet tile, tab title and shared messages omit the name.

### `GET /api/foundry/server`

The site calls `GET /server` for Members with the `foundry` or `foundry-admin` grant. This route never returns a count, `idle_stop_at` or `last_run`, even for a Member with both grants. The backend leaves all three out of `GET /server`. The site also removes `idle_stop_at` and `last_run` from that answer, and from the answers to a start or stop, in case the backend sends them by mistake.

| Answer | When |
|---|---|
| `200` with the backend's status | The backend answered `200` in full, as JSON within 64 KiB, with one of the states under `state` and a `join_url` that is exactly `https://host[:port]/join`, under those exact lowercase keys. The site applies the campaign rules above and removes any `idle_stop_at` and `last_run`. Any other `200` is `tool_unavailable`. |
| `404` `no_server` | The backend answered `404` with the code `no_server`. Only `{"code": "no_server"}` comes through; any other `404` is `tool_unavailable`. |
| `401` `signed_out` | No Sign-in session, or one that no longer counts. |
| `403` `no_access` | A Member with neither grant. |
| `503` `access_unavailable` | Access could not be checked. |
| `503` `not_configured` | `FOUNDRY_BACKEND_URL` is unset. |
| `503` `tool_unavailable` | The backend could not be reached, AWS refused the site's signature (`401` or `403`), the backend answered anything else (a redirect, which the site never follows, or a `404` other than `no_server` included), or its answer broke off, ran past 64 KiB or was not exactly one JSON value. The site logs why. When `FOUNDRY_JOIN_URL` is set, the answer also carries it as `join_url`, so a failed status check never keeps a Member with either grant from joining. |

The site’s own answers have the form `{"code": "...", "message": "..."}`. Only a `tool_unavailable` status response can include the fallback `join_url`, after the grant check and only when `FOUNDRY_JOIN_URL` is set. An invalid fallback stops the site from starting.

Set `FOUNDRY_JOIN_URL` in both environments to the same `https://host[:port]/join` address as the controller’s `FOUNDRY_HTTPS_URL`. When this fallback is set, the site logs one warning for each accepted status whose `join_url` differs from it. This includes statuses returned by successful starts, stops and keep-ons. The site keeps the controller’s join link.

### `GET /api/foundry/admin/server`

The site checks the `foundry-admin` grant before calling `GET /admin/server`. A Member without it gets `403` `no_access`. The same response rules apply as for the player route. A valid status passes through with any `checks.users`, `idle_stop_at` and `last_run` intact. A backend `404` `not_found` becomes `503` `tool_unavailable` with the fallback `join_url` when configured.

### `POST /api/foundry/server/start` and `POST /api/foundry/server/stop`

Starting and stopping, for Members with the `foundry-admin` grant, in this order of checks. A valid status includes the controller’s `join_url`. Failed starts and stops never include the fallback.

| Answer | When |
|---|---|
| `403` `cross_site` | The browser says the request came from another site (`Sec-Fetch-Site` other than `same-origin`). Checked first, so another site can't change the server through a Member's browser. |
| `401` `signed_out`, `403` `no_access`, `503` `access_unavailable` | As for the status. |
| `400` `confirmation_required` | A stop whose body is not a JSON object of at most 1 KiB with `nobody_playing` set to `true`. The backend is never called. |
| `503` `not_configured` | `FOUNDRY_BACKEND_URL` is unset. |
| `202` or `200` with the backend's status | The backend began the change, or there was nothing to change. The site applies the same campaign, idle time and last run rules as on the player route. The answer must be JSON within 64 KiB with one of the states under `state` and a `join_url` that is exactly `https://host[:port]/join`, under those exact lowercase keys. A `202` must be in the change's own state, `starting` for a start and `stopping` for a stop. A `200` must be in a state with nothing to change: `starting`, `ready` or `unresponsive` for a start, `stopped` or `stopping` for a stop. Any other state is `tool_unavailable`. |
| `404` `no_server` | As for the status. |
| `409` with only the backend's `code` | The backend refused for a reason that route gives: `stopping` for a start, `starting` or `agent_offline` for a stop. Nothing else from the refusal comes through, and any other reason is `tool_unavailable`. |
| `503` `tool_unavailable` | Anything else, as for the status, including a `409` without one of those codes, the backend's own `503`s and `400`. The message is "Foundry's server can't be changed right now". The page can't tell whether the change happened, so it reads the status rather than asking again. |

### `POST /api/foundry/server/keep-on`

Putting off the idle stop, for Members with the `foundry-admin` grant. The checks are a start's and a stop's, in the same order. The site sends the backend no body, whatever the page sent.

| Answer | When |
|---|---|
| `403` `cross_site` | The browser says the request came from another site. Checked first, and the backend is never called. |
| `401` `signed_out`, `403` `no_access`, `503` `access_unavailable` | As for the status. |
| `503` `not_configured` | `FOUNDRY_BACKEND_URL` is unset. |
| `200` with the backend's status | The backend answered `200` with a status that passes the checks of a change's answer, in `starting`, `ready` or `unresponsive`. The site applies the campaign rules, keeps `idle_stop_at` and `checks.users` and removes any `last_run`. This is the one change answer that keeps `idle_stop_at`. Any other `200`, and a `202`, is `tool_unavailable`. |
| `404` `no_server` | As for the status. |
| `409` `not_idle` | The backend refused with that code. Nothing else from the refusal comes through. |
| `503` `tool_unavailable` | Anything else, including a `409` with another code and the backend's own `503`s. The message is "Foundry's server can't be changed right now". |

The page offers **Keep it on for an hour** beside **Stops by itself around 11:40 PM if nobody joins**, and waits 12 seconds for the answer. On a `200` it shows the new time and says **Foundry stays on until around 12:10 AM if nobody joins.** On a `409`, a `503`, no answer or an answer it can't read, it reads the status once. If the line still shows, the card says **That didn’t work. Foundry still stops by itself around 11:40 PM.** with that status's time.

### `GET /api/foundry/party` and `GET /api/foundry/party/portraits/{export}/{id}`

Both routes require a Sign-in session and the `foundry` grant, answering `401 signed_out`, `403 no_access`, or `503 access_unavailable` before reading the group or calling the backend. Who may read the party is decided by `store.FoundryRecap.MayRead`, the recap's own rule: `foundry` with a place in the group, or `foundry` with `foundry-admin` (ADR 0027). It is checked before the backend call and again before any text or byte leaves. World IDs never appear in any response or log line.

- `GET /api/foundry/party` answers `200` with `{"party":{"as_of":...,"members":[...]}}` (`Cache-Control: no-store`) when the Member may read, the group has a world in `FOUNDRY_CAMPAIGNS`, and the backend returns a valid non-empty export. Each portrait is either a `/api/foundry/party/portraits/{export}/{id}` path or `null`, `summary` is omitted when absent, and `companions` is always an array. Every other non-auth outcome (not a reader, no world, world outside the map, no export, empty export, backend failure, or malformed answer) returns the exact same `200` `{"party":null}` body.
- `GET /api/foundry/party/portraits/{export}/{id}` validates `{export}` (`^[A-Za-z0-9-]{1,40}$`) and `{id}` (`^m([1-9]|1[0-2])(c[1-4])?$`), reads the group's stored world on the server, and answers `200` with `Content-Type: image/jpeg`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, max-age=86400, immutable` only when the backend returns `200` with JPEG bytes (`FF D8 FF`) of at most 100,000 bytes. Every other non-auth outcome returns the same `404` `no_portrait` JSON answer (`Cache-Control: no-store`).

### Group campaign on `/api/lobby/recap` and `/api/foundry/recap/group`

Both routes answer `GET` and `POST`. The first is the Owner's, with `lobby-admin`. The second is a Foundry Admin's, with `foundry` and `foundry-admin`. Each adds `campaign` and `campaigns` to the group answer. The names are the only part of a group answer that can need the backend. Card and draft routes never call it. `campaign` is the `FOUNDRY_CAMPAIGNS` name of the group's stored world, or `null` when none is set or the world left the map. `campaigns` is the sorted list of names for worlds that are in `FOUNDRY_CAMPAIGNS` and listed by `GET /parties`, minus any name shared by two such worlds. The group's current campaign always stays in `campaigns` and maps to the stored world, so an unchanged save works when the backend cannot be reached.

`POST` on either route accepts an optional `campaign` field with an offered name or `null` to clear the world. Omitting `campaign` keeps the stored world so an older open page does not clear it. A name that is not offered returns `400 bad_request`.
