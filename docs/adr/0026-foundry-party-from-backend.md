---
status: accepted
date: 2026-12-28
---

# Show a Foundry group its party from the Foundry backend

Between sessions a player opening `/foundry` sees the host status and the group's recap card, while the Foundry server is usually stopped. Showing the campaign's characters, one-line summaries, companions, and portraits gives the group a view of its party whether the host is stopped, starting, or ready (#463).

## Where the party comes from and what the site keeps

A shutdown script on the Foundry host exports the open world's Party sheet when Foundry stops, and the Foundry controller (`CraigDevJohnson/foundry#115`) serves that last export over three read-only routes (`GET /parties`, `GET /parties/{world}`, and `GET /parties/{world}/{export}/portraits/{id}`). Names, summaries, and portraits stay with the Foundry backend, following [ADR 0001](0001-one-site-separate-tool-backends.md). The Lobby passes them through without storing characters or pictures.

The site keeps one new fact on the group's existing recap record (`recap#main`) in DynamoDB, which is `world`, a Foundry world ID matching `^[a-z0-9][a-z0-9-]{0,63}$` or empty for none. The attribute is omitted from DynamoDB when empty. Changing `world` leaves the draft, published card, writer, and members alone, and uses the same revision check as every other group setting.

## Decisions

Craig settled decisions 1 to 8 during triage on 2026-12-27, and triage settled decisions 9 to 14 on the same day from those choices, the Owner's rule in `CraigDevJohnson/foundry#78`, and the existing code.

1. (2026-12-27) Foundry is the source of the party. A host script exports the open world's party at shutdown and the Foundry controller serves the last export, so the page is at most one session behind and nobody types characters into The Lobby.
2. (2026-12-27) Each character shows its name, portrait, and one line such as "Level 5 dwarf cleric". Each companion shows its name and portrait. Player names and Foundry user names never appear.
3. (2026-12-27) A portrait is a small 384 by 384 pixel JPEG copy of at most 100,000 bytes made by the backend's export. The site stores no picture.
4. (2026-12-27) Only the group tied to the campaign's world, and Foundry Admins once #465 lands, read the party. No public page and no Member outside that rule sees it. The campaign is picked by its friendly name from `FOUNDRY_CAMPAIGNS`.
5. (2026-12-27) Art rights rest with the uploader in Foundry. The site records no source and checks none.
6. (2026-12-27) There is no per-character opt-in on the site. Whoever the GM puts on the Party sheet in Foundry appears for the people who already see those characters in Foundry.
7. (2026-12-27) The last export shows while the host is stopped, starting, or ready. With no campaign picked, no export yet, or an empty Party sheet, the page renders no strip and no error. A character without a portrait gets its name on a drawn placeholder tile. One quiet line states when the export was taken. A failed export keeps the previous one.
8. (2026-12-27) Foundry Admins will read the party without a place in the group when #465 widens the shared read rule.
9. (2026-12-27) The site keeps only the group's world ID beside the recap in its table. Characters, summaries, and portraits stay in the Foundry backend (ADR 0001).
10. (2026-12-27) A world ID never reaches a browser and never reaches a log. The picker shows and sends campaign names from `FOUNDRY_CAMPAIGNS`, and the server maps each name to its world ID.
11. (2026-12-27) The party route never reveals whether a group has a party. A Member who may not read it, a group with no campaign, a world outside the map, a missing or empty export, a malformed answer, and an unreachable backend all receive the exact same `200` `{"party":null}` body.
12. (2026-12-27) The page never shows which Member plays which character.
13. (2026-12-27) Removing a character happens on the Party sheet in Foundry at the next shutdown. Setting the group's campaign to none hides the strip on the next read.
14. (2026-12-27) Reading the party never starts, stops, or observes the host. The site sends only `GET` requests on the party routes.

On 2026-12-28 Craig narrowed the initial delivery of #463 to build directly on the current Foundry page ahead of #349 and #465.

- Who may read the party calls `store.FoundryRecap.MayRead(m)` as it exists today, which requires a place in the group and the `foundry` grant. Issue #465 will widen that one method later so Foundry Admins can read both the recap and the party without a second rule.
- The Campaign picker lives on Lobby Admin's group form (`GET` and `POST /api/lobby/recap`) for the Owner. The Foundry page's admin group route (`/api/foundry/recap/group`) stays in #465.
- The party strip sits directly before the recap section on `/foundry`, without waiting for #349's step tiles.

## Isolation, access checks, and binary portraits

`internal/party` owns `GET /api/foundry/party`, `GET /api/foundry/party/portraits/{export}/{id}`, and the campaign options lookup against `GET /parties`. It receives `*foundry.Tool.Get`, a signed GET-only method built on the existing backend client ([ADR 0006](0006-signed-requests-to-tool-backends.md)). It has no way to send `POST` or reach host-change routes, and it bounds every backend request at 5 seconds.

Both party routes check access in the same order as the page's other routes. `401 signed_out`, `403 no_access` (requiring the `foundry` grant), and `503 access_unavailable` return before any store or backend call. For an allowed Member, the route reads the group's record, checks `recap.MayRead(m)`, verifies that `recap.World` is set and present in `FOUNDRY_CAMPAIGNS`, and only then calls the backend. After the backend answers and before any text or byte leaves, the route checks `CurrentMember` a second time, as `internal/recap` does ([ADR 0023](0023-foundry-recap-in-the-site-table.md)). It also reads the group's record again, because the backend can take seconds to answer, and tests `recap.MayRead` and the world on that new record. A Member who lost Foundry while the read was in flight gets the refusal. One who lost only the place in the group, or whose group changed its campaign, gets the answer of anyone who may not read.

`internal/party` parses each backend manifest once at the boundary into typed values, enforcing at most 12 members, at most 4 companions per member, names of 1 to 80 characters without control characters or line breaks, summaries of at most 80 characters without control characters or line breaks, valid export and member IDs, and an RFC 3339 `exported_at`. Any failure rejects the whole answer as `malformed` and returns the single `{"party":null}` constant. Logs carry only fixed outcome words (`not_reader`, `no_world`, `not_in_map`, `no_export`, `backend_failed`, `malformed`, `empty`, `ok`) and numeric counts, never a world ID, campaign name, character name, or email address.

Portrait reads validate `{export}` (`^[A-Za-z0-9-]{1,40}$`) and `{id}` (`^m([1-9]|1[0-2])(c[1-4])?$`) before touching the store or backend, and answer `200` only when the backend returns `200` with a body starting with `FF D8 FF` and at most 100,000 bytes. Responses carry `Content-Type: image/jpeg`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, max-age=86400, immutable`. Every other non-auth outcome returns the same `404` JSON body. Because portraits are the site's first binary answers through Lambda's `httpadapter.NewV2`, `cmd/site/main_test.go` verifies that JPEG bytes leave base64-encoded and decode unchanged.

`internal/recap` continues to import neither `internal/backend`, `internal/foundry`, nor `internal/party`, held by `TestTheRecapHasNoWayToABackend`. It declares a small `Campaigns` interface returning plain data (the current campaign name and a name-to-world map of selectable campaigns). `internal/party` implements that interface and `internal/app` wires it. `GET` and `POST /api/lobby/recap` expose `campaign` (string or `null`) and sorted `campaigns`, dropping any name shared by two listed worlds in `FOUNDRY_CAMPAIGNS` while always keeping the group's current campaign mapped to its stored world so an unchanged save works when the backend cannot be reached. A save omitting `campaign` keeps the stored world so an older open page does not clear it.
