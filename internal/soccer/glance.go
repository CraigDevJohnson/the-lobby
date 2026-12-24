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

// rememberedGames reads the games of each of the Member's Remembered teams
// for its newest Session, side by side. One Team that can't be read fails
// them all: the game it hides may be the next one.
func (t *Tool) rememberedGames(ctx context.Context, email string) ([]kickoff, error) {
	s, err := t.Store.GetSoccer(ctx, email)
	switch {
	case errors.Is(err, store.ErrNotFound):
		return nil, nil
	case err != nil:
		return nil, err
	}
	var ids []string
	for _, rt := range s.Teams {
		if id := newest(rt); !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	games := make([][]kickoff, len(ids))
	errs := make([]error, len(ids))
	var wg sync.WaitGroup
	for i, id := range ids {
		wg.Go(func() { games[i], errs[i] = t.teamGames(ctx, id) })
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
