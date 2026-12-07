---
version: 1
slug: "route-wish"
primary_target: "route:/wish"
related_targets: ["web/src/wish/WishLists.tsx","route:/wish/shared","web/src/wish/SharedWishList.tsx","web/src/wish/EditWishList.tsx","web/src/wish/ShareWishList.tsx","web/src/wish/WishCollection.tsx"]
---

# Wish Lists design

Wish Lists is a Tool at `/wish` for one invited family group. An editor can choose to share one list with anyone who has its link. The Tool uses [The Lobby's design system](../../DESIGN.md) and [existing sign-in and store](../../docs/adr/0019-family-wish-lists-in-the-site-table.md).

## Browse and edit

- Choose a name to see that person's wishes. On a wide screen the family list picker sits beside the selected list. On a phone the picker sits above it.
- Start a personal list by entering the name your family should see. You can rename it and add, edit, or remove wishes. Removing a list asks for confirmation.
- Add each wish with a title and optional link and notes. A wish link opens when you choose it. The site never fetches it for previews.
- Use **Save and add another** to save a new wish and start the next one on the same list. A failed save leaves the draft available.
- Move wishes up or down to change the saved order. Add an Occasion, Priority, Category, or Budget to help shoppers browse.
- The Owner can also create and edit managed lists for people who do not sign in. Another Member's personal list is read-only.

The first view uses the compact Tool header, a Wish Lists heading, and the family picker. Tactile custard marks the main action, outlined controls handle secondary actions, and the shared stepped footer links to Privacy. The family picker keeps the names in view as you switch between lists. The layout avoids side-scrolling on phones. Controls use visible focus and descriptive labels. Save feedback and errors appear beside the action that produced them.

## Sharing and shopping

Sharing starts off. Turn it on to give anyone with the link the list name, wish titles, product links, tags, and purchase status. Turn on notes to include them. Replacing or revoking the link stops the old link from opening the list or changing purchase marks. Existing marks stay with their wishes.

Members and guests see the editor's saved order by default. Open **Filter and sort** to search, filter, or sort the list. A search shows a wish when each word you type appears in its title, its tags, the site of its product link, or its notes when the list shows them. Choose a tag to filter or sort. A tag sort puts the selected field first, then uses the remaining fields in Priority, Budget, Occasion, and Category order. Ties keep the saved order. Editors can move wishes only while no search, filter, or tag sort is on. **Clear filters and sort** returns to the saved list.

Shoppers can mark a wish purchased or undo their own mark. Guests undo a mark from the browser they used to make it. Shoppers see whether a wish was purchased. They can also filter the list by purchase status. **Available** shows wishes without a purchase mark, **Purchased** shows every wish with one, and **Marked by you** shows the shopper's own marks. The recipient's signed-in view hides the marks, the purchase controls, and the purchase status filter. If the recipient opens their share link while signed out, they see the same list as other guests.

## Access and removal

Lobby Admin awards the `wish` grant to individual Members. A Member who has it can see every list. The page shows a checking state until the site confirms access. It offers sign-in with a return to `/wish` when signed out, a way back to Tools when access is denied, and Retry if the service could not check access. A storage error has its own retry state. The site keeps list names, wishes, and links out of the prerendered page. A tab checks access again when you return to it.

Taking the grant away ends access and pauses the Member's personal share link until the grant returns. Their personal list stays visible to the family. Removing the Member from The Lobby deletes their personal list and ends its share link. Managed lists stay unless the Owner removes them in Wish Lists. Two edits to the same list can conflict. The site keeps the saved version and asks the editor to refresh before trying again.
