// Package soccer forwards league lookups and public Session links to the
// soccer backend. The site manages Remembered teams, serves previously
// issued Member links, and writes selected games to connected Google and
// iCloud calendars. Opt-in daily updates follow Teams across Sessions.
package soccer

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/google"
	"github.com/CraigDevJohnson/the-lobby/internal/icloud"
	"github.com/CraigDevJohnson/the-lobby/internal/invite"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// LinkRoute is the public address calendar apps fetch a Session link from.
// It carries the link's token, so the site's request log records the route,
// not the path.
const (
	LinkPrefix = "/soccer/link/"
	LinkRoute  = LinkPrefix + "{token}"
)

// Tool forwards requests to the Let's Plan Soccer backend.
type Tool struct {
	// Backend is the backend's address without a trailing slash, such as
	// "http://127.0.0.1:8081". Empty means the Tool is not connected.
	Backend string
	// Sign signs a request to the backend (ADR 0006). Nil on a developer's
	// computer, where the backend is an ordinary local server.
	Sign func(r *http.Request, body []byte) error
	// BaseURL is the site's public address, which Session links are built
	// on, and which the daily update's email names. Empty means the address
	// the request came to.
	BaseURL string
	// RetiredSessionLinkSHA256 is the hex SHA-256 of one Session link's token,
	// without its .ics ending. The site answers that link 410 Gone itself and
	// never issues it again. Empty means no Session link is retired.
	RetiredSessionLinkSHA256 string
	// Client sends requests to the backend; nil means a plain client. Its
	// redirect policy is ignored: a redirect is never followed.
	Client *http.Client
	Log    *slog.Logger
	// Check says whether the person asking is a Member with Grant, and
	// gives their email; Store keeps their Remembered teams and Member
	// link. Without both, My calendar answers as unavailable.
	Check func(w http.ResponseWriter, r *http.Request) (Access, string, error)
	Store store.Store
	// Google makes the Google calls for Add to Google Calendar, with the
	// credentials GoogleSettings reads. Without both, that method isn't
	// offered.
	Google         *google.Client
	GoogleSettings GoogleSettings
	// ICloud makes the iCloud calls for Add to iCloud Calendar, and
	// ICloudKey reads the key its passwords are sealed with. Without both,
	// that method isn't offered.
	ICloud    *icloud.Client
	ICloudKey ICloudKey
	// Email sends the daily update's email about moved games (moved.go), the
	// way Lobby Admin's invite is sent. Nil means the site sends no email
	// here: games still move, and nobody is told.
	Email func(ctx context.Context, e invite.Email) error
}

func (t *Tool) Routes(r chi.Router) {
	r.Get("/api/soccer/league", t.league)
	r.Get("/api/soccer/teams", t.searchTeams)
	r.Get("/api/soccer/teams/{teamID}", t.team)
	r.Get("/api/soccer/teams/{teamID}/next", t.next)
	r.Get("/api/soccer/divisions", t.divisions)
	r.Get("/api/soccer/divisions/{divisionID}/teams", t.divisionTeams)
	r.Post("/api/soccer/calendar", t.download)
	r.Post("/api/soccer/links", t.createLink)
	r.Get(LinkRoute, t.serveLink)
	r.Head(LinkRoute, t.serveLink)
	t.memberRoutes(r)
	t.googleRoutes(r)
	t.icloudRoutes(r)
}

var (
	teamIDPattern = regexp.MustCompile(`^[0-9]{1,12}$`)
	tokenPattern  = regexp.MustCompile(`^[A-Za-z0-9_-]+(\.ics)?$`)
)

// validToken reports whether s could be a Session link token, with or
// without the .ics ending calendar apps expect. The length is the backend's.
func validToken(s string) bool {
	return len(s) <= 4096+len(".ics") && tokenPattern.MatchString(s)
}

func (t *Tool) refuseRetiredSessionLink(w http.ResponseWriter, token string) bool {
	if t.RetiredSessionLinkSHA256 == "" {
		return false
	}
	sum := sha256.Sum256([]byte(strings.TrimSuffix(token, ".ics")))
	if hex.EncodeToString(sum[:]) != t.RetiredSessionLinkSHA256 {
		return false
	}
	w.Header().Set("Cache-Control", "no-store")
	writeError(w, http.StatusGone, "link_retired", "this calendar link has been retired")
	return true
}

const (
	maxRequestBody  = 64 << 10
	maxResponseBody = 4 << 20
)

// GET /api/soccer/league: whether the league's schedule service is answering,
// so the page can warn as it opens. The backend answers from what it last
// heard and seldom asks the league.
func (t *Tool) league(w http.ResponseWriter, r *http.Request) {
	t.forward(w, r, http.MethodGet, "/league", nil)
}

// GET /api/soccer/teams?q=rovers
func (t *Tool) searchTeams(w http.ResponseWriter, r *http.Request) {
	q := url.Values{"q": {r.URL.Query().Get("q")}}
	t.forward(w, r, http.MethodGet, "/teams?"+q.Encode(), nil)
}

// GET /api/soccer/teams/{teamID}: one Team and its games. With
// ?last_known=true the backend may answer with dated games from its archive
// while the league is down. Only the page asks for those (#342): nothing that
// makes or updates a calendar does.
func (t *Tool) team(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "teamID")
	if !teamIDPattern.MatchString(id) {
		writeError(w, http.StatusBadRequest, "invalid_team_id", "a Team ID is a number")
		return
	}
	path := "/teams/" + id
	if r.URL.Query().Get("last_known") == "true" {
		path += "?last_known=true"
	}
	t.forward(w, r, http.MethodGet, path, nil)
}

// GET /api/soccer/teams/{teamID}/next: who an earlier Session's Team may be
// in the next Session. The backend decides; the person chooses.
func (t *Tool) next(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "teamID")
	if !teamIDPattern.MatchString(id) {
		writeError(w, http.StatusBadRequest, "invalid_team_id", "a Team ID is a number")
		return
	}
	t.forward(w, r, http.MethodGet, "/teams/"+id+"/next", nil)
}

// GET /api/soccer/divisions
func (t *Tool) divisions(w http.ResponseWriter, r *http.Request) {
	t.forward(w, r, http.MethodGet, "/divisions", nil)
}

// GET /api/soccer/divisions/{divisionID}/teams
func (t *Tool) divisionTeams(w http.ResponseWriter, r *http.Request) {
	t.forward(w, r, http.MethodGet, "/divisions/"+url.PathEscape(chi.URLParam(r, "divisionID"))+"/teams", nil)
}

// maxPicked is the most Teams a person's pick holds: a download, or one press
// of Add. The page's picker has the same limit (web/src/soccer/logic.ts).
const maxPicked = 10

// tooManyPicked answers the request itself when pick, a body for the backend's
// POST /calendar or POST /events, has more than maxPicked Team IDs. Those two
// routes take more, because the daily update sends them every Team ID of a
// Member. So the site counts them for a person's pick, and answers as the
// backend does where its own limit is ten. A body that can't be read is left
// for the backend to refuse.
func tooManyPicked(w http.ResponseWriter, pick []byte) bool {
	var in struct {
		TeamIDs []string `json:"team_ids"`
	}
	if json.Unmarshal(pick, &in) != nil {
		return false
	}
	distinct := map[string]bool{}
	for _, id := range in.TeamIDs {
		distinct[strings.TrimSpace(id)] = true
	}
	if len(distinct) <= maxPicked {
		return false
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusBadRequest, map[string]any{
		"code": "invalid_team_id", "message": "check the team IDs",
		"details": []string{fmt.Sprintf("at most %d teams can be combined", maxPicked)},
	})
	return true
}

// POST /api/soccer/calendar: the checked games as a one-time .ics file. The
// backend decides what the body means and writes the file.
func (t *Tool) download(w http.ResponseWriter, r *http.Request) {
	body, ok := readBody(w, r)
	if !ok {
		return
	}
	if tooManyPicked(w, body) {
		return
	}
	if t.forward(w, r, http.MethodPost, "/calendar", body) {
		count(t.Log, optionDownload, clientNone)
	}
}

// linkSince is sent as the backend's "since" for every Session link. The
// backend puts every game starting at or after it in the link, so a moment
// before any Session makes the link carry all of the chosen Teams' games,
// including ones the league posts later.
var linkSince = time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)

// POST /api/soccer/links: a Session link for the chosen Teams. Only the
// Teams are read from the request: the games someone unchecked for a
// download never narrow a Session link.
func (t *Tool) createLink(w http.ResponseWriter, r *http.Request) {
	body, ok := readBody(w, r)
	if !ok {
		return
	}
	var in struct {
		TeamIDs []string `json:"team_ids"`
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&in); err != nil || len(in.TeamIDs) == 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "body must be JSON with team_ids")
		return
	}
	out, err := json.Marshal(map[string]any{"team_ids": in.TeamIDs, "since": linkSince})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal", "something went wrong")
		return
	}
	res, err := t.do(r, http.MethodPost, "/links", out)
	if err != nil {
		t.unavailable(w, err)
		return
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusCreated {
		t.relay(w, res)
		return
	}
	answer, err := read(res)
	if err != nil {
		t.unavailable(w, err)
		return
	}
	var made struct {
		Token string          `json:"token"`
		Teams json.RawMessage `json:"teams"`
	}
	if err := json.Unmarshal(answer, &made); err != nil || !validToken(made.Token) {
		t.unavailable(w, errors.New("the backend's answer to POST /links could not be read"))
		return
	}
	if t.refuseRetiredSessionLink(w, made.Token) {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusCreated, map[string]any{
		"url":   t.base(r) + "/soccer/link/" + strings.TrimSuffix(made.Token, ".ics") + ".ics",
		"teams": made.Teams,
	})
	count(t.Log, optionSessionLinkMade, clientNone)
}

// GET /soccer/link/{token}.ics: what a calendar app fetches. The backend's
// status comes through unchanged: a calendar app keeps its last full copy on
// a 503, and would drop games on a 200 that is missing them.
func (t *Tool) serveLink(w http.ResponseWriter, r *http.Request) {
	token := chi.URLParam(r, "token")
	if !validToken(token) {
		writeError(w, http.StatusNotFound, "invalid_link", "this calendar link is not valid")
		return
	}
	if t.refuseRetiredSessionLink(w, token) {
		return
	}
	if t.forward(w, r, r.Method, "/links/"+token, nil) {
		count(t.Log, optionSessionLinkFetch, clientOf(r.UserAgent()))
	}
}

// forward asks the backend and passes its answer on. It reports whether that
// was a 200, passed on whole.
func (t *Tool) forward(w http.ResponseWriter, r *http.Request, method, path string, body []byte) bool {
	res, err := t.do(r, method, path, body)
	if err != nil {
		t.unavailable(w, err)
		return false
	}
	defer res.Body.Close()
	return t.relay(w, res)
}

type backendRequestError string

func (e backendRequestError) Error() string { return string(e) }

const errNotConnected backendRequestError = "SOCCER_BACKEND_URL is unset"

func statusText(code int) string {
	return fmt.Sprintf("%d %s", code, http.StatusText(code))
}

// Ping asks the backend's GET /healthz, which answers 204, for Lobby Admin's
// Site card. do reads the asking request only for its context and its app's
// name, and a check has no app, so it is given a request carrying ctx alone.
func (t *Tool) Ping(ctx context.Context) error {
	res, err := t.do(new(http.Request).WithContext(ctx), http.MethodGet, "/healthz", nil)
	if err != nil {
		return err
	}
	res.Body.Close()
	if res.StatusCode/100 != 2 {
		return errors.New("the backend answered " + res.Status)
	}
	return nil
}

// LeagueAnswering asks the backend's GET /league whether the league's
// schedule service is answering it, for Lobby Admin's Site card. An answer
// that doesn't say is an error. Like Ping it has no asking request to pass on.
func (t *Tool) LeagueAnswering(ctx context.Context) (bool, error) {
	res, err := t.do(new(http.Request).WithContext(ctx), http.MethodGet, "/league", nil)
	if err != nil {
		return false, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return false, errors.New("the backend answered " + res.Status)
	}
	answer, err := read(res)
	if err != nil {
		return false, err
	}
	var league struct {
		Answering *bool `json:"answering"`
	}
	if err := json.Unmarshal(answer, &league); err != nil || league.Answering == nil {
		return false, errors.New("the backend's answer to GET /league could not be read")
	}
	return *league.Answering, nil
}

func (t *Tool) do(r *http.Request, method, path string, body []byte) (*http.Response, error) {
	if t.Backend == "" {
		return nil, errNotConnected
	}
	req, err := http.NewRequestWithContext(r.Context(), method, t.Backend+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json, text/calendar")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	// The calendar app's own name goes along, so the backend's log can say
	// which app fetched a link.
	if ua := r.UserAgent(); ua != "" {
		req.Header.Set("User-Agent", ua)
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
	// A redirect would carry the request, and the calendar app's name, wherever
	// it pointed, and only the backend's own answer counts, so the 3xx itself
	// comes back and is reported below.
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, err := client.Do(req)
	if err != nil {
		// The client's error names the address it called, which carries a
		// link's token or a search; only the cause is kept for the log.
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return nil, err
	}
	// AWS, not the backend, answers these when the signature is refused.
	if res.StatusCode == http.StatusUnauthorized || res.StatusCode == http.StatusForbidden {
		res.Body.Close()
		return nil, backendRequestError("the backend refused the site's request: " + statusText(res.StatusCode))
	}
	if res.StatusCode >= 300 && res.StatusCode < 400 {
		res.Body.Close()
		return nil, backendRequestError("the backend answered with a redirect: " + statusText(res.StatusCode))
	}
	return res, nil
}

// read takes the backend's whole answer, so one that breaks off or runs
// longer than the limit is reported rather than passed on half-written: a
// calendar app would take a cut-short copy as the games that are left.
func read(res *http.Response) ([]byte, error) {
	answer, err := io.ReadAll(io.LimitReader(res.Body, maxResponseBody+1))
	if err != nil {
		return nil, err
	}
	if len(answer) > maxResponseBody {
		return nil, errors.New("the backend answered more than 4 MiB")
	}
	return answer, nil
}

// relay passes the backend's answer on as it is, once all of it has arrived.
// It reports whether that was a 200.
func (t *Tool) relay(w http.ResponseWriter, res *http.Response) bool {
	answer, err := read(res)
	if err != nil {
		t.unavailable(w, err)
		return false
	}
	for _, name := range []string{"Content-Type", "Content-Disposition", "Cache-Control"} {
		if v := res.Header.Get(name); v != "" {
			w.Header().Set(name, v)
		}
	}
	if w.Header().Get("Cache-Control") == "" {
		w.Header().Set("Cache-Control", "no-store")
	}
	w.WriteHeader(res.StatusCode)
	_, _ = w.Write(answer)
	return res.StatusCode == http.StatusOK
}

// unavailable answers when the backend itself cannot be reached, which is
// different from the league being down (the backend's own league_unavailable).
func (t *Tool) unavailable(w http.ResponseWriter, err error) {
	t.Log.Error("soccer backend", "err", err)
	w.Header().Set("Cache-Control", "no-store")
	writeError(w, http.StatusServiceUnavailable, "tool_unavailable", "Let's Plan Soccer is not answering")
}

func (t *Tool) base(r *http.Request) string {
	if t.BaseURL != "" {
		return strings.TrimSuffix(t.BaseURL, "/")
	}
	return "http://" + r.Host
}

func readBody(w http.ResponseWriter, r *http.Request) ([]byte, bool) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxRequestBody))
	if err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "too_large", "body is too large")
		return nil, false
	}
	return body, true
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]string{"code": code, "message": message})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
