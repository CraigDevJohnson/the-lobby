---
status: accepted
date: 2026-12-18
---

# A Member signs out their own other devices

A Sign-in session lasts 90 days and carries every Tool its Member holds (ADR 0004). A Member who lost a phone, or left a sign-in on a tablet a child uses, could only ask the Owner to press Sign out everywhere in Lobby Admin (ADR 0013), which also signed out the device they were holding. Your devices, at `/account`, shows a Member how many other devices they are signed in on and the day each was last used, and signs those out with one press, keeping the device they pressed it on (#275).

- The page is a page, not a Tool. It has no grant, so a Member who holds no Tool can use it, and The VIP Lobby doesn't list it. Its two routes, `GET /api/me/devices` and `POST /api/me/devices/sign-out-others`, need only a live Sign-in session behind a Member record, as `/api/me` does, and act only on the asker's own address. A Visitor gets `401 signed_out`, as a Tool's routes give. The page itself is the same prerendered file for everyone, as a Tool's is, and asks a Visitor to sign in, with `?next=/account` to come back to it. The header's link to it sits beside Sign out, which only a signed-in Member sees.
- The sign-out is a change like Lobby Admin's: a request the browser says came from another site is refused `403 cross_site` before anything else, and the body must be JSON. It calls the function Lobby Admin's Sign out everywhere calls, `members.EndSessions`, with the asking session's ID kept. That ends every other session for the address, including any left from an earlier invitation of it, which already counted for nothing.
- What the page lists is derived as Lobby Admin derives its count and its last-here day: live sessions of this address and this invitation's generation, each last used the Lifetime before its expiry. It lists one entry for each, newest first, which carries only that day. No answer carries a Sign-in session's ID, the address or anything about another Member.
- Each view reads the table's Sign-in sessions whole, as Lobby Admin does, and one sign-out adds the deletes. The table holds a handful of Members' sessions, so this stays small, at no new permission and no new cost (ADR 0013).

## Consequences

- Signing out other devices ends The Lobby's own sign-in on them. It does not end Cloudflare Access's sign-in there, which Access keeps for up to 24 hours: someone holding the device can press Sign in and be let straight back in, without a code, until that sign-in ends. Lobby Admin's Sign out everywhere has the same limit. Access's logout is per person (ADR 0004), so calling it from this page would end their Access sign-in on every device at once, this one included, and the next Sign in anywhere would ask for a code. The page doesn't, because the issue asked for the site's sessions only and a local run can't show what the real Access does. It is the follow-up if that gap matters.
- Out of scope, as the issue says: a sign-in history, emails about a new browser, and a name for each device. Those need a label stored at sign-in, from the User-Agent, which the Sign-in session doesn't hold.
