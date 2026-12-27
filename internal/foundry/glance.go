package foundry

import (
	"context"
	"errors"
	"net/http"
)

// glances are the lines for Foundry's tile on The VIP Lobby, by state. A
// state that says nothing sure, unresponsive or unknown, has none: the site
// never guesses a status.
var glances = map[string]string{
	"ready":    "Up",
	"stopped":  "Off",
	"starting": "Starting",
	"stopping": "Stopping",
}

// Glance is Foundry's live line on The VIP Lobby, or false when its state
// can't be confirmed. The site checks the grant before it asks
// (internal/web).
func (t *Tool) Glance(ctx context.Context) (string, bool) {
	line, err := t.glanceLine(ctx)
	if err != nil {
		t.Log.Warn("foundry glance", "err", err)
		return "", false
	}
	return line, true
}

// glanceLine reads the server's status from GET /server. Nobody is asking for
// themselves, so it names no Member.
func (t *Tool) glanceLine(ctx context.Context) (string, error) {
	if t.Backend == "" {
		return "", errNotConnected
	}
	res, err := t.do(ctx, http.MethodGet, "/server", "", nil)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return "", errors.New("the backend answered " + res.Status)
	}
	answer, err := read(res)
	if err != nil {
		return "", err
	}
	state, _, ok := readStatus(answer)
	if !ok {
		return "", errors.New("the backend answered " + res.Status + " without a status")
	}
	if state == "ready" && string(field(answer, "checks", "no_world")) == "true" {
		return "No game open", nil
	}
	line, ok := glances[state]
	if !ok {
		return "", errors.New("the state can't be confirmed: " + state)
	}
	return line, nil
}
