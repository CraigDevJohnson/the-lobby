package web

import (
	"bytes"
	"embed"
	"io/fs"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/CraigDevJohnson/the-lobby/internal/devices"
	"github.com/CraigDevJohnson/the-lobby/internal/soccer"
	"github.com/CraigDevJohnson/the-lobby/internal/tools"
)

// dist holds the screens built from web/ by `task ui:build` (ADR 0003). In a
// checkout where they have not been built it holds only .gitkeep, and the
// site answers with a plain notice instead of the screens.
//
//go:embed all:dist
var dist embed.FS

// UI returns the built screens.
func UI() fs.FS {
	sub, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err)
	}
	return sub
}

// The public welcome holding the notice for each sign-in outcome, rendered
// at build time, so the notice is there at first paint.
var welcomeWithNotice = map[string]string{
	signinFailed:      "welcome-failed.html",
	signinNotInvited:  "welcome-not-invited.html",
	signinUnavailable: "welcome-unavailable.html",
}

const (
	// The public welcome, rendered in full at build time.
	welcomePage = "index.html"
	// The VIP Lobby's checking state, which shows nothing private until
	// /api/me answers.
	checkingPage = "checking.html"
	// Let's Plan Soccer opening with a Member's header, served in place of
	// soccer.html while a Sign-in session cookie is present, so a Member's
	// header doesn't grow and push the page down when /api/me answers.
	soccerMemberPage = "soccer-member.html"
	// The public privacy note, the same for Visitors and Members.
	privacyPage    = "privacy.html"
	accountPage    = "account.html"
	sharedWishPage = "wish-shared.html"
	// Where sign-out lands: the public welcome saying the Member is signed
	// out, with a hidden frame that ends Cloudflare Access's sign-in too.
	// Served only just after a sign-out; see signedOutCookie.
	signedOutPage = "signed-out.html"
	// What any other address gets, with a 404.
	notFoundPage = "not-found.html"
)

// addressSlot is where the prerendered not-invited welcome leaves room for
// the address (web/src/signin.ts, ADDRESS_SLOT).
const addressSlot = "__SIGNIN_ADDRESS__"

// shownAddress is the masked address the screens show for an as= value, and
// false for any other: anyone can make a link with any as=, so only the exact
// shape maskAddress makes is ever written into the page (web/src/signin.ts
// reads the same shape).
var shownAddress = regexp.MustCompile(`^[a-z0-9]…@[a-z0-9-]+(\.[a-z0-9-]+)+$`)

const maxShownAddress = 29

// sentSession says whether the request carries a Sign-in session cookie. It
// picks which page opens, never what anyone may see: the cookie may have
// expired, and each page's own call checks it.
func sentSession(r *http.Request) bool {
	c, err := r.Cookie(sessionCookie)
	return err == nil && c.Value != ""
}

const (
	landingPath = "/lobby"
	vipPath     = "/vip"
)

func frontPath(r *http.Request) string {
	if sentSession(r) {
		return vipPath
	}
	return landingPath
}

// All three addresses use the same destination, so a browser sending the
// same cookie follows at most one redirect.
func (h *Handler) front(w http.ResponseWriter, r *http.Request) {
	switch own := frontPath(r); {
	case r.URL.Path != own:
		redirectToPage(w, r, own, http.StatusSeeOther)
	case own == vipPath:
		h.page(w, checkingPage)
	default:
		h.landing(w, r)
	}
}

func (h *Handler) landing(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	name, ok := welcomeWithNotice[q.Get("signin")]
	if !ok {
		h.page(w, welcomePage)
		return
	}
	address := "That address"
	if as := q.Get("as"); utf8.RuneCountInString(as) <= maxShownAddress && shownAddress.MatchString(as) {
		address = as
	}
	h.send(w, name, func(page []byte) []byte {
		return bytes.ReplaceAll(page, []byte(addressSlot), []byte(address))
	})
}

// privacy never looks at the Sign-in session, so an expired or failing one
// cannot keep anyone from reading it.
func (h *Handler) privacy(w http.ResponseWriter, _ *http.Request) {
	h.page(w, privacyPage)
}

// account is the same page for everyone, as a Tool's is: the screen asks
// /api/me/devices, which answers a Visitor 401, and the page then asks them
// to sign in and comes back here. It holds nothing private.
func (h *Handler) account(w http.ResponseWriter, _ *http.Request) {
	h.page(w, accountPage)
}

func (h *Handler) sharedWish(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("X-Robots-Tag", "noindex, nofollow")
	w.Header().Set("Referrer-Policy", "no-referrer")
	h.page(w, sharedWishPage)
}

// signedOut is shown only just after a sign-out, and never to a browser that
// carries a Sign-in session, so opening it at any other time, or from another
// site, neither ends Cloudflare's sign-in nor says the browser is signed out
// when it may not be. Those go to /, which picks the Landing page or The VIP
// Lobby as usual.
func (h *Handler) signedOut(w http.ResponseWriter, r *http.Request) {
	if !justSignedOut(r) || sentSession(r) {
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	h.page(w, signedOutPage)
}

func (h *Handler) page(w http.ResponseWriter, name string) bool {
	return h.send(w, name, func(page []byte) []byte { return page })
}

// pagePaths are the pages a person reaches by typing or following an address
// that autocorrect, a chat app or a keyboard has changed: they get the page's
// own address back. Two pages are left out on purpose: /wish/shared, which
// opens only from a share link's exact address, and /signed-out, which works
// only just after a sign-out.
var pagePaths = func() map[string]bool {
	paths := map[string]bool{"/": true, landingPath: true, vipPath: true, "/privacy": true, AccountPath: true, devices.PagePath: true}
	for _, tool := range tools.All {
		paths[tool.Path] = true
	}
	return paths
}()

// answeredPlain are the addresses whose callers are programs, not people: the
// API, the built files and calendar apps' links. They keep chi's plain 404.
var answeredPlain = []string{"/api/", "/assets/", soccer.LinkPrefix}

// notFound answers a GET or HEAD for an address no route matches. It sends a
// known page's address with a slash on the end or the wrong case there, and
// shows anything else the not-found page. Anything it does not answer with a
// page keeps the plain 404.
//
// The redirect is permanent (308) because the variants never mean anything
// else.
func (h *Handler) notFound(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.NotFound(w, r)
		return
	}
	for _, prefix := range answeredPlain {
		if strings.HasPrefix(r.URL.Path, prefix) {
			http.NotFound(w, r)
			return
		}
	}
	path := strings.ToLower(strings.TrimRight(r.URL.Path, "/"))
	if path == "" {
		path = "/"
	}
	if pagePaths[path] {
		redirectToPage(w, r, path, http.StatusPermanentRedirect)
		return
	}
	page, err := fs.ReadFile(h.UI, notFoundPage)
	if err != nil {
		h.Log.Error("screens are not built", "page", notFoundPage, "err", err)
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNotFound)
	_, _ = w.Write(page)
}

func redirectToPage(w http.ResponseWriter, r *http.Request, path string, status int) {
	if r.URL.RawQuery != "" {
		path += "?" + r.URL.RawQuery
	}
	w.Header().Set("Cache-Control", "no-store")
	http.Redirect(w, r, path, status)
}

// send answers with a prerendered page after fill has completed it. It reports
// whether there was a page to send.
func (h *Handler) send(w http.ResponseWriter, name string, fill func([]byte) []byte) bool {
	page, err := fs.ReadFile(h.UI, name)
	if err != nil {
		h.Log.Error("screens are not built", "page", name, "err", err)
		http.Error(w, "The Lobby's screens have not been built (task ui:build).", http.StatusServiceUnavailable)
		return false
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(fill(page))
	return true
}

// assets serves the built files. Names under assets/ carry a content hash,
// so they can be cached for good; anything else is revalidated.
func (h *Handler) assets(w http.ResponseWriter, r *http.Request) {
	// A missing file is answered uncached, so a cache never keeps a 404 for a
	// hashed name that a later or rolled-back build serves again.
	if _, err := fs.Stat(h.UI, strings.TrimPrefix(r.URL.Path, "/")); err != nil {
		w.Header().Set("Cache-Control", "no-store")
		http.NotFound(w, r)
		return
	}
	if r.URL.Path == "/manifest.webmanifest" {
		w.Header().Set("Content-Type", "application/manifest+json")
	}
	if strings.HasPrefix(r.URL.Path, "/assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "public, max-age=3600")
	}
	http.FileServerFS(h.UI).ServeHTTP(w, r)
}
