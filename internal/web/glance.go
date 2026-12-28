package web

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"time"
)

// GlancePath answers GET with the live lines for the Member's tiles on The
// VIP Lobby.
const GlancePath = "/api/lobby/glance"

// glanceWithin is how long every line has. It is Lobby Admin's limit for a
// backend check, for the same reason (internal/members, pingWithin): the
// Minecraft backend's GET /server can take four seconds by itself, and six
// still leaves the answer inside the site's own 8 seconds for a request.
const glanceWithin = 6 * time.Second

// Glance is one Tool's live line for its tile on The VIP Lobby.
type Glance struct {
	Tool string // the Tool's grant, which is also its tile's id
	// Line gives the line for the Member with that email, or false when
	// there is none to show. It logs its own trouble.
	Line func(ctx context.Context, email string) (string, bool)
}

// GET /api/lobby/glance: one short line for each Tool the Member holds and
// that has one now (#280). The page asks once its tiles are on screen, and a
// Tool without a line keeps its tagline. This is the only check of the grant
// before a Tool is asked for its line.
func (h *Handler) glance(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	email, grants, err := h.Member(w, r)
	switch {
	case err != nil:
		h.Log.Error("glance access check", "err", err)
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"code": "access_unavailable", "message": "access could not be checked"})
	case email == "":
		writeJSON(w, http.StatusUnauthorized, map[string]string{"code": "signed_out", "message": "sign in to see your Cabinets"})
	default:
		writeJSON(w, http.StatusOK, map[string]map[string]string{"lines": h.lines(r.Context(), email, grants)})
	}
}

// lines asks the Tools among grants for their lines at once and gives, by
// Tool, those that came in time. It never waits for a Tool past the limit,
// even one that ignores its context.
func (h *Handler) lines(ctx context.Context, email string, grants []string) map[string]string {
	ctx, cancel := context.WithTimeout(ctx, glanceWithin)
	defer cancel()
	type answer struct {
		tool, line string
		ok         bool
	}
	// Room for every answer, so one that comes too late is dropped rather
	// than left waiting to be read.
	answers := make(chan answer, len(h.Glances))
	asked := 0
	for _, g := range h.Glances {
		if !slices.Contains(grants, g.Tool) {
			continue
		}
		asked++
		go func() {
			line, ok := g.Line(ctx, email)
			answers <- answer{g.Tool, line, ok}
		}()
	}
	lines := map[string]string{}
	for range asked {
		select {
		case a := <-answers:
			if a.ok {
				lines[a.tool] = a.line
			}
		case <-ctx.Done():
			return lines
		}
	}
	return lines
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
