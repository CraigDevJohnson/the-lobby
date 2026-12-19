// Package account is a Member's own page about the devices they are signed
// in on, at /account (ADR 0021). It reads and ends the Member's own Sign-in
// sessions, in the same table Lobby Admin does (ADR 0013), and needs only a
// Sign-in session: no Tool's grant.
//
//	GET  /api/me/devices                  the other devices they're signed in on
//	POST /api/me/devices/sign-out-others  sign them out, keeping this one
//
// Both answer the other devices as the table now has them: one entry each,
// with the day it was last used, newest first. An answer carries no
// Sign-in session's ID, no address and nothing about another Member. Nothing
// here logs a Member's address.
package account

import (
	"encoding/json"
	"log/slog"
	"mime"
	"net/http"
	"sort"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/members"
	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const (
	DevicesPath       = "/api/me/devices"
	SignOutOthersPath = "/api/me/devices/sign-out-others"
)

type Tool struct {
	Store store.Store
	// Current says who is asking: their Member record as read, or ok false
	// for a Visitor, or an error when access couldn't be checked
	// (web.Handler.CurrentMember).
	Current func(w http.ResponseWriter, r *http.Request) (m store.Member, ok bool, err error)
	Log     *slog.Logger
	// Now is the clock; nil means time.Now.
	Now func() time.Time
}

func (t *Tool) Routes(r chi.Router) {
	r.Get(DevicesPath, t.devices)
	r.Post(SignOutOthersPath, t.signOutOthers)
}

func (t *Tool) now() time.Time {
	if t.Now != nil {
		return t.Now()
	}
	return time.Now()
}

// Other is one of the Member's other devices: a Sign-in session that is not
// the one asking. LastUsed is right to the day, as Lobby Admin's is.
type Other struct {
	LastUsed string `json:"last_used"`
}

// Devices is every answer that succeeds.
type Devices struct {
	Others []Other `json:"others"`
}

func (t *Tool) devices(w http.ResponseWriter, r *http.Request) {
	m, ok := t.allow(w, r)
	if !ok {
		return
	}
	t.answer(w, r, m)
}

// POST /api/me/devices/sign-out-others ends every Sign-in session of the
// asker's address but the one this request came on, including any left from
// an earlier invitation, which count for nothing anyway. The Member record
// stays, so they can sign in again.
func (t *Tool) signOutOthers(w http.ResponseWriter, r *http.Request) {
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
		writeError(w, http.StatusForbidden, "cross_site", "sign devices out from The Lobby")
		return
	}
	if mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mt != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "bad_request", "send JSON")
		return
	}
	m, ok := t.allow(w, r)
	if !ok {
		return
	}
	// allow found a live session behind this cookie, so it names this device.
	c, err := r.Cookie(session.CookieName)
	if err != nil || c.Value == "" {
		writeError(w, http.StatusUnauthorized, "signed_out", "sign in to see your devices")
		return
	}
	n, err := members.EndSessions(r.Context(), t.Store, m.Email, c.Value)
	if err != nil {
		t.Log.Error("account: sign out other devices", "err", err)
		writeError(w, http.StatusServiceUnavailable, "unavailable", "your other devices couldn't be signed out")
		return
	}
	t.Log.Info("account: signed out other devices", "sessions", n)
	t.answer(w, r, m)
}

// answer reads the Member's other devices from the table as it is now.
func (t *Tool) answer(w http.ResponseWriter, r *http.Request, m store.Member) {
	sessions, err := t.Store.ListSessions(r.Context())
	if err != nil {
		t.Log.Error("account: list sessions", "err", err)
		writeError(w, http.StatusServiceUnavailable, "unavailable", "your devices couldn't be read")
		return
	}
	var here string
	if c, err := r.Cookie(session.CookieName); err == nil {
		here = c.Value
	}
	writeJSON(w, http.StatusOK, devicesOf(m, here, sessions, t.now()))
}

// devicesOf is the Member's live Sign-in sessions but the one with ID here.
// A session counts only for the invitation it began under, its address and
// its generation both, as Lobby Admin counts it and as the access check has
// it (web.Handler).
func devicesOf(m store.Member, here string, sessions []store.Session, now time.Time) Devices {
	email := store.NormalizeEmail(m.Email)
	var used []time.Time
	for _, s := range sessions {
		if s.ID == here || !s.ExpiresAt.After(now) ||
			store.NormalizeEmail(s.Email) != email || s.MemberGeneration != m.Generation {
			continue
		}
		used = append(used, members.LastUsed(s, now))
	}
	sort.Slice(used, func(i, j int) bool { return used[i].After(used[j]) })
	out := Devices{Others: make([]Other, len(used))}
	for i, last := range used {
		out.Others[i] = Other{LastUsed: last.UTC().Format(time.RFC3339)}
	}
	return out
}

// allow answers the request itself unless it comes from a Member with a
// Sign-in session. A Member with no Tools is still one.
func (t *Tool) allow(w http.ResponseWriter, r *http.Request) (store.Member, bool) {
	w.Header().Set("Cache-Control", "no-store")
	if t.Current == nil || t.Store == nil {
		t.Log.Error("account: not configured")
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
		return store.Member{}, false
	}
	m, ok, err := t.Current(w, r)
	switch {
	case err != nil:
		t.Log.Error("account access check", "err", err)
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
	case !ok:
		writeError(w, http.StatusUnauthorized, "signed_out", "sign in to see your devices")
	default:
		return m, true
	}
	return store.Member{}, false
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{"code": code, "message": message})
}
