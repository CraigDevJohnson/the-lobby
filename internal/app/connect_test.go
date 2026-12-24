package app

import (
	"context"
	"io"
	"log/slog"
	"net"
	"net/http"
	"testing"
	"testing/synctest"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/minecraft"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// A Minecraft backend that takes the connection and never finishes its
// handshake holds the site's start up for one second, not for the seven its
// client allows a request.
func TestConnectWaitsOneSecondForABackendThatNeverFinishesItsHandshake(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ours, theirs := net.Pipe()
		defer theirs.Close()
		go func() { _, _ = io.Copy(io.Discard, theirs) }()
		launcher := &minecraft.Tool{
			Backend: "https://launcher.example.test",
			Client: &http.Client{Timeout: 7 * time.Second, Transport: &http.Transport{
				DialContext: func(context.Context, string, string) (net.Conn, error) { return ours, nil },
			}},
		}
		start := time.Now()
		connect(store.NewMemory(), launcher, slog.New(slog.DiscardHandler))(t.Context())
		if took := time.Since(start); took != time.Second {
			t.Errorf("start-up waited %v, want 1s", took)
		}
	})
}
