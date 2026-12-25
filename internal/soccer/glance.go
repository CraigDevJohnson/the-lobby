package soccer

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// maxFieldName bounds a field's name in the line, which has a tile's width.
const maxFieldName = 32

// glanceReads is how many Teams one glance reads at once. A Member's
// Remembered teams can hold 20 Team IDs, and The VIP Lobby asks for a glance
// each time it opens, so the backend isn't sent them all together.
const glanceReads = 5

// numberedField is a field the backend gives as its number alone, which the
// page calls "Field 3" (web/src/soccer/logic.ts, fieldName).
var numberedField = regexp.MustCompile(`^[0-9]+[A-Za-z]?$`)

// kickoff is a game as the line reads it. Start carries Boise's own offset, so
// it is written as it was read and needs no time zone data.
type kickoff struct {
	Start time.Time `json:"start"`
	Field string    `json:"field"`
}

// Glance is Let's Plan Soccer's live line on The VIP Lobby: the next game of
// the Member's own Remembered teams, or false when there is none or it can't
// be sure. It changes nothing: a Team that has moved to its next Session is
// followed only by a Member link or the daily update. The site checks the
// grant before it asks (internal/web).
func (t *Tool) Glance(ctx context.Context, email string) (string, bool) {
	games, err := t.rememberedGames(ctx, email)
	if err != nil {
		t.Log.Warn("soccer glance", "err", err)
		return "", false
	}
	return nextGame(games, time.Now())
}

// nextGame is the line for the earliest of games that hasn't kicked off by
// now, such as "Next game Tue 7:15, Field 3". A weekday alone means the coming
// one, so a game six days away or more has its date too.
func nextGame(games []kickoff, now time.Time) (string, bool) {
	var next kickoff
	found := false
	for _, g := range games {
		if !g.Start.Before(now) && (!found || g.Start.Before(next.Start)) {
			next, found = g, true
		}
	}
	if !found {
		return "", false
	}
	when := "Mon 3:04"
	if next.Start.Sub(now) >= 6*24*time.Hour {
		when = "Mon 2 Jan 3:04"
	}
	line := "Next game " + next.Start.Format(when)
	field := strings.TrimSpace(next.Field)
	if numberedField.MatchString(field) {
		field = "Field " + field
	}
	if field != "" && utf8.RuneCountInString(field) <= maxFieldName {
		line += ", " + field
	}
	return line, true
}

// errNoTeam is the backend's 404: the league lists no Team with that Team ID.
var errNoTeam = errors.New("the backend answered 404 Not Found")

// rememberedGames reads the games of every Team ID of the Member's Remembered
// teams, each once: a team moves to its next Session while the Session before
// may still have games. At most glanceReads reads are out at once. One Team
// that can't be read fails them all: the game it hides may be the next one.
// The league drops an old Session's Teams, so only one of those may be gone.
func (t *Tool) rememberedGames(ctx context.Context, email string) ([]kickoff, error) {
	s, err := t.Store.GetSoccer(ctx, email)
	switch {
	case errors.Is(err, store.ErrNotFound):
		return nil, nil
	case err != nil:
		return nil, err
	}
	var ids []string
	add := func(id string) {
		if !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	for _, rt := range s.Teams {
		add(newest(rt))
	}
	// From here on, ids are of a Session before and no team's newest.
	previous := len(ids)
	for _, rt := range s.Teams {
		for _, id := range rt.TeamIDs {
			add(id)
		}
	}
	games := make([][]kickoff, len(ids))
	errs := make([]error, len(ids))
	turns := make(chan struct{}, glanceReads)
	var wg sync.WaitGroup
	for i, id := range ids {
		turns <- struct{}{}
		wg.Go(func() {
			defer func() { <-turns }()
			games[i], errs[i] = t.teamGames(ctx, id)
			if i >= previous && errors.Is(errs[i], errNoTeam) {
				errs[i] = nil
			}
		})
	}
	wg.Wait()
	return slices.Concat(games...), errors.Join(errs...)
}

func (t *Tool) teamGames(ctx context.Context, id string) ([]kickoff, error) {
	res, err := t.do(new(http.Request).WithContext(ctx), http.MethodGet, "/teams/"+id, nil)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound {
		return nil, errNoTeam
	}
	if res.StatusCode != http.StatusOK {
		return nil, errors.New("the backend answered " + res.Status)
	}
	answer, err := read(res)
	if err != nil {
		return nil, err
	}
	var s struct {
		Games []kickoff `json:"games"`
	}
	if err := json.Unmarshal(answer, &s); err != nil || s.Games == nil {
		return nil, errors.New("the backend's answer to GET /teams/{id} could not be read")
	}
	return s.Games, nil
}
