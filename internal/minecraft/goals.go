package minecraft

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata" // Boise's rules, so a goal's last day is right wherever the site runs

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// Family goals (docs/minecraft-backend.md). Only settings live here. Read
// scores from the backend for the Launcher and keep names out of logs.
//
//	GET  /api/minecraft/goal?world=<id>          minecraft        -> GET /server/totals (only with a goal)
//	GET  /api/minecraft/admin/goal?world=<id>    minecraft-admin  settings only
//	POST /api/minecraft/admin/goal               minecraft-admin  set or change; GET /server/totals
//	                                                              only to start (or restart) a goal
//	POST /api/minecraft/admin/goal/clear         minecraft-admin  remove

const (
	// GoalPath is the Launcher's read of one World's goal and progress.
	GoalPath = "/api/minecraft/goal"
	// AdminGoalPath reads and writes a World's settings in Minecraft Admin.
	AdminGoalPath = "/api/minecraft/admin/goal"
	// ClearGoalPath removes a World's goal.
	ClearGoalPath = "/api/minecraft/admin/goal/clear"
)

// The activities every World's goal can count, by the backend's counter key.
var counters = []string{"diamond_ore", "logs", "mob_kills", "crafted", "ender_dragon"}

// blocksPlaced counts blocks players place by hand, never by a command. The
// backend reports it only for a World with placement tracking, so the site
// offers it in that World alone and asks for its starting reading only when
// a goal begins counting it.
const blocksPlaced = "blocks_placed"

// onlyIn names the one World that offers a counter beyond the five above.
var onlyIn = map[string]string{blocksPlaced: "creative"}

func knownCounter(counter string) bool {
	_, extra := onlyIn[counter]
	return extra || slices.Contains(counters, counter)
}

// countedIn says whether a goal in the World can count the activity.
func countedIn(world, counter string) bool {
	if only, extra := onlyIn[counter]; extra {
		return only == world
	}
	return slices.Contains(counters, counter)
}

const (
	// MaxTarget is the largest target a goal may have.
	MaxTarget = 1_000_000
	// maxGoalDays is how far ahead a goal's last day may be, counting from today.
	maxGoalDays = 60
	// Leave about a month to view the result before the 120-day starting reading expires.
	maxBaselineDays = 90
	// maxRows is the most contributors the site shows for one goal.
	maxRows = 200
	// maxSafe is the largest whole number a browser reads exactly.
	maxSafe = 1<<53 - 1
)

const (
	dateLayout  = "2006-01-02"
	stampLayout = "2006-01-02T15:04:05Z"
)

var boise = func() *time.Location {
	loc, err := time.LoadLocation("America/Boise")
	if err != nil {
		panic(err)
	}
	return loc
}()

func (t *Tool) now() time.Time {
	if t.Now != nil {
		return t.Now()
	}
	return time.Now()
}

// GoalStore is the part of the site's store the goals use.
type GoalStore interface {
	GetMinecraftGoal(ctx context.Context, world string) (store.MinecraftGoal, error)
	SaveMinecraftGoal(ctx context.Context, by store.GoalEditor, g store.MinecraftGoal) (store.MinecraftGoal, error)
	ClearMinecraftGoal(ctx context.Context, by store.GoalEditor, world string, revision int64) (store.MinecraftGoal, error)
}

// boiseDay is the calendar day t falls on in Boise.
func boiseDay(t time.Time) string { return t.In(boise).Format(dateLayout) }

// parseDay reads a calendar day, YYYY-MM-DD, as midnight in Boise.
func parseDay(s string) (time.Time, bool) {
	d, err := time.ParseInLocation(dateLayout, s, boise)
	return d, err == nil && d.Format(dateLayout) == s
}

// addDays is the day n calendar days from day, which AddDate keeps right
// across the days the clocks change.
func addDays(day string, n int) string {
	d, _ := parseDay(day)
	return d.AddDate(0, 0, n).Format(dateLayout)
}

// cutoff is midnight after the goal's last day in Boise, as the UTC moment
// the backend counts up to, exclusive.
func cutoff(endDate string) time.Time {
	d, _ := parseDay(addDays(endDate, 1))
	return d.UTC()
}

func ended(g store.MinecraftGoal, now time.Time) bool { return boiseDay(now) > g.EndDate }

type goalView struct {
	Counter     string `json:"counter"`
	Target      int64  `json:"target"`
	EndDate     string `json:"end_date"`
	EndsAt      string `json:"ends_at"`
	StartedAt   string `json:"started_at"`
	Leaderboard bool   `json:"leaderboard"`
	Ended       bool   `json:"ended"`
}

func viewOf(g store.MinecraftGoal, now time.Time) *goalView {
	if !g.Set {
		return nil
	}
	return &goalView{Counter: g.Counter, Target: g.Target, EndDate: g.EndDate,
		EndsAt: cutoff(g.EndDate).Format(stampLayout), StartedAt: g.StartedAt.UTC().Format(stampLayout),
		Leaderboard: g.Leaderboard, Ended: ended(g, now)}
}

type rowView struct {
	Edition string `json:"edition"`
	Name    string `json:"name"`
	Score   int64  `json:"score"`
	Rank    int64  `json:"rank"`
}

type progressView struct {
	Status  string     `json:"status"`
	Total   *int64     `json:"total,omitempty"`
	TakenAt string     `json:"taken_at,omitempty"`
	Players *[]rowView `json:"players,omitempty"`
}

// worldParam is the one World a request names, and only it: another
// parameter, a repeat or an id that isn't a World's is a bad request.
func worldParam(w http.ResponseWriter, r *http.Request) (string, bool) {
	q, err := url.ParseQuery(r.URL.RawQuery)
	if ids := q["world"]; err == nil && len(q) == 1 && len(ids) == 1 && worldID.MatchString(ids[0]) {
		return ids[0], true
	}
	writeError(w, http.StatusBadRequest, "bad_request", "name one World")
	return "", false
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (t *Tool) goalsUnavailable(w http.ResponseWriter, err error) {
	t.Log.Error("minecraft goal", "err", err)
	writeError(w, http.StatusServiceUnavailable, "tool_unavailable", "the family goal can't be read right now")
}

// GET /api/minecraft/goal?world=<id>: the World's goal and how the family is
// doing. A World without a goal costs one read of its record and no call to
// the backend. The leaderboard's rows are in the answer only while the goal
// shows them and has not ended, whatever the backend sent, and only to a
// Member who still holds the Launcher's grant when they are sent.
func (t *Tool) goal(w http.ResponseWriter, r *http.Request) {
	if _, ok := t.allow(w, r, Grant); !ok {
		return
	}
	id, ok := worldParam(w, r)
	if !ok {
		return
	}
	if t.Goals == nil {
		writeError(w, http.StatusServiceUnavailable, "not_configured", "the Minecraft Launcher has no goals configured")
		return
	}
	g, err := t.Goals.GetMinecraftGoal(r.Context(), id)
	if err != nil {
		t.goalsUnavailable(w, err)
		return
	}
	if !g.Set {
		writeJSON(w, http.StatusOK, map[string]any{"world": id, "goal": nil})
		return
	}
	rows := g.Leaderboard && !ended(g, t.now())
	read, readErr := t.goalReading(r.Context(), g, rows)
	// A slow request can outlive the Member's grant, a change of settings,
	// or the last day of the goal. Check before releasing the scores.
	current, err := t.Goals.GetMinecraftGoal(r.Context(), id)
	if err != nil {
		t.goalsUnavailable(w, err)
		return
	}
	if _, ok := t.allow(w, r, Grant); !ok {
		return
	}
	if !current.Set {
		writeJSON(w, http.StatusOK, map[string]any{"world": id, "goal": nil})
		return
	}
	answer := struct {
		World    string       `json:"world"`
		Goal     *goalView    `json:"goal"`
		Progress progressView `json:"progress"`
	}{World: id, Goal: viewOf(current, t.now()), Progress: progressView{Status: "unavailable"}}
	if readErr != nil {
		t.Log.Warn("minecraft goal progress unavailable", "world", id, "reason", reasonOf(readErr))
	} else if current.Revision == g.Revision {
		answer.Progress = progressView{Status: "ok", Total: &read.total, TakenAt: read.takenAt.Format(stampLayout)}
		if rows && !answer.Goal.Ended {
			answer.Progress.Players = &read.rows
		}
	}
	writeJSON(w, http.StatusOK, answer)
}

// reasonOf says why a reading failed without repeating anything the backend
// sent.
func reasonOf(err error) string {
	switch {
	case errors.Is(err, errNoTotals):
		return "no_totals"
	case errors.Is(err, errBackendNoWorld):
		return "unknown_world"
	case errors.Is(err, errMalformed):
		return "malformed"
	case errors.Is(err, errNotConnected):
		return "not_configured"
	}
	return "unavailable"
}

var (
	errNoTotals       = errors.New("the backend has no stop reading for the World")
	errBackendNoWorld = errors.New("the backend doesn't have the World")
	errMalformed      = errors.New("the backend's totals could not be read")
	errUnconfirmed    = errors.New("the backend could not confirm the totals")
	errNoPlacement    = errors.New("the backend's stop has no placement reading")
)

// Errors must omit response bodies because the backend can return names.
func (t *Tool) read(ctx context.Context, path string) ([]byte, error) {
	if t.Backend == "" {
		return nil, errNotConnected
	}
	res, err := t.do(ctx, http.MethodGet, path, "", nil)
	if err != nil {
		return nil, errUnconfirmed
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, maxResponseBody+1))
	if err != nil || len(body) > maxResponseBody {
		return nil, errMalformed
	}
	switch res.StatusCode {
	case http.StatusOK:
		return body, nil
	case http.StatusNotFound, http.StatusConflict:
		var refusal struct {
			Code string `json:"code"`
		}
		if json.Unmarshal(body, &refusal) == nil {
			switch {
			case res.StatusCode == http.StatusNotFound && refusal.Code == "no_totals":
				return nil, errNoTotals
			case res.StatusCode == http.StatusConflict && refusal.Code == "unknown_world":
				return nil, errBackendNoWorld
			}
		}
	}
	return nil, errUnconfirmed
}

// count is a whole number a browser reads exactly: no sign, no fraction, no
// exponent, and at most 2^53 - 1.
type count int64

var wholeNumber = regexp.MustCompile(`^(0|[1-9][0-9]{0,15})$`)

func (n *count) UnmarshalJSON(b []byte) error {
	if !wholeNumber.Match(b) {
		return errMalformed
	}
	v, err := strconv.ParseInt(string(b), 10, 64)
	if err != nil || v > maxSafe {
		return errMalformed
	}
	*n = count(v)
	return nil
}

// stamp reads a time as the backend writes one: UTC seconds ending in Z, and
// nothing finer.
func stamp(s string) (time.Time, bool) {
	at, err := time.Parse(stampLayout, s)
	return at, err == nil && at.Format(stampLayout) == s
}

// baseline is the time of the newest confirmed stop of the World, which a new
// goal starts from. The totals themselves are checked and dropped: the site
// keeps nothing the players did. The five original counters must all be
// there. The placement reading is required only to start a goal that counts
// blocks placed, where a missing one is errNoPlacement and 0 is a reading.
// Every other goal ignores it, so an older or newer backend changes nothing
// for them.
func (t *Tool) baseline(ctx context.Context, world, counter string) (time.Time, error) {
	body, err := t.read(ctx, "/server/totals?world="+url.QueryEscape(world))
	if err != nil {
		return time.Time{}, err
	}
	var answer struct {
		World   string                     `json:"world"`
		TakenAt string                     `json:"taken_at"`
		Totals  map[string]json.RawMessage `json:"totals"`
	}
	if json.Unmarshal(body, &answer) != nil || answer.World != world {
		return time.Time{}, errMalformed
	}
	needed := counters
	if counter == blocksPlaced {
		needed = append(slices.Clone(counters), blocksPlaced)
	}
	for _, c := range needed {
		raw, ok := answer.Totals[c]
		if !ok && c == blocksPlaced {
			return time.Time{}, errNoPlacement
		}
		var n count
		if !ok || n.UnmarshalJSON(raw) != nil {
			return time.Time{}, errMalformed
		}
	}
	at, ok := stamp(answer.TakenAt)
	if !ok {
		return time.Time{}, errMalformed
	}
	return at, nil
}

type reading struct {
	takenAt time.Time
	total   int64
	rows    []rowView
}

// The exclusive cutoff uses the goal's last day in Boise. Verify that the
// backend used that interval and ranked the scores it returned consistently.
func (t *Tool) goalReading(ctx context.Context, g store.MinecraftGoal, rows bool) (reading, error) {
	if !countedIn(g.World, g.Counter) {
		return reading{}, errMalformed
	}
	start := g.StartedAt.UTC().Format(stampLayout)
	before := cutoff(g.EndDate)
	board := 0
	if rows {
		board = 1
	}
	path := fmt.Sprintf("/server/totals?world=%s&counter=%s&start=%s&before=%s&leaderboard=%d",
		url.QueryEscape(g.World), url.QueryEscape(g.Counter), url.QueryEscape(start), url.QueryEscape(before.Format(stampLayout)), board)
	body, err := t.read(ctx, path)
	if err != nil {
		return reading{}, err
	}
	var answer struct {
		World   string          `json:"world"`
		Counter string          `json:"counter"`
		Start   string          `json:"start"`
		TakenAt string          `json:"taken_at"`
		Total   *count          `json:"total"`
		Players json.RawMessage `json:"players"`
	}
	if json.Unmarshal(body, &answer) != nil || answer.World != g.World || answer.Counter != g.Counter || answer.Start != start || answer.Total == nil {
		return reading{}, errMalformed
	}
	at, ok := stamp(answer.TakenAt)
	if !ok || at.Before(g.StartedAt) || !at.Before(before) {
		return reading{}, errMalformed
	}
	out := reading{takenAt: at, total: int64(*answer.Total)}
	if rows {
		if out.rows, ok = checkedRows(answer.Players, out.total); !ok {
			return reading{}, errMalformed
		}
	}
	return out, nil
}

// checkedRows reads the contributors a backend lists. They must be a JSON
// array of at most maxRows players, each of a known edition with a name the
// game allows, a positive score and the shared rank the scores give, none
// listed twice and all together no more than the family's total.
func checkedRows(raw json.RawMessage, total int64) ([]rowView, bool) {
	var listed []struct {
		Edition string `json:"edition"`
		Name    string `json:"name"`
		Score   *count `json:"score"`
		Rank    *count `json:"rank"`
	}
	if json.Unmarshal(raw, &listed) != nil || listed == nil || len(listed) > maxRows {
		return nil, false
	}
	rows := make([]rowView, 0, len(listed))
	seen := map[string]bool{}
	var sum int64
	for _, p := range listed {
		valid := (p.Edition == "java" && javaName.MatchString(p.Name)) || (p.Edition == "bedrock" && validGamertag(p.Name))
		key := p.Edition + ":" + strings.ToLower(p.Name)
		if !valid || p.Score == nil || p.Rank == nil || *p.Score < 1 || seen[key] {
			return nil, false
		}
		seen[key] = true
		sum += int64(*p.Score)
		rows = append(rows, rowView{Edition: p.Edition, Name: p.Name, Score: int64(*p.Score), Rank: int64(*p.Rank)})
	}
	if sum > total {
		return nil, false
	}
	// Equal scores share a rank and the next score's rank counts the rows
	// before it. Ties are put in the order the page shows them whatever order
	// the backend listed them in.
	sort.SliceStable(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if a.Score != b.Score {
			return a.Score > b.Score
		}
		if x, y := strings.ToLower(a.Name), strings.ToLower(b.Name); x != y {
			return x < y
		}
		return a.Edition < b.Edition
	})
	for i := range rows {
		want := int64(i + 1)
		if i > 0 && rows[i].Score == rows[i-1].Score {
			want = rows[i-1].Rank
		}
		if rows[i].Rank != want {
			return nil, false
		}
	}
	return rows, true
}

// GET /api/minecraft/admin/goal?world=<id>: the World's settings and the
// revision a write must name, never what any player did.
func (t *Tool) adminGoal(w http.ResponseWriter, r *http.Request) {
	if !t.admin(w, r, "") {
		return
	}
	id, ok := worldParam(w, r)
	if !ok {
		return
	}
	if t.Goals == nil {
		writeError(w, http.StatusServiceUnavailable, "not_configured", "the Minecraft Launcher has no goals configured")
		return
	}
	g, err := t.Goals.GetMinecraftGoal(r.Context(), id)
	if err != nil {
		t.goalsUnavailable(w, err)
		return
	}
	t.writeSettings(w, g)
}

func (t *Tool) writeSettings(w http.ResponseWriter, g store.MinecraftGoal) {
	writeJSON(w, http.StatusOK, struct {
		World    string    `json:"world"`
		Revision int64     `json:"revision"`
		Goal     *goalView `json:"goal"`
	}{g.World, g.Revision, viewOf(g, t.now())})
}

// Pass the membership generation to the store so it can reject a write if
// the Member loses the grant while the site is getting a starting reading.
func (t *Tool) writer(w http.ResponseWriter, r *http.Request, change string) (store.GoalEditor, bool) {
	if !t.admin(w, r, change) {
		return store.GoalEditor{}, false
	}
	if t.Goals == nil || t.Current == nil {
		writeError(w, http.StatusServiceUnavailable, "not_configured", "the Minecraft Launcher has no goals configured")
		return store.GoalEditor{}, false
	}
	if mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mediaType != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "bad_request", "send the goal as JSON")
		return store.GoalEditor{}, false
	}
	m, ok, err := t.Current(w, r)
	switch {
	case err != nil:
		t.Log.Error("minecraft access check", "err", err)
		writeError(w, http.StatusServiceUnavailable, "access_unavailable", "access could not be checked")
	case !ok:
		writeError(w, http.StatusUnauthorized, "signed_out", "sign in to use Minecraft Admin")
	case !slices.Contains(m.Tools, AdminGrant):
		writeError(w, http.StatusForbidden, "no_access", "you don't have access to this Tool")
	default:
		return store.GoalEditor{Email: m.Email, Generation: m.Generation, Need: []string{AdminGrant}}, true
	}
	return store.GoalEditor{}, false
}

func (t *Tool) stale(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, store.ErrConflict):
		writeError(w, http.StatusConflict, "conflict", "This goal was changed by someone else. Its latest settings are shown. Check them and save again.")
	case errors.Is(err, store.ErrAccessChanged):
		writeError(w, http.StatusForbidden, "no_access", "you don't have access to this Tool")
	default:
		t.goalsUnavailable(w, err)
	}
}

type goalRequest struct {
	World        *string `json:"world"`
	Counter      *string `json:"counter"`
	Target       *int64  `json:"target"`
	EndDate      *string `json:"end_date"`
	Leaderboard  *bool   `json:"leaderboard"`
	Revision     *int64  `json:"revision"`
	RestartEnded bool    `json:"restart_ended"`
}

// POST /api/minecraft/admin/goal: set or change a World's goal. The first
// goal on a World, a change of what it counts and a goal that has ended
// start again from the World's newest confirmed stop, which a goal needs;
// a change of target, last day or leaderboard keeps the goal's starting stop
// and so its progress. The write holds to the revision the page read.
func (t *Tool) setGoal(w http.ResponseWriter, r *http.Request) {
	by, ok := t.writer(w, r, "change a goal")
	if !ok {
		return
	}
	var in goalRequest
	if !asked(r, &in) || in.World == nil || !worldID.MatchString(*in.World) || in.Counter == nil || !knownCounter(*in.Counter) ||
		in.Target == nil || in.EndDate == nil || in.Leaderboard == nil || in.Revision == nil || *in.Revision < 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "send a World, what to count, a target, a last day, whether to show the leaderboard and the revision you read")
		return
	}
	if !countedIn(*in.World, *in.Counter) {
		writeError(w, http.StatusBadRequest, "bad_request", "Blocks placed can only be counted in Creative.")
		return
	}
	if *in.Target < 1 || *in.Target > MaxTarget {
		writeError(w, http.StatusBadRequest, "bad_target", "The target must be a whole number from 1 to "+strconv.Itoa(MaxTarget)+".")
		return
	}
	now := t.now()
	today := boiseDay(now)
	if _, valid := parseDay(*in.EndDate); !valid || *in.EndDate < today {
		writeError(w, http.StatusBadRequest, "bad_end_date", "Choose a last day that is today or later, in Boise.")
		return
	}
	if latest := addDays(today, maxGoalDays); *in.EndDate > latest {
		writeError(w, http.StatusBadRequest, "bad_end_date", "A goal can end at most "+strconv.Itoa(maxGoalDays)+" days from today, on "+latest+".")
		return
	}
	cur, err := t.Goals.GetMinecraftGoal(r.Context(), *in.World)
	if err != nil {
		t.goalsUnavailable(w, err)
		return
	}
	if cur.Revision != *in.Revision {
		t.stale(w, store.ErrConflict)
		return
	}
	// The last day can pass while an edit is on its way. The revision
	// alone cannot tell whether the admin saw the restart notice.
	wasOver := cur.Set && ended(cur, t.now())
	if wasOver != in.RestartEnded {
		writeError(w, http.StatusConflict, "conflict", "The goal’s status changed. Check whether it has ended before saving again.")
		return
	}
	next := store.MinecraftGoal{World: *in.World, Counter: *in.Counter, Target: *in.Target, EndDate: *in.EndDate,
		Leaderboard: *in.Leaderboard, StartedAt: cur.StartedAt, Revision: cur.Revision}
	fresh := !cur.Set || cur.Counter != next.Counter || wasOver
	if fresh {
		if next.StartedAt, err = t.baseline(r.Context(), next.World, next.Counter); err != nil {
			t.baselineRefused(w, err)
			return
		}
	}
	if latest := addDays(boiseDay(next.StartedAt), maxBaselineDays); next.EndDate > latest {
		if fresh {
			writeError(w, http.StatusConflict, "baseline_too_old", "The newest confirmed stop of this World was on "+boiseDay(next.StartedAt)+
				", and a goal must end within "+strconv.Itoa(maxBaselineDays)+" days of the stop it starts from. Choose a last day on or before "+latest+
				", or start and stop the World, then set the goal again.")
		} else {
			writeError(w, http.StatusConflict, "deadline_too_late", "This goal started at the stop on "+boiseDay(next.StartedAt)+
				" and can't end after "+latest+". Choose an earlier day, or clear it and start a new goal.")
		}
		return
	}
	saved, err := t.Goals.SaveMinecraftGoal(r.Context(), by, next)
	if err != nil {
		t.stale(w, err)
		return
	}
	t.Log.Info("minecraft goal set", "world", saved.World, "counter", saved.Counter, "restarted", fresh)
	t.writeSettings(w, saved)
}

// baselineRefused says why a goal has no starting stop to begin from.
func (t *Tool) baselineRefused(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, errBackendNoWorld):
		writeError(w, http.StatusConflict, "unknown_world", "The backend doesn't have that World.")
	case errors.Is(err, errNoPlacement):
		writeError(w, http.StatusConflict, "no_placement", "Blocks placed needs a recorded Creative stop with placement tracking, and the server has none yet, so no goal was saved and the current goal is unchanged. Start Creative, let it stop with tracking on, then try again.")
	case errors.Is(err, errNoTotals):
		writeError(w, http.StatusConflict, "no_baseline", "This World has no confirmed stop yet, so a goal has nowhere to start from. Start it, let it stop, then set the goal.")
	default:
		t.Log.Warn("minecraft goal baseline unavailable", "reason", reasonOf(err))
		writeError(w, http.StatusServiceUnavailable, "baseline_unavailable", "The Minecraft backend couldn't confirm this World's latest stop, so no goal was saved. Nothing was changed. Try again in a moment.")
	}
}

// POST /api/minecraft/admin/goal/clear: remove a World's goal, and with it
// its leaderboard. The write holds to the revision the page read, and keeps
// that revision moving, so a goal set later starts afresh.
func (t *Tool) clearGoal(w http.ResponseWriter, r *http.Request) {
	by, ok := t.writer(w, r, "clear a goal")
	if !ok {
		return
	}
	var in goalRequest
	if !asked(r, &in) || in.World == nil || !worldID.MatchString(*in.World) || in.Revision == nil || *in.Revision < 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "send a World and the revision you read")
		return
	}
	cur, err := t.Goals.GetMinecraftGoal(r.Context(), *in.World)
	switch {
	case err != nil:
		t.goalsUnavailable(w, err)
		return
	case cur.Revision != *in.Revision:
		t.stale(w, store.ErrConflict)
		return
	case !cur.Set:
		t.writeSettings(w, cur)
		return
	}
	cleared, err := t.Goals.ClearMinecraftGoal(r.Context(), by, *in.World, cur.Revision)
	if err != nil {
		t.stale(w, err)
		return
	}
	t.Log.Info("minecraft goal cleared", "world", cleared.World)
	t.writeSettings(w, cleared)
}
