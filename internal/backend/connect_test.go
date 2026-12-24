package backend

import (
	"context"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

// Connect leaves an open connection for the client's next request, and the
// backend is sent nothing until that request.
func TestConnectOpensTheNextRequestsConnection(t *testing.T) {
	var opened atomic.Value
	var requests atomic.Int32
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		_, _ = io.WriteString(w, r.RemoteAddr)
	}))
	srv.Config.ConnState = func(c net.Conn, state http.ConnState) {
		if state == http.StateNew {
			opened.CompareAndSwap(nil, c.RemoteAddr().String())
		}
	}
	srv.StartTLS()
	t.Cleanup(srv.Close)

	if err := Connect(t.Context(), srv.Client(), srv.URL); err != nil {
		t.Fatal(err)
	}
	if opened.Load() == nil || requests.Load() != 0 {
		t.Fatalf("after Connect the backend had connection %v and %d requests, want a connection and no request", opened.Load(), requests.Load())
	}

	res, err := srv.Client().Get(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	from, _ := io.ReadAll(res.Body)
	if string(from) != opened.Load() || requests.Load() != 1 {
		t.Fatalf("the next request came from %s, want the open connection %v; %d requests", from, opened.Load(), requests.Load())
	}
}

// A backend that can't be reached, or isn't who it says, is an error. One that
// never finishes the handshake is an error when the context ends.
func TestConnectReportsABackendItCannotReach(t *testing.T) {
	untrusted := httptest.NewUnstartedServer(http.NotFoundHandler())
	untrusted.Config.ErrorLog = log.New(io.Discard, "", 0)
	untrusted.StartTLS()
	t.Cleanup(untrusted.Close)
	closed := httptest.NewServer(http.NotFoundHandler())
	closed.Close()
	silent, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { silent.Close() })

	for name, address := range map[string]string{
		"untrusted": untrusted.Listener.Addr().String(),
		"closed":    closed.Listener.Addr().String(),
		"silent":    silent.Addr().String(),
	} {
		t.Run(name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), 200*time.Millisecond)
			defer cancel()
			client := &http.Client{Transport: &http.Transport{}}
			start := time.Now()
			if err := Connect(ctx, client, "https://"+address); err == nil {
				t.Error("no error")
			}
			if took := time.Since(start); took > 5*time.Second {
				t.Errorf("returned after %v, long after the context ended", took)
			}
		})
	}
}

// A backend whose address isn't https is not asked anything.
func TestConnectSendsNothingToAnAddressThatIsNotHTTPS(t *testing.T) {
	var opened atomic.Int32
	srv := httptest.NewUnstartedServer(http.NotFoundHandler())
	srv.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			opened.Add(1)
		}
	}
	srv.Start()
	t.Cleanup(srv.Close)
	if err := Connect(t.Context(), srv.Client(), srv.URL); err == nil {
		t.Error("no error")
	}
	if n := opened.Load(); n != 0 {
		t.Errorf("Connect opened %d connections, want none", n)
	}
}
