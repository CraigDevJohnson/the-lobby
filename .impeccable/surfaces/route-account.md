---
version: 1
slug: "route-account"
primary_target: "route:/account"
related_targets: ["web/src/Account.tsx","web/src/myDevices.ts"]
---

# Your devices design brief

Status: confirmed by Craig on 2026-12-25 (#339). He chose rows that name each device by its system and browser, a label that older sign-ins gain when they renew, and keeping **Sign out other devices**. Lobby Admin's device count stays as it is. On 2026-12-26 he kept the page focused on devices and asked for a note about remote sign-out (#340, #439).

Target: `/account`. Mode: Operate.

## Job and outcome

A Member opens Your devices from the header, beside Sign out, usually because a device is lost, lent or shared, or to check where they are signed in. They must find one device among a handful and sign it out without signing out the one in their hand. Success is that the right device is signed out, the rest stay signed in, and the page says so.

## What a row says

- A row is one live Sign-in session. Its title is the device's system and browser, as the browser described itself at sign-in or at its latest renewal: `iPhone · Safari`, `Mac · Chrome`, `iPhone · Home Screen app`. Under it is one line with the two days: `Signed in on 12 Dec · Last used yesterday`.
- The words come from a short fixed list. Systems: iPhone, iPad, Mac, Windows, Android, Chromebook, Linux. Browsers: Safari, Chrome, Firefox, Edge, Samsung Internet, Opera, Home Screen app. When only one of the two is known, the title is that one alone.
- The page claims no more than the browser says. It never names a model, a version or a person's device name. Two phones of one model read alike, and the two days are what tells them apart. An iPad's Safari describes itself as a Mac by default, so it reads `Mac · Safari`.
- A row with no label, from a sign-in before labels were kept or a browser the list doesn't cover, has the days line as its title. It gains a label the next time that device's sign-in renews, which is within a day of its next use.
- Days are whole days of the reader's own calendar, worded as the page already words them: today, yesterday, a count under a week, then a short date.

## Layout and behaviour

- Keep the two cards. **This device** shows this device's own title and its sign-in day, with no button: the header's Sign out is how this device leaves. **Other devices** lists the rest, last used first.
- **The header on a phone, 2027-01-01 (#468, decision 1).** At 48rem and below this page's header is its name and Sign out. The name is the one link home, so Back to Cabinets isn't shown. Sign out is underlined text and still a button. The [full design guide](../design-full.md#navigation) has the height limits.
- Rows replace the count. With no other device the card says `No other devices are signed in.`
- When the list has at least one device, explain once under **Other devices**, before the rows, what both sign-out actions do. They end The Lobby's sign-in on the selected devices and keep this one signed in. Cloudflare Access may still let someone using those browsers sign back in without a code. The header's **Sign out** also ends the Cloudflare Access sign-in.
- Each other row ends in a quiet **Sign out** button whose accessible name carries the row's title and sign-in day, so two rows never share a name. Pressing it asks first, in the row, with the page's existing confirm and the keep choice focused. Only one question is open at a time.
- **Sign out other devices** stays under the list when two or more other devices are listed. With one, the row's own button does the same thing.
- After a sign-out the page reads the list again from the server, moves focus to the status line, and names what happened: the device signed out, or that it was already signed out.
- On a phone a row stacks: title, days line, then the button on its own line at full touch size. No horizontal scrolling at larger text sizes.
- Inherit Local Co-op from [DESIGN.md](../../DESIGN.md): matte cards with no shadow, navy linework, the quiet button for the row action, and depth only on a pressable primary control. No icons for device kinds: the words carry it.

## States

Checking, signed out, could not read, and ready stay as they are. New within ready: no other devices, one, several (a realistic most is about eight), rows that read alike, a row without a label, one row's question open, a sign-out in flight, and a row that was already gone when its sign-out arrived.

## Boundaries

- No answer carries a Sign-in session's ID, the address or anything about another Member. A row is named to the server by a key that cannot be turned back into the session's ID.
- Not here: a sign-in history, emails about a new browser, names a Member types, ending Cloudflare Access's sign-in, and any control over Cabinets or grants.
- Privacy says what is kept about a device and for how long, in the Signing in topic.
