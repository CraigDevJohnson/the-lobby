// Package linkimage finds the picture a product page names for itself, so
// a Wish with a Product link can show a picture nobody uploaded.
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
	"sync/atomic"
	"time"
)

// The only reasons a lookup answers no image. Each is a fixed value. Callers
// log them, so none carries the link, a host, an address or anything a page
// sent.
var (
	// ErrNotPublic: the link, or somewhere it redirected, is not an
	// address on the public web.
	ErrNotPublic = errors.New("linkimage: not a public web address")
	// ErrUnreachable: the connection failed, or the answer did not come
	// within the bounds of time, redirects and bytes.
	ErrUnreachable = errors.New("linkimage: no answer within the bounds")
	// ErrRefused: the answer was not a page, by its status or its type.
	ErrRefused = errors.New("linkimage: the answer was not a web page")
	// ErrNoImage: the page was read, and no picture it names passes the
	// rules for one.
	ErrNoImage = errors.New("linkimage: the page names no usable picture")
)

// A page longer than maxPage is judged by its first maxPage bytes, counted
// after decompression. maxWire is the most bytes read from one connection.
// It holds a page of maxPage, its headers and the TLS around them with room
// to spare, so it stops only an answer that spends more bytes on the wire
// than it unpacks to.
const (
	patience     = 3 * time.Second
	maxRedirects = 3
	maxPage      = 512 << 10
	maxHeaders   = 64 << 10
	maxWire      = 1 << 20
)

const anonymousUserAgent = "Mozilla/5.0 (compatible; LinkPreview/1.0)"

// Finder looks pictures up. One Finder serves any number of lookups at once.
type Finder struct {
	dial     dialer
	roots    *x509.CertPool
	patience time.Duration
}

// New makes the Finder the site uses. It reaches the public internet and
// nothing else.
func New() *Finder { return newFinder(dialPublic, nil) }

type dialer func(ctx context.Context, network, addr string) (net.Conn, error)

func newFinder(dial dialer, roots *x509.CertPool) *Finder {
	return &Finder{dial: dial, roots: roots, patience: patience}
}

// web is the transport of one lookup. net/http dials under a context of its
// own, which the end of a lookup does not cancel. It sets no limit on a TLS
// handshake, and crypto/tls gives a connection it closes five more seconds
// to say so. So each dial runs under the lookup's context, and each
// connection is closed when the lookup ends, which stops whatever still
// waits on it.
//
// addr is the host as net/http dials it, after it has folded characters
// outside ASCII into ones inside it. A name that reads as a number is
// refused here for that reason.
func (f *Finder) web(lookup context.Context) *http.Transport {
	return &http.Transport{
		DialContext: func(_ context.Context, network, addr string) (net.Conn, error) {
			if host, _, err := net.SplitHostPort(addr); err != nil || disguised(host) {
				return nil, ErrNotPublic
			}
			conn, err := f.dial(lookup, network, addr)
			if err != nil {
				return nil, err
			}
			context.AfterFunc(lookup, func() { conn.Close() })
			m := &metered{Conn: conn}
			m.left.Store(maxWire)
			return m, nil
		},
		TLSClientConfig:        &tls.Config{RootCAs: f.roots},
		DisableKeepAlives:      true,
		MaxResponseHeaderBytes: maxHeaders,
	}
}

type metered struct {
	net.Conn
	left atomic.Int64
}

func (m *metered) Read(p []byte) (int, error) {
	left := m.left.Load()
	if left <= 0 {
		return 0, ErrUnreachable
	}
	if int64(len(p)) > left {
		p = p[:left]
	}
	n, err := m.Conn.Read(p)
	m.left.Add(-int64(n))
	return n, err
}

// Find answers the https address of the picture the page at link names for
// itself, or "" and one of the four errors.
func (f *Finder) Find(ctx context.Context, link string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, f.patience)
	defer cancel()
	web := f.web(ctx)

	page, err := url.Parse(link)
	if err != nil {
		return "", ErrNotPublic
	}
	for redirects := 0; ; redirects++ {
		picture, moved, err := visit(ctx, web, page)
		if err != nil || moved == nil {
			return picture, err
		}
		if redirects == maxRedirects {
			return "", ErrUnreachable
		}
		page = moved
	}
}

func visit(ctx context.Context, web *http.Transport, page *url.URL) (picture string, moved *url.URL, err error) {
	if !webAddress(page) {
		return "", nil, ErrNotPublic
	}
	asked := *page
	asked.RawQuery = browserQuery(page.RawQuery)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, asked.String(), nil)
	if err != nil {
		return "", nil, ErrNotPublic
	}
	req.Header.Set("User-Agent", anonymousUserAgent)
	req.Header.Set("Accept", "text/html, application/xhtml+xml")
	resp, err := web.RoundTrip(req)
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

func webAddress(u *url.URL) bool {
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

func mediaType(s string) string {
	kind, _, _ := strings.Cut(s, ";")
	return lower(strings.TrimSpace(kind))
}

// lower puts the ASCII capitals of s in lower case and leaves the rest
// alone. strings.ToLower also turns a few characters outside ASCII into
// letters inside it, and those would then pass for the letters.
func lower(s string) string {
	return strings.Map(func(r rune) rune {
		if 'A' <= r && r <= 'Z' {
			return r + 'a' - 'A'
		}
		return r
	}, s)
}

func reason(err error) error {
	for _, fixed := range []error{ErrNotPublic, ErrNoImage} {
		if errors.Is(err, fixed) {
			return fixed
		}
	}
	return ErrUnreachable
}
