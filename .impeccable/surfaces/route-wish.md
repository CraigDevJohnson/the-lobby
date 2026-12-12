---
version: 1
slug: "route-wish"
primary_target: "route:/wish"
related_targets: ["web/src/wish/WishLists.tsx","route:/wish/shared","web/src/wish/SharedWishList.tsx","web/src/wish/EditWishList.tsx","web/src/wish/ShareWishList.tsx","web/src/wish/WishCollection.tsx","web/src/wish/YourPurchases.tsx","web/src/wish/Moves.tsx","web/src/wish/StoreLogo.tsx","web/src/wish/stores.ts"]
---

# Wish Lists design

Wish Lists is a Tool at `/wish` for one invited family group. An editor can choose to share one list with anyone who has its link. The Tool uses [The Lobby's design system](../../DESIGN.md) and [existing sign-in and store](../../docs/adr/0019-family-wish-lists-in-the-site-table.md).

## Browse and edit

- Choose a name to see that person's wishes. On a wide screen the family list picker sits beside the selected list. On a phone the picker sits above it. The chosen name fills navy with pale lettering, and a tick draws on in a slot every name keeps, so no name shifts when the choice changes. A press sinks the name at once.
- Start a personal list by entering the name your family should see. You can rename it and add, edit, or remove wishes. Removing a list or a wish asks first and says it can't be undone.
- Add optional list notes for sizes or gift preferences. Members with Wish Lists access see the notes above the wishes.
- Choose **Add external list** to link up to four of the person's wish lists at other stores, such as an Amazon wish list, so those wishes are not added twice. Each one shows as that store's logo above the list notes and opens the store's list in a new tab. A store the site does not know shows a globe and its address. A list without external wish lists shows nothing about them.
- Add each wish with a title and optional link and notes. Quantity defaults to one and can be set to any whole number up to ten. A wish link opens when you choose it.
- Paste text that includes a product link into **Wish title** or **Product link**. The browser fills in the link and uses the accompanying text for an empty title. You can edit both before saving.
- When you save a wish with a new or changed link, the site looks on that page for a picture of the product. A picture it finds shows small beside the wish. A wish with no picture, or one whose picture does not load, keeps the text-only row. Tick **Remove this picture** in the wish form to drop one you do not want.
- Use **Save and add another** to save a new wish and start the next one on the same list. A failed save leaves the draft available.
- Move wishes up or down to change the saved order. Add an Occasion, Priority, Category, or Budget to help shoppers browse.
- Choose **Mark received** to move an opened gift to **Received**, a section that starts closed and only list editors can open. Choose **Put back on list** to make it available again at the end of the active list. Choose **Remove** to delete it permanently.
- The Owner can also create and edit managed lists for people who do not sign in. Another Member's personal list is read-only.

The first view uses the compact Tool header, a Wish Lists heading, and the family picker. Tactile custard marks the main action, outlined controls handle secondary actions, and the shared stepped footer links to Privacy. The family picker keeps the names in view as you switch between lists. The layout avoids side-scrolling on phones. Controls use visible focus and descriptive labels. Save feedback and errors appear beside the action that produced them. Closing a panel gives focus back to the control that opened it, or to the list's heading when that control is gone. Save keeps focus while it waits, and the panel's fields and buttons hold still until the answer comes. When a refused purchase mark takes its control away, focus moves to the problem beside the wish. A wish's picture is a small square with a navy outline. It has no text of its own, because the wish title beside it already names the wish. An external wish list is an outlined pill with the store's logo drawn in navy, not in the store's colors, and its link names the store for screen readers.

The board moves only to answer the Member. Choosing another name, or Your purchases, lifts the new view into place, while its heading and save messages stay put. On a family list, wishes glide to their new places as a search, filter, sort or move changes the list, wishes that come back into view rise in, and wishes that leave go at once. Each move is a single short ease-out that a newer change takes over, and words and controls change at once, so nothing waits on a move. Nothing moves on arrival or at rest, and under reduced motion the board simply changes. Your purchases and share links keep their rows still.

## Sharing and shopping

Sharing starts off. Turn it on to give anyone with the link the list name, its external wish lists, wish titles, product links, pictures, tags, requested quantities, the date each wish was added, and purchase status. The editor can include list notes and individual wish notes independently. Both start off. Each picture loads from the site that hosts it. That site sees the internet address of whoever opens the list, and their browser may send it a cookie that site set earlier. The share panel says so before the editor turns sharing on. Replacing or revoking the link stops the old link from opening the list or changing purchase marks. Existing marks stay with their wishes.

Members and guests see the editor's saved order by default. On a family list, Search sits above the wishes, and once a search or filter hides some, a count of the wishes shown sits beside its label. **Filter and sort** holds the purchase status, sort, and tag choices when the list offers any. On a share link, open **Filter and sort** to search, filter, or sort the list. A search shows a wish when each word you type appears in its title, its tags, the site of its product link, or its notes when the list shows them. Choose a tag to filter or sort. A tag sort puts the selected field first, then uses the remaining fields in Priority, Budget, Occasion, and Category order. Ties keep the saved order. **Newest first** puts the most recently added wishes first. Wishes saved before the site recorded dates come after every dated wish, and wishes added in the same second keep the saved order. Editors can move wishes only while no search, filter, or sort is on. **Clear filters and sort** returns to the saved list. On a family list it puts you back in Search.

For a quantity of one, shoppers use **Mark purchased** or **Undo purchased**. For a larger quantity, they can see how many of the requested units have been purchased and change their own count. They see **Purchased** when the count reaches the requested quantity. Guests change a purchase mark from the browser they used to make it. Shoppers can also filter the list by purchase status. **Available** shows wishes with units left to buy, **Purchased** shows wishes whose requested quantity is full, and **Marked by you** shows every wish where the shopper marked at least one unit. The recipient's signed-in view hides purchase counts, the purchase controls, and the purchase status filter. If the recipient opens their share link while signed out, they see the same list as other guests.

Family shoppers and guests see active wishes only. **Received** shows the gift details to the editor and omits purchase information, including when a gift was marked purchased.

Choose **Your purchases** below the names in the family picker to see every wish you marked purchased, grouped by list name. Each wish shows its title, picture, product link, tags, notes, and claimed counts when quantity is more than one. Adjust a count or choose **Undo purchased** there, or choose **Open list** to see that person's full list. Your own personal list never appears in **Your purchases**. Until you mark a wish purchased, the view says that nothing is marked yet.

## Access and removal

Lobby Admin awards the `wish` grant to individual Members. A Member who has it can see every list. The page shows a checking state until the site confirms access. It offers sign-in with a return to `/wish` when signed out, who to ask and the address that is signed in when access is denied (the header keeps Back to Tools), and Retry if the service could not check access. A storage error has its own retry state and says the lists are unchanged. The site keeps list names, wishes, and links out of the prerendered page. A tab checks access again when you return to it.

Taking the grant away ends access and pauses the Member's personal share link until the grant returns. Their personal list stays visible to the family. Removing the Member from The Lobby deletes their personal list and ends its share link. Managed lists stay unless the Owner removes them in Wish Lists. Two edits to the same list can conflict. The site keeps the saved version and asks the editor to refresh before trying again.
