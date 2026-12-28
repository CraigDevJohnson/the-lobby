// Package web is the site's HTTP surface: the screens built from web/ (the
// public welcome, The VIP Lobby, Privacy, Let's Plan Soccer, the Minecraft
// Launcher, Minecraft Admin, Foundry, Lobby Admin and Wish Lists, ADR 0003),
// who-am-I, sign-in through Cloudflare Access, and sign-out.
package web

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/access"
	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/soccer"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/tools"
)

type Handler struct {
	Env      string
	Store    store.Store
	Sessions *session.Manager
	Access   access.Verifier // nil when Access is not configured
	UI       fs.FS           // the built screens; see UI()
	Log      *slog.Logger
	// Glances are the Tools' live lines for The VIP Lobby's tiles, in its
	// order. A Tool without an entry has none.
	Glances []Glance
}

const sessionCookie = session.CookieName

// A successful sign-out marks the browser for a minute with signedOutCookie.
// Cloudflare documents that Access may still accept a sign-in for 20 to 30
// seconds after its logout, and in that time /signin could start a new Sign-in
// session without a new code. While the mark lasts, /signed-out shows and
// ends Access's sign-in, and /signin goes back there instead of signing in.
// Without the mark, /signed-out has nothing to finish.
//
// The mark is HttpOnly, so the signed-out page gets signedOutHoldCookie, a
// copy it can read, and holds Sign in while the browser keeps it
// (web/src/SignedOut.tsx). The site never reads the copy: the mark is the hold.
const (
	signedOutCookie     = "site_signed_out"
	signedOutHoldCookie = "site_signed_out_hold"
	signedOutFor        = time.Minute
)

// AccountPath is a Member's page about their own devices (internal/account).
// It is a page, not a Tool: it has no grant, and The VIP Lobby doesn't list it.
const AccountPath = "/account"

func justSignedOut(r *http.Request) bool {
	c, err := r.Cookie(signedOutCookie)
	return err == nil && c.Value != ""
}

func (h *Handler) Routes(r chi.Router) {
	r.Get("/healthz", h.healthz)
	for _, path := range []string{"/", landingPath, vipPath} {
		r.Get(path, h.front)
	}
	r.Get("/privacy", h.privacy)
	r.Get(AccountPath, h.account)
	for _, tool := range tools.All {
		r.Get(tool.Path, func(w http.ResponseWriter, r *http.Request) {
			if tool.Redirect != "" {
				w.Header().Set("Cache-Control", "no-store")
				http.Redirect(w, r, tool.Redirect, http.StatusSeeOther)
				return
			}
			file := tool.File
			if tool.ID == "soccer" && sentSession(r) {
				file = soccerMemberPage
			}
			if h.page(w, file) && tool.ID == "soccer" {
				soccer.CountVisit(h.Log, r.URL.Query())
			}
		})
	}
	r.Get("/wish/shared", h.sharedWish)
	r.Get("/assets/*", h.assets)
	r.Get("/favicon.svg", h.assets)
	r.Get("/manifest.webmanifest", h.assets)
	r.Get("/apple-touch-icon.png", h.assets)
	r.Get("/icon-192.png", h.assets)
	r.Get("/icon-512.png", h.assets)
	r.Get("/icon-maskable-512.png", h.assets)
	r.Get("/api/me", h.me)
	r.Get(GlancePath, h.glance)
	r.Get("/signin", h.signin)
	r.Post("/signout", h.signout)
	r.Get("/signed-out", h.signedOut)
	r.NotFound(h.notFound)
}

func (h *Handler) healthz(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write([]byte("ok\n"))
}

type whoami struct {
	Role  string   `json:"role"`
	Email string   `json:"email,omitempty"`
	Tools []string `json:"tools,omitempty"`
}

// identify answers "who is this" from the Sign-in session and the Member
// record, which is re-read every time so removal takes effect at once. A
// store failure is an error, not a Visitor: The VIP Lobby must not mistake
// "could not check" for "signed out" or "no Tools".
func (h *Handler) identify(ctx context.Context, w http.ResponseWriter, r *http.Request) (whoami, error) {
	m, ok, err := h.current(ctx, w, r)
	switch {
	case err != nil:
		return whoami{}, err
	case !ok:
		return whoami{Role: "visitor"}, nil
	}
	tools := m.Tools
	if tools == nil {
		tools = []string{}
	}
	return whoami{Role: "member", Email: m.Email, Tools: tools}, nil
}

// current is the Member record behind the request's Sign-in session, when
// the session is live and began under that record's generation, so a
// session from before the address was removed and invited again counts for
// nothing. ok is false for a Visitor.
func (h *Handler) current(ctx context.Context, w http.ResponseWriter, r *http.Request) (store.Member, bool, error) {
	s, err := h.Sessions.Current(ctx, w, r)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			h.visitor(ctx, w, r)
			return store.Member{}, false, nil
		}
		return store.Member{}, false, fmt.Errorf("session lookup: %w", err)
	}
	m, err := h.Store.GetMember(ctx, s.Email)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			h.visitor(ctx, w, r)
			return store.Member{}, false, nil
		}
		return store.Member{}, false, fmt.Errorf("member lookup: %w", err)
	}
	if s.MemberGeneration != m.Generation {
		h.visitor(ctx, w, r)
		return store.Member{}, false, nil
	}
	return m, true, nil
}

// visitor ends a Sign-in session that no longer counts (expired, deleted, or
// its Member removed), so the cookie stops sending later visits to The VIP
// Lobby's checking state.
func (h *Handler) visitor(ctx context.Context, w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookie); err == nil && c.Value != "" {
		if err := h.Sessions.End(ctx, w, r); err != nil {
			h.Log.Error("end stale session", "err", err)
		}
	}
}

// Member says who is asking, for a Tool's own access check: the Member's
// email and grants, or an empty email for a Visitor. An error means access
// could not be checked.
func (h *Handler) Member(w http.ResponseWriter, r *http.Request) (email string, tools []string, err error) {
	who, err := h.identify(r.Context(), w, r)
	if err != nil {
		return "", nil, err
	}
	return who.Email, who.Tools, nil
}

// CurrentMember says who is asking, for a Tool whose writes must hold only
// for the membership the request checked: the Member's record as read, with
// its generation, or ok false for a Visitor. An error means access could not
// be checked. It is the same check as Member.
func (h *Handler) CurrentMember(w http.ResponseWriter, r *http.Request) (m store.Member, ok bool, err error) {
	return h.current(r.Context(), w, r)
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	who, err := h.identify(r.Context(), w, r)
	if err != nil {
		h.Log.Error("identify", "err", err)
		w.WriteHeader(http.StatusServiceUnavailable)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "access could not be checked"})
		return
	}
	_ = json.NewEncoder(w).Encode(who)
}

// Sign-in outcomes the public welcome explains (web/src/Welcome.tsx).
const (
	signinFailed      = "failed"
	signinNotInvited  = "not-invited"
	signinUnavailable = "unavailable"
)

// signinProblem sends the person back to the Landing page with a plain
// explanation instead of a bare error page.
func signinProblem(w http.ResponseWriter, r *http.Request, outcome string) {
	http.Redirect(w, r, landingPath+"?signin="+outcome, http.StatusSeeOther)
}

// maskedDomain is the domain maskAddress will show: dot-separated labels of
// ASCII letters, digits and hyphens, at most 26 characters, so a mask is at
// most 29 and the welcome's notice keeps the footer in view on a laptop
// (web/src/signin.ts reads the same shape). A longer address goes unnamed.
var maskedDomain = regexp.MustCompile(`^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$`)

const maxMaskedDomain = 26

// maskAddress is the form of an address the welcome may show: the first
// character of the local part, an ellipsis, @ and the whole domain, in lower
// case, such as j…@example.test. ok is false for an address it cannot mask
// safely: not exactly one @, a local part that does not start with an ASCII
// letter or digit, or a domain of any other characters.
func maskAddress(email string) (string, bool) {
	local, domain, found := strings.Cut(email, "@")
	if !found || local == "" || strings.Contains(domain, "@") {
		return "", false
	}
	first := local[0]
	if !('a' <= first && first <= 'z' || 'A' <= first && first <= 'Z' || '0' <= first && first <= '9') {
		return "", false
	}
	if len(domain) > maxMaskedDomain || !maskedDomain.MatchString(domain) {
		return "", false
	}
	return strings.ToLower(string(first) + "…@" + domain), true
}

// signin runs only behind Cloudflare Access. Access has already proved who
// the person is; the site checks the token, requires a Member record, then
// starts its own Sign-in session.
func (h *Handler) signin(w http.ResponseWriter, r *http.Request) {
	if justSignedOut(r) {
		// Access may have let this through on the sign-in being ended; the
		// signed-out page ends it again, and says when to try.
		h.Log.Info("sign-in just after sign-out")
		http.Redirect(w, r, "/signed-out", http.StatusSeeOther)
		return
	}
	if h.Access == nil {
		h.Log.Warn("sign-in attempted but Access is not configured")
		signinProblem(w, r, signinUnavailable)
		return
	}
	tok := access.TokenFromRequest(r)
	if tok == "" {
		h.Log.Warn("sign-in without an Access token")
		signinProblem(w, r, signinFailed)
		return
	}
	id, err := h.Access.Verify(r.Context(), tok)
	if err != nil {
		h.Log.Warn("access token rejected", "err", err)
		signinProblem(w, r, signinFailed)
		return
	}
	if _, err := h.Store.GetMember(r.Context(), id.Email); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			h.Log.Info("sign-in by non-member", "email", id.Email)
			// The welcome names the address in its masked form, so the
			// person can see which account they signed in with.
			q := url.Values{"signin": {signinNotInvited}}
			if masked, ok := maskAddress(id.Email); ok {
				q.Set("as", masked)
			}
			http.Redirect(w, r, landingPath+"?"+q.Encode(), http.StatusSeeOther)
			return
		}
		h.Log.Error("member lookup", "err", err)
		signinProblem(w, r, signinFailed)
		return
	}
	if _, err := h.Sessions.Start(r.Context(), w, r, id.Email); err != nil {
		h.Log.Error("start session", "err", err)
		signinProblem(w, r, signinFailed)
		return
	}
	http.Redirect(w, r, returnTo(r), http.StatusSeeOther)
}

// Section links and individual mod switches can survive a trip through
// sign-in. Only the fragment varies, never the catalog path or a query.
var minecraftTarget = regexp.MustCompile(`^(mods|goals|players|operators|backups|sections|add-player|retry-mods|retry-failed|mod-[a-z][a-z0-9-]{0,31}\.[a-z][a-z0-9-]{0,31})$`)

func returnTo(r *http.Request) string {
	next := r.URL.Query().Get("next")
	u, err := url.Parse(next)
	if err != nil || u.Scheme != "" || u.Host != "" {
		return vipPath
	}
	if next == AccountPath {
		return next
	}
	for _, tool := range tools.All {
		if next == tool.Path {
			if tool.Redirect != "" {
				return tool.Redirect
			}
			return next
		}
		if tool.ID == "minecraft-admin" && strings.HasPrefix(next, tool.Path+"#") && minecraftTarget.MatchString(u.Fragment) {
			return tool.Path + "#" + u.Fragment
		}
		// Let's Plan Soccer keeps its query: the ?after= from a Member link's
		// Session-over notice, a Team link's ?team=, and the ?signin= that brings
		// the chosen Teams back.
		if tool.ID == "soccer" && u.Path == tool.Path {
			if q := u.Query().Encode(); q != "" {
				return tool.Path + "?" + q
			}
			return tool.Path
		}
	}
	return vipPath
}

// signout ends the site's Sign-in session, then lands on the signed-out
// page, which ends Cloudflare Access's sign-in on this browser too, so the
// next Sign in asks for a new code. If the session could not be ended, the
// browser is still signed in, so it goes back to The VIP Lobby instead of a
// page saying otherwise.
//
// Only a signed-in browser on The Lobby's own pages signs out: another
// site's form, which the browser marks as such and which never carries the
// SameSite=Lax session cookie, goes to / with nothing changed,
// so it can neither end a Member's Access sign-in nor hold their next one.
func (h *Handler) signout(w http.ResponseWriter, r *http.Request) {
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	if c, err := r.Cookie(sessionCookie); err != nil || c.Value == "" {
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	if err := h.Sessions.End(r.Context(), w, r); err != nil {
		h.Log.Error("end session", "err", err)
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	mark := http.Cookie{
		Name:     signedOutCookie,
		Value:    "1",
		Path:     "/",
		MaxAge:   int(signedOutFor.Seconds()),
		HttpOnly: true,
		Secure:   h.Sessions.Secure,
		SameSite: http.SameSiteLaxMode,
	}
	http.SetCookie(w, &mark)
	hold := mark
	hold.Name, hold.HttpOnly = signedOutHoldCookie, false
	http.SetCookie(w, &hold)
	http.Redirect(w, r, "/signed-out", http.StatusSeeOther)
}
