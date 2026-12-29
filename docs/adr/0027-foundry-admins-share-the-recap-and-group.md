---
status: accepted
date: 2026-12-28
---

# Give Foundry Admins the group's recap and settings

A Foundry Admin runs game night, but until now the grant added nothing to the recap. One named writer wrote the card, and only the Owner saw who was in the group. On 2026-12-27 Craig decided that Foundry Admins have admin-level access to everything on the Foundry page (#465). His reason was that they are likely to write the recaps too.

This amends [ADR 0023](0023-foundry-recap-in-the-site-table.md). It changes who reads and writes the recap, who manages the group, and whose loss of access withdraws a card. It also completes decision 8 of [ADR 0026](0026-foundry-party-from-backend.md), so Foundry Admins see the party. The rest of both decisions stands.

## Decisions

Craig made decisions 1 to 3 on 2026-12-27. Triage settled decisions 4 to 9 the same day, from those three, from his four decisions of 2026-12-25 in ADR 0023, and from the code.

1. (Craig, 2026-12-27) A Foundry Admin reads the published card, with or without a place in the group.
2. (Craig, 2026-12-27) A Foundry Admin reads and saves the draft, publishes and withdraws, beside the named writer. There is still one draft and one published card.
3. (Craig, 2026-12-27) A Foundry Admin sees and changes the group's name, Members and writer on the Foundry page. To pick Members they see the email addresses of Members who hold `foundry`. Before this, only the Owner saw those.
4. (Triage, 2026-12-27) Access stays the same for everyone else. A group player with `foundry` reads the card. A Member with `foundry` outside the group gets `{"recap":null}`, byte for byte what a player gets when nothing is published. A Member without `foundry` is refused. The named writer keeps every right, and still needs a place in the group and `foundry`.
5. (Triage, 2026-12-27) The Owner's card on Lobby Admin stays. It says whether there is a draft or a card and shows no words from either. `lobby-admin` alone still reads no card text.
6. (Triage, 2026-12-27) The site withdraws a card at the moment the Member who published it can no longer write. This is triage's reading of Craig's decision of 2026-12-25 that no card stays up once its publisher cannot take it down. It is not a new decision of his.
7. (Triage, 2026-12-27) The writer and every Foundry Admin share the draft. The revision check that stops two tabs overwriting each other now stops two people. Naming another writer or none, or removing the writer, still drops the draft, because the next writer may be a player. Removing an admin who is not the writer leaves it.
8. (Triage, 2026-12-27) `foundry-admin` includes `foundry` (#356), so an admin passes the page's own access check. No grant, stored key or includes rule changes.
9. (Triage, 2026-12-27) The recap still has no way to the Foundry backend. The site reads who holds `foundry-admin` from the Member's record, as it does for start and stop.

## One rule for four standings

A Member stands toward the recap as an outsider, a player, the writer or an admin. Each can do more than the one before.

| Standing | Who | Card | Draft, publish and withdraw | Group settings on Foundry |
| --- | --- | --- | --- | --- |
| Outsider | `foundry`, no place in the group | No | No | No |
| Player | `foundry` and a place in the group | Yes | No | No |
| Writer | The named writer, with `foundry` and a place in the group | Yes | Yes | No |
| Admin | `foundry` and `foundry-admin` | Yes | Yes | Yes |

The rule is still written once, on the record, and the routes and the store all use it. The admin standing needs `foundry` itself. A record from before #356 can hold `foundry-admin` alone. That Member can still start, stop and join Foundry. The Foundry page withholds the recap, party and settings until they hold `foundry` too.

The Owner manages the group through Lobby Admin with `lobby-admin`. That grant gives no standing on the Foundry page. An Owner who also holds `foundry` and `foundry-admin` is an admin there.

`GET /api/foundry/recap` adds `"writer":true` for the writer. A Foundry Admin gets `"writer":true` and `"admin":true`. Nobody else gets either key, and neither is ever sent as `false`.

## Whose card it is

The record now keeps who published the card, as an address and the generation of its invitation. That stays on the server. No answer or log carries it. A card published before this change has no publisher recorded, so the named writer counts as its publisher.

The publisher can have two ways to write. The card comes down when they lose the last one.

- **A writer who is not an admin** loses the role, their place in the group or `foundry`, or is removed.
- **An admin who is not the writer** loses `foundry-admin`, or is removed.
- **A Member who is both** keeps the card up while either right remains.

Naming another writer or none is stricter. It drops the draft and the card, whoever published it. Taking the writer out of the group no longer touches a card that an admin published.

A lost grant and the withdrawal are one transaction. A removal marks the Member first and cleans up after, as in ADR 0013, and the guard on every read covers the time between. That guard now asks whether the publisher can write, where it used to ask about the writer. Removing an admin who is neither the writer nor the publisher, and has no place in the group, leaves the record alone.

Removing the named writer’s membership deletes the shared draft. A card published by another Foundry Admin stays up. An admin can publish while the group has no writer.

## The group's settings on the Foundry page

`GET` and `POST /api/foundry/recap/group` are for a Foundry Admin. They answer what `/api/lobby/recap` answers, with a `roster` of the addresses the form can pick from. The roster is sorted and holds only current Members with `foundry`. A save takes the same fields as the Owner's and checks the same revision, because the settings, the draft and the card share one record.

- **Refusals.** A Visitor gets `401 signed_out`. A Member without both grants gets `403 no_access` before the site reads the group or the request's body. The site checks the admin again before it answers with addresses, and once more in the write itself.
- **Members the admin cannot see.** The Owner can give a place to a Member without `foundry`. The admin's form leaves that Member out, and a save keeps their place. If the hidden Member is the writer, saving with the writer left blank keeps them. The Owner still sees and changes both.
- **Picking someone who does not qualify.** An unknown address and a Member without `foundry` get the same `404 not_member`, so the answer does not say which it was.
- **No text.** Neither the answer nor the logs hold card or draft text.

When a Member who has a place or is the named writer gains `foundry`, they become visible in these settings. The grant and a revision increase commit together. Otherwise, an open form could omit that person and delete the draft during a name change. A stale save now gets `409 conflict`, and the page reads the group again. Giving Foundry to a Member with no assignment leaves the revision alone.

The transaction checks the assignment by address and invitation generation. A concurrent change to the assignment makes the grant retry. A draft save alone cannot block the grant by changing the revision. If the site cannot read the recap, it leaves the grants unchanged.

The page shows the settings only after the recap's answer says `"admin":true`. They are a request of their own, so a failure there leaves the status, joining and the recap as they were.

## The party and the campaign

#463 landed first, so the group already has a campaign and the page already shows a party. The party's routes use the recap's rule for reading. Widening that rule lets a Foundry Admin read the party with no second rule. The party's checks and its answer for everyone else stay as ADR 0026 describes.

The settings on the Foundry page include the same **Campaign** choice as Lobby Admin, by display name and never by world ID. The names come from `internal/party`, through the small interface ADR 0026 added. The party package looks up the names with a signed `GET /parties`. It is the only part of the settings that can, and the current campaign stays in the list when the backend is out of reach. Reading or changing a card or a draft asks the backend for nothing. `internal/recap` still imports none of `internal/backend`, `internal/foundry` and `internal/party`.

## What to know later

More people see private text and addresses than before, so a mistake in the rule discloses both. Keep the rule in one place and test it for all four standings.

ADR 0023 describes how the writer's saves can hold up the Owner's changes for a moment. Now any Foundry Admin's saves and settings changes can do the same, to the Owner and to each other. The page reads the record again after a refused save.

The recap's routes check the Member twice around card and draft text, as ADR 0023 describes, and read the recap once. The party's routes also read the record again, because they wait for the backend in between (ADR 0026).

The previous version of the site does not know who published a card. While it runs, it shows a card only while the named writer can write, and a change it saves to the recap drops the recorded publisher. From then on this version treats the named writer as the publisher.
