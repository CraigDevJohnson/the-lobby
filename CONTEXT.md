# Personal site

The Lobby is where Craig shares what he builds for family and friends. The Landing page welcomes Visitors. Members sign in to open their Cabinets in The VIP Lobby.

## Language

### Site

**Landing page**:
The public front page at `/lobby`, framed as "Welcome to The Lobby". It introduces the site without listing its Cabinets (ADR 0024).
_Avoid_: Portfolio, home page

**The VIP Lobby**:
The signed-in experience at `/vip` (ADR 0024). Craig confirmed the name on 2026-10-07. The VIP Lobby is the arcade. Each Member sees one collection of the destinations they can open, always including Let's Plan Soccer (#442). The heading is **Your Cabinets** (#443).

**Cabinet**:
One destination in The VIP Lobby, such as Foundry or Wish Lists. Each tile opens a Cabinet. The frame around all the tiles is part of the artwork. Craig chose Cabinet on 2026-12-26 (#338) for everything people read or hear, including screen reader labels, invitations and Privacy. The wording change (#443) leaves the stored `tools` key, grant names and server-side access checks unchanged.
_Avoid_: Tool, App, Project (in anything a Visitor or Member reads or hears)

**Admin access**:
Permission to manage a Cabinet. A Member with admin access opens the same Cabinet as everyone else. Only Members with the corresponding admin grant see Start and Stop on the Foundry status card (#440) or the Admin tab in Minecraft (#441). A Member with admin access to Foundry is a Foundry Admin. They also read and write the group's recap, see its party and change its settings on the Foundry page (ADR 0027).
_Avoid_: Admin Cabinets

**Visitor**:
Anyone using the site without being signed in.

**Member**:
A person the Owner has invited to The Lobby. The Owner grants access per Cabinet. Minecraft Admin includes Minecraft access and Foundry Admin includes Foundry access. Removing admin access leaves ordinary access in place (#356).
_Avoid_: User, account

**Owner**:
Craig, the only person who invites Members and grants access to Cabinets.
_Avoid_: Admin

**Lobby Admin**:
The Owner's page at `/lobby/admin` for inviting and removing Members, choosing their access, and naming the Foundry group, its Members, its writer, and its campaign (ADR 0013, ADR 0023, ADR 0026). Foundry Admins can change the same group on the Foundry page (ADR 0027). Lobby Admin says whether the recap has a draft or a published card and shows none of its words. Only Members with the `lobby-admin` grant see **Manage Lobby** just before **Your devices** in The VIP Lobby's header (#442). This page sits outside the collection.

**Sign-in session**:
The stretch of time during which the site keeps recognising a Member after they sign in.
A Member sees their Sign-in sessions as devices on Your devices (`/account`), a page outside Your Cabinets. They can sign out one other device or all other devices (ADR 0021).
_Avoid_: Session (on its own), login

### Soccer

**Let's Plan Soccer**:
The Cabinet that puts a Team's schedule in a person's calendar. It exists because the league offers no way to do this. It is unofficial and has no affiliation with the league.
_Avoid_: Schedule Downloader

**Facility**:
A league venue where games are played. Every Team plays at one Facility.
_Avoid_: Location, site

**Session**:
One run of league play, after which the league issues every Team a new Team ID.
_Avoid_: Season

**Team**:
A group of players that keeps its name from Session to Session.

**Team ID**:
The number the league gives a Team for one Session. The same Team has a different Team ID in the next Session.

**Remembered team**:
A Team a Member has saved, so the Member can get its schedule each Session without looking up the new Team ID. It holds its newest Team ID and, once it has moved to its next Session, the one from the Session before. It can move while the Session before still has games, so both Team IDs count when its games are shown or chosen.

**Session link**:
A calendar address for the Teams someone has chosen, good for one Session. Anyone who has it can use it. When a Team's Session ends, the link adds one all-day notice that leads to Let's Plan Soccer, where the person can add next Session's Team and get a new link.

**Team link**:
An address that opens Let's Plan Soccer with the Teams in it already chosen. It holds only their Team IDs and adds nothing to a calendar, so it is not a Session link.
_Avoid_: Share link (a Wish Lists term)

**Result**:
How a played game ended, as the league reports it. The Team's own answer gives it with that Team's goals first, and earlier games on Let's Plan Soccer read "Won 7-5", "Lost 5-7" or "Drew 3-3" beside "Earlier game". A game without a result, or with one the page cannot read, shows no score. In calendar events a score replaces "vs" in the title, with the person's Team first (`ROVERS 3-5 BANDITS - Field 1`), and the description ends with `Final: BANDITS 5, ROVERS 3`, Home first.

**Last known games**:
A Team's coming games as the soccer archive last saw them, shown on Let's Plan Soccer only while the league is down and always with the date they were last checked, at most seven days before. They never go in a calendar.
_Avoid_: Cached games, archived games

**Member link**:
A previously issued secret calendar address that follows a Member's Remembered teams from Session to Session. The Member can revoke it.

**Connected calendar**:
The Google or iCloud calendar a Member picks for the site to copy games into. Pressing Add copies the checked games. The optional daily update follows Remembered teams into the next Session, adds upcoming games and moves tracked games when their league time or field changes. The site emails the Member about those moves (ADR 0018), and once when it turns the update off because it can no longer use the connection (ADR 0022).
_Avoid_: Sync

**Counted option**:
A way to get, keep or share games in Let's Plan Soccer whose uses the site adds up, so that Craig can drop one nobody uses. A total says how often, never who (Craig, 2026-12-25).
_Avoid_: Analytics, tracking

### Minecraft

**Minecraft**:
The Cabinet where a Member starts or stops a World and gets its address. It opens on **Worlds**. A Member with Minecraft Admin also gets an **Admin** tab on the same page (#441). In a sentence that points at it, say "the Minecraft page", or "the Worlds tab" from the Admin tab, because Minecraft alone also means the game. The backend that starts the Machines keeps the name launcher.
_Avoid_: Minecraft Launcher, the Launcher (in anything a Member reads)

**World**:
A Minecraft game environment: its blocks, terrain and saved data. The family plays three, Survival, Creative and Adventure, and each runs on its own Server and Machine, at its own address, so it starts and stops on its own (2026-11-10).
_Avoid_: Server (when referring to the game environment)

**Server**:
The running Minecraft software that players connect to.
_Avoid_: Machine, host

**Machine**:
The computer a Server runs on.
_Avoid_: Server (when referring to the computer)

**Mod**:
A plugin from the reviewed list that a World's Server loads, such as GriefPrevention. Each World offers its own mods, each on or off by default; a Member with Minecraft Admin switches one for a World, and the switch applies at that World's next start (2026-11-10).
_Avoid_: Plugin (in anything a Member reads), addon

**Family goal**

A shared target for one World and one activity, such as mining 200 diamond ore blocks by Sunday. Progress counts each player’s gains since the starting stop. The optional leaderboard shows current usernames and scores while the goal is active. Only Members with Minecraft access can see it. Creative alone can also count blocks players place by hand.

### Foundry

**Campaign name**:
The friendly name the Owner gives a Foundry world in `FOUNDRY_CAMPAIGNS`. Anyone with Foundry access can see it on the status card while that world is open. The recap and the party need a place in the group or Foundry Admin.

**Campaign**:
The Foundry world tied to a group. The Owner chooses it on Lobby Admin, or a Foundry Admin on the Foundry page, by its Campaign name so the world ID never reaches a browser (ADR 0026, ADR 0027). Clearing the group's Campaign hides the party strip on the next read.

**Party**:
The characters and companions on a group's Foundry Party sheet, exported at shutdown and served by the Foundry backend while the host is on or off (ADR 0026). The Lobby shows each character's name, one-line summary, portrait, and companions without storing them. The group’s players and Foundry Admins see the party under the same rule as the recap (`FoundryRecap.MayRead`).

**Recap**:
The "Previously on…" card that tells one group's players and Foundry Admins where the story stood: the Foundry session, the day it was played, the last decision, the current objective and one open question (ADR 0023, ADR 0027). The site keeps it, so it can be read while the Foundry server is off.
_Avoid_: Summary, notes, session notes

**Group**:
The Members the Owner or a Foundry Admin has picked to read one recap and one party. A player reads them with a place in the group and Foundry access, both. A Foundry Admin needs no place. There is one group now.
_Avoid_: Party, campaign, table

**Writer**:
The one Member the Owner or a Foundry Admin has named to write a group's recap. The writer needs a place in the group and Foundry access. Foundry Admins can write the recap too, without being named (ADR 0027).
_Avoid_: Author, editor, GM

**Draft**:
The one working copy of a group's recap. The writer and Foundry Admins share it, and nobody else reads it. Saving it changes nothing that players get. Naming another writer or none deletes it.

**Publish**:
To give the group's players and Foundry Admins a copy of the draft. They keep that copy while the draft changes, until someone publishes again or the card is withdrawn. A draft with an empty part cannot be published.

**Withdraw**:
To take the published card away from everyone who could read it. The site keeps no copy of it, only the draft. The site also withdraws a card itself when the Member who published it can no longer write, or when another writer or none is named (ADR 0027).
_Avoid_: Unpublish, hide, delete

### Wish Lists

**Wish list**

One ongoing collection of gift ideas for one person. Members with Wish Lists access can see the family's lists.

**Personal list**

A wish list a Member creates and edits for themselves.

**Managed list**

A wish list the Owner creates for a person who does not sign in. The Owner and its co-editors edit it.

**Co-editor**

A Member the Owner has named to edit one managed list. They change that list as they do their own, with Wish Lists access alone. Creating and deleting managed lists and naming co-editors stay with the Owner. The page calls them the list's editors.

**Wish**

A gift idea on a wish list. It asks for one or more units and can include a product link, notes, and tags for Occasion, Priority, Category, and Budget. The site records when each wish was added.

**Picture**

The picture of a wish that the site found on the page at its product link. The site looks when the link is new or changed. The list editor can remove it.
_Avoid_: Preview, thumbnail, image (in anything a Member reads)

**External wish list**

The person's wish list at another store, such as an Amazon wish list, linked from their wish list. Viewers see it only as that store's logo, or as a globe and the address for a store the site does not know. The site never opens it.
_Avoid_: Third-party list, store link

**Share link**

An address the list editor can give to anyone who should be able to open that wish list and shop. The editor can revoke or replace it.

**Purchase mark**

A shopper's record of how many units they bought for a wish. Other shoppers see how many units have been purchased in total. The site hides purchase counts when the recipient is signed in.

**Buyer key**

The identifier The Lobby uses to store a purchase mark or a hold. It comes from a Member's membership and a secret kept outside the table, or from a guest's browser cookie.

**Hold**

A signed-in shopper's reservation of one unit of a wish for 24 hours, until a time the shopper sees. Other shoppers see how many units are on hold and never who holds them. The holder can release it or buy with it, which spends the hold on one unit. A hold that ends keeps nothing. The recipient never learns of one.
_Avoid_: Reservation, claim (in anything a Member reads)
