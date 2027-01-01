// Package foundry is the site's side of Foundry, the Tool for Craig's
// Foundry Virtual Tabletop server (ADR 0001). It checks that the person
// holds the route's grant, then asks the Tool's backend, naming the Member in
// a header (ADR 0006). The status is the backend's; the site never reaches
// the Foundry host or AWS on a Member's behalf.
//
// The site calls these routes on the foundry repo's controller
// (docs/foundry-backend.md):
//
//	GET  /server          the status for players, without a count
//	GET  /admin/server    the status for admins, with a count when known,
//	                      the idle stop's time while nobody is connected and
//	                      the last run while the host is stopped
//	POST /server/start    start the host
//	POST /server/stop     shut Foundry down and stop the host
//	POST /server/keep-on  start the idle stop's hour again from now
//	GET  /healthz         204, for Lobby Admin's Site card (Ping)
//
// Party reads (internal/party) call the controller's read-only party routes
// through Tool.Get, which can send only a signed GET.
//
// The VIP Lobby's live line also reads GET /server, naming no Member
// (glance.go).
//
// Reading the player status needs either grant. The admin status and the
// changes (start, stop and keep-on) require foundry-admin.
package foundry

import (
	"bytes"
	"context"
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// Grant lets a Member see the status and join link at /foundry.
const Grant = store.FoundryGrant

// AdminGrant adds host details and the start, stop and keep-on controls to
// /foundry.
// It also allows joining, even on an old record without Grant.
const AdminGrant = "foundry-admin"

// MemberHeader names the Member in each request to the backend. The backend
// believes it because only the site can reach the backend (ADR 0006).
const MemberHeader = "X-Lobby-Member"

// Access is what the site knows about the person asking.
type Access int

const (
	// SignedOut: no Sign-in session, or one that no longer counts.
	SignedOut Access = iota
	// NoAccess: a Member without the grant asked for.
	NoAccess
	// Granted: a Member with the grant asked for.
	Granted
)

// Tool forwards Foundry requests to its backend.
type Tool struct {
	// Backend is the backend's address without a trailing slash. Empty
	// means no backend is configured, which the page explains as such.
	Backend string
	// Sign signs a request to the backend (ADR 0006). Nil on a developer's
	// computer, where the backend is an ordinary local server.
	Sign func(r *http.Request, body []byte) error
	// Check says whether the person asking holds any of grants, and gives
	// the Member's email when they do. An error means access could not be
	// checked, which is never treated as either answer.
	Check func(w http.ResponseWriter, r *http.Request, grants ...string) (Access, string, error)
	// JoinURL is the page players open to join, FOUNDRY_JOIN_URL: the same
	// address as the backend's own join_url. When the backend can't be
	// asked, a Member with the grant is still given it, so a failed status
	// check never keeps them from joining. Empty offers none.
	JoinURL            string
	CampaignsByWorldID map[string]string
	// Client sends requests to the backend; nil means a plain client. Its
	// redirect policy is ignored: a redirect is never followed.
	Client *http.Client
	Log    *slog.Logger
}

// ValidJoinURL says whether raw is exactly https://host[:port]/join, with no
// credentials, query or fragment: what the controller requires of its own
// join page setting.
func ValidJoinURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Path != "/join" || u.RawPath != "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.Opaque != "" {
		return false
	}
	if port := u.Port(); port != "" {
		n, err := strconv.Atoi(port)
		if err != nil || n < 1 || n > 65535 {
			return false
		}
	}
	return true
}

func (t *Tool) Routes(r chi.Router) {
	r.Get("/api/foundry/server", t.status)
	r.Get("/api/foundry/admin/server", t.adminStatus)
	r.Post("/api/foundry/server/start", t.start)
	r.Post("/api/foundry/server/stop", t.stop)
	r.Post("/api/foundry/server/keep-on", t.keepOn)
}

const (
	maxResponseBody = 64 << 10
	// maxConfirmation bounds the stop's request body.
	maxConfirmation = 1 << 10
)

// confirmation is the only body the site sends with a stop: the Member's
// word that nobody is playing, which the backend requires because it can't
// see who is.
var confirmation = []byte(`{"nobody_playing":true}`)

// GET /api/foundry/server: the status for players.
func (t *Tool) status(w http.ResponseWriter, r *http.Request) {
	email, ok := t.allow(w, r, Grant, AdminGrant)
	if !ok {
		return
	}
	t.forward(w, r, http.MethodGet, "/server", email, nil)
}

// The backend routes whose answers may carry admin-only fields.
const (
	adminStatusRoute = "/admin/server"
	keepOnRoute      = "/server/keep-on"
)

// adminOnly are the status's top-level fields that only an admin may have,
// and adminKeeps the ones each route's answer passes on. A route with no
// entry passes on neither.
var (
	adminOnly  = []string{"idle_stop_at", "last_run"}
	adminKeeps = map[string][]string{
		adminStatusRoute: adminOnly,
		keepOnRoute:      {"idle_stop_at"},
	}
)

// GET /api/foundry/admin/server: only admins can read the count, the idle
// stop's time and the last run.
func (t *Tool) adminStatus(w http.ResponseWriter, r *http.Request) {
	email, ok := t.allow(w, r, AdminGrant)
	if !ok {
		return
	}
	t.forward(w, r, http.MethodGet, adminStatusRoute, email, nil)
}

// POST /api/foundry/server/start
func (t *Tool) start(w http.ResponseWriter, r *http.Request) {
	if !sameSite(w, r, "start the server from The Lobby") {
		return
	}
	email, ok := t.allow(w, r, AdminGrant)
	if !ok {
		return
	}
	t.forward(w, r, http.MethodPost, "/server/start", email, nil)
}

// POST /api/foundry/server/stop: the page sends {"nobody_playing": true}
// once the Member confirms nobody is playing, and nothing is sent to the
// backend without it.
func (t *Tool) stop(w http.ResponseWriter, r *http.Request) {
	if !sameSite(w, r, "stop the server from The Lobby") {
		return
	}
	email, ok := t.allow(w, r, AdminGrant)
	if !ok {
		return
	}
	if !confirmed(w, r) {
		writeError(w, http.StatusBadRequest, "confirmation_required", "confirm that nobody is playing before stopping the server")
		return
	}
	t.forward(w, r, http.MethodPost, "/server/stop", email, confirmation)
}

// POST /api/foundry/server/keep-on: the idle stop's hour starts again from
// this press. It stops nothing and disconnects nobody, so there is nothing
// to confirm, and no body is passed on.
func (t *Tool) keepOn(w http.ResponseWriter, r *http.Request) {
	if !sameSite(w, r, "keep the server on from The Lobby") {
		return
	}
	email, ok := t.allow(w, r, AdminGrant)
	if !ok {
		return
	}
	t.forward(w, r, http.MethodPost, keepOnRoute, email, nil)
}

// confirmed reads the page's body: a JSON object of at most 1 KiB whose
// nobody_playing is true.
func confirmed(w http.ResponseWriter, r *http.Request) bool {
	var body struct {
		NobodyPlaying *bool `json:"nobody_playing"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxConfirmation))
	if err := decoder.Decode(&body); err != nil || body.NobodyPlaying == nil || !*body.NobodyPlaying {
		return false
	}
	_, err := decoder.Token()
	return err == io.EOF
}

// sameSite refuses a request the browser says came from another site, so no
// other site can change the server through a Member's browser, as the
// Minecraft Launcher's routes do. message says what to do instead.
func sameSite(w http.ResponseWriter, r *http.Request, message string) bool {
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
		writeError(w, http.StatusForbidden, "cross_site", message)
		return false
	}
	return true
}

// allow answers the request itself unless the person holds one of grants.
// Nothing about the server is said to anyone who doesn't.
func (t *Tool) allow(w http.ResponseWriter, r *http.Request, grants ...string) (string, bool) {
	w.Header().Set("Cache-Control", "no-store")
	if t.Check == nil {
		t.Log.Error("foundry: no access check configured")
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
		return "", false
	}
	a, email, err := t.Check(w, r, grants...)
	switch {
	case err != nil:
		t.Log.Error("foundry access check", "err", err)
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
	case a == SignedOut:
		writeError(w, http.StatusUnauthorized, "signed_out", "sign in to use Foundry")
	case a != Granted || email == "":
		writeError(w, http.StatusForbidden, "no_access", "you don't have access to this Cabinet")
	default:
		return email, true
	}
	return "", false
}

// refusals are the reasons the backend gives for refusing a change, by route:
// a start while the host is stopping, a stop while it is starting or its
// agent is offline, and a keep-on when there is no idle stop to put off.
var refusals = map[string][]string{
	"/server/start": {"stopping"},
	"/server/stop":  {"starting", "agent_offline"},
	keepOnRoute:     {"not_idle"},
}

// answered are the states a change answers in, by route and by status: 202
// when it began the change, 200 when there was nothing to change or, for a
// keep-on, when the hour started again. A start begins in starting and has
// nothing to do once the host is starting or running, a stop begins in
// stopping and has nothing to do once the host is stopped or stopping, and a
// keep-on answers 200 only for a running host with no stop under way
// (docs/foundry-backend.md).
var answered = map[string]map[int][]string{
	"/server/start": {
		http.StatusAccepted: {"starting"},
		http.StatusOK:       {"starting", "ready", "unresponsive"},
	},
	"/server/stop": {
		http.StatusAccepted: {"stopping"},
		http.StatusOK:       {"stopped", "stopping"},
	},
	keepOnRoute: {
		http.StatusOK: {"starting", "ready", "unresponsive"},
	},
}

// forward passes the backend's answer on. Only the answers the page knows
// how to read come through: the status, no server, and for a change, the
// status once it was made and the reason it was refused. Anything else,
// including a 404 that isn't the backend saying it has no server and a
// refusal for a reason the route doesn't give, is the backend not answering.
func (t *Tool) forward(w http.ResponseWriter, r *http.Request, method, path, email string, body []byte) {
	trouble := t.unavailable
	if method != http.MethodGet {
		trouble = t.changeUnavailable
	}
	if t.Backend == "" {
		writeError(w, http.StatusServiceUnavailable, "not_configured", "Foundry has no server configured")
		return
	}
	res, err := t.do(r.Context(), method, path, email, body)
	if err != nil {
		trouble(w, err)
		return
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode == http.StatusOK, res.StatusCode == http.StatusNotFound:
	case method != http.MethodGet && (res.StatusCode == http.StatusAccepted || res.StatusCode == http.StatusConflict):
	default:
		trouble(w, errors.New("the backend answered "+res.Status))
		return
	}
	answer, err := read(res)
	if err != nil {
		trouble(w, err)
		return
	}
	switch res.StatusCode {
	case http.StatusNotFound:
		// Only the backend saying it has no server; a 404 for a route it
		// doesn't know must not tell the page there is no server.
		if reason(answer) != "no_server" {
			trouble(w, errors.New("the backend answered "+res.Status+" without no_server"))
			return
		}
		writeJSON(w, http.StatusNotFound, map[string]string{"code": "no_server"})
	case http.StatusConflict:
		// Only the refusal's reason, and only one this route gives.
		code := reason(answer)
		if !slices.Contains(refusals[path], code) {
			trouble(w, errors.New("the backend refused without a reason this route gives"))
			return
		}
		writeJSON(w, http.StatusConflict, map[string]string{"code": code})
	default:
		state, joinURL, ok := readStatus(answer)
		if !ok {
			trouble(w, errors.New("the backend answered "+res.Status+" without a status"))
			return
		}
		// A change answers in a state its route gives for that answer, so
		// a start never reports a stopped host as nothing to do, nor a stop
		// a running one.
		if method != http.MethodGet && !slices.Contains(answered[path][res.StatusCode], state) {
			trouble(w, errors.New("the backend answered "+res.Status+" in a state this change doesn't answer in"))
			return
		}
		if answer, err = t.statusForPage(answer, state, adminKeeps[path]); err != nil {
			trouble(w, errors.New("the backend answered with an invalid status"))
			return
		}
		if t.JoinURL != "" && joinURL != t.JoinURL {
			t.Log.Warn("foundry join_url differs from FOUNDRY_JOIN_URL")
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(res.StatusCode)
		_, _ = w.Write(answer)
	}
}

// read takes the backend's whole answer and checks it before any of it is
// sent or believed, so one that breaks off, runs longer than the page could
// need or carries more than one JSON value is reported like any other trouble
// rather than passed on half-written.
func read(res *http.Response) ([]byte, error) {
	answer, err := io.ReadAll(io.LimitReader(res.Body, maxResponseBody+1))
	if err != nil {
		return nil, err
	}
	if len(answer) > maxResponseBody {
		return nil, errors.New("the backend answered more than 64 KiB")
	}
	if !json.Valid(answer) {
		return nil, errors.New("the backend answered " + res.Status + " without JSON")
	}
	return answer, nil
}

// states are the status's states (docs/foundry-backend.md).
var states = []string{"stopped", "starting", "ready", "stopping", "unresponsive", "unknown"}

// readStatus takes only a status the page can show: one of its states, with
// the join page, so a status that came through never hides the link.
func readStatus(answer []byte) (state, joinURL string, ok bool) {
	state, joinURL = text(answer, "state"), text(answer, "join_url")
	return state, joinURL, slices.Contains(states, state) && ValidJoinURL(joinURL)
}

// reason is the code in a JSON answer, or "" when it has none.
func reason(answer []byte) string {
	return text(answer, "code")
}

// field follows exact keys, as the page does. Decoding into a struct would
// match a key in any case.
func field(answer []byte, keys ...string) json.RawMessage {
	for _, key := range keys {
		var object map[string]json.RawMessage
		if json.Unmarshal(answer, &object) != nil {
			return nil
		}
		answer = object[key]
	}
	return answer
}

func text(answer []byte, key string) string {
	var value string
	if json.Unmarshal(field(answer, key), &value) != nil {
		return ""
	}
	return value
}

// statusForPage takes out what the page may not have: every admin-only field
// that keep leaves out, and the open world, which only the campaign's name
// stands for. An answer with nothing to change goes through byte for byte.
func (t *Tool) statusForPage(answer []byte, state string, keep []string) ([]byte, error) {
	var status, checks map[string]json.RawMessage
	if err := jsonv2.Unmarshal(answer, &status); err != nil {
		return nil, err
	}
	if raw := status["checks"]; raw.Kind() == '{' {
		if err := jsonv2.Unmarshal(raw, &checks); err != nil {
			return nil, err
		}
	}
	originalFields := len(status)
	for _, name := range adminOnly {
		if !slices.Contains(keep, name) {
			delete(status, name)
		}
	}
	world := checks["world"]
	filterWorld := world != nil || checks["campaign"] != nil
	if !filterWorld && len(status) == originalFields {
		return answer, nil
	}
	if filterWorld {
		delete(checks, "world")
		delete(checks, "campaign")
		var id string
		if world.Kind() == '"' {
			if err := jsonv2.Unmarshal(world, &id); err != nil {
				return nil, err
			}
		}
		if name := t.CampaignsByWorldID[id]; name != "" && state == "ready" && string(checks["no_world"]) != "true" {
			checks["campaign"], _ = json.Marshal(name)
		}
		updated, err := json.Marshal(checks)
		if err != nil {
			return nil, err
		}
		status["checks"] = updated
	}
	return json.Marshal(status)
}

var errNotConnected = errors.New("FOUNDRY_BACKEND_URL is unset")

// Get sends one signed GET request to path on the backend, naming the Member
// when given one. It cannot send any other HTTP method.
func (t *Tool) Get(ctx context.Context, path, email string) (*http.Response, error) {
	if t.Backend == "" {
		return nil, errNotConnected
	}
	if !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") {
		return nil, errors.New("foundry path must start with /")
	}
	return t.do(ctx, http.MethodGet, path, email, nil)
}

// Ping asks the backend's GET /healthz, which answers 204, for Lobby Admin's
// Site card. It names no Member.
func (t *Tool) Ping(ctx context.Context) error {
	if t.Backend == "" {
		return errNotConnected
	}
	res, err := t.do(ctx, http.MethodGet, "/healthz", "", nil)
	if err != nil {
		return err
	}
	res.Body.Close()
	if res.StatusCode/100 != 2 {
		return errors.New("the backend answered " + res.Status)
	}
	return nil
}

// do sends one request to the backend, signed together with its body. It
// names the Member when given one, which every caller but Ping and Glance does.
func (t *Tool) do(ctx context.Context, method, path, email string, body []byte) (*http.Response, error) {
	var content io.Reader
	if body != nil {
		content = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, t.Backend+path, content)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if email != "" {
		req.Header.Set(MemberHeader, email)
	}
	if t.Sign != nil {
		if err := t.Sign(req, body); err != nil {
			return nil, err
		}
	}
	var client http.Client
	if t.Client != nil {
		client = *t.Client
	}
	// A redirect would carry the Member's email wherever it pointed, and
	// only the backend's own answer counts, so the 3xx itself comes back
	// and is reported as trouble.
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, err := client.Do(req)
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return nil, err
	}
	// AWS, not the backend, answers these when the signature is refused.
	if res.StatusCode == http.StatusUnauthorized || res.StatusCode == http.StatusForbidden {
		res.Body.Close()
		return nil, errors.New("the backend refused the site's request: " + res.Status)
	}
	return res, nil
}

// unavailable answers when the backend cannot be reached or answered
// something unreadable. The page then says it can't confirm the status; it
// never guesses one. It is only ever reached after the access check, so the
// join page it offers goes to Members with the grant alone.
func (t *Tool) unavailable(w http.ResponseWriter, err error) {
	t.Log.Error("foundry backend", "err", err)
	body := map[string]string{"code": "tool_unavailable", "message": "Foundry's status can't be checked right now"}
	if t.JoinURL != "" {
		body["join_url"] = t.JoinURL
	}
	writeJSON(w, http.StatusServiceUnavailable, body)
}

// changeUnavailable answers a change the backend did not answer readably.
// The page then can't tell whether it happened, and asks for the status
// rather than sending it again.
func (t *Tool) changeUnavailable(w http.ResponseWriter, err error) {
	t.Log.Error("foundry backend", "err", err)
	writeError(w, http.StatusServiceUnavailable, "tool_unavailable", "Foundry's server can't be changed right now")
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{"code": code, "message": message})
}

func writeJSON(w http.ResponseWriter, status int, body map[string]string) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}
