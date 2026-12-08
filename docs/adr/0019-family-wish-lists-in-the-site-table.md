---
status: accepted
date: 2026-11-27
---

# Keep family wish lists in The Lobby's table

Wish Lists serves one invited family group with The Lobby's Sign-in session and per-Tool grants. On 2026-11-27, Craig chose to keep the lists in the site's existing DynamoDB table. This extends the exception to separate Tool backends in ADR 0001. A separate service would need its own deployment, storage, and access policy for a small collection of lists whose access and removal already belong to The Lobby.

Each list has its own record. The wishes array stores the editor's order. The site checks the list's revision before writing so stale requests cannot overwrite newer changes. Every family read and editor write needs the `wish` grant. A Member edits their personal list, and the Owner edits managed lists for people who do not sign in. Taking away the grant ends access to the family directory and leaves the personal list visible to the family. Removing the Member deletes their personal list as part of the existing removal process. Managed lists belong to the family and survive removal of a Member.

## Share links and purchase marks

An editor can enable sharing for one list. The URL fragment holds a random token. The browser sends the token in the API request body to keep it out of request paths and referrers. A record keyed by the token digest points to the list. The site confirms that the token is still active on the list and that a personal list's recipient still has the `wish` grant. Replacing or revoking a link updates both records in one transaction. The public response includes notes only when the editor opts in. Shared responses request no caching and no search indexing.

Each wish can request between one and ten units. A new wish saved without a quantity requests one. An edit that omits quantity keeps the saved value. The list record keeps purchase counts by wish and by opaque buyer key. The key comes from the purchasing Member's membership or the guest's browser cookie. A stored mark from before quantities were introduced represents one unit. Shoppers see the total and their own count. The recipient's signed-in response omits purchase information.

Purchase writes advance a separate revision from list and share edits. Conditional writes protect against concurrent purchases, edits, and link changes. If an editor lowers the requested quantity below the total already purchased, the wish shows as purchased. Shoppers can still reduce or undo their own purchases. Removing a wish drops its purchases in the same write. Revoking a link leaves the purchases in place.

The table keeps purchase marks as strings. Single-unit marks keep the original buyer key format. Other marks use a versioned string so a revert can still read the list and preserve purchases. The previous version shows a versioned mark as purchased, with no undo action. If it writes a list, that list's requested quantities revert to one.

## Received wishes

The list record holds up to 50 active wishes and 24 received wishes in separate ordered arrays. The limits leave room for list notes and purchase counts in one DynamoDB item. Regular saves preserve the received wishes. Only list editors can read the received wishes or move wishes between the arrays.

Moving a wish to Received clears all of its purchases in the same conditional write and keeps its requested quantity. Restoring it appends the wish to the active array with every unit available. Public share links and family shoppers read only the active array.

## Added dates

The site records when each wish was added. The server sets the time on the save that first puts a wish on its list, as Unix seconds in `added_at` on the wish's entry in the list record. Later saves keep the stored time by wish ID through edits and reordering, and no save takes a time from the request. Removing a wish and adding it again starts a new date. A wish received and put back keeps its date, because it moves between the arrays whole, and a save cannot add a received wish again as new. Purchase writes change only the purchases, so a shopper never changes a date the recipient sees. Wishes saved before the site recorded dates have no `added_at`. The page shows no date for them and sorts them after dated wishes. A date adds at most 15 bytes to a wish's entry, and the largest list, with every wish dated, still fits in one DynamoDB item. The previous version drops `added_at` from any list it writes, including on a purchase, so after a revert those wishes show no date.
