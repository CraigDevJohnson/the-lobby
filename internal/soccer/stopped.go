package soccer

import (
	"strings"

	"github.com/CraigDevJohnson/the-lobby/internal/invite"
)

const stoppedSubject = "Your soccer calendar stopped updating"

// stoppedEmail tells the Member at to that a run turned their daily update
// off, and how to start it again on the page at base (SITE_BASE_URL). It says
// only what is true whatever the run met: a sign-in or password the provider
// refused, or one the site can no longer read. So a later run can send it
// without knowing which.
func stoppedEmail(base, to, provider string) invite.Email {
	calendar, had := "Google Calendar", "Google sign-in"
	connect := `Choose "Connect Google Calendar" and allow The Lobby to add events.`
	if provider == "iCloud" {
		calendar, had = "Apple Calendar", "app-specific password"
		connect = `Follow the steps on the page to make a new app-specific password, enter it, and choose "Connect iCloud Calendar".`
	}
	return invite.Email{To: to, Subject: stoppedSubject, Body: strings.Join([]string{
		"The Lobby can no longer use the " + had + " it had for your " + provider + ` calendar, so it turned off "Add new games every day".`,
		"",
		"New games are no longer added to that calendar, and a game the league moves is no longer moved there. Games already in the calendar stay.",
		"",
		"To start it again:",
		"",
		"1. Open " + strings.TrimSuffix(base, "/") + "/soccer and sign in.",
		`2. Under "Remembered teams", choose "Connect Google or iCloud Calendar". If that isn't there, go to "Connected calendar".`,
		"3. Choose " + calendar + ".",
		"4. " + connect,
		`5. Pick the calendar for your games and turn on "Add new games every day".`,
		"",
		"If you'd rather leave it off, there is nothing to do.",
		"",
	}, "\n")}
}
