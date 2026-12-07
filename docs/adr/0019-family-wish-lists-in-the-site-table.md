---
status: accepted
date: 2026-11-27
---

# Keep family wish lists in The Lobby's table

Wish Lists serves one invited family group with The Lobby's Sign-in session and per-Tool grants. On 2026-11-27, Craig chose to keep the lists in the site's existing DynamoDB table. This extends the exception to separate Tool backends in ADR 0001. A separate service would need its own deployment, storage, and access policy for a small collection of lists whose access and removal already belong to The Lobby.

Each list has its own record. The wishes array stores the editor's order. The site checks the list's revision before writing so stale requests cannot overwrite newer changes. Every family read and editor write needs the `wish` grant. A Member edits their personal list, and the Owner edits managed lists for people who do not sign in. Taking away the grant ends access to the family directory and leaves the personal list visible to the family. Removing the Member deletes their personal list as part of the existing removal process. Managed lists belong to the family and survive removal of a Member.

## Share links and purchase marks

An editor can enable sharing for one list. The URL fragment holds a random token. The browser sends the token in the API request body to keep it out of request paths and referrers. A record keyed by the token digest points to the list. The site confirms that the token is still active on the list and that a personal list's recipient still has the `wish` grant. Replacing or revoking a link updates both records in one transaction. The public response includes notes only when the editor opts in. Shared responses request no caching and no search indexing.

Each purchase mark occupies one entry in the list record, keyed by wish ID. The entry holds an opaque key derived from the purchasing Member's membership or the guest's browser cookie. The site sends shoppers the purchase state and whether they can undo it. It omits that information from the recipient's signed-in response.

Purchase writes advance a separate revision from list and share edits. Conditional writes protect against concurrent marks, edits, and link changes. Removing a wish drops its mark in the same write. Revoking a link leaves the marks in place.

## Received wishes

The list record holds up to 50 active wishes and 25 received wishes in separate ordered arrays. Regular saves preserve the received wishes. Only list editors can read the received wishes or move wishes between the arrays.

Moving a wish to Received drops its purchase mark in the same conditional write. Restoring it appends an available wish to the active array. Public Share links and family shoppers read only the active array.
