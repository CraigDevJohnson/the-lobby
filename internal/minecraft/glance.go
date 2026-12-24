package minecraft

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"unicode/utf8"
)

// maxWorldName bounds a World's name in the line, which has a tile's width.
const maxWorldName = 32

// worldState is a World as the line reads it.
type worldState struct {
	Name  string `json:"name"`
	State string `json:"state"`
}

// Glance is the Launcher's live line on The VIP Lobby: which Worlds are
// running, the same state the Launcher's cards show, or false when it can't
// say. The site checks the grant before it asks (internal/web).
func (t *Tool) Glance(ctx context.Context) (string, bool) {
	worlds, err := t.worldStates(ctx)
	if err != nil {
		t.Log.Warn("minecraft glance", "err", err)
		return "", false
	}
	line, ok := glance(worlds)
	if !ok {
		t.Log.Warn("minecraft glance: nothing sure to say", "worlds", worlds)
	}
	return line, ok
}

// glance is the line for these Worlds: the ones that are running, or else the
// ones that are starting, or else that every World is off. Anything else, such
// as a World that is stopping or can't be confirmed while none runs, has no
// line. Nor has a World to name whose name is blank or too long for a tile:
// leaving it out would say the others are the only ones.
func glance(worlds []worldState) (string, bool) {
	for _, say := range []struct{ state, verb string }{{"ready", "running"}, {"starting", "starting"}} {
		var names []string
		for _, w := range worlds {
			if w.State != say.state {
				continue
			}
			name := strings.TrimSpace(w.Name)
			if name == "" || utf8.RuneCountInString(name) > maxWorldName {
				return "", false
			}
			names = append(names, name)
		}
		switch n := len(names); n {
		case 0:
		case 1:
			return names[0] + " is " + say.verb, true
		default:
			return strings.Join(names[:n-1], ", ") + " and " + names[n-1] + " are " + say.verb, true
		}
	}
	if len(worlds) == 0 || slices.ContainsFunc(worlds, func(w worldState) bool { return w.State != "stopped" }) {
		return "", false
	}
	return "All Worlds off", true
}

// worldStates reads GET /server by the page's own rules
// (docs/minecraft-backend.md, web/src/minecraft/logic.ts): a World without a
// usable id is left out, the first entry for an id counts, a field of the
// wrong type is no value, and with no usable World listed the top-level
// status is the one World. Nobody is asking for themselves, so it names no
// Member.
func (t *Tool) worldStates(ctx context.Context) ([]worldState, error) {
	status, answer, err := t.ask(ctx, http.MethodGet, "/server", "", nil)
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("the backend answered %d", status)
	}
	var top struct {
		worldState
		Worlds []json.RawMessage `json:"worlds"`
	}
	if err := json.Unmarshal(answer, &top); err != nil {
		return nil, errors.New("the backend's answer to GET /server could not be read")
	}
	var worlds []worldState
	seen := map[string]bool{}
	for _, raw := range top.Worlds {
		var w struct {
			ID string `json:"id"`
			worldState
		}
		_ = json.Unmarshal(raw, &w)
		if !worldID.MatchString(w.ID) || seen[w.ID] {
			continue
		}
		seen[w.ID] = true
		worlds = append(worlds, w.worldState)
	}
	if len(worlds) == 0 {
		return []worldState{top.worldState}, nil
	}
	return worlds, nil
}
