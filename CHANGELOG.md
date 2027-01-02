# Changelog

What has changed on the site, newest first. The site has no version numbers: every merge to `main` that changes more than this file deploys, so entries are grouped by the day they merged. Routine dependency updates are left out.

## Unreleased

- On Lobby Admin, a note under the **Let’s Plan Soccer** box now says that everyone can open it, and that the box adds remembered teams and a connected calendar. An empty box no longer reads as no soccer (#512).
- On Lobby Admin, each Member’s row is now a short summary of what they can open, so a long list is much quicker to scroll on a phone. **Change access** opens their boxes, **Copy invite**, **Sign out everywhere** and **Remove**. A row stays open until you close it (#511).
- Lobby Admin now shows when removing a Member stopped part way. Their row says **Being removed**, and that they can’t sign in. It has no boxes, invite or sign-out, and **Remove** finishes it. For a Member who holds Lobby Admin, the row says only the Owner command can finish. The Foundry recap card no longer offers them (#510).
- On a phone, the top of each page takes less room, most of all with large text. **Sign out** is now an underlined word. **Back to Cabinets** isn't shown there. Press **The VIP Lobby** to go back (#468).
- On a phone, Lobby Admin now brings the result of **Add Member** into view with its invite and **Copy invite**, so the form no longer looks as if it lost what you typed. A question in a Member’s row comes into view with its answers too (#519).
- In Minecraft Admin, **Backups** now lists the copies kept before an upgrade under each World’s own backups. When a World has a newer backup, **Release** deletes a copy after you confirm. The Owner can bring it back for 14 days (#472).
- On Lobby Admin, the Members list now stays on screen when the page can’t read it again. A notice with **Retry** says the list may be out of date, and changes wait until a read works. What you typed in **Invite a Member** stays (#509).
- Lobby Admin’s Site card now says when Let’s Plan Soccer’s backend answers but the league’s schedule service is down. After a copy fails, one invite at a time says it is selected, and the page works better with a keyboard, a screen reader and large text (#355).
- Foundry Admins can keep Foundry on for another hour with **Keep it on for an hour**, beside the time it will stop by itself. One press is enough, and the card says when it will stop now, or that it didn’t work (#459).
- The robot is bigger on the Landing page and when you sign out. In The VIP Lobby it now stands on the cabinet beside the sign (#337).
- When Foundry is stopped, Foundry Admins can see when it last ran and, when known, whether it stopped by itself or from The Lobby (#458).
- `task ci` now checks for secrets, email addresses and calendar links before other tests run. Pull requests also check shell scripts and OpenTofu for mistakes and risky settings (#321).
- **Family devices** on the Privacy page explains when Cloudflare checks secure websites on Craig’s Mac and whose email address appears in the log (#407).
- The Owner now has [steps to recover Members and wish lists](docs/pipeline.md#recover-a-lost-table) after a table deletion or a bad write across the table (#410).
- Minecraft opens with ready Worlds first. **Copy address** and a link to the steps for your device appear above **Stop**. If an address is missing, the page says so (#348).
- Visitors who open a Cabinet, Lobby Admin or Your devices on a phone no longer see the page jump up when the site checks sign-in (#384).
- Minecraft Launcher is now called **Minecraft** on its page, in The VIP Lobby, in Lobby Admin and in invites. Lines on the Admin tab point to **the Worlds tab** (#346).
- Wish Lists now has a table of presents and a gift tag for each wish. A tilted **Purchased** stamp and a dashed tag for holds help shoppers tell them apart (#351).
- On the Foundry page, the game screen folds flat when the server stops and the lamp lights up when it responds. The status and **Open Foundry** sit together above three joining steps. The table stays still with reduced motion (#349).
- Members with Foundry Admin access can now see the group’s recap and party on the Foundry page without a place in the group. They share the draft with the group’s writer, and can publish or withdraw the card. They can also change the group’s name, Members, writer and campaign there, choosing from the email addresses of Members with Foundry access. If the Member who published a card can no longer write the recap, the card comes down. Players see the same card as before (#465, ADR 0027).
- A Foundry group can now see its campaign’s party directly before **Previously on…** on the Foundry page, including while Foundry is off. Each character shows its portrait, name, one-line summary and companions from the last shutdown export, with a quiet **As of** date. Craig picks the group’s campaign in **Foundry recap** on Lobby Admin, and Privacy explains where the party comes from and who sees it (#463).
- In Let’s Plan Soccer, open a Team to see its games, expand Remembered teams to choose more, or press **Change** to edit your calendar choice (#345).
- Members can bookmark The VIP Lobby at `/vip`. Visitors find the Landing page at `/lobby`. Opening `craigdevjohnson.com` takes you to the right page for your sign-in session (#332, ADR 0024).
- If The Lobby is too busy to open a page, you can try again at the same address. If sign-in was interrupted, choose **Continue signing in** (#429).
- Wish Lists now keeps a separate secret so the purchase and hold records alone don't reveal which Member bought or held a gift (#466).
- The daily Google Calendar and iCloud Calendar updates now continue with the next Member when one Member's schedule cannot be read (#419).
- The VIP Lobby now calls each destination a Cabinet. Invites list each Cabinet once, explain any admin access beside it and give **Manage Lobby** its own link (#443).
- The VIP Lobby shows one tile per destination. Open Foundry or Minecraft Launcher to use its admin controls. Members with Lobby Admin access can choose **Manage Lobby** beside **Your devices** (#442).
- Members with Foundry Admin access can start and stop Foundry on the same page where they join a game and read their group’s recap. The Foundry Admin tile and old bookmarks still work (#440).
- When Foundry reports how many people are connected, admins can see the count on the status card before pressing **Stop Foundry** (#457).
- When Craig has named the open campaign, players and admins can see its name under the checked time on Foundry (#389).

- When Foundry is on with no game open, the Cabinet tile and both Foundry pages say so. The player page hides joining and sharing while Foundry confirms that no game is open.
- **Your devices** and Privacy now explain that after you sign out another device, Cloudflare Access may still let someone using that browser sign back in without a code (#439).
- Minecraft Launcher checks access and server status together so you can start a World or copy its address sooner (#347).
- Turn on reduce motion while a Tool is launching, and the launch is cancelled: the launch screen closes and focus returns to the Tool you chose. Before, a launch could still open after reduce motion was on (#436).
- Minecraft Admin shows one section at a time. Choose a tab on a wide screen or use **Sections** on a phone. Your drafts stay in place when you switch. Minecraft Admin and Lobby Admin now have matching section icons (#353).
- `lobby-verify guards` checks five more places where Minecraft Admin keeps a Member’s position as answers arrive. Use `--mutate --only TEXT --times N` to repeat a specific break (#380).
- Minecraft Launcher opens on **Worlds**. Members with Minecraft Admin access can switch to **Admin** on the same page. Bookmarks still open the selected section, even after sign-in (#441).
- When the site is busy, Let’s Plan Soccer tries again for any Team whose request the site refused. A Team link can now load all ten Teams without a press of **Retry**, including when you return from sign-in (#418).
- When the site is busy, pages now wait their turn and try refused reads again. A Team link loads Remembered teams and calendar options alongside the schedules. Changes such as marking a purchase still need your press (#430).
- If the site sends an empty stylesheet twice, **Reload the page** stays available even when the rest of the page finishes loading.
- A Foundry group gets a **Previously on…** card on the Foundry page, to remember where the story stood while Foundry is off. It shows the session and the day it was played, the last decision, the current objective and one open question. The group’s writer writes it on the same page, where the draft saves as they type, and publishes or withdraws it there. Only the group’s players who can open Foundry are shown the card. Craig names the group and its writer in **Foundry recap** on Lobby Admin, which says whether a card is published and shows none of its words. Privacy says what the recap keeps and who reads it (#402, ADR 0023).
- Pages open on a first visit, also when nobody has used the site for a while. A page used to ask the site for more files at once than it answers. Some were refused, and the page could stay blank, lose its styles or never get past “Checking your access…”. Pages now need far fewer files and ask again for one that is refused. If a file still doesn’t come, the page says “This page didn’t finish loading.” and offers **Reload the page**. After an update to one Tool’s page, a browser that has opened the site before downloads that page again and keeps the rest (#425).
- Privacy says that deleted or changed site data can stay in the database’s recovery copies for up to 35 days. A copy is used only to bring back a list lost by mistake and, if the whole database is lost, Member records. It is never used to bring back a removed Member’s own list, a share link, a sign-in or calendar access (#424).
- A Member given Minecraft Admin also gets Minecraft Launcher, and one given Foundry Admin also gets Foundry, by invite, checkbox or Owner command. In Lobby Admin that Tool stays ticked while they hold the admin one, with a line that says why. They keep it when the admin one is taken away (#356).
- The lights around The VIP Lobby’s title keep chasing slowly while you do nothing, and race when you pick a Tool. **Pause lights** at the top of the page stops them, and **Play lights** starts them again. Your device remembers which you chose. If it is set to reduce motion, the lights stay still and the control isn’t shown (#334).
- In very narrow windows with larger text, the lights around The VIP Lobby’s title stay round and the title wraps between words (#363).
- **Your devices** lists each device you’re signed in on, named by its system and browser, such as iPhone · Safari, with the day it signed in and the day it was last used. Each has its own **Sign out**, so you can sign out one and leave the rest. A device that signed in before this change shows its days alone until you next use it. Signing in again on a browser that is already signed in no longer adds a second device. Privacy says what a sign-in keeps about a device (#339).
- Craig can see how often each calendar option of Let’s Plan Soccer is used, such as downloads, Session links and connected calendars, so he can drop one nobody uses. The site counts from its own logs and keeps only the totals, for up to 15 months, with nothing about who. The page reports nothing. Privacy lists what is counted (#344).
- A Member can remember up to ten Teams on Let’s Plan Soccer, up from five. **Choose these teams** loads all ten, and the daily Google Calendar and iCloud Calendar updates include every one of them. An eleventh Team is refused, so the limit stays at ten (#416).
- Lobby Admin can email a Member their invite again. **Email invite** is beside every **Copy invite**, in the result of an add and in the row of a Member who isn’t signed in on any device, so it also covers a first email that didn’t send. The email lists the Tools they hold now, and the page says whether it went. Privacy says Craig can send it again (#357, ADR 0014).
- The VIP Lobby lists the Tools in each section from A to Z, so you can find one by its name. Lobby Admin’s checkboxes and the invite email use the same order (#336).
- The kids’ profile is version 3 now, so Apple Configurator shows which copy an iPad has. After the profile is updated, restart the kids’ iPad: a Private Relay session that is already running keeps Safari past the filter until it restarts. Family devices says so (#408).
- On a kids’ iPad, iCloud Private Relay could carry Safari past the family filter to a site the filter blocks. The kids’ profile now turns Private Relay off on supervised iPads. Each iPad needs the updated **kids’ profile** from Family devices, installed again, before the change applies (#404).
- Craig can choose who else edits a managed wish list, so a second parent can keep a child’s list. Open **List settings** on the list, then **Editors**. An editor changes, shares and moves wishes on that list as on their own. The list tells its editors who else edits it, by the names of their own lists. Privacy says who can edit a managed list (#262, ADR 0019).
- Wish Lists no longer has **Play Whose wish?** in production. The game stays on the dev site, and Privacy no longer describes it (#350).
- The Owner gets an email when the site keeps answering with errors, when its server fails or is refused a run, and when a daily calendar update falls short (#260).
- Let’s Plan Soccer tells you as it opens when the league’s schedule service isn’t answering, before you search, with a link to the league. The warning goes once the league answers. A Team whose games didn’t load now has that link too, and a league that is slow to fail is no longer reported as Let’s Plan Soccer being down. This needs the updated soccer backend (#341).
- While the league’s schedule service is down, Let’s Plan Soccer can still show when a Team plays next: its last known games, with the date they were last checked, up to seven days old. Times may have changed since, so they only show on the page. Downloads, Session links and calendars wait until the league answers, and **Retry** brings the live games back. The page says when the league answers again. This needs the updated soccer backend (#395).
- The family’s second adult can allow a blocked site on the kids’ iPads from a phone, for good or for an hour, without waiting for Craig to change code. The hour ends by itself. Family devices links the steps. It starts working once Craig applies the family Gateway configuration and sends the invite (#285).
- On a kids’ iPad, a site the family filter blocks now opens a family block page that says the site is blocked and to ask a parent if it’s needed for school, instead of Safari’s connection error. Each iPad shows that page once it has the updated **kids’ profile** from Family devices (#387).
- A signed-in Member’s header names the place they are signed in to. On The VIP Lobby, on every Tool page and on **Your devices**, it reads **The VIP Lobby**. Tab titles and the Home Screen name still read The Lobby. Let’s Plan Soccer opens with that header when the browser is signed in, so the header no longer grows when your account loads (#383).
- You no longer lose sight of a Remembered team’s last games when it moves to its next Session early. **Next games** and the next game on the Let’s Plan Soccer tile now look at the Session before as well as the new one. When you choose that team on Let’s Plan Soccer, its Team from the Session before is added too while it has a game still to play. If that Team can’t be read, its name has “(previous Session)” after it, so you can tell which one is missing (#381).
- Foundry Admin shows when Foundry came on and, while nobody is connected, about when it will stop by itself. The Foundry page tells players that it stops after an hour with nobody in it. The stop time needs the updated Foundry backend (#265).
- Minecraft Admin shows its section links and sections as soon as the site confirms that you can use it. After a quiet spell, the page used to stay on “Checking your access…” until the mods had loaded. Now **Mods** says it’s loading them while the player and operator lists load beside it, and what you’re using stays where it is on the screen as the rest arrives. If you sign out in another tab, the page asks you to sign in again when you come back to it, and nothing that was still loading appears or is read out. Sign in again and come back, and the sections return (#379).
- After a quiet spell, the site has to start again. While it starts, and before it takes a request, it now connects to its table and to the Minecraft Launcher’s backend. The first signed-in page waits less for the table. If that page is Minecraft Launcher or Minecraft Admin, it waits less for the backend too (#379).
- **Next games** on the Let’s Plan Soccer tile of The VIP Lobby shows the games of all your Remembered teams on the next seven days, in Boise time, in one list. A game two of your Teams share shows once. If a Team can’t be read, the list says which one and **Retry** asks for that Team alone. Members with Let’s Plan Soccer get it, and nothing is asked of the league until you press it. Privacy names the press (#241).
- The VIP Lobby no longer says **Choose a Tool.** under its title, and the Tools sit higher by the space the line held (#335).
- The VIP Lobby’s launch screen keeps the Tool’s name inside the window. At large text sizes in narrow windows, names such as “Minecraft Launcher” ran past the edge (#376).
- The Lobby emails you once when it has to turn off **Add new games every day** because Apple or Google no longer accepts your calendar connection, with the steps to connect again. Before, your calendar stopped getting games and you found out on your next visit. Privacy names the email (#266, ADR 0022).
- The VIP Lobby shows how each Tool is doing now, in one line under its name: which Minecraft Worlds are running, whether Foundry is up, and the next game of your Remembered teams. The Tools appear first and the lines fill in after them. A Tool that can’t say shows its tile as before (#280).
- The Minecraft Launcher’s device tabs keep their words inside each tab. In narrow windows, mostly at large text sizes, “PlayStation,” ran past the edge of **Console help** (#371).
- Minecraft Admin’s sections load when you open the page and when you come back to its tab. The page asked the site for more lists at once than it answers, so some sections failed. It now asks for four at a time and tries a refused one again by itself (#368).
- **Find a mod** shows its whole placeholder or the line under the field. In some window widths the placeholder was cut off at the right edge (#369).
- Minecraft Admin shows Launcher links to Members with access and tells other admins whom to ask for a stop. Backups explains the check before confirmation and marks restore results **Waiting**, **Restored**, **Failed** or **Unconfirmed**.
- Admins can reuse a player’s name to grant operator access one World at a time. Name corrections have more room, mod comparisons use the available screen height, and confirmations keep the draft or backup date in view when it fits.

- Minecraft Admin checks whether a World can be restored before asking for confirmation. Backups marks the newest backup and shows every admin the last restore’s date and outcome across visits. This needs the updated Minecraft Launcher backend.
- Compare two Worlds’ enabled mods from either enabled count. Keyboard users can skip to Mods. The phone picker shows which section is open and how to reach the others.
- Clear goal explains what Members lose. Operator removal and retry buttons name what they change or read. Field errors stay visible when focus moves.
- Minecraft Admin marks the backup accepted for restore and keeps its date with the World when the list is closed.
- **Retry failed sections** checks the lists Minecraft Admin couldn’t load. Each list keeps its own retry. Goals and Backups now distinguish unavailable worlds from an empty list.
- After you keep a goal draft, Minecraft Admin shows who will see scores beside Save. The page highlights when a change resets progress or removes operator access. It also explains how to check a delayed sign-out.
- Minecraft Admin follows keyboard focus between sections and returns you to a refused player name. The operator menu explains when you need to choose a player.
- Keyboard users can skip the mod grid from the search field. With larger phone text, the section picker appears sooner and long mod names have more room.

- Minecraft Admin shows which draft values will change after another admin saves a goal. It asks before signing out with unsaved edits. Backup times use your device’s time zone, and admins without Launcher access can return directly to Backups.
- Minecraft Admin keeps enabled mod counts in reach on phones with room. The grid has tighter rows and a single button to compare versions across Worlds. **Mod page** opens the mod’s site. If a goal changes while you edit it, you can see the latest saved goal beside your draft options.
- Minecraft Admin links each World’s enabled mod count to its switches. Backups explains how to check a World before a restore. Goals checks edited fields as you leave them and shows the last day in words. Section links stay in reach on wide screens, and the phone header takes less space.
- Minecraft Admin keeps **Sections** in reach on phones. **Alt+/** focuses **Find a mod**. Goal drafts warn before you leave, Creative shows Ledger’s next setting, and the restore question explains who can stop the World.
- Minecraft Admin shows each World’s family goal before you open its editor. New goals suggest a target for the activity and ask whether to show usernames and scores. Section links work on arrival, and a restore asks you to confirm the World and backup time.
- The dev site returns `410 Gone` for one retired Session link. Other links and the production site are unchanged (#326).
- On Let’s Plan Soccer, an underline marks **Remaining games** or **All games**. The calendar choices now appear in rows, with the selected choice in bold (#323).
- Creative’s family goal can now count **Blocks placed** by hand. Commands don’t count. Until Creative stops with Ledger on and reports a placement count, Minecraft Admin keeps the current goal and explains how to try again.
- The Minecraft Launcher shows a family goal for each World that has one, such as “Mine 200 diamond ore blocks”, with the family’s total against its target and when it ends, and, when the goal’s leaderboard is on, a leaderboard of who contributed with each player’s username and score. Only signed-in Members with Minecraft access see it. In Minecraft Admin, **Goals** sets what counts, the target, the last day and whether the leaderboard shows, and clears a goal. Privacy says who sees the names (#281).
- In Lobby Admin, choose **Copy invite** in the row of a Member who is signed in on no device to copy their sign-in instructions again, without removing them or sending another email. If the browser won’t copy, the line is selected under their row for you to copy yourself (#240).
- An address the site has no page for now shows a page that says so and leads to The Lobby and Let’s Plan Soccer, instead of the bare text `404 page not found`. A page address with a slash on the end or the wrong case, such as `/soccer/` or `/Soccer`, goes to the page itself and keeps its query, so a Team link still opens with its Teams. Addresses under `/api/`, `/assets/` and `/soccer/link/` answer as before (#274).
- On Let’s Plan Soccer, checked games that overlap in time are listed under the count, with each game’s time, teams and field. Choose one to jump to its checkbox. Both stay checked until you decide, and the notice covers only the games you’re copying now, not Session links or daily updates (#239).
- In Wish Lists, a signed-in shopper can choose **Hold for 24 hours** to keep one unit of a wish while they decide. Other shoppers, **Find a gift** and the share link see how many units are on hold, never who holds them, and the recipient sees nothing. **Mark purchased** spends the hold, **Release hold** frees it, and a hold that runs out keeps nothing (#243, ADR 0019).
- Choose **Your devices** beside Sign out to see how many other devices you’re signed in on and the day each was last used, and sign them all out with one press while this one stays signed in. Anyone signed in can use it, even with no Tools. Privacy now says so (#275, ADR 0021).
- On Let’s Plan Soccer, an earlier game shows how it ended, such as **Won 7-5**, **Lost 5-7** or **Drew 3-3**, with the Team’s own goals first, when the league has reported a score. Games without one, and games still to play, look as before (#279).
- Keep Lobby Admin inside a phone’s screen at a large text size: its Tool boxes go one to a line when two no longer fit. **Invite a Member** there and **More** in Minecraft Admin are a little taller (#273).
- Copy a Session link on Let’s Plan Soccer, then choose **Add to Google Calendar** or **Add to Outlook.com** to open that calendar with the link filled in. You still confirm there, on a computer. The numbered steps stay for copying by hand (#277).
- Choose **Share these teams** on Let’s Plan Soccer to send a link that opens the page with the same Teams chosen and their remaining games checked. The link also works as a bookmark for the rest of the Session (#278).
- Choose Teams on Let’s Plan Soccer, then sign in without losing them. The same Teams come back with the same games checked. Remembering a Team still takes a press (#238).
- **Stop Foundry** in Foundry Admin now shows the number of people connected when Foundry reports it. You still confirm before stopping, even at zero (#264).
- When a Minecraft World is ready or Foundry is responding, choose **Tell someone** or **Copy message** to share the page link. The server address is optional (#269).
- Add The Lobby to your Home Screen to open it from the robot icon. The app explains how to sign in with an emailed code (#267).
- The Minecraft Launcher shows when an empty world will turn itself off, rounded to the nearest five minutes in your time zone (#261).
- Choose **Play Whose wish?** in Wish Lists to guess whose list each gift is on. Play together on one screen, with purchase details hidden (#259).
- Wish Lists asks **Did you buy it?** beside the wish when you return from a store within two hours. Choose **Mark purchased** or **Not yet** (#254).
- **Open Foundry** now points to the current join page even when The Lobby can’t check the server’s status (#252).
- The Landing page explains how to sign in with an emailed code and what to do if the address you used wasn’t invited (#251).
- Protect the site table in dev and production against deletion and give the Owner up to 35 days to recover lost records, including wish lists (#250).
- Dev and production use one private S3 list for Family devices access. A missing or invalid list stops the plan. Deploy checks that production uses the same version as dev (#289, ADR 0020).

- On Let's Plan Soccer, a Member whose Google Calendar or iCloud Calendar status check fails or stalls for 12 seconds now gets **Retry Google Calendar** or **Retry iCloud Calendar** under Remembered teams, even before choosing a Team. A retry checks only that calendar and keeps the chosen Teams, checked games, the other calendar and daily update settings. A calendar that is turned off offers no retry (#230).
- In Wish Lists, **Find a gift** shows available wishes across the family's lists, grouped by recipient. Filter by budget or occasion, open a wish in its list, and return to the same search (#229).
- In Wish Lists, choose **Reorder** and then **Move to position** to move a wish anywhere in the list with one save. The wish keeps keyboard focus and the page announces its new position (#228).
- Move a wish between lists you edit, including your own. The chooser distinguishes **Your list** from a **Managed list** with the same name and warns you before the move clears the wish’s purchase marks (#232).
- Family devices now explains iPad supervision and the erase warning before download, separates Ask to Buy from the profile, and walks adults through installation and verification on each device. A failed check offers **Check again**, and an unavailable or mistyped download link leads back to Family devices (#209).
- The Minecraft Launcher, Foundry, and Foundry Admin now offer **Check again** if a status check stalls for 12 seconds. A timeout never repeats a start or stop request (#231).
- Tell players on the Foundry page that Craig starts Foundry before a game and to message him, and give a Member who can start it a link to Foundry Admin while it is stopped. **Open Foundry** no longer looks like the thing to press when the last check found Foundry stopped, a failed stop shows only on Foundry Admin, and **Open Foundry** fits in the first screen on most phones while Foundry is responding (#204).
- Lobby Admin no longer gives or takes Lobby Admin, and no longer removes a Member who holds it: their row has a line saying so, and only the Owner command does either. A Tool saved on the page no longer puts back a Lobby Admin the Owner command gave or took meanwhile. Remove now names everything it ends and deletes, and taking Minecraft Launcher or removing a Member says where to take their player off the allowlist. Each change is said in that Member's row, or under the list once the row is gone, the asker's row comes first, an invite for a listed Member links to their row, and a refused player name keeps the question open with what was typed. On a wide screen Invite and Site stand beside the Members, and on a phone the page is shorter (#206, ADR 0013).
- Make screen readers hear what the screens show. Sign-in outcomes, The VIP Lobby's Tools arriving and status lines that start empty are now read out, and a status change across several Worlds is one sentence. A section that fails to load is a status, and a Retry that fails again is the alert. Each "Checked just now" line is read once, empty navigation is gone, and World and Foundry addresses read as one piece. Step numbers, the dots between a game's details and the signs on disclosures are no longer read (#196).
- Keep every page inside the screen at 200% text size, at 200% zoom on a phone and in a 320-pixel window. Words, buttons and fields wrap or stack instead of running off the edge or being cut off. At a large text size, cards and buttons give their padding to the words (#194).
- Keep keyboard focus in place when a control goes away. After a retry, an added, removed or forgotten soccer team, a refused purchase mark, a closed Wish Lists panel, or a change on the admin pages, focus lands on a heading, the status line or the control that opened the panel, not on nothing or on the next Remove button. **Save** in Wish Lists keeps focus while it saves (#195).
- Make Let’s Plan Soccer safer and quicker to finish. Stopping an old Member link and disconnecting Google or iCloud Calendar each ask first, with the safe choice focused, and say when they are done. Remember moves to Selected teams, and Remembered teams can be chosen back in. Copy and Download sit above the calendar app’s steps, and Find a team comes first on phones and wide screens. A Team with no games left is marked and leads to next Session’s Team (#203).
- Tell a Member who can't open a Tool which address they are signed in with and that Craig handles invitations. The page keeps one **Back to Tools**, in the header, and Foundry Admin offers **Go to Foundry** to a Member who has Foundry. Wish Lists says the lists are unchanged when it can't load them (#199).
- Ask the same way before a change that can't be taken back in the Minecraft Launcher, Minecraft Admin, Foundry Admin, Lobby Admin and Wish Lists. The answer that keeps things as they are comes first and the irreversible one follows on a navy face, and Escape closes a question that hasn't been answered. Removing a Minecraft operator and **Sign out everywhere** in Lobby Admin now ask first. Removing a wish or a list says it can't be undone, and **Turn off sharing** says the note choices reset (#199).
- Keep pages still once they appear. The column keeps the scrollbar's place, **Sign out** stays in the header while a Tool page checks access, Foundry's status card and Family devices' status keep room for their answers, the footer waits for the page to arrive, and a sign-in notice is on the welcome from the start (#197).
- Say on the welcome page what The Lobby is for and how to sign in, and what Let’s Plan Soccer does. A person who signs in with an address that was not invited sees that address, masked, and how to sign in with the invited one. When sign-in is unavailable, the notice links to Let’s Plan Soccer. After signing out, Sign in shows as unavailable until it works again a minute later. On phones the footer keeps Let’s Plan Soccer’s lines together, and on a large screen the footer stays in view while a notice shows (#200, #214).
- Fix the Minecraft Launcher's states, words and accessibility. The page keeps checking every few seconds after a failed check while a world was starting or stopping, and shows a problem with **Check again**, not a made-up server, when the first check gets no answer. Start shows only when a world can be started, the stop question says a world stops only if nobody is playing in it, and one **Check status again** serves the board when no world is confirmed. The tab title and the lead name a world starting beside a ready one, and the lead links each ready world to its card. The device choice is a radio group, each Copy button's name starts with its own words, and four or more worlds wrap into rows that also fit at 200% zoom (#202, #224).
- Make The VIP Lobby clearer. A Member Craig hasn't given any Tools is told so, and one given only Let's Plan Soccer no longer reads that nothing is assigned to them. **Choose a Tool.** shows only when there is a choice. A check of your access that hangs offers Retry after 10 seconds, and a Retry that fails again suggests signing out and in again or telling Craig. On a laptop seven Tools sit four over three, so Admin Tools start nearer the top. The up and down arrow keys reach every row, the picked tile stands out from the others, and on a phone each Tool's tile is shorter, with Open beside its name where it fits (#201, #215).
- Tell the Member on Foundry Admin what each state means for them and what to do: **Foundry’s stop failed** with **Press Stop Foundry to try again.** in place of a healthy Responding, stop then start Foundry again when it isn’t answering, and no pointer to an Open Foundry the page doesn’t have. A refused start or stop checks the status at once, the clock shows seconds, Start Foundry fits on a small phone’s first screen, and For players is one line with a link. The Foundry page is unchanged (#208).
- Make Wish Lists quicker to use on a phone and with a keyboard. Turning on sharing puts the link and **Copy link** first, with the link selected. The phone's family picker folds behind one button and opens in the page. A list's header offers **Add a wish**, **Share** and **List settings**, and each wish **Edit** and **Mark received**: editing opens in the wish's place, removal asks in the same form and says it can't be undone, and the moves wait for **Reorder**. Tags fold away in the add form, and a link typed or pasted as `shop.example/kite` gains `https://`. Both pages show how many wishes there are and how many are still available beside **Search**, and a purchase control keeps focus once used. A shared list keeps its place when you come back to its tab or a purchase is refused, an open draft survives a lost sign-in with the family's lists hidden until you sign in again, nothing scrolls sideways at 320px wide with twice the text size, and a **Skip to the list** link leads past the header (#205).
- Keep switches, Foundry's status mark, menus and unavailable buttons readable in high-contrast (forced colours) mode. The Owner's own Lobby Admin box now shows as a full ticked box that the keyboard reaches, waiting controls dim a little less, a few icon strokes and corners match the rest of the site, and short headings and notes wrap more evenly, so a last line is less often one word alone (#198).
- Each page downloads only its own screen's scripts and styles instead of every screen's, so the Landing page and each Tool are ready sooner. Pages still show in full before their scripts arrive (#193).
- Keep Players, Operators and Backups usable on Minecraft Admin when the mods can't be read; the Mods section says so with its own Retry. Removing a player who is an operator now says, before and after, that they stop being one and in which worlds. A restore says up front that the world must be stopped and starts by itself afterwards, and once one is accepted Restore for that world stays off until the page is reloaded. A section whose list can't be read again keeps the list it has and says it may be out of date, and an error page in front of the site no longer decides who may see the page. More backups now come five at a time instead of all at once, the sections have jump links, and a refused player name shows under the field (#207).
- Link a wish list to the person's wish lists at other stores, such as an Amazon wish list, so those wishes are not added twice. The family and anyone with the share link see each one as that store's logo, or a globe for a store the site does not know, linked to the store's list. The site never asks those pages for anything. Privacy and the share panel now say so (#191, ADR 0019).
- Show a picture beside a wish that has a product link. When an editor saves a new or changed link, the site looks on that page for a picture of the product, and the editor can remove one they do not want. Family lists and share links load each picture from the site that hosts it. Privacy and the share panel now say so (#170, ADR 0019).
- Show each Member the wishes they marked purchased, grouped by list with claimed counts, under **Your purchases** in Wish Lists. A Member can adjust or undo a mark there or open that person's full list (#166).
- Move opened gifts to an editor-only **Received** archive. Put a wish back on the list as available or remove it permanently (#168).
- Keep the first saved result when iCloud daily updates overlap, as Google Calendar already does. An older run also stops after a Member pauses and resumes updates or switches calendars and back (ADR 0018).

## 2026-12-08

- Polish layout, responsive spacing, keyboard focus handling, and in-flight control states across all screens, including narrowing the Privacy page's columns for comfortable line lengths, clearing the robot mascot above the footer on Minecraft screens, bringing Wish Lists and Family devices onto the shared border and input styles, and hiding premature Let’s Plan Soccer calendar steps until a Team is selected (#187).
- Keep **Search** visible on family wish lists and show how many wishes match. Choosing a list slides its wishes into view. Wishes move into place as you search, filter, sort, or reorder them. Wish Lists respects the browser’s reduced-motion preference (#186).
- Correct the Google Calendar disconnect description on the Privacy page after the OAuth client change (#185).
- Show the Google Calendar reconnect button when Google rejects the site's OAuth client during a refresh. Reconnecting with the same Google account keeps the chosen calendar (#184).
- The Lobby moves to craigdevjohnson.com and retires next.craigdevjohnson.com (#180, #182).

## 2026-12-07

- Show when each wish was added, to the family and to anyone with a share link, and sort a list with **Newest first** under **Sort by**. Wishes saved before this change show no date and sort last (#167, #178).
- Search any wish list, including one without tags. A search matches a wish's title, tags, product link site, and notes when the list shows them. Shoppers can also filter by purchase status to see wishes that are available, purchased, or marked by them (#163, #175).
- Request up to ten of a wish. Shoppers can see how many have been purchased and adjust their own count. Purchase information stays hidden from the signed-in recipient (#164, #172).
- Paste a shared product description into **Wish title** or **Product link** to fill in the link and any blank title before saving (#169, #171).
- Add list notes for sizes and gift preferences. Members with Wish Lists access can read them. Editors choose separately whether a share link includes list notes or individual wish notes (#165, #173).

## 2026-11-28

- Share a wish list with a link and choose whether to include notes. Shoppers can mark wishes purchased without spoiling the surprise for the signed-in recipient (#146, #147, #151).
- Move wishes into your preferred order, add optional tags shoppers can filter and sort by, and use **Save and add another** to enter several wishes (#148, #149, #150, #151).
- Add private family wish lists at `/wish`. Invited family Members can browse every list and edit their own. The Owner can manage lists for people who do not sign in (#143, ADR 0019).

## 2026-11-25

- Follow Remembered teams across Sessions in Google Calendar. Turn on **Add new games every day** to receive new games, time and field changes, and an email when a game moves. Google and iCloud now share this setup. Members can retire an existing Member link under **Remembered teams**. Saving a Team no longer creates a subscription link (#141).

## 2026-11-21

- End a Member's access even when their removal fails while ending their Sign-in sessions. Before, a removal that couldn't list or delete the sessions stopped before it marked the Member's record, and the Member could still sign in until Remove was pressed again. A removal now marks the record first and ends the sessions after it, and a session left behind grants nothing (#134, ADR 0013).

## 2026-11-20

- End a Member's access as soon as their removal has ended their Sign-in sessions, and finish a removal that failed by removing them again. Before, a removal that failed while deleting the Member's calendar left them a Member who could sign in again, and a Google or iCloud connection, Remembered teams or a Member link saved by a request already on its way could outlast the removal and pass to a later Member with the same address. A removal now marks the Member's record right after ending their Sign-in sessions, and deletes the record last. While it is marked the address can't sign in and can't be added again, the Member stays on Lobby Admin's list and in `task member:list`, and Remove on Lobby Admin or `task member:remove` finishes the removal. The site saves a Member's calendar records only while their record is there and not marked (#130, ADR 0011, ADR 0013).
- Change a Member's Google or iCloud calendar connection only while it is still the one the request read. Before, a press of Add or the daily update's switch already on its way could bring back a connection the Member had just disconnected, or change one they had made again. The daily update now reads the connection again before each game it sends to Apple, so it stops for a Member who disconnected, picked another calendar or turned it off meanwhile. Disconnecting Google leaves a connection made while Google was revoking the old one (#131, ADR 0007, ADR 0015).
- Tie each Sign-in session to the invitation it began under, so a session left from before a Member was removed never works again when the address is added back, and have `task member:remove` end the Member's Sign-in sessions as Lobby Admin does. Adding a Member or changing their Tools, from the command or on Lobby Admin, writes nothing when the Member was added, removed or invited again meanwhile, and Lobby Admin no longer counts an earlier invitation's session among a Member's devices. Run `task member:add` and `task member:remove` from a checkout at or after this change, once that environment's Deploy has finished (`infra/README.md`, #128).
- Limit each deployer role's API Gateway writes to its own environment's API and custom domain, so a dev deploy can no longer change production's API Gateway before Craig approves. Neither deployer can create an API or a custom domain any more, so the Deploy workflow refuses a plan that would delete or replace one, before it changes anything, and an administrator makes that change by hand (`infra/README.md`, #125).
- Deny the three pipeline roles the contents of CloudWatch logs (log events, Logs Insights queries and Live Tail), so a pull request's job can no longer read production's logs from AWS. A plan still reads each log group's settings (#126).
- Renew a Sign-in session only while it still exists. Before, a request already on its way when a Member signed out, or was signed out everywhere from Lobby Admin, could write the session back and undo the sign-out (#132).

## 2026-11-19

- Ask Apple whether a moved game is still in a Member's iCloud calendar before replacing it. The first version sent one request with `If-Match: *`, which iCloud does not treat as the standard says: on dev it left a game that was in the calendar unmoved and brought back one the Member had deleted. Found on dev, before production (#105, #123, ADR 0017).
- Move a game in a Member's iCloud calendar when the league moves it, and email them what changed. With the daily update on, a moved game is replaced at its new time or field, anything the Member changed on it in iCloud included, and a game they deleted is left alone; one email names each moved game with its old and new time and field (#105, #121, ADR 0017).
- Record that only `main` may use the `dev` GitHub environment, so a pushed branch or tag can no longer get the dev deployer role or the Cloudflare token that can read production's origin secret. Roll back by revert; deploying an older commit by hand from a tag is gone (`docs/pipeline.md`, #119).

## 2026-11-18

- Correct the iPad steps in the family devices runbook (`docs/family-devices.md`): the kids profile is refused on an iPad that is not supervised, and restoring a backup made on iPadOS 26 or earlier can undo supervising, so the iPad is updated to iPadOS 27 before it is backed up. The steps now follow Apple's current Configurator and deployment guides.

## 2026-11-17

- Give the Plan and Deploy workflows the family devices page's lists and the two DNS over HTTPS endpoints as secrets, not variables. A run's log is public and printed each variable's value; it prints `***` for a secret. `infra/zero-trust/wizard.sh` sets them as secrets too (#117).
- Deny the three pipeline roles secret values, DynamoDB items, other environments' state and input files, and other environments' Lambda settings, so a pull request's job can no longer read production's origin secret or SecureStrings from AWS (#113).
- Add `task infra:inputs:pull` and `task infra:inputs:push`, which copy the OpenTofu roots' gitignored input files from and to the state bucket, so a cloud thread can fetch them before a plan once Craig's computer has uploaded them (ADR 0016, #111).
- The four input files are in the state bucket: a cloud thread uploaded them, pulled them back and planned `bootstrap` and `zero-trust` from them, so neither plan needs Craig's computer (#112).

## 2026-11-16

- Add a button to the iCloud card that puts the Teams on the page into My calendar when it holds none, so the daily update can be turned on there. Before, the switch stayed grey until the Teams were added under My calendar (#103, #108).
- Add a daily update to Add to iCloud Calendar: a Member who turns it on gets the new games of the Teams in My calendar added to their iCloud calendar once a day, and games already there are left as they are (#103, #106, ADR 0015).

## 2026-11-15

- Email a new Member their invite when Lobby Admin adds them: how to sign in, their Tools, the Minecraft worlds' addresses and how to join Foundry, sent through Fastmail from lobby@craigdevjohnson.com. The page says whether it went and still shows the line to copy (#101, ADR 0014).
- Offer the Minecraft allowlist on Lobby Admin to someone who also holds `minecraft-admin`: inviting a Member with Minecraft Launcher can add their Java account name or Bedrock gamertag, and ticking Minecraft Launcher for a Member asks for it. The site keeps no player name, so taking a player off stays on Minecraft Admin (#100).
- Add a Site card to Lobby Admin: whether each Tool's backend is set up and answering, whether Google and iCloud calendars are offered, and the commit the site runs (#98).

## 2026-11-14

- Build Lobby Admin at /lobby/admin for the new `lobby-admin` grant: list every Member with their Tools, invite and remove Members, grant and take away Tools, see when each was last here, and sign a Member out everywhere (ADR 0013, #97).
- Make adding a Member the whole invite: Cloudflare's sign-in emails a code to any address, the site still lets in only Members, and the `ALLOWED_EMAILS_DEV` and `ALLOWED_EMAILS_PROD` lists are no longer used (#97).
- Wait longer for a change to the Minecraft allowlist or a world's operators, which a running world can take a while to confirm, and say so when the wait runs out (#96).
- Add Players, Operators and Backups to Minecraft Admin: change the allowlist, make a player an operator of a world, and list a world's backups and restore one. Each needs the Minecraft backend's matching routes (#95).
- Add to iCloud Calendar: a Member with Let's Plan Soccer can connect iCloud with an app-specific password and add their checked games straight into an iCloud calendar they pick (#93).
- Build Foundry Admin at /foundry/admin for the `foundry-admin` grant and move Start Foundry and Stop Foundry there; the Foundry page keeps the status and the way in, and the site refuses a start or stop from anyone without `foundry-admin` (#84).
- List a mod once on Minecraft Admin when it has a build for each loader, instead of a row per build (#83).
- Remove the on or off filter from Minecraft Admin and keep the search (#85).
- Make the Minecraft Launcher's board move with what happens: rows glide to their new height instead of jumping, the device underline travels, and the custard control rises when it becomes the thing to press (#82).

## 2026-11-13

- Tidy Minecraft Admin: mark settings changed this visit "From next start", link the outcome to the Launcher, let the outcome be dismissed, explain what On and Off show, and shorten each mod on phones (#80).
- Stop a changelog-only merge from starting a deploy.
- Sort Minecraft Admin's mods by name, filter them by on or off, and stop naming defaults (#77).
- Link each mod's name on Minecraft Admin to its own page, and drop the unused "On Bedrock" note (#75).

## 2026-11-12

- Give each Minecraft world its own drawn place that comes alive when the world is ready.
- Group each Minecraft world's address with its own Start and Stop (#71).

## 2026-11-11

- Give The VIP Lobby the Arcade Cabinet design and bring it to life (#69, #70).
- Hold GitHub Actions updates from Dependabot for review (#68).

## 2026-11-10

- Add Minecraft Admin to switch each world's mods (#65).
- Show one card per Minecraft world, each started and stopped on its own (#63).
- Auto-merge Dependabot minor and patch updates once checks pass (#64).

## 2026-11-08

- Give The VIP Lobby the Navy Frame design (#62).

## 2026-11-05

- Add games straight into a Member's Google calendar (#59), with fixes to its setup wizard (#60, #61).
- Show My calendar on /soccer for Members with Let's Plan Soccer, and say so on Privacy (#58).
- Keep Members' Remembered teams and serve their Member link (#57).

## 2026-11-04

- Check every dependency weekly with Dependabot (#54).
- Add issue forms, a pull request template, CODEOWNERS and contributor docs (#51).
- Fix the Zero Trust root's first and second applies, and keep its wizard in the repo (#49, #50).

## 2026-11-03

- Add the family device profiles, the Gateway root and the /admin page (#47).

## 2026-10-27

- Offer Start Foundry and Stop Foundry on the player page (#38).
- Keep calendar link tokens out of the API Gateway access log (#35).
- Record the calendar event title format the soccer backend sets (#37).

## 2026-10-18

- Tell Google Calendar subscribers how to get a reminder before each game (#34).

## 2026-10-16

- Give Soccer and Foundry the shared blocky Tool theme (#31).
- Harden backend answers, end both sign-ins on sign-out, and trim the Privacy page (#27).
- Bring `infra/README.md` in line with the zone-wide move to bootstrap (#33).

## 2026-10-14

- Add the member tasks to `Taskfile.yaml` (#26).
- Connect the site to the deployed Foundry controllers (#25).

## 2026-10-13

- Build the Foundry player page at /foundry, with status, start and stop forwarded to its backend (#22, #24).
- Give the Minecraft Launcher the Blocky look (#21).
- Offer next Session's Teams from an ended Session's link (#20).

## 2026-10-12

- Offer Stop server on the Minecraft Launcher (#19).
- Rename the Schedule Downloader to Let's Plan Soccer (#18).

## 2026-10-11

- Build the Minecraft Launcher at /minecraft and show it in The VIP Lobby (#10, #13).
- Wire the site to its Tool backends, and connect dev and production to soccer and Minecraft (#11, #12, #16, #17).
- Add the production root and move the zone-wide Cloudflare pieces to bootstrap (#14).
- Let the deployers enable API access logging (#15).

## 2026-10-10

- Build the Schedule Downloader at /soccer (#8).

## 2026-10-09

- Build the Privacy page at /privacy (#4).
- Build the public welcome and The VIP Lobby (#2).
