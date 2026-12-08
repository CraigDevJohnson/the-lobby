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
	"net/netip"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

type web struct {
	t      *testing.T
	stands map[string]reach
	roots  *x509.CertPool
	timed  bool
}

type reach func(ctx context.Context, network string) (net.Conn, error)

func newWeb(t *testing.T) *web {
	return &web{t: t, stands: map[string]reach{}, roots: x509.NewCertPool()}
}

// timed runs a test of how long a lookup waits, on a clock of the test's own.
// That clock moves only when every goroutine of the test waits on another, so
// three seconds take no time, and how fast this computer runs decides
// nothing. It cannot see a wait on a socket, so w serves its pages over pipes.
func timed(t *testing.T, test func(t *testing.T, w *web)) {
	t.Helper()
	synctest.Test(t, func(t *testing.T) {
		w := newWeb(t)
		w.timed = true
		test(t, w)
	})
}

// finder is the Finder New makes, reaching w's pages in place of the public
// internet. In a timed test it waits as long as New's does.
func (w *web) finder() *Finder {
	f := New()
	f.dial, f.roots = w.dial, w.roots
	if w.timed {
		return f
	}
	return patient(f)
}

// patient gives f a minute to wait where New gives it three seconds, so that
// a slow run fails no test of a page. A test of a link that must be refused
// uses New as it is. While the rule holds, such a lookup waits on nothing but
// this computer's answer for the name localhost. Were the rule broken, each
// address that never answers would hold its test for New's three seconds.
func patient(f *Finder) *Finder {
	f.patience = time.Minute
	return f
}

func (w *web) dial(ctx context.Context, network, addr string) (net.Conn, error) {
	if stand, ok := w.stands[addr]; ok {
		return stand(ctx, network)
	}
	return dialPublic(ctx, network, addr)
}

// An https origin needs example.com or a name under it, which is what
// httptest's certificate covers.
func (w *web) serve(origin string, h http.Handler) *asked {
	w.t.Helper()
	seen := &asked{}
	page := http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		seen.add(r)
		h.ServeHTTP(rw, r)
	})
	var srv *httptest.Server
	if w.timed {
		ln := newPipeListener()
		srv = &httptest.Server{Listener: ln, Config: &http.Server{Handler: page}}
		w.stands[hostPort(w.t, origin)] = ln.dial
	} else {
		srv = httptest.NewUnstartedServer(page)
		w.stand(origin, srv.Listener.Addr().String())
	}
	if strings.HasPrefix(origin, "https:") {
		srv.StartTLS()
		w.roots.AddCert(srv.Certificate())
	} else {
		srv.Start()
	}
	w.t.Cleanup(srv.Close)
	return seen
}

func (w *web) stand(origin, addr string) {
	w.t.Helper()
	w.stands[hostPort(w.t, origin)] = func(ctx context.Context, network string) (net.Conn, error) {
		return new(net.Dialer).DialContext(ctx, network, addr)
	}
}

// pipeListener is a listener with no socket. A dial makes a pipe and gives
// the server its far end.
type pipeListener struct {
	dialled chan net.Conn
	closed  chan struct{}
	closing sync.Once
}

func newPipeListener() *pipeListener {
	return &pipeListener{dialled: make(chan net.Conn), closed: make(chan struct{})}
}

func (l *pipeListener) dial(ctx context.Context, _ string) (net.Conn, error) {
	near, far := net.Pipe()
	select {
	case l.dialled <- far:
		return near, nil
	case <-l.closed:
		return nil, net.ErrClosed
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (l *pipeListener) Accept() (net.Conn, error) {
	select {
	case conn := <-l.dialled:
		return conn, nil
	case <-l.closed:
		return nil, net.ErrClosed
	}
}

func (l *pipeListener) Close() error {
	l.closing.Do(func() { close(l.closed) })
	return nil
}

func (l *pipeListener) Addr() net.Addr { return pipeAddr{} }

type pipeAddr struct{}

func (pipeAddr) Network() string { return "pipe" }
func (pipeAddr) String() string  { return "pipe" }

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

type bystander struct {
	addr     string
	port     string
	ownCalls atomic.Uint32
}

func newBystander(t *testing.T, network, on string) *bystander {
	t.Helper()
	ln, err := net.Listen(network, on)
	if err != nil {
		t.Skipf("no listener on %s: %v", on, err)
	}
	t.Cleanup(func() { ln.Close() })
	go tellEachCallerHowManyCameBefore(ln)
	_, port, _ := net.SplitHostPort(ln.Addr().String())
	return &bystander{addr: ln.Addr().String(), port: port}
}

func tellEachCallerHowManyCameBefore(ln net.Listener) {
	for earlier := uint32(0); ; earlier++ {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		binary.Write(c, binary.BigEndian, earlier)
		c.Close()
	}
}

// A listener hands out connections in the order they arrived, so the answer
// to this call counts every connection a lookup made before it.
func (b *bystander) callersBefore(t *testing.T) uint32 {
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
	return earlier
}

func (b *bystander) untouched(t *testing.T) bool {
	t.Helper()
	ownEarlier := b.ownCalls.Add(1) - 1
	return b.callersBefore(t) == ownEarlier
}

var environmentProxy *bystander

func TestMain(m *testing.M) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		fmt.Fprintln(os.Stderr, "no listener for the proxy:", err)
		os.Exit(1)
	}
	go tellEachCallerHowManyCameBefore(ln)
	environmentProxy = &bystander{addr: ln.Addr().String()}
	for _, name := range []string{"HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"} {
		os.Setenv(name, "http://"+environmentProxy.addr)
	}
	os.Unsetenv("NO_PROXY")
	os.Unsetenv("no_proxy")
	os.Exit(m.Run())
}

func webPage(head string) http.Handler {
	return document("<!doctype html><html><head><title>A chair</title>" + head + "</head><body><h1>A chair</h1></body></html>")
}

func document(body string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(w, body)
	})
}

func ogImage(address string) string {
	return `<meta property="og:image" content="` + address + `">`
}

func find(t *testing.T, f *Finder, link, want string, wantErr error) {
	t.Helper()
	got, err := f.Find(context.Background(), link)
	if got != want || err != wantErr {
		t.Errorf("Find(%q) = %q, %v; want %q, %v", link, got, err, want, wantErr)
	}
}

// refusedAtOnce checks that the Finder New makes refuses link and waits on
// nothing to do so, on a clock of the test's own. The system cannot look a
// name up on that clock, so link is one the rules refuse before any name is
// looked up. A name that reaches a dial all the same waits there until the
// lookup ends, and an address written out goes to New's own dial.
func refusedAtOnce(t *testing.T, link string) {
	t.Helper()
	synctest.Test(t, func(t *testing.T) {
		f := New()
		own := f.dial
		f.dial = func(ctx context.Context, network, addr string) (net.Conn, error) {
			if _, err := netip.ParseAddrPort(addr); err != nil {
				<-ctx.Done()
				return nil, ctx.Err()
			}
			return own(ctx, network, addr)
		}
		start := time.Now()
		find(t, f, link, "", ErrNotPublic)
		if took := time.Since(start); took != 0 {
			t.Errorf("Find(%q) took %v to refuse, want 0s", link, took)
		}
	})
}
