package soccer

import (
	"log/slog"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// The site counts how often each way of getting, keeping or sharing games is
// used, so that Craig can drop one nobody uses (#344). Each use writes one log
// line that names the option and the calendar app and holds nothing about who.
// A metric filter turns the lines into totals (infra/modules/site/counts.tf),
// and `task soccer:usage` prints them (cmd/soccerusage).

// Option is a counted option of Let's Plan Soccer. Its text is a value of the
// metric, so a changed one starts a new total from 0.
type Option string

const (
	optionDownload         Option = "download"
	optionSessionLinkMade  Option = "session-link-made"
	optionSessionLinkFetch Option = "session-link-fetch"
	optionMemberLinkFetch  Option = "member-link-fetch"
	optionGoogleConnect    Option = "google-connect"
	optionGoogleAdd        Option = "google-add"
	optionGoogleDailyOn    Option = "google-daily-on"
	optionGoogleDailyOff   Option = "google-daily-off"
	optionGoogleDisconnect Option = "google-disconnect"
	optionICloudConnect    Option = "icloud-connect"
	optionICloudAdd        Option = "icloud-add"
	optionICloudDailyOn    Option = "icloud-daily-on"
	optionICloudDailyOff   Option = "icloud-daily-off"
	optionICloudDisconnect Option = "icloud-disconnect"
	optionTeamsRemembered  Option = "teams-remembered"
	optionTeamForgotten    Option = "team-forgotten"
	optionTeamLinkVisit    Option = "team-link-visit"
	optionNextSessionVisit Option = "next-session-visit"
)

// Client is the calendar app that fetched a link, or clientNone for an option
// that isn't a fetch.
type Client string

const (
	clientGoogle  Client = "google"
	clientApple   Client = "apple"
	clientOutlook Client = "outlook"
	clientOther   Client = "other"
	clientNone    Client = "none"
)

// CountedOption is an option, what one use of it is, and every Client its
// lines can name.
type CountedOption struct {
	Option  Option
	Use     string
	Clients []Client
}

var (
	calendarApps = []Client{clientGoogle, clientApple, clientOutlook, clientOther}
	notAFetch    = []Client{clientNone}
)

// CountedOptions is every counted option, in the order the totals are printed.
var CountedOptions = []CountedOption{
	{optionDownload, "Someone downloaded a calendar file", notAFetch},
	{optionSessionLinkMade, "Someone made a new Session link", notAFetch},
	{optionSessionLinkFetch, "A calendar app fetched a Session link", calendarApps},
	{optionMemberLinkFetch, "A calendar app fetched a Member link", calendarApps},
	{optionGoogleConnect, "A Member connected Google Calendar", notAFetch},
	{optionGoogleAdd, "A Member added games to Google Calendar", notAFetch},
	{optionGoogleDailyOn, "A Member turned on daily updates for Google Calendar", notAFetch},
	{optionGoogleDailyOff, "A Member turned off daily updates for Google Calendar", notAFetch},
	{optionGoogleDisconnect, "A Member disconnected Google Calendar", notAFetch},
	{optionICloudConnect, "A Member connected iCloud Calendar", notAFetch},
	{optionICloudAdd, "A Member added games to iCloud Calendar", notAFetch},
	{optionICloudDailyOn, "A Member turned on daily updates for iCloud Calendar", notAFetch},
	{optionICloudDailyOff, "A Member turned off daily updates for iCloud Calendar", notAFetch},
	{optionICloudDisconnect, "A Member disconnected iCloud Calendar", notAFetch},
	{optionTeamsRemembered, "A Member remembered one or more Teams", notAFetch},
	{optionTeamForgotten, "A Member forgot a Team", notAFetch},
	{optionTeamLinkVisit, "Someone opened a Team link", notAFetch},
	{optionNextSessionVisit, "Someone opened the page from an ended Session's notice", notAFetch},
}

// count writes the line for one use of o. A handler calls it once it knows
// that the request succeeded. It takes no request, so a path, a Team ID, an
// address, a link or an app's own words cannot reach the line.
func count(log *slog.Logger, o Option, c Client) {
	log.Info("soccer: counted", "option", string(o), "client", string(c))
}

// countDaily counts a turn of a daily update's switch. Picking another
// calendar while the update is on sends "on" again, and that isn't one.
func countDaily(log *slog.Logger, was, on bool, turnedOn, turnedOff Option) {
	switch {
	case on && !was:
		count(log, turnedOn, clientNone)
	case was && !on:
		count(log, turnedOff, clientNone)
	}
}

// CountVisit counts an opening of the page from a Team link, or from an ended
// Session's notice, by the query of the address the browser asked for. The
// line says only that the address held a Team, not which.
func CountVisit(log *slog.Logger, query url.Values) {
	if holdsTeam(query["team"]) {
		count(log, optionTeamLinkVisit, clientNone)
	}
	if holdsTeam(query["after"]) {
		count(log, optionNextSessionVisit, clientNone)
	}
}

// holdsTeam reports whether the page would take one of ids as a Team ID
// (repeatedTeamIDs in web/src/soccer/logic.ts).
func holdsTeam(ids []string) bool {
	return slices.ContainsFunc(ids, func(id string) bool { return sixDigits.MatchString(strings.TrimSpace(id)) })
}

// clientNames are the names calendar apps give themselves, as the soccer
// repository's usage queries read them (docs/operations/deploy.md there).
var clientNames = []struct {
	client Client
	name   *regexp.Regexp
}{
	{clientGoogle, regexp.MustCompile(`(?i)google[- ]calendar`)},
	{clientApple, regexp.MustCompile(`(?i)calendaragent|dataaccessd|calaccessd|apple calendar|^ical\b`)},
	{clientOutlook, regexp.MustCompile(`(?i)outlook|exchange web services`)},
}

// clientOf is the calendar app behind a fetch, by its User-Agent.
func clientOf(userAgent string) Client {
	for _, c := range clientNames {
		if c.name.MatchString(userAgent) {
			return c.client
		}
	}
	return clientOther
}
