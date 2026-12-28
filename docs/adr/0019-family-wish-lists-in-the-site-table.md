---
status: accepted
date: 2026-11-27
---

# Keep family wish lists in The Lobby's table

Wish Lists serves one invited family group with The Lobby's Sign-in session and per-Tool grants. On 2026-11-27, Craig chose to keep the lists in the site's existing DynamoDB table. This extends the exception to separate Tool backends in ADR 0001. A separate service would need its own deployment, storage, and access policy for a small collection of lists whose access and removal already belong to The Lobby.

Each list has its own record. The wishes array stores the editor's order. The site checks the list's revision before writing so stale requests cannot overwrite newer changes. Every family read and editor write needs the `wish` grant. A Member edits their personal list. The Owner edits managed lists for people who do not sign in, and can name co-editors for each one. Taking away the grant ends access to the family directory and leaves the personal list visible to the family. Removing the Member deletes their personal list as part of the existing removal process. Managed lists belong to the family and survive removal of a Member.

## Share links and purchase marks

An editor can enable sharing for one list. The URL fragment holds a random token. The browser sends the token in the API request body to keep it out of request paths and referrers. A record keyed by the token digest points to the list. The site confirms that the token is still active on the list and that a personal list's recipient still has the `wish` grant. Replacing or revoking a link updates both records in one transaction. The public response includes notes only when the editor opts in. Shared responses request no caching and no search indexing.

Each wish can request between one and ten units. A new wish saved without a quantity requests one. An edit that omits quantity keeps the saved value. The list record keeps purchase counts by wish and by opaque buyer key. The key comes from the purchasing Member's membership and a secret outside the table, or from the guest's browser cookie. A stored mark from before quantities were introduced represents one unit. Shoppers see the total and their own count. The recipient's signed-in response omits purchase information.

Purchase writes advance a separate revision from list and share edits. Conditional writes protect against concurrent purchases, edits, and link changes. If an editor lowers the requested quantity below the total already purchased, the wish shows as purchased. Shoppers can still reduce or undo their own purchases. Removing a wish drops its purchases in the same write. Revoking a link leaves the purchases in place.

The table keeps purchase marks as strings. Single-unit marks keep the original buyer key format. Other marks use a versioned string so a revert can still read the list and preserve purchases. The previous version shows a versioned mark as purchased, with no undo action. If it writes a list, that list's requested quantities revert to one.

## Buyer keys

On 2026-12-27 we chose HMAC-SHA-256 for a Member's purchase marks and holds. The input stays `member\x00` followed by the normalized email address, a zero byte and the membership generation. The result stays in lowercase hexadecimal. A guest's key still comes from the random secret in their browser cookie.

The table contains the email and generation. With the old SHA-256 key, a reader could match them to purchases. After the rewrite, the table alone cannot identify a current Member's marks. An administrator who can also read the secret can still match them.

Craig creates a different 32-byte secret for each environment by hand in Parameter Store. OpenTofu would keep a copy in state. The SecureString is the only copy. We do not rotate it. Never delete or overwrite it. Losing it leaves purchases visible to shoppers but prevents Members from changing or undoing their previous marks.

The site recognizes the old key for reads and writes Member changes under the new key. After deployment the Owner runs `site wish rekey` to move current Members' marks and holds. It adds units and keeps the later hold end when both keys exist. It leaves guests and removed Members alone.

A revert loses no marks. The earlier site sees rewritten purchases as someone else's, offers no undo and counts rewritten holds as someone else's until they end. It writes new marks under the old key. Run the command again after rolling forward.

## Moving a wish between lists

An editor can move an active wish between two lists they edit. The site takes the wish from the stored source list and appends it to the destination. The wish keeps its ID, added date, picture, quantity and other details. Purchase marks belong to gifts for the original recipient, so the move clears them for that wish alone. The editor sees the same notice whether or not anyone marked a purchase. Each list keeps its own share link and settings.

One transaction checks the editor’s membership and grants, writes both lists and advances both list revisions. Each write checks the list ID, list revision and purchase revision. A concurrent purchase can be read again without discarding another shopper’s marks. A stale edit, a full destination or a wish ID already present there, including in Received, leaves both lists unchanged.

## Received wishes

The list record holds up to 50 active wishes and 24 received wishes in separate ordered arrays. The limits leave room for list notes and purchase counts in one DynamoDB item. Regular saves preserve the received wishes. Only list editors can read the received wishes or move wishes between the arrays.

Moving a wish to Received clears all of its purchases in the same conditional write and keeps its requested quantity. Restoring it appends the wish to the active array with every unit available. Public share links and family shoppers read only the active array.

## Added dates

The site records when each wish was added. The server sets the time on the save that first puts a wish on its list, as Unix seconds in `added_at` on the wish's entry in the list record. Later saves keep the stored time by wish ID through edits and reordering, and no save takes a time from the request. Removing a wish and adding it again starts a new date. A wish received and put back keeps its date, because it moves between the arrays whole, and a save cannot add a received wish again as new. Purchase writes change only the purchases, so a shopper never changes a date the recipient sees. Wishes saved before the site recorded dates have no `added_at`. The page shows no date for them and sorts them after dated wishes. A date adds at most 15 bytes to a wish's entry, and the largest list, with every wish dated, still fits in one DynamoDB item. The previous version drops `added_at` from any list it writes, including on a purchase, so after a revert those wishes show no date.

## Product pictures

A wish can carry one picture (#170). It is an `https` address that the site found on the page at the wish's product link, stored on the wish. The picture follows from the link, so only the site sets it. The page can ask to remove it and cannot supply one. Removing applies to the picture the wish has, so a save that also changes the link still looks at the new link.

The site looks when a save gives a wish a new or changed link, before it writes the list. Lambda does no dependable work after it answers, and a second write would need its own revision check. The lookup has 3 seconds and never fails the save. A save makes one lookup at most. The page changes one wish per save, and one lookup bounds what a save can make the site fetch. The site does not look again until the link changes. A wish saved before this change gets a picture the next time its link changes.

A Member types the link, so the lookup treats the link and the page as hostile. `internal/linkimage` connects only to public addresses, and it judges the address it actually connects to, for the first request and for each redirect. It uses ports 80 and 443, follows at most 3 redirects, and sends no cookie, no credentials, and nothing about the Member or the list. It reads at most 512 KB of the page after decompression and at most 1 MB from any one connection, and it judges a page that is longer, or that stops part way, by what arrived. The 3 seconds cover the whole lookup, redirects included, and the site closes every connection the lookup opened when the lookup ends. Its errors are fixed values, so the logs say why a lookup found nothing and never name the link.

It keeps a picture's address only when that address is `https` on the standard port and its host could be on the public web. It refuses a private or local address in any spelling a browser reads as one, and it refuses `localhost`. It makes no connection to the picture's host, so it cannot tell where a public name leads inside a reader's own network.

A wish's link and its picture's address together take at most 2,048 bytes, which is what a link alone may take. The site keeps no picture that does not fit beside its link, so the largest list still fits in one DynamoDB item with its received wishes. A picture moves with its wish into Received and back.

Browsers load each picture from its own host, without a referrer. The site does not copy or proxy pictures. Doing that would make it store and serve other sites' files for a picture that the list reads fine without. The cost is that the host sees the internet address of whoever opens the list, and that reader's browser may send it a cookie the host set earlier. Privacy and the share panel say so.

The previous version of the site does not know the picture field. If it writes a list, that list loses its pictures, and each one returns the next time its link changes. A page loaded before this change cannot remove a picture, because a save that says nothing about a picture keeps it.

## External wish lists

A list can link to up to four of the person's wish lists at other stores, such as an Amazon wish list, so the family does not copy those wishes onto the list. The links are in `links` on the list record and take at most 1,024 bytes together. With them, the largest list measures 409,432 bytes, under DynamoDB's 409,600-byte item limit (`TestAFullListFitsInOneItem`). The site trims each link, drops blanks and repeats, and refuses anything but an `http` or `https` web address. A save that leaves out `links` keeps the stored ones, so a page loaded before this change cannot clear them. An empty array clears them.

The site never asks a linked page for anything. A store's list needs no picture, and a lookup would let a Member make the site fetch an address of their choice on every save. The page draws the logo of each store it knows and a globe with the address for any other store, so no logo loads from a store. A store's logo appears only on the domains that store uses, so a look-alike such as `amazon.xyz` shows its own address. The reader's browser opens a store's list only when the reader chooses its logo.

Family reads and share links send the links when a list has some. A share link has no setting to leave them out. Like a product link, an external wish list only points shoppers somewhere to buy.

The previous version of the site does not know `links`. If it writes a list, even to save a purchase mark, that list loses its external wish lists, and an editor has to add them again.

## Holds

A signed-in shopper can hold one unit of a wish for 24 hours (#243), so a gift they are about to buy is not bought twice. Expiry limits how long an abandoned cart can block someone else. A hold ends at a time the response states, and a shopper has at most one hold on a wish. Only a Member holds, since a guest has no account to come back to and release from. A guest and a share link can still buy every unit that is not held, and see how many are on hold without any name.

A unit on hold counts against what is left to buy, as a purchased unit does, and the page says which is which. A hold counts only while it ends after the moment of the request, on every read and every write, so an ended hold keeps nothing even before anything removes it. Holds keep a unit only as far as the wish asks for units now: when purchases and earlier holds fill the quantity an editor has lowered, the later holds, latest end last, keep nothing, and they count again if the quantity rises before they end. A shopper whose hold keeps nothing is refused a new one like anyone else, so the site never tells them a unit is theirs when it is not.

A shopper who buys a wish they hold buys with the hold. Exactly one unit's hold is spent, in the same write that counts the purchase, so there is no separate step to convert it and no write that leaves the unit both held and bought. Other holds keep the units beyond that one, and a purchase that would take a held unit is refused as `held`, with the purchase and the holds unchanged. A conversion that fails for any reason leaves the hold, so the shopper can try again until it ends. Only a hold's own Member can spend or release it. A release of a hold that is not there changes nothing.

A hold belongs to its wish on its list, and nothing moves it. Removing a wish, marking it received, restoring it, moving it to another list and deleting its list each drop its holds in the write that does it. A personal list's record is keyed by the owner's membership, so a person invited again starts with none. The recipient's response never carries a hold. A hold advances only the purchase revision, which the recipient never sees, so the recipient's answers stay byte for byte what they were, as they do for a purchase.

Storage was the open question, because the list record has 168 bytes of room at its documented largest (`TestAFullListFitsInOneItem`). Three designs were weighed.

- Holds in the list record. One hold costs about 75 bytes, a buyer key and a time, and a list can have 500 of them, so they cannot fit in 168 bytes. A smaller bound, such as one hold per list, would not answer the issue.
- One item per hold. The table has a hash key only and no index, so counting a wish's holds needs a scan, and one transaction cannot count them. The role has no ConditionCheck either. Two shoppers racing for the last unit could both write a hold.
- One holds item beside each list, chosen. Its key is `wishholds#` and the SHA-256 digest of the list's own key, so it never shows an address in a key. It maps wish to buyer key to the hold's end in Unix seconds. Every change to holds also advances one of the list's two revisions: the purchase revision when a shopper holds, releases or buys, and the list revision when an edit takes the wish away. The list is written with its revision, purchase revision and share token conditions, so those conditions order every hold, purchase, edit and link change against each other. The holds item is written in the same transaction with no condition of its own, and deleted in the same transaction as its list and with its Member. The store decides who wins the last unit: the transaction that finds the list changed reads it again and refuses on what it finds. A read takes the list, then its holds, consistently.

The list record is unchanged, so the largest list still measures 409,432 bytes. A list can have at most 50 wishes with up to 10 units, which bounds its holds at 500, and the holds item with all of them measures about 37 KB (`TestTheLargestHoldsItemFitsInOneItemWithRoomToSpare`), under a tenth of the item limit.

The holds item carries `expires_at`, the time its latest hold ends, so the table's time to live setting, already on for that attribute for Sign-in sessions, removes an item whose holds have all ended. That is cleanup only. DynamoDB removes an expired item within days, and an item it has not yet removed still reads, so no read or write takes the table's word for whether a hold counts. A write that changes holds also drops the ones that ended. A removed Member's holds, and holds on a wish nobody can buy, stay until they end, a day at most.

No new permission and no table setting is needed. The previous version of the site does not know the holds item. While it runs, a held unit can be bought and a hold is not shown, and a hold on a wish it removed comes back with the wish if the wish is put back before the hold ends.

## Co-editors

The Owner can name up to ten co-editors for one managed list (#262), so a second parent can keep a child's list without `lobby-admin`, which would also give them Lobby Admin and every other managed list. A co-editor needs the `wish` grant and a place on that list. They save, reorder, receive, share and move wishes on it as they do on their own list, and can move a wish between the two. Creating and deleting managed lists and naming co-editors still take `lobby-admin`, whose holder edits every managed list as before. A `lobby-admin` holder is never offered or accepted as a co-editor.

A co-editor is a membership, which is an address and the generation of its invitation. A person removed and invited again is a new membership and has to be named again.

The list record has 168 bytes of room at its largest, as Holds says, so three designs were weighed.

- Co-editors in the list record. Ten of them take about 3 KB.
- One record per assignment. The table has a hash key only and no index, so listing or deleting a list's co-editors needs a scan. The role has no ConditionCheck either.
- One item beside each managed list, chosen. Its key is `wisheditors#` and the SHA-256 digest of the list's own key, as for the holds item. It keeps the co-editors as a string set and is deleted in the same transaction as its list. A list without co-editors has none. The largest measures about 3 KB (`TestTheLargestCoEditorsItemIsSmall`), and the list record is unchanged.

Naming co-editors replaces the whole set at the list revision the Owner read, and advances that revision. The Owner's change and an edit to the list therefore order against each other like two edits. Every change by a co-editor carries a condition on the editors item in its own transaction, next to the one on their Member record. Taking someone off the list, taking away their `wish` grant, removing them or deleting the list ends their editing on the next request, and stops a change already past its access check. The condition rides on an update that changes nothing, as the Member check does, so no new permission is needed.

Taking away a grant or removing a Member does not touch the editors items. Finding them would take a scan inside a removal, and an entry left behind lets nobody edit. It keeps the address in the table until the Owner next names that list's co-editors or deletes the list, and Privacy says so. A Member who gets the grant back edits again without being named again.

Members have no name, only an address, and ADR 0013 keeps addresses to Lobby Admin. The page names a list's co-editors to its editors by the names of their personal lists, which the family already sees, and counts those without one. It leaves out anyone who can no longer edit. Only the Owner's two routes for naming co-editors carry addresses.

The previous version of the site does not know the editors item. While it runs, only `lobby-admin` edits managed lists. If it deletes a list, that list's editors item stays behind. Nothing reads it for a list with another ID, and creating a managed list deletes any editors item under its key in the same transaction, so a list made again under the same ID starts with no co-editors.
