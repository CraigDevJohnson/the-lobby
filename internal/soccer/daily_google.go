package soccer

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/CraigDevJohnson/the-lobby/internal/google"
	"github.com/CraigDevJohnson/the-lobby/internal/icloud"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

func (t *Tool) DailyGoogle(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, dailyBudget)
	defer cancel()
	if t.Store == nil {
		return nil
	}
	settings, ok := t.settings(ctx)
	if !ok {
		t.Log.Info("soccer: the daily Google update isn't set up here")
		return nil
	}
	d := &dailyRun{ctx: ctx, t: t, provider: "Google", cutoff: dailyCutoff(), wantGoogleEvents: true}
	all, err := t.Store.ListGoogle(ctx)
	if err != nil {
		d.stop("the site's table isn't answering", err)
	}
	for _, c := range all {
		updateDaily(d, dailyCalendar[google.Event]{
			email:   c.Email,
			history: dailyHistory{c.Daily, c.Written, c.Times, c.DailyStopped},
			convert: googleEvents,
			current: func() (bool, error) {
				live, err := t.Store.GetGoogle(ctx, c.Email)
				return c.DailyCurrent(live), err
			},
			open: func() (dailyWriter[google.Event], error) { return d.openGoogle(c, settings) },
			save: func(ctx context.Context, h dailyHistory) error {
				c.Daily, c.Written, c.Times, c.DailyStopped = h.on, h.written, h.times, h.untold
				return t.Store.UpdateGoogleDaily(ctx, c)
			},
			untold: func() (bool, error) {
				live, err := t.Store.GetGoogle(ctx, c.Email)
				return live.DailyStopped && sameGoogle(c, live), err
			},
			told: func(ctx context.Context) error { return t.Store.ClearGoogleDailyStopped(ctx, c) },
		})
	}
	d.report()
	return nil
}

func googleEvents(chosen []icloud.Event, list json.RawMessage) ([]dailyEvent[google.Event], error) {
	bodies, err := google.FeedEvents(list)
	if err != nil {
		return nil, err
	}
	games := make(map[string]google.Event, len(bodies))
	for _, body := range bodies {
		if body.Start == "" {
			return nil, errors.New("google: daily game has no scheduled start")
		}
		games[icloud.GameUID(body.GameID())] = body
	}
	out := make([]dailyEvent[google.Event], 0, len(chosen))
	for _, ev := range chosen {
		if strings.HasPrefix(ev.UID, sessionOverUID) {
			notice, err := google.SessionNotice(ev.UID, ev.Start, ev.Title, ev.Description)
			if err != nil {
				return nil, err
			}
			out = append(out, dailyEvent[google.Event]{uid: ev.UID, title: ev.Title, event: notice})
			continue
		}
		body, ok := games[ev.UID]
		if !ok {
			return nil, errors.New("google: daily game has no event body")
		}
		at := store.GameTime{Start: body.Start, Field: body.Field}
		out = append(out, dailyEvent[google.Event]{ev.UID, body.Title, at, body})
	}
	return out, nil
}

func (d *dailyRun) openGoogle(c store.Google, s google.Settings) (w dailyWriter[google.Event], err error) {
	refresh, err := google.Open(s.Key, c.Email, c.Token)
	if err != nil {
		return w, err
	}
	t, ctx := d.t, d.ctx
	access, err := t.Google.Access(ctx, s, refresh)
	if err != nil {
		return w, err
	}
	calendars, err := t.googleCalendars(ctx, access)
	if err != nil {
		return w, err
	}
	if !googleCalendarAvailable(calendars, c.CalendarID) {
		return w, store.ErrNotFound
	}
	w.create = func(ev google.Event) (bool, error) { return t.Google.Create(ctx, access, c.CalendarID, ev) }
	w.replace = func(ev google.Event) (bool, error) { return t.Google.Replace(ctx, access, c.CalendarID, ev) }
	return w, nil
}
