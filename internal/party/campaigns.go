package party

import (
	"context"
	"io"
	"net/http"
)

// Options returns the display name for storedWorld (empty when unset or absent
// from Campaigns) and the name-to-world table of campaigns a save may pick.
// Names shared by two worlds that are both in Campaigns and listed by the
// backend are dropped; the group's current campaign always stays and resolves
// to storedWorld so an unchanged save works when the backend cannot be asked.
func (t *Tool) Options(ctx context.Context, storedWorld, email string) (current string, byName map[string]string) {
	if len(t.Campaigns) == 0 {
		return "", nil
	}
	if storedWorld != "" {
		current = t.Campaigns[storedWorld]
	}
	byName = map[string]string{}
	worlds, out := t.listWorlds(ctx, email)
	if out == outcomeOK {
		counts := map[string]int{}
		mapped := make([]string, 0, len(worlds))
		for _, w := range worlds {
			if name := t.Campaigns[w]; name != "" {
				counts[name]++
				mapped = append(mapped, w)
			}
		}
		for _, w := range mapped {
			name := t.Campaigns[w]
			if counts[name] == 1 {
				byName[name] = w
			}
		}
	}
	if current != "" {
		byName[current] = storedWorld
	}
	if out == outcomeOK {
		t.log().Info("party campaigns", "outcome", string(out), "count", len(byName))
	} else {
		t.log().Warn("party campaigns", "outcome", string(out), "count", len(byName))
	}
	return current, byName
}

func (t *Tool) listWorlds(ctx context.Context, email string) ([]string, outcome) {
	if t.Get == nil {
		return nil, outcomeBackendFailed
	}
	bctx, cancel := context.WithTimeout(ctx, t.backendTimeout())
	defer cancel()
	res, err := t.Get(bctx, "/parties", email)
	if err != nil {
		return nil, outcomeBackendFailed
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, outcomeBackendFailed
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, maxPartyBody+1))
	if err != nil {
		return nil, outcomeBackendFailed
	}
	if len(body) > maxPartyBody {
		return nil, outcomeMalformed
	}
	worlds, ok := parseWorlds(body)
	if !ok {
		return nil, outcomeMalformed
	}
	return worlds, outcomeOK
}
