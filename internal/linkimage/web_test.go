package linkimage

import (
	"context"
	"crypto/x509"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
)

// web is the pretend internet a test stands up: invented names, each
// answered by a listener on loopback. Its Finder reaches those names and,
// for every other address, is held to dialPublic as the site's is.
type web struct {
	t      *testing.T
	stands map[string]string
	roots  *x509.CertPool
}

func newWeb(t *testing.T) *web {
	return &web{t: t, stands: map[string]string{}, roots: x509.NewCertPool()}
}

func (w *web) finder() *Finder { return newFinder(w.dial, w.roots) }

func (w *web) dial(ctx context.Context, network, addr string) (net.Conn, error) {
	if listener, ok := w.stands[addr]; ok {
		return new(net.Dialer).DialContext(ctx, network, listener)
	}
	return dialPublic(ctx, network, addr)
}

// serve answers origin, such as "https://shop.example.com", with h, and
// returns what was asked of it. An https origin needs example.com or a name
// under it, which is what httptest's certificate covers.
func (w *web) serve(origin string, h http.Handler) *asked {
	w.t.Helper()
	seen := &asked{}
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		seen.add(r)
		h.ServeHTTP(rw, r)
	}))
	if strings.HasPrefix(origin, "https:") {
		srv.StartTLS()
		w.roots.AddCert(srv.Certificate())
	} else {
		srv.Start()
	}
	w.t.Cleanup(srv.Close)
	w.stand(origin, srv.Listener.Addr().String())
	return seen
}

// stand makes origin lead to the listener at addr.
func (w *web) stand(origin, addr string) {
	w.t.Helper()
	w.stands[hostPort(w.t, origin)] = addr
}

func hostPort(t *testing.T, origin string) string {
	t.Helper()
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" {
		t.Fatalf("origin %q: not an address with a host", origin)
	}
	port := u.Port()
	if port == "" {
		port = map[string]string{"http": "80", "https": "443"}[u.Scheme]
	}
	return net.JoinHostPort(u.Hostname(), port)
}

// asked is the requests one origin received.
type asked struct {
	mu       sync.Mutex
	requests []*http.Request
}

func (a *asked) add(r *http.Request) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.requests = append(a.requests, r.Clone(context.Background()))
}

func (a *asked) all() []*http.Request {
	a.mu.Lock()
	defer a.mu.Unlock()
	return append([]*http.Request(nil), a.requests...)
}

// bystander is a loopback listener that no lookup may reach. It tells each
// connection how many came before it.
type bystander struct {
	addr string
	port string
	asks atomic.Uint32
}

func newBystander(t *testing.T, network, on string) *bystander {
	t.Helper()
	ln, err := net.Listen(network, on)
	if err != nil {
		t.Skipf("no listener on %s: %v", on, err)
	}
	t.Cleanup(func() { ln.Close() })
	go count(ln)
	_, port, _ := net.SplitHostPort(ln.Addr().String())
	return &bystander{addr: ln.Addr().String(), port: port}
}

func count(ln net.Listener) {
	for earlier := uint32(0); ; earlier++ {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		binary.Write(c, binary.BigEndian, earlier)
		c.Close()
	}
}

// untouched reports whether nothing but untouched itself has connected to
// b. It connects once to ask. Connections are taken in the order they
// arrive, so one a lookup made before this is counted.
func (b *bystander) untouched(t *testing.T) bool {
	t.Helper()
	c, err := net.Dial("tcp", b.addr)
	if err != nil {
		t.Fatalf("ask the bystander: %v", err)
	}
	defer c.Close()
	var earlier uint32
	if err := binary.Read(c, binary.BigEndian, &earlier); err != nil {
		t.Fatalf("ask the bystander: %v", err)
	}
	return earlier == b.asks.Add(1)-1
}

// proxy is where the environment says requests should go, for every test.
// Nothing may connect to it.
var proxy *bystander

func TestMain(m *testing.M) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		fmt.Fprintln(os.Stderr, "no listener for the proxy:", err)
		os.Exit(1)
	}
	go count(ln)
	proxy = &bystander{addr: ln.Addr().String()}
	for _, name := range []string{"HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"} {
		os.Setenv(name, "http://"+proxy.addr)
	}
	os.Unsetenv("NO_PROXY")
	os.Unsetenv("no_proxy")
	os.Exit(m.Run())
}

// webPage is a web page with head in its head.
func webPage(head string) http.Handler {
	return document("<!doctype html><html><head><title>A chair</title>" + head + "</head><body><h1>A chair</h1></body></html>")
}

// document answers body as HTML.
func document(body string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(w, body)
	})
}

func ogImage(address string) string {
	return `<meta property="og:image" content="` + address + `">`
}

// find runs one lookup and fails the test unless it answers exactly want
// and wantErr, the fixed value itself.
func find(t *testing.T, f *Finder, link, want string, wantErr error) {
	t.Helper()
	got, err := f.Find(context.Background(), link)
	if got != want || err != wantErr {
		t.Errorf("Find(%q) = %q, %v; want %q, %v", link, got, err, want, wantErr)
	}
}
