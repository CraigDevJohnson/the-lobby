// Package session issues and checks the site's own Sign-in session: a random
// id in a cookie, looked up in the store on every request. Removing a Member
// takes effect at once because the Member record is checked each time too.
package session

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"net/http"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/useragent"
)

const (
	CookieName = "site_session"
	Lifetime   = 90 * 24 * time.Hour
	// A session is renewed at most once a day, so the store is not written on
	// every request.
	renewAfter = 24 * time.Hour
	// A session's ID is 43 characters. A cookie value past this is not one,
	// and the table refuses a key much longer.
	maxIDLength = 128
)

type Manager struct {
	Store  store.Store
	Secure bool // false only on a developer's computer over plain http
	Now    func() time.Time
}

func (m *Manager) now() time.Time {
	if m.Now != nil {
		return m.Now()
	}
	return time.Now()
}

// Start creates a session for the email, with the device the request says it
// came from, and sets the cookie. It ends the session the browser had, if
// any: the new cookie takes the old one's place, so that session would never
// be used again, and would stand as a second device until it expired.
func (m *Manager) Start(ctx context.Context, w http.ResponseWriter, r *http.Request, email string) (store.Session, error) {
	member, err := m.Store.GetMember(ctx, email)
	if err != nil {
		return store.Session{}, err
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return store.Session{}, err
	}
	now := m.now()
	s := store.Session{
		ID:               base64.RawURLEncoding.EncodeToString(raw),
		Email:            member.Email,
		MemberGeneration: member.Generation,
		CreatedAt:        now,
		ExpiresAt:        now.Add(Lifetime),
		Device:           useragent.Parse(r.UserAgent()),
	}
	// The old one goes first, so a sign-in that fails part way and is tried
	// again never leaves two.
	if err := m.endHeld(ctx, r); err != nil {
		return store.Session{}, err
	}
	if err := m.Store.PutSession(ctx, s); err != nil {
		return store.Session{}, err
	}
	m.setCookie(w, s.ID, Lifetime)
	return s, nil
}

// Current returns the session behind the request's cookie, renewing it when
// it is more than a day old. It returns store.ErrNotFound for no session.
// A renewal also writes the device the request says it came from, so a
// session from before the site kept one gains it, and a browser that changed
// how it describes itself is named as it is now.
func (m *Manager) Current(ctx context.Context, w http.ResponseWriter, r *http.Request) (store.Session, error) {
	c, err := r.Cookie(CookieName)
	if err != nil || c.Value == "" {
		return store.Session{}, store.ErrNotFound
	}
	s, err := m.Store.GetSession(ctx, c.Value)
	if err != nil {
		return store.Session{}, err
	}
	now := m.now()
	if !s.ExpiresAt.After(now) {
		return store.Session{}, store.ErrNotFound
	}
	if s.ExpiresAt.Sub(now) < Lifetime-renewAfter {
		expiresAt, device := now.Add(Lifetime), useragent.Parse(r.UserAgent())
		if err := m.Store.RenewSession(ctx, s.ID, s.ExpiresAt, expiresAt, device); err != nil {
			return store.Session{}, err
		}
		s.ExpiresAt, s.Device = expiresAt, device
		m.setCookie(w, s.ID, Lifetime)
	}
	return s, nil
}

// End deletes the session and clears the cookie.
func (m *Manager) End(ctx context.Context, w http.ResponseWriter, r *http.Request) error {
	if err := m.endHeld(ctx, r); err != nil {
		return err
	}
	m.setCookie(w, "", -time.Second)
	return nil
}

// endHeld deletes the session the request's cookie names, if it has one.
func (m *Manager) endHeld(ctx context.Context, r *http.Request) error {
	c, err := r.Cookie(CookieName)
	if err != nil || c.Value == "" || len(c.Value) > maxIDLength {
		return nil
	}
	if err := m.Store.DeleteSession(ctx, c.Value); err != nil && !errors.Is(err, store.ErrNotFound) {
		return err
	}
	return nil
}

// DeviceKey names a session on its Member's own page (ADR 0021), where its ID
// may not go: the ID is the cookie's value. The key is a one-way hash of it,
// so it can't be turned back into the ID and is worth nothing as a cookie.
func DeviceKey(id string) string {
	sum := sha256.Sum256([]byte("the-lobby device key:" + id))
	return base64.RawURLEncoding.EncodeToString(sum[:16])
}

func (m *Manager) setCookie(w http.ResponseWriter, value string, maxAge time.Duration) {
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName,
		Value:    value,
		Path:     "/",
		MaxAge:   int(maxAge.Seconds()),
		HttpOnly: true,
		Secure:   m.Secure,
		SameSite: http.SameSiteLaxMode,
	})
}
