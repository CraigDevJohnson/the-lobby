// Package party serves a Foundry group's exported party and portraits from
// the Foundry backend through a signed GET-only client (ADR 0026).
//
// Routes, for a Member with the foundry grant:
//
//	GET /api/foundry/party
//	GET /api/foundry/party/portraits/{export}/{id}
//
// Who may read the party comes from store.FoundryRecap.MayRead, checked before
// reading and again after the backend answers. A world ID never reaches a
// browser or a log.
package party

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"slices"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const (
	Path           = "/api/foundry/party"
	PortraitPrefix = "/api/foundry/party/portraits/"
	PortraitPath   = "/api/foundry/party/portraits/{export}/{id}"

	defaultTimeout = 5 * time.Second
)

var nullParty = []byte("{\"party\":null}\n")

type outcome string

const (
	outcomeNotReader     outcome = "not_reader"
	outcomeNoWorld       outcome = "no_world"
	outcomeNotInMap      outcome = "not_in_map"
	outcomeNoExport      outcome = "no_export"
	outcomeBackendFailed outcome = "backend_failed"
	outcomeMalformed     outcome = "malformed"
	outcomeEmpty         outcome = "empty"
	outcomeOK            outcome = "ok"
)

type Tool struct {
	Store     store.Store
	Current   func(w http.ResponseWriter, r *http.Request) (store.Member, bool, error)
	Campaigns map[string]string
	Get       func(ctx context.Context, path, email string) (*http.Response, error)
	Log       *slog.Logger

	timeout time.Duration
}

func (t *Tool) Routes(r chi.Router) {
	r.Get(Path, t.read)
	r.Get(PortraitPath, t.portrait)
}

func (t *Tool) backendTimeout() time.Duration {
	if t.timeout > 0 {
		return t.timeout
	}
	return defaultTimeout
}

func (t *Tool) log() *slog.Logger {
	if t.Log != nil {
		return t.Log
	}
	return slog.New(slog.DiscardHandler)
}

func (t *Tool) read(w http.ResponseWriter, r *http.Request) {
	m, ok := t.allow(w, r)
	if !ok {
		return
	}
	exp, recap, out := t.decideParty(r.Context(), m)
	if out != outcomeOK {
		t.log().Info("party", "outcome", string(out), "members", 0, "companions", 0)
		writeNullParty(w)
		return
	}
	if out, ok := t.still(w, r, recap); out != outcomeOK {
		t.log().Info("party", "outcome", string(out), "members", 0, "companions", 0)
		if ok {
			writeNullParty(w)
		}
		return
	}
	t.log().Info("party", "outcome", string(outcomeOK), "members", len(exp.members), "companions", exp.companionCount())
	writeJSON(w, http.StatusOK, exp.answer())
}

// world is the group's record and its world for m, or the outcome that says
// why the backend is not asked: only a Member who may read, for a world in
// the map, gets a request sent.
func (t *Tool) world(ctx context.Context, m store.Member) (store.FoundryRecap, outcome) {
	recap, err := t.Store.GetFoundryRecap(ctx, store.RecapGroup)
	switch {
	case err != nil:
		return store.FoundryRecap{}, outcomeBackendFailed
	case !recap.MayRead(m):
		return recap, outcomeNotReader
	case recap.World == "":
		return recap, outcomeNoWorld
	case t.Campaigns[recap.World] == "":
		return recap, outcomeNotInMap
	case t.Get == nil:
		return recap, outcomeBackendFailed
	}
	return recap, outcomeOK
}

// fetch reads at most limit+1 bytes of the backend's answer to path.
func (t *Tool) fetch(ctx context.Context, path, email string, limit int64) ([]byte, outcome) {
	ctx, cancel := context.WithTimeout(ctx, t.backendTimeout())
	defer cancel()
	res, err := t.Get(ctx, path, email)
	if err != nil {
		return nil, outcomeBackendFailed
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case http.StatusNotFound:
		return nil, outcomeNoExport
	case http.StatusOK:
	default:
		return nil, outcomeBackendFailed
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil {
		return nil, outcomeBackendFailed
	}
	return body, outcomeOK
}

func (t *Tool) decideParty(ctx context.Context, m store.Member) (*partyExport, store.FoundryRecap, outcome) {
	recap, out := t.world(ctx, m)
	if out != outcomeOK {
		return nil, recap, out
	}
	body, out := t.fetch(ctx, "/parties/"+recap.World, m.Email, maxPartyBody)
	if out != outcomeOK {
		return nil, recap, out
	}
	if len(body) > maxPartyBody {
		return nil, recap, outcomeMalformed
	}
	exp, ok := parseExport(body)
	if !ok {
		return nil, recap, outcomeMalformed
	}
	if len(exp.members) == 0 {
		return nil, recap, outcomeEmpty
	}
	return exp, recap, outcomeOK
}

func (t *Tool) portrait(w http.ResponseWriter, r *http.Request) {
	m, ok := t.allow(w, r)
	if !ok {
		return
	}
	img, recap, out := t.decidePortrait(r.Context(), m, chi.URLParam(r, "export"), chi.URLParam(r, "id"))
	if out != outcomeOK {
		t.log().Info("party portrait", "outcome", string(out), "bytes", 0)
		noPortrait(w)
		return
	}
	if out, ok := t.still(w, r, recap); out != outcomeOK {
		t.log().Info("party portrait", "outcome", string(out), "bytes", 0)
		if ok {
			noPortrait(w)
		}
		return
	}
	t.log().Info("party portrait", "outcome", string(outcomeOK), "bytes", len(img))
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=86400, immutable")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(img)
}

func (t *Tool) decidePortrait(ctx context.Context, m store.Member, exportID, portraitID string) ([]byte, store.FoundryRecap, outcome) {
	if !exportIDPattern.MatchString(exportID) || !portraitIDPattern.MatchString(portraitID) {
		return nil, store.FoundryRecap{}, outcomeMalformed
	}
	recap, out := t.world(ctx, m)
	if out != outcomeOK {
		return nil, recap, out
	}
	img, out := t.fetch(ctx, "/parties/"+recap.World+"/"+exportID+"/portraits/"+portraitID, m.Email, maxPortraitBytes)
	if out != outcomeOK {
		return nil, recap, out
	}
	if !validJPEG(img) {
		return nil, recap, outcomeMalformed
	}
	return img, recap, outcomeOK
}

func (t *Tool) allow(w http.ResponseWriter, r *http.Request) (store.Member, bool) {
	if t.Current == nil {
		t.log().Error("party: no access check configured")
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
		return store.Member{}, false
	}
	m, ok, err := t.Current(w, r)
	switch {
	case err != nil:
		t.log().Error("party access check", "err", err)
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
	case !ok:
		writeError(w, http.StatusUnauthorized, "signed_out", "sign in to use Foundry")
	case !slices.Contains(m.Tools, store.FoundryGrant):
		writeError(w, http.StatusForbidden, "no_access", "you don't have access to this Cabinet")
	default:
		return m, true
	}
	return store.Member{}, false
}

// still makes the first check again once the backend has answered: who is
// asking, and whether the group's record, read anew, still lets them have the
// party of the world that was asked for. The backend can take seconds, and a
// place or a campaign taken away meanwhile counts. ok is false when the
// Member can no longer use Foundry at all, which still answers itself.
func (t *Tool) still(w http.ResponseWriter, r *http.Request, read store.FoundryRecap) (out outcome, ok bool) {
	m, ok := t.allow(w, r)
	if !ok {
		return outcomeNotReader, false
	}
	now, out := t.world(r.Context(), m)
	if out == outcomeOK && now.World != read.World {
		out = outcomeNoWorld
	}
	return out, true
}

func writeNullParty(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(nullParty)
}

func noPortrait(w http.ResponseWriter) {
	writeError(w, http.StatusNotFound, "no_portrait", "that portrait isn't available")
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{"code": code, "message": message})
}
