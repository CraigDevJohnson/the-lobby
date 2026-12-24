package backend

import (
	"context"
	"crypto/tls"
	"errors"
	"net/http"
	"net/http/httptrace"
)

// errConnected is why Connect gives up its own request.
var errConnected = errors.New("the connection is ready")

// errNotHTTPS is why Connect does nothing with an address: without a TLS
// handshake it can't open a connection and send no request.
var errNotHTTPS = errors.New("not an https address")

// Connect opens a connection to a Tool backend's https address and leaves it
// for client's next request. Connect gives its own request up when the TLS
// handshake ends, and net/http keeps the connection. So the backend is sent no
// request, as long as client has no connection to it already: that one needs
// no handshake, and the request would go. It is not signed, so AWS would refuse
// it (ADR 0006).
func Connect(ctx context.Context, client *http.Client, url string) error {
	ctx, giveUp := context.WithCancelCause(ctx)
	defer giveUp(nil)
	ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{
		TLSHandshakeDone: func(_ tls.ConnectionState, err error) {
			if err == nil {
				giveUp(errConnected)
			}
		},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, url, nil)
	if err != nil {
		return err
	}
	if req.URL.Scheme != "https" {
		return errNotHTTPS
	}
	res, err := client.Do(req)
	if err == nil {
		res.Body.Close()
	}
	if context.Cause(ctx) == errConnected {
		return nil
	}
	return err
}
