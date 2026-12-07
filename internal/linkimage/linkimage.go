// Package linkimage finds the picture a product page names for itself, so
// a Wish with a Product link can show a thumbnail nobody uploaded.
//
// The link is whatever a Member typed and the page is whatever the internet
// answers, so both are treated as hostile. A Finder connects only to public
// addresses, sends nothing that identifies a Member, and gives up within
// fixed bounds of time, redirects and bytes.
package linkimage

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// The only reasons a lookup answers no image. Each is a fixed value. Callers
// log them, so none carries the link, a host, an address or anything a page
// sent.
var (
	// ErrNotPublic: the link, or somewhere it redirected, is not an
	// address on the public web.
	ErrNotPublic = errors.New("linkimage: not a public web address")
	// ErrUnreachable: no answer came within the bounds.
	ErrUnreachable = errors.New("linkimage: no answer within the bounds")
	// ErrRefused: the answer was not a web page.
	ErrRefused = errors.New("linkimage: the answer was not a web page")
	// ErrNoImage: the page names no picture that may be shown.
	ErrNoImage = errors.New("linkimage: the page names no usable picture")
)

// The bounds on one lookup. A page longer than maxPage is judged by its
// first maxPage bytes, counted after decompression.
const (
	patience     = 3 * time.Second
	maxRedirects = 3
	maxPage      = 512 << 10
	maxHeaders   = 64 << 10
)

const userAgent = "Mozilla/5.0 (compatible; TheLobby-LinkPreview/1.0)"

// Finder looks pictures up. One Finder serves any number of lookups at once.
type Finder struct {
	// transport is used bare, with no http.Client over it. It follows no
	// redirect and keeps no cookie, so visit decides every hop.
	transport *http.Transport
	patience  time.Duration
}

// New makes the Finder the site uses. It reaches the public internet and
// nothing else.
func New() *Finder { return newFinder(dialPublic, nil) }

// newFinder makes a Finder that connects through dial and trusts roots, or
// the system's certificate authorities when roots is nil. Only New and this
// package's tests call it. The tests pass a dial that stands invented names
// at loopback listeners.
func newFinder(dial func(ctx context.Context, network, addr string) (net.Conn, error), roots *x509.CertPool) *Finder {
	return &Finder{
		patience: patience,
		// Proxy stays unset, so no proxy from the environment is used.
		transport: &http.Transport{
			DialContext:            dial,
			TLSClientConfig:        &tls.Config{RootCAs: roots},
			DisableKeepAlives:      true,
			MaxResponseHeaderBytes: maxHeaders,
		},
	}
}

// Find answers the https address of the picture the page at link names for
// itself, or "" and one of the four errors.
func (f *Finder) Find(ctx context.Context, link string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, f.patience)
	defer cancel()

	page, err := url.Parse(link)
	if err != nil {
		return "", ErrNotPublic
	}
	for redirects := 0; ; redirects++ {
		picture, moved, err := f.visit(ctx, page)
		if err != nil || moved == nil {
			return picture, err
		}
		if redirects == maxRedirects {
			return "", ErrUnreachable
		}
		page = moved
	}
}

// visit asks for one page. It answers the picture the page names, or the
// address the page has moved to, or the reason there is neither. Every hop
// of a lookup goes through here, so every hop is held to the same rules and
// starts from a request that carries nothing from the hop before.
func (f *Finder) visit(ctx context.Context, page *url.URL) (picture string, moved *url.URL, err error) {
	if !followable(page) {
		return "", nil, ErrNotPublic
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, page.String(), nil)
	if err != nil {
		return "", nil, ErrNotPublic
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "text/html, application/xhtml+xml")
	resp, err := f.transport.RoundTrip(req)
	if err != nil {
		return "", nil, reason(err)
	}
	defer resp.Body.Close()

	if to := resp.Header.Get("Location"); to != "" && redirect(resp.StatusCode) {
		next, err := page.Parse(to)
		if err != nil {
			return "", nil, ErrNotPublic
		}
		return "", next, nil
	}
	if kind := mediaType(resp.Header.Get("Content-Type")); resp.StatusCode != http.StatusOK ||
		(kind != "text/html" && kind != "application/xhtml+xml") {
		return "", nil, ErrRefused
	}
	picture, err = pictureIn(io.LimitReader(resp.Body, maxPage), page)
	if err != nil {
		return "", nil, reason(err)
	}
	return picture, nil, nil
}

// followable reports whether a lookup may ask for u: an http or https
// address with a host, no user info, and the scheme's own port.
func followable(u *url.URL) bool {
	port, web := map[string]string{"http": "80", "https": "443"}[u.Scheme]
	return web && u.Hostname() != "" && u.User == nil && (u.Port() == "" || u.Port() == port)
}

func redirect(status int) bool {
	switch status {
	case http.StatusMovedPermanently, http.StatusFound, http.StatusSeeOther,
		http.StatusTemporaryRedirect, http.StatusPermanentRedirect:
		return true
	}
	return false
}

// mediaType is a Content-Type or a script's type without its parameters, in
// lower case.
func mediaType(s string) string {
	kind, _, _ := strings.Cut(s, ";")
	return strings.ToLower(strings.TrimSpace(kind))
}

// reason reduces a failure to one of the fixed errors, so that nothing the
// link or the far side said travels on to a log.
func reason(err error) error {
	for _, fixed := range []error{ErrNotPublic, ErrNoImage} {
		if errors.Is(err, fixed) {
			return fixed
		}
	}
	return ErrUnreachable
}
