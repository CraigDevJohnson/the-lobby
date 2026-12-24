---
status: accepted
date: 2026-12-24
---

# The site emails a Member once when their daily update stops

When Apple refuses a Member's app-specific password, or Google no longer accepts their sign-in, the daily run turns their update off (ADR 0015, ADR 0018). The Member found out on their next visit to `/soccer`. But the daily update is for people who don't visit, so their calendar stopped getting games and nothing told them (#266). It will happen to someone: Apple [revokes every app-specific password](https://support.apple.com/en-us/102654) when the Apple Account password changes.

The run that turns the update off now also emails the Member, once, with the steps to connect again. The email is plain text with a fixed subject, `Your soccer calendar stopped updating`. It goes to the Member's sign-in address through the sender that carries the invite and the moved-game email (ADR 0014, ADR 0017). Craig agreed to this third kind of email for #266.

The `google#` and `icloud#` items gain one field, `daily_stopped`: a run turned the update off, and the Member has not been told yet. The run sets it in the same conditional write that turns the switch off, and removes it with another conditional write once the email is sent. An item without the field reads as false.

The field means "not told yet", not "told", because the email is sent inside the run's 25 seconds and can fail or run out of time. A field that is still there is an email still owed, and the next run sends it without asking Apple or Google. With a "told" field instead, an update that the Member turned off themselves would look the same as an email still owed.

## Consequences

- A new connection starts without the field, and the Member's own use of the switch removes it. The run reads the connection again, with a strongly consistent GetItem, before it sends, because its list of connections can be a moment old. It also checks that the Member still holds the `soccer` grant. So nobody is emailed about a connection they have since replaced, disconnected or switched off.
- If the Member opens `/soccer` before an owed email is sent, the page's own check drops the refused connection and says so, as before. The field goes with it, and no email follows.
- The wording depends on the provider alone. It is true for a password or sign-in the provider refused and for one the site can no longer read, so the site keeps no reason. The email names no Apple Account, Google account, calendar, Team or game, and its one address is the `/soccer` page of the site it came from.
- A Member can get the email twice. When it was sent but the field could not be removed, the next run sends it again. When two runs of one provider overlap, both can read the field before either removes it. A second copy does less harm than none.
- A Member who disconnects Google Calendar can get the email in two narrow cases. The disconnect asks Google to revoke the sign-in before it deletes the connection, so a run in those seconds meets a refused sign-in on a connection that is still there. And a disconnect whose request is cut off after Google answered leaves that connection behind for the next run. An iCloud disconnect deletes at once, so it has neither.
- Once a send fails in a run, the moved-game email included, that run sends no other email of this kind. A mail server that doesn't answer can take 10 seconds for each, which is time for other Members' games. The next run sends them. An address the server refused every day would hold back the Members listed after it, and the log would show the warning every day.
- Unless both `SMTP_PARAMETERS` and `INVITE_FROM` are set, the update is still turned off, the field is not set and nothing is sent. An update that was turned off before this change has no field either, so its Member isn't emailed.
- The closing log line gains `notified`, the number of these emails sent. The log lines still carry counts and errors only (ADR 0015).
- Privacy names the email, and so does the switch's hint.
- Left out, from #266's fuller version: an email after three daily skips for a calendar that no longer exists, and one when Google rejects the site's own client. Neither turns the switch off, and both still only skip the Member and log it.
- Not proved with a real Apple Account or Google account yet. The tests use stand-ins for both. To prove it on dev, revoke a test app-specific password and wait for the next daily run.
- No infra change. aws-setup's `aws-design.md` gains the field in a separate change in that repository.
