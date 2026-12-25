// Package account is a Member's own page about the devices they are signed
// in on, at /account (ADR 0021). It reads and ends the Member's own Sign-in
// sessions, in the same table Lobby Admin does (ADR 0013), and needs only a
// Sign-in session: no Tool's grant.
//
//	GET  /api/me/devices                  the devices they're signed in on
//	POST /api/me/devices/sign-out         sign one of the others out
//	POST /api/me/devices/sign-out-others  sign them all out, keeping this one
//
// Each answers the devices as the table now has them: the one asking, then
// the others, last used first, each with what its browser says it is and its
// days. Another device is named by a key that can't be turned back into its
// Sign-in session's ID (session.DeviceKey). An answer carries no ID, no
// address and nothing about another Member. Nothing here logs a Member's
// address.
package account

import (
	"cmp"
	"encoding/json"
	"errors"
	"log/slog"
	"mime"
	"net/http"
	"slices"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/members"
	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/useragent"
)

const (
	DevicesPath       = "/api/me/devices"
	SignOutPath       = "/api/me/devices/sign-out"
	SignOutOthersPath = "/api/me/devices/sign-out-others"

	// More than a sign-out's body, {"key": ...}, ever needs.
	maxBody = 1 << 10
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
	r.Post(SignOutPath, t.signOut)
	r.Post(SignOutOthersPath, t.signOutOthers)
}

func (t *Tool) now() time.Time {
	if t.Now != nil {
		return t.Now()
	}
	return time.Now()
}

// Device is a Sign-in session as its Member sees it: the system and browser
// its browser said it was, each empty when it isn't known, and when it signed
// in.
type Device struct {
	System   useragent.System  `json:"system"`
	Browser  useragent.Browser `json:"browser"`
	SignedIn string            `json:"signed_in"`
}

// Other is one of the Member's other devices: a Sign-in session that is not
// the one asking. Key names it to SignOutPath. LastUsed is right to the day,
// as Lobby Admin's is.
type Other struct {
	Key string `json:"key"`
	Device
	LastUsed string `json:"last_used"`
}

// Devices is every answer that succeeds. Here is the device asking.
type Devices struct {
	Here   Device  `json:"here"`
	Others []Other `json:"others"`
}

// SignedOut answers a sign-out of one device: the devices as they are now, and
// whether that device was still signed in and this ended it. It was not when
// it had signed out, expired or been signed out from elsewhere since the page
// listed it.
type SignedOut struct {
	Devices
	Ended bool `json:"ended"`
}

func (t *Tool) devices(w http.ResponseWriter, r *http.Request) {
	a, ok := t.allow(w, r)
	if !ok {
		return
	}
	if here, others, ok := t.read(w, r, a); ok {
		writeJSON(w, http.StatusOK, t.answer(here, others))
	}
}

// POST /api/me/devices/sign-out ends the one of the asker's other devices
// that the body's key names. A key that names none of them, such as that of
// another Member's device, ends nothing and is no error, so asking twice is
// safe.
func (t *Tool) signOut(w http.ResponseWriter, r *http.Request) {
	a, ok := t.change(w, r)
	if !ok {
		return
	}
	var body struct {
		Key string `json:"key"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody)).Decode(&body); err != nil || body.Key == "" {
		writeError(w, http.StatusBadRequest, "bad_request", "say which device to sign out")
		return
	}
	_, others, ok := t.read(w, r, a)
	if !ok {
		return
	}
	i := slices.IndexFunc(others, func(s store.Session) bool { return session.DeviceKey(s.ID) == body.Key })
	ended := i >= 0
	if ended {
		if err := t.Store.DeleteSession(r.Context(), others[i].ID); err != nil && !errors.Is(err, store.ErrNotFound) {
			t.Log.Error("account: sign out a device", "err", err)
			writeError(w, http.StatusServiceUnavailable, "unavailable", "that device couldn't be signed out")
			return
		}
	}
	t.Log.Info("account: sign out a device", "ended", ended)
	if here, others, ok := t.read(w, r, a); ok {
		writeJSON(w, http.StatusOK, SignedOut{Devices: t.answer(here, others), Ended: ended})
	}
}

// POST /api/me/devices/sign-out-others ends every Sign-in session of the
// asker's address but the one this request came on, including any left from
// an earlier invitation, which count for nothing anyway. The Member record
// stays, so they can sign in again.
func (t *Tool) signOutOthers(w http.ResponseWriter, r *http.Request) {
	a, ok := t.change(w, r)
	if !ok {
		return
	}
	n, err := members.EndSessions(r.Context(), t.Store, a.member.Email, a.here)
	if err != nil {
		t.Log.Error("account: sign out other devices", "err", err)
		writeError(w, http.StatusServiceUnavailable, "unavailable", "your other devices couldn't be signed out")
		return
	}
	t.Log.Info("account: signed out other devices", "sessions", n)
	if here, others, ok := t.read(w, r, a); ok {
		writeJSON(w, http.StatusOK, t.answer(here, others))
	}
}

// read is the asker's live Sign-in sessions as the table has them now: the
// one asking, and the others, last used first. It answers the request itself
// when the table can't be read, or no longer has the one asking, which
// another device can have signed out since allow looked.
func (t *Tool) read(w http.ResponseWriter, r *http.Request, a asker) (here store.Session, others []store.Session, ok bool) {
	all, err := t.Store.ListSessions(r.Context())
	if err != nil {
		t.Log.Error("account: list sessions", "err", err)
		writeError(w, http.StatusServiceUnavailable, "unavailable", "your devices couldn't be read")
		return store.Session{}, nil, false
	}
	now := t.now()
	for _, s := range all {
		switch {
		case !a.owns(s, now):
		case s.ID == a.here:
			here, ok = s, true
		default:
			others = append(others, s)
		}
	}
	if !ok {
		signedOut(w)
		return store.Session{}, nil, false
	}
	slices.SortFunc(others, func(a, b store.Session) int {
		return cmp.Or(members.LastUsed(b, now).Compare(members.LastUsed(a, now)), b.CreatedAt.Compare(a.CreatedAt))
	})
	return here, others, true
}

func (t *Tool) answer(here store.Session, others []store.Session) Devices {
	now := t.now()
	d := Devices{Here: deviceOf(here), Others: make([]Other, len(others))}
	for i, s := range others {
		d.Others[i] = Other{Key: session.DeviceKey(s.ID), Device: deviceOf(s), LastUsed: instant(members.LastUsed(s, now))}
	}
	return d
}

func deviceOf(s store.Session) Device {
	return Device{System: s.Device.System, Browser: s.Device.Browser, SignedIn: instant(s.CreatedAt)}
}

func instant(at time.Time) string { return at.UTC().Format(time.RFC3339) }

// asker is the Member a request came from, and the ID of the Sign-in session
// it came on.
type asker struct {
	member store.Member
	here   string
}

// owns is whether s is a live Sign-in session of the asker's. A session
// counts only for the invitation it began under, its address and its
// generation both, as Lobby Admin counts it and as the access check has it
// (web.Handler).
func (a asker) owns(s store.Session, now time.Time) bool {
	return s.ExpiresAt.After(now) && s.MemberGeneration == a.member.Generation &&
		store.NormalizeEmail(s.Email) == store.NormalizeEmail(a.member.Email)
}

// change checks a sign-out before anything is read: it must come from The
// Lobby's own pages as JSON, which another site's form can't send, and then
// from a Member.
func (t *Tool) change(w http.ResponseWriter, r *http.Request) (asker, bool) {
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
		writeError(w, http.StatusForbidden, "cross_site", "sign devices out from The Lobby")
		return asker{}, false
	}
	if mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mt != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "bad_request", "send JSON")
		return asker{}, false
	}
	return t.allow(w, r)
}

// allow answers the request itself unless it comes from a Member with a
// Sign-in session. A Member with no Tools is still one.
func (t *Tool) allow(w http.ResponseWriter, r *http.Request) (asker, bool) {
	w.Header().Set("Cache-Control", "no-store")
	if t.Current == nil || t.Store == nil {
		t.Log.Error("account: not configured")
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
		return asker{}, false
	}
	m, ok, err := t.Current(w, r)
	if err != nil {
		t.Log.Error("account access check", "err", err)
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
		return asker{}, false
	}
	// Current found a live session behind this cookie, so it names the device
	// asking.
	c, err := r.Cookie(session.CookieName)
	if !ok || err != nil || c.Value == "" {
		signedOut(w)
		return asker{}, false
	}
	return asker{member: m, here: c.Value}, true
}

func signedOut(w http.ResponseWriter) {
	writeError(w, http.StatusUnauthorized, "signed_out", "sign in to see your devices")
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
