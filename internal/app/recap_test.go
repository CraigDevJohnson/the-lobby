package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/members"
	"github.com/CraigDevJohnson/the-lobby/internal/recap"
	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// These tests replay the cases of the recap's approved model (issue #402),
// with Foundry Admins as issue #465 has them, against the site's real router.
// The people and the story are invented.

const (
	recapOwner = "owner@example.test"
	juniper    = "juniper@example.test" // the group's writer
	marlow     = "marlow@example.test"  // a player in the group
	tamsin     = "tamsin@example.test"  // a player in the group who is a Foundry Admin
	okon       = "okon@example.test"    // in the group without Foundry
	bexley     = "bexley@example.test"  // has Foundry, outside the group
	quill      = "quill@example.test"   // a Foundry Admin outside the group
	visitor    = ""

	noRecap      = `{"recap":null}`
	noRecapAdmin = `{"recap":null,"writer":true,"admin":true}`

	getRecap         = "GET " + recap.Path
	getDraft         = "GET " + recap.DraftPath
	putDraft         = "PUT " + recap.DraftPath
	publish          = "POST " + recap.PublishPath
	withdraw         = "POST " + recap.WithdrawPath
	getGroup         = "GET " + recap.GroupPath
	postGroup        = "POST " + recap.GroupPath
	getFoundryGroup  = "GET " + recap.FoundryGroupPath
	postFoundryGroup = "POST " + recap.FoundryGroupPath
	getServer        = "GET /api/foundry/server"
	startsHost       = "POST /api/foundry/server/start"
)

var (
	recapPeople  = []string{juniper, marlow, tamsin, okon, bexley, quill, visitor}
	recapWriters = []string{juniper, tamsin, quill}
	recapAdmins  = []string{tamsin, quill}
	writerRoutes = []string{getDraft, putDraft, publish, withdraw}
	groupRoutes  = []string{getGroup, postGroup, getFoundryGroup, postFoundryGroup}
	recapHosts   = []string{"stopped", "starting", "ready", "unavailable"}

	recapSession11 = store.RecapCard{
		Session:      11,
		PlayedOn:     "2026-12-12",
		LastDecision: "You gave the brass key to the lamplighters instead of selling it to Master Vane.",
		Objective:    "Reach the Hollow Bell before the new moon and find out what the key opens.",
		OpenQuestion: "Who has been putting out the lanterns on the road north of Brindle?",
	}
	recapSession12 = store.RecapCard{
		Session:      12,
		PlayedOn:     "2026-12-19",
		LastDecision: "You opened the Hollow Bell with the brass key and took the map from inside it.",
		Objective:    "Follow the map to the drowned chapel before the lamplighters get there.",
		OpenQuestion: "Who has been putting out the lanterns? Not for players yet: it is Sister Avel.",
	}
)

// recapStore is the site's store with a recap that can fail, or change
// between a request's access check and its read of the recap, between that
// read and its write, or once the group's settings are saved. It can also
// fail to list the Members, or list these ones.
type recapStore struct {
	*store.Memory
	fail       error
	failWrite  error
	failList   error
	list       *[]store.Member
	beforeRead func()
	afterRead  func()
	afterSet   func()
}

func (s *recapStore) ListMembers(ctx context.Context) ([]store.Member, error) {
	if s.failList != nil {
		return nil, s.failList
	}
	if s.list != nil {
		return *s.list, nil
	}
	return s.Memory.ListMembers(ctx)
}

func (s *recapStore) SetFoundryRecapGroup(ctx context.Context, by store.WishEditor, read store.FoundryRecap, to store.RecapGroupSettings, at time.Time) (store.FoundryRecap, error) {
	r, err := s.Memory.SetFoundryRecapGroup(ctx, by, read, to, at)
	if then := s.afterSet; then != nil && err == nil {
		s.afterSet = nil
		then()
	}
	return r, err
}

func (s *recapStore) GetFoundryRecap(ctx context.Context, group string) (store.FoundryRecap, error) {
	if s.fail != nil {
		return store.FoundryRecap{}, s.fail
	}
	if then := s.beforeRead; then != nil {
		s.beforeRead = nil
		then()
	}
	r, err := s.Memory.GetFoundryRecap(ctx, group)
	if then := s.afterRead; then != nil {
		s.afterRead = nil
		then()
	}
	return r, err
}

func (s *recapStore) SaveFoundryRecapDraft(ctx context.Context, by store.RecapMember, read store.FoundryRecap, c store.RecapCard) (store.FoundryRecap, error) {
	if s.failWrite != nil {
		return store.FoundryRecap{}, s.failWrite
	}
	return s.Memory.SaveFoundryRecapDraft(ctx, by, read, c)
}

// foundryStandIn is Foundry's backend. It keeps every request it gets.
type foundryStandIn struct {
	mu   sync.Mutex
	host string
	got  []string
}

func (f *foundryStandIn) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.got = append(f.got, r.Method+" "+r.URL.Path)
	if f.host == "unavailable" {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	status := http.StatusOK
	if r.URL.Path == "/server/start" && f.host == "stopped" {
		status, f.host = http.StatusAccepted, "starting"
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = fmt.Fprintf(w, `{"state":%q,"join_url":"https://foundry.example.test/join","checked_at":"2026-12-24T19:00:00Z"}`, f.host)
}

// set makes the host this and forgets the requests so far.
func (f *foundryStandIn) set(host string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.host, f.got = host, nil
}

func (f *foundryStandIn) requests() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.got)
}

// recapSite is the site's own router over a store that a test can fill again.
type recapSite struct {
	t       *testing.T
	st      *recapStore
	router  http.Handler
	foundry *foundryStandIn
	logged  *bytes.Buffer
	cookies map[string]*http.Cookie
}

func newRecapSite(t *testing.T) *recapSite {
	t.Helper()
	s := &recapSite{t: t, st: &recapStore{Memory: store.NewMemory()}, foundry: &foundryStandIn{host: "stopped"}, logged: &bytes.Buffer{}}
	backend := httptest.NewServer(s.foundry)
	t.Cleanup(backend.Close)
	site, err := newSite(context.Background(), Config{Env: "local", FoundryURL: backend.URL, FoundryJoinURL: "https://foundry.example.test/join"}, s.st, slog.New(slog.NewTextHandler(s.logged, nil)))
	if err != nil {
		t.Fatal(err)
	}
	s.router = site.Handler
	return s
}

// people empties the store and fills it with these Members, each signed in.
func (s *recapSite) people(all map[string][]string) {
	s.t.Helper()
	*s.st = recapStore{Memory: store.NewMemory()}
	s.cookies = map[string]*http.Cookie{}
	for email, tools := range all {
		if err := s.st.PutMember(context.Background(), store.Member{Email: email, Tools: tools, Generation: "first"}); err != nil {
			s.t.Fatal(err)
		}
		s.signIn(email)
	}
}

func (s *recapSite) signIn(email string) {
	s.t.Helper()
	rec := httptest.NewRecorder()
	if _, err := (&session.Manager{Store: s.st}).Start(context.Background(), rec, httptest.NewRequest(http.MethodGet, "/signin", nil), email); err != nil {
		s.t.Fatal(err)
	}
	s.cookies[email] = rec.Result().Cookies()[0]
}

func place(email string) store.RecapMember { return store.NewRecapMember(email, "first") }

func (s *recapSite) stored() store.FoundryRecap { return s.st.StoredFoundryRecap(store.RecapGroup) }

// kept takes a store's answer to a change the test needs made.
func (s *recapSite) kept(r store.FoundryRecap, err error) store.FoundryRecap {
	s.t.Helper()
	if err != nil {
		s.t.Fatal(err)
	}
	return r
}

// setGroup makes the group's settings straight in the store.
func (s *recapSite) setGroup(group string, writer string, emails ...string) store.FoundryRecap {
	s.t.Helper()
	to := store.RecapGroupSettings{Name: "Lantern Road", Writer: place(writer)}
	for _, email := range emails {
		to.Members = append(to.Members, place(email))
	}
	owner := store.WishEditor{Email: recapOwner, Generation: "first", Need: []string{members.Grant}}
	return s.kept(s.st.SetFoundryRecapGroup(context.Background(), owner, s.kept(s.st.GetFoundryRecap(context.Background(), group)), to, time.Now()))
}

// standing leaves the group's card where a test wants it, with draft as the
// writer's draft.
func (s *recapSite) standing(kind store.RecapStanding, writer string, shown, draft store.RecapCard) {
	s.t.Helper()
	ctx, by := context.Background(), place(writer)
	r := s.stored()
	if kind != store.RecapDraft {
		r = s.kept(s.st.SaveFoundryRecapDraft(ctx, by, r, shown))
		r = s.kept(s.st.PublishFoundryRecap(ctx, by, r, time.Now()))
	}
	if kind == store.RecapWithdrawn {
		r = s.kept(s.st.WithdrawFoundryRecap(ctx, by, r, time.Now()))
	}
	s.kept(s.st.SaveFoundryRecapDraft(ctx, by, r, draft))
}

// lanternRoad is the model's cast, with the card at this standing.
func (s *recapSite) lanternRoad(kind store.RecapStanding) {
	s.t.Helper()
	s.people(map[string][]string{
		recapOwner: {"lobby-admin"},
		juniper:    {"foundry"},
		marlow:     {"foundry"},
		tamsin:     {"foundry", "foundry-admin"},
		okon:       {"minecraft"},
		bexley:     {"foundry"},
		quill:      {"foundry", "foundry-admin"},
	})
	s.setGroup(store.RecapGroup, juniper, juniper, marlow, tamsin, okon)
	s.standing(kind, juniper, recapSession11, recapSession12)
	s.foundry.set("stopped")
}

type recapAnswer struct {
	status int
	body   string
	header http.Header
}

func (a recapAnswer) String() string { return fmt.Sprintf("%d %s", a.status, a.body) }

func (a recapAnswer) code() string {
	var body struct{ Code string }
	_ = json.Unmarshal([]byte(a.body), &body)
	return fmt.Sprintf("%d %s", a.status, body.Code)
}

// draft is the writer's answer that a holds.
func (a recapAnswer) draft(t *testing.T) writersAnswer {
	t.Helper()
	var out writersAnswer
	d := json.NewDecoder(strings.NewReader(a.body))
	d.DisallowUnknownFields()
	if err := d.Decode(&out); a.status != http.StatusOK || err != nil {
		t.Fatalf("not the writer's answer: %s (%v)", a, err)
	}
	return out
}

type sentCard struct {
	Session      any    `json:"session"`
	PlayedOn     string `json:"played_on"`
	LastDecision string `json:"last_decision"`
	Objective    string `json:"objective"`
	OpenQuestion string `json:"open_question"`
}

type writersAnswer struct {
	Draft    json.RawMessage `json:"draft"`
	Standing struct {
		Kind string  `json:"kind"`
		At   *string `json:"at"`
	} `json:"standing"`
	Changed  bool  `json:"changed"`
	Revision int64 `json:"revision"`
}

func cardBody(c store.RecapCard) sentCard {
	var session any = c.Session
	if c.Session == 0 {
		session = nil
	}
	return sentCard{session, c.PlayedOn, c.LastDecision, c.Objective, c.OpenQuestion}
}

func asJSON(v any) string {
	out, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return string(out)
}

// shownTo is a player's answer with this card, and the writer's own when the
// writer asks.
func shownTo(c store.RecapCard, writer bool) string {
	if writer {
		return `{"recap":` + asJSON(cardBody(c)) + `,"writer":true}`
	}
	return `{"recap":` + asJSON(cardBody(c)) + `}`
}

// shownToAdmin is a Foundry Admin's answer with this card.
func shownToAdmin(c store.RecapCard) string {
	return `{"recap":` + asJSON(cardBody(c)) + `,"writer":true,"admin":true}`
}

// groupAnswer is the group's settings as a page gets them. Roster is nil on
// the Owner's route, where the answer has no such key.
type groupAnswer struct {
	Name      string    `json:"name"`
	Members   []string  `json:"members"`
	Writer    string    `json:"writer"`
	Published bool      `json:"published"`
	Draft     bool      `json:"draft"`
	Revision  int64     `json:"revision"`
	Campaign  *string   `json:"campaign"`
	Campaigns []string  `json:"campaigns"`
	Roster    *[]string `json:"roster,omitempty"`
}

func (s *recapSite) askWith(who, route, contentType, from, body string) recapAnswer {
	s.t.Helper()
	method, path, _ := strings.Cut(route, " ")
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if from != "" {
		req.Header.Set("Sec-Fetch-Site", from)
	}
	if c := s.cookies[who]; c != nil {
		req.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	s.router.ServeHTTP(rec, req)
	return recapAnswer{rec.Code, strings.TrimSuffix(rec.Body.String(), "\n"), rec.Header()}
}

// ask makes one request as the page does. A route that changes the recap
// sends the revision the store holds, and a draft route sends card.
func (s *recapSite) ask(who, route string, card store.RecapCard) recapAnswer {
	s.t.Helper()
	return s.askAt(who, route, s.stored().Revision, card)
}

func (s *recapSite) askAt(who, route string, revision int64, card store.RecapCard) recapAnswer {
	s.t.Helper()
	body := asJSON(map[string]any{"revision": revision})
	switch route {
	case putDraft:
		body = asJSON(map[string]any{"revision": revision, "draft": cardBody(card)})
	case postGroup, postFoundryGroup:
		body = asJSON(map[string]any{"revision": revision, "name": "Lantern Road", "members": []string{juniper}, "writer": juniper})
	}
	if strings.HasPrefix(route, "GET ") {
		body = ""
	}
	return s.askWith(who, route, "application/json", "same-origin", body)
}

func (s *recapSite) recapFor(who string) recapAnswer { return s.ask(who, getRecap, store.RecapCard{}) }

func (s *recapSite) want(what string, got recapAnswer, status int, body string) {
	s.t.Helper()
	if got.status != status || got.body != body {
		s.t.Errorf("%s: %s, want %d %s", what, got, status, body)
	}
}

func (s *recapSite) wantCode(what string, got recapAnswer, code string) {
	s.t.Helper()
	if got.code() != code {
		s.t.Errorf("%s: %s, want %s", what, got, code)
	}
}

func TestRecapGoesToItsGroupsPlayersAndFoundryAdmins(t *testing.T) {
	s := newRecapSite(t)
	s.lanternRoad(store.RecapPublished)
	s.want("a player", s.recapFor(marlow), http.StatusOK, shownTo(recapSession11, false))
	s.want("a Foundry Admin in the group", s.recapFor(tamsin), http.StatusOK, shownToAdmin(recapSession11))
	s.want("a Foundry Admin outside the group", s.recapFor(quill), http.StatusOK, shownToAdmin(recapSession11))
	s.want("the writer", s.recapFor(juniper), http.StatusOK, shownTo(recapSession11, true))
	s.wantCode("in the group without Foundry", s.recapFor(okon), "403 no_access")
	s.wantCode("the Owner, without Foundry", s.recapFor(recapOwner), "403 no_access")
	s.wantCode("a Visitor", s.recapFor(visitor), "401 signed_out")
}

// A Foundry player outside the group can't tell that a card is published, or
// that there is a group.
func TestRecapAnswersAnOutsiderAsAPlayerWithNothingPublished(t *testing.T) {
	s := newRecapSite(t)
	var nothing []recapAnswer
	for _, kind := range []store.RecapStanding{store.RecapDraft, store.RecapWithdrawn} {
		s.lanternRoad(kind)
		nothing = append(nothing, s.recapFor(marlow))
	}
	s.people(map[string][]string{marlow: {"foundry"}})
	nothing = append(nothing, s.recapFor(marlow))
	s.lanternRoad(store.RecapPublished)
	nothing = append(nothing, s.recapFor(bexley))
	s.grant(quill, "foundry-admin", false)
	nothing = append(nothing, s.recapFor(quill))
	for i, got := range nothing {
		if got.body != noRecap || !reflect.DeepEqual(got, nothing[0]) {
			t.Errorf("answer %d: %s %v, want %s %v", i, got, got.header, nothing[0], nothing[0].header)
		}
	}
}

func TestRecapRoutesRefuseWhoeverTheyAreNotFor(t *testing.T) {
	s := newRecapSite(t)
	s.lanternRoad(store.RecapPublished)
	before := s.stored()
	for _, who := range []string{bexley, marlow, okon, recapOwner} {
		for _, route := range writerRoutes {
			s.wantCode(who+" "+route, s.ask(who, route, recapSession11), "403 no_access")
		}
	}
	for _, route := range writerRoutes {
		s.wantCode("a Visitor "+route, s.ask(visitor, route, recapSession11), "401 signed_out")
	}
	for _, route := range groupRoutes {
		for _, who := range []string{juniper, marlow, bexley, okon} {
			s.wantCode(who+" "+route, s.ask(who, route, store.RecapCard{}), "403 no_access")
		}
		s.wantCode("a Visitor "+route, s.ask(visitor, route, store.RecapCard{}), "401 signed_out")
	}
	// Each way to manage the group has its own grant.
	for _, route := range []string{getGroup, postGroup} {
		for _, who := range recapAdmins {
			s.wantCode(who+" "+route, s.ask(who, route, store.RecapCard{}), "403 no_access")
		}
	}
	for _, route := range []string{getFoundryGroup, postFoundryGroup} {
		s.wantCode("the Owner "+route, s.ask(recapOwner, route, store.RecapCard{}), "403 no_access")
	}
	if after := s.stored(); !reflect.DeepEqual(after, before) {
		t.Errorf("a refused request changed the recap: %+v", after)
	}
	s.wantCode("the writer starts Foundry", s.ask(juniper, startsHost, store.RecapCard{}), "403 no_access")
	if got := s.ask(tamsin, startsHost, store.RecapCard{}); got.status != http.StatusAccepted {
		t.Errorf("Foundry Admin starts Foundry: %s", got)
	}
}

func TestRecapWriterSeesWhereTheCardStands(t *testing.T) {
	s := newRecapSite(t)
	check := func(what string, got recapAnswer, kind string, draft store.RecapCard, changed bool) {
		t.Helper()
		out := got.draft(t)
		if string(out.Draft) != asJSON(cardBody(draft)) || out.Standing.Kind != kind || out.Changed != changed || out.Revision != s.stored().Revision {
			t.Errorf("%s: %s, want %s with changed %t at revision %d", what, got, kind, changed, s.stored().Revision)
		}
		if kind == "draft" {
			if out.Standing.At != nil || !strings.Contains(got.body, `"at":null`) {
				t.Errorf("%s: a card never published has a time: %s", what, got)
			}
			return
		}
		if at, err := time.Parse(time.RFC3339, *out.Standing.At); err != nil || !at.Equal(s.stored().At) || time.Since(at).Abs() > time.Minute {
			t.Errorf("%s: the time %s", what, got)
		}
	}
	s.lanternRoad(store.RecapDraft)
	check("before the first publish", s.ask(juniper, getDraft, store.RecapCard{}), "draft", recapSession12, false)
	check("published", s.ask(juniper, publish, store.RecapCard{}), "published", recapSession12, false)
	check("edited since", s.ask(juniper, putDraft, recapSession11), "published", recapSession11, true)
	check("edited back", s.ask(juniper, putDraft, recapSession12), "published", recapSession12, false)
	check("withdrawn", s.ask(juniper, withdraw, store.RecapCard{}), "withdrawn", recapSession12, false)
	s.wantCode("withdrawn twice", s.ask(juniper, withdraw, store.RecapCard{}), "409 not_published")
	check("emptied", s.ask(juniper, putDraft, store.RecapCard{}), "withdrawn", store.RecapCard{}, false)
	s.want("publishing an empty draft", s.ask(juniper, publish, store.RecapCard{}), http.StatusBadRequest,
		`{"code":"incomplete","missing":["session","played_on","last_decision","objective","open_question"]}`)
}

func TestRecapDraftOrWithdrawnCardReachesNoPlayer(t *testing.T) {
	s := newRecapSite(t)
	routes := slices.Concat([]string{getRecap, getServer, startsHost}, groupRoutes, writerRoutes)
	held := map[string]bool{}
	for _, kind := range []store.RecapStanding{store.RecapDraft, store.RecapPublished, store.RecapWithdrawn} {
		for _, who := range append(slices.Clone(recapPeople), recapOwner) {
			for _, route := range routes {
				s.lanternRoad(kind)
				got := s.ask(who, route, recapSession12)
				if strings.Contains(got.body, "Sister Avel") {
					held[who] = true
					if !slices.Contains(recapWriters, who) || slices.Contains(groupRoutes, route) {
						t.Errorf("%s, %s as %s: the draft left: %s", kind, route, who, got)
					}
				}
				if kind != store.RecapPublished && strings.Contains(got.body, recapSession11.LastDecision) {
					t.Errorf("%s, %s as %s: a card nobody published left: %s", kind, route, who, got)
				}
			}
		}
	}
	if len(held) != len(recapWriters) {
		t.Errorf("only %v got the draft, want %v", held, recapWriters)
	}

	s.lanternRoad(store.RecapPublished)
	s.want("before the withdrawal", s.recapFor(marlow), http.StatusOK, shownTo(recapSession11, false))
	s.ask(juniper, withdraw, store.RecapCard{})
	s.want("after the withdrawal", s.recapFor(marlow), http.StatusOK, noRecap)
	if kept := fmt.Sprintf("%+v", s.stored()); strings.Contains(kept, recapSession11.LastDecision) || s.stored().Shown != nil {
		t.Errorf("the store keeps the withdrawn card: %s", kept)
	}
	s.ask(juniper, publish, store.RecapCard{})
	s.want("published again, the draft goes out", s.recapFor(marlow), http.StatusOK, shownTo(recapSession12, false))
}

func TestRecapPreviewIsWhatTheGroupGets(t *testing.T) {
	s := newRecapSite(t)
	r := rand.New(rand.NewSource(247))
	words := []string{"key", "lantern", "bell", "map", "chapel", "Vane", "north", " ", "\n", "\t", "“who?”", "<b>", "&amp;", "é", "🔔", "it's", `"`}
	sentence := func() string {
		var out []string
		for range r.Intn(70) {
			out = append(out, words[r.Intn(len(words))])
		}
		return strings.Join(out, []string{"", " ", " "}[r.Intn(3)])
	}
	standings := []store.RecapStanding{store.RecapPublished, store.RecapDraft, store.RecapWithdrawn}
	previewed, refused, several := 0, 0, 0
	for i := range 500 {
		s.lanternRoad(standings[i%3])
		had := s.recapFor(marlow).body
		day := fmt.Sprintf("2026-%02d-%02d", 1+r.Intn(12), 1+r.Intn(28))
		if r.Intn(10) == 0 {
			day = []string{"2026-02-31", ""}[r.Intn(2)]
		}
		sent := sentCard{[]any{1, 12, 999, "7", 3, 40, 0, 1000}[r.Intn(8)], day, sentence(), sentence(), sentence()}
		saved := s.askWith(juniper, putDraft, "application/json", "same-origin", asJSON(map[string]any{"revision": s.stored().Revision, "draft": sent})).draft(t)
		preview := string(saved.Draft)
		if again := s.ask(juniper, getDraft, store.RecapCard{}).draft(t); string(again.Draft) != preview {
			t.Fatalf("read again, the preview is %s, want %s", again.Draft, preview)
		}
		if got := s.recapFor(marlow).body; got != had {
			t.Fatalf("a save changed what a player gets: %s, want %s", got, had)
		}
		// Sending a preview back changes nothing.
		if again := s.askWith(juniper, putDraft, "application/json", "same-origin", `{"revision":`+fmt.Sprint(saved.Revision)+`,"draft":`+preview+`}`).draft(t); string(again.Draft) != preview {
			t.Fatalf("saved again, the draft is %s, want %s", again.Draft, preview)
		}
		var parts map[string]any
		if err := json.Unmarshal(saved.Draft, &parts); err != nil {
			t.Fatal(err)
		}
		var missing []string
		for _, part := range []string{"session", "played_on", "last_decision", "objective", "open_question"} {
			if parts[part] == nil || parts[part] == "" {
				missing = append(missing, part)
			}
		}
		answered := s.ask(juniper, publish, store.RecapCard{})
		got := s.recapFor(marlow).body
		if len(missing) == 0 {
			previewed++
			if answered.status != http.StatusOK || got != `{"recap":`+preview+`}` {
				t.Fatalf("published %s, and a player gets %s, want %s", answered, got, preview)
			}
			continue
		}
		refused++
		if len(missing) > 1 {
			several++
		}
		if answered.status != http.StatusBadRequest || answered.body != asJSON(map[string]any{"code": "incomplete", "missing": missing}) || got != had {
			t.Fatalf("an incomplete draft: %s, want %v missing, and a player gets %s, want %s", answered, missing, got, had)
		}
	}
	if previewed == 0 || refused == 0 || several == 0 {
		t.Errorf("%d published, %d refused, %d of them for more than one part", previewed, refused, several)
	}
}

// The recap is there whatever the server does, a page view starts nothing,
// and the server's status is there whatever the recap does.
func TestRecapAndTheServerAreApart(t *testing.T) {
	s := newRecapSite(t)
	for _, host := range recapHosts {
		s.lanternRoad(store.RecapPublished)
		s.foundry.set(host)
		s.want("Foundry "+host, s.recapFor(marlow), http.StatusOK, shownTo(recapSession11, false))
		for _, who := range append(slices.Clone(recapPeople), recapOwner) {
			for _, route := range slices.Concat([]string{getRecap}, groupRoutes, writerRoutes) {
				s.ask(who, route, recapSession12)
			}
		}
		if got := s.foundry.requests(); len(got) != 0 {
			t.Errorf("Foundry %s: the recap's routes asked the backend for %v", host, got)
		}
		for _, who := range recapPeople {
			s.st.fail = nil
			fine := s.ask(who, getServer, store.RecapCard{})
			s.st.fail = errors.New("the table did not answer")
			failing := s.ask(who, getServer, store.RecapCard{})
			if !reflect.DeepEqual(fine, failing) {
				t.Errorf("Foundry %s, as %s: the status is %s with the recap failing, want %s", host, who, failing, fine)
			}
			if who == marlow && !strings.Contains(fine.body, "https://foundry.example.test/join") {
				t.Errorf("Foundry %s: no join address in %s", host, fine)
			}
		}
		for _, got := range s.foundry.requests() {
			if got != "GET /server" {
				t.Errorf("Foundry %s: a page view asked the backend for %s", host, got)
			}
		}
	}
}

func TestRecapFailureSaysTheSameToEveryone(t *testing.T) {
	s := newRecapSite(t)
	const failure = `{"code":"unavailable","message":"the recap isn't available right now"}`
	s.lanternRoad(store.RecapPublished)
	s.st.fail = errors.New("the table did not answer")
	for _, route := range append([]string{getRecap}, writerRoutes...) {
		for _, who := range []string{juniper, marlow, tamsin, bexley, quill} {
			s.want(who+" "+route, s.ask(who, route, recapSession12), http.StatusServiceUnavailable, failure)
		}
		s.wantCode("okon "+route, s.ask(okon, route, recapSession12), "403 no_access")
		s.wantCode("a Visitor "+route, s.ask(visitor, route, recapSession12), "401 signed_out")
	}
	for _, route := range []string{getGroup, postGroup} {
		s.want("the Owner "+route, s.ask(recapOwner, route, store.RecapCard{}), http.StatusServiceUnavailable, failure)
	}
	for _, route := range []string{getFoundryGroup, postFoundryGroup} {
		for _, who := range recapAdmins {
			s.want(who+" "+route, s.ask(who, route, store.RecapCard{}), http.StatusServiceUnavailable, failure)
		}
		// Anyone else is refused before the recap is read.
		for _, who := range []string{juniper, marlow, bexley, okon, recapOwner} {
			s.wantCode(who+" "+route, s.ask(who, route, store.RecapCard{}), "403 no_access")
		}
	}
	s.st.fail = nil
	s.want("once the recap is back", s.recapFor(marlow), http.StatusOK, shownTo(recapSession11, false))

	s.st.failWrite = errors.New("the table did not answer")
	s.want("a write that fails", s.ask(juniper, putDraft, recapSession11), http.StatusServiceUnavailable, failure)
}

// Requests in a seeded order, by those who write and everyone else, some from a
// page that is behind and some that meet a failing recap. What each person
// should be given is kept here, apart from the store's own rule.
func TestRecapRequestsInAnyOrder(t *testing.T) {
	s := newRecapSite(t)
	r := rand.New(rand.NewSource(2470))
	walked := func(n int, whole bool) store.RecapCard {
		c := store.RecapCard{Session: 1 + n%999, PlayedOn: "2026-12-12", LastDecision: fmt.Sprintf("walk-%d decision", n), OpenQuestion: fmt.Sprintf("walk-%d question", n)}
		if whole {
			c.Objective = fmt.Sprintf("walk-%d objective", n)
		}
		return c
	}
	routes := append([]string{getServer, startsHost, getRecap}, writerRoutes...)
	n, done := 2, map[string]int{}
	for range 150 {
		kind := []store.RecapStanding{store.RecapDraft, store.RecapPublished, store.RecapWithdrawn}[r.Intn(3)]
		s.lanternRoad(store.RecapDraft)
		draft := walked(1, true)
		s.standing(kind, juniper, walked(0, true), draft)
		var given *store.RecapCard
		if kind == store.RecapPublished {
			given = new(walked(0, true))
		}
		for range 12 {
			who := append([]string{juniper, juniper, juniper}, recapPeople...)[r.Intn(3+len(recapPeople))]
			route, sent := routes[r.Intn(len(routes))], walked(n, r.Intn(5) > 0)
			n++
			before := s.stored()
			revision := before.Revision
			if r.Intn(8) == 0 {
				revision--
			}
			if r.Intn(7) == 0 {
				s.st.fail = errors.New("the table did not answer")
			}
			got := s.askAt(who, route, revision, sent)
			failed := s.st.fail != nil
			s.st.fail = nil

			writes := slices.Contains(writerRoutes, route)
			switch {
			case !slices.Contains(recapWriters, who):
				if route != getRecap && strings.Contains(got.body, "walk-") {
					t.Fatalf("%s as %s carries card text: %s", route, who, got)
				}
			case failed && (writes || route == getRecap):
				done["failed"]++
				s.wantCode(route, got, "503 unavailable")
			case !writes:
			case route != getDraft && revision != before.Revision:
				done["behind"]++
				s.wantCode(route, got, "409 conflict")
			case route == publish && draft.Objective == "":
				done["incomplete"]++
				s.want(route, got, http.StatusBadRequest, `{"code":"incomplete","missing":["objective"]}`)
			case route == withdraw && given == nil:
				s.wantCode(route, got, "409 not_published")
			default:
				done[route]++
				done[who]++
				switch route {
				case putDraft:
					draft = sent
				case publish:
					given, kind = new(draft), store.RecapPublished
				case withdraw:
					given, kind = nil, store.RecapWithdrawn
				}
				out := got.draft(t)
				if string(out.Draft) != asJSON(cardBody(draft)) || out.Standing.Kind != string(kind) || (out.Standing.At == nil) != (kind == store.RecapDraft) || out.Changed != (given != nil && *given != draft) {
					t.Fatalf("%s: %s, want the draft %+v, %s", route, got, draft, kind)
				}
			}
			for _, reader := range recapPeople {
				answer := s.recapFor(reader)
				switch reader {
				case okon:
					s.wantCode("okon", answer, "403 no_access")
				case visitor:
					s.wantCode("a Visitor", answer, "401 signed_out")
				case tamsin, quill:
					want := noRecapAdmin
					if given != nil {
						want = shownToAdmin(*given)
					}
					s.want(reader+" after "+route, answer, http.StatusOK, want)
				default:
					want := noRecap
					if reader == juniper {
						want = `{"recap":null,"writer":true}`
					}
					if given != nil && reader != bexley {
						want = shownTo(*given, reader == juniper)
					}
					s.want(reader+" after "+route, answer, http.StatusOK, want)
				}
			}
			// Beside the draft, the record has the published card and no other.
			after := s.stored()
			if !reflect.DeepEqual(after.Shown, given) || after.Draft != draft {
				t.Fatalf("after %s the store keeps %+v", route, after)
			}
			if t.Failed() {
				return
			}
		}
	}
	for _, each := range slices.Concat([]string{"failed", "behind", "incomplete"}, writerRoutes, recapWriters) {
		if done[each] == 0 {
			t.Errorf("no request was %s", each)
		}
	}
}

// One invented person in every mix of grants, group, second group, writer,
// standing, host and failure: 768 of them, each asking every route. The
// model lets a card stand published when its writer can't write. The site
// withdraws it (decision 2), so each mix is reached the way a site reaches
// it: the card is published with Foundry alone, then the place goes, then the
// grants change. A card that went down with the place stays down when its
// writer becomes a Foundry Admin.
func TestRecapInEveryMix(t *testing.T) {
	const subject, other = "subject@example.test", "other@example.test"
	const shownMark, draftMark, sentMark, secondMark = "shown-7f3a", "draft-91c2", "sent-0d5e", "second-4b8d"
	marked := func(mark string, session int) store.RecapCard {
		return store.RecapCard{Session: session, PlayedOn: "2026-12-12", LastDecision: mark + " decision", Objective: mark + " objective", OpenQuestion: mark + " question"}
	}
	s := newRecapSite(t)
	mixes, drafts, shown := 0, 0, 0
	for _, grants := range [][]string{{}, {"foundry"}, {"foundry-admin"}, {"foundry", "foundry-admin"}} {
		for bits := range 16 {
			inGroup, inSecond, designated, failing := bits&1 != 0, bits&2 != 0, bits&4 != 0, bits&8 != 0
			for _, kind := range []store.RecapStanding{store.RecapDraft, store.RecapPublished, store.RecapWithdrawn} {
				for _, host := range recapHosts {
					mixes++
					holds := slices.Contains(grants, "foundry")
					admin := holds && slices.Contains(grants, "foundry-admin")
					named := designated && inGroup && holds
					reads := inGroup && holds || admin
					writes := named || admin
					published := kind == store.RecapPublished && (named || !designated)
					as := func(card *store.RecapCard) string {
						switch {
						case card != nil && admin:
							return shownToAdmin(*card)
						case card != nil:
							return shownTo(*card, writes)
						case admin:
							return noRecapAdmin
						case writes:
							return `{"recap":null,"writer":true}`
						}
						return noRecap
					}
					mix := fmt.Sprintf("%v, in the group %t, in the second %t, writer %t, %s, Foundry %s, failing %t", grants, inGroup, inSecond, designated, kind, host, failing)
					build := func() {
						s.people(map[string][]string{recapOwner: {"lobby-admin"}, subject: {"foundry"}, other: {"foundry"}})
						writer := other
						if designated {
							writer = subject
						}
						s.setGroup(store.RecapGroup, writer, subject, other)
						s.standing(kind, writer, marked(shownMark, 11), marked(draftMark, 12))
						if inSecond {
							s.setGroup("second", subject, subject)
							ctx, by := context.Background(), place(subject)
							r := s.kept(s.st.SaveFoundryRecapDraft(ctx, by, s.st.StoredFoundryRecap("second"), marked(secondMark, 13)))
							s.kept(s.st.PublishFoundryRecap(ctx, by, r, time.Now()))
						}
						if !inGroup {
							s.setGroup(store.RecapGroup, writer, other)
						}
						read, err := s.st.GetMember(context.Background(), subject)
						if err != nil {
							t.Fatal(err)
						}
						next := read
						next.Tools = grants
						if err := s.st.ReplaceMember(context.Background(), read, next); err != nil {
							t.Fatal(err)
						}
						s.foundry.set(host)
						if failing {
							s.st.fail = errors.New("the table did not answer")
						}
					}
					for _, route := range slices.Concat([]string{getServer, startsHost, getRecap}, groupRoutes, writerRoutes) {
						build()
						before := s.stored()
						got := s.ask(subject, route, marked(sentMark, 13))
						ofGroup := route == getFoundryGroup || route == postFoundryGroup
						if route == postFoundryGroup {
							got = s.post(subject, recap.FoundryGroupPath, map[string]any{"revision": before.Revision, "name": "Bell Road", "members": []string{other}, "writer": other})
						}
						if strings.Contains(got.body, draftMark) {
							if drafts++; !writes || ofGroup {
								t.Errorf("%s: %s gave the draft to someone it is not for: %s", mix, route, got)
							}
						}
						if strings.Contains(got.body, shownMark) {
							if shown++; !reads || !published || ofGroup {
								t.Errorf("%s: %s gave the published card to someone it is not for: %s", mix, route, got)
							}
						}
						never := []string{secondMark, "owner@"}
						if !admin || !ofGroup {
							never = append(never, "Lantern Road", "Bell Road", "example.test\"", other)
						}
						for _, never := range never {
							if strings.Contains(got.body, never) {
								t.Errorf("%s: %s answered with %q: %s", mix, route, never, got)
							}
						}
						changes := !failing && (writes && slices.Contains(writerRoutes, route) && route != getDraft || admin && route == postFoundryGroup)
						if !changes && !reflect.DeepEqual(s.stored(), before) {
							t.Errorf("%s: %s changed the recap", mix, route)
						}
						if route != getServer && route != startsHost && len(s.foundry.requests()) != 0 {
							t.Errorf("%s: %s asked the backend for %v", mix, route, s.foundry.requests())
						}
						if route == startsHost && !slices.Contains(grants, "foundry-admin") && (got.status != http.StatusForbidden || len(s.foundry.requests()) != 0) {
							t.Errorf("%s: a start without Foundry Admin: %s", mix, got)
						}
						switch {
						case route == getGroup || route == postGroup || ofGroup && !admin:
							s.wantCode(mix+": "+route, got, "403 no_access")
						case route == getServer || route == startsHost:
						case !holds:
							s.wantCode(mix+": "+route, got, "403 no_access")
						case failing:
							s.wantCode(mix+": "+route, got, "503 unavailable")
						case ofGroup:
							want := groupAnswer{Name: "Lantern Road", Members: []string{other}, Writer: other, Published: published, Draft: true,
								Revision: before.Revision, Campaigns: []string{}, Roster: &[]string{other, subject}}
							if route == postFoundryGroup {
								// The other player is the writer now, or still.
								want.Name, want.Revision = "Bell Road", before.Revision+1
								want.Published, want.Draft = published && !designated, !designated
							} else {
								if inGroup {
									want.Members = []string{other, subject}
								}
								if designated {
									want.Writer = subject
								}
							}
							s.want(mix+": "+route, got, http.StatusOK, asJSON(want))
						case route == getRecap:
							var card *store.RecapCard
							if reads && published {
								card = new(marked(shownMark, 11))
							}
							s.want(mix, got, http.StatusOK, as(card))
						case !writes:
							s.wantCode(mix+": "+route, got, "403 no_access")
						case route == withdraw && !published:
							s.wantCode(mix+": "+route, got, "409 not_published")
						default:
							kept := marked(draftMark, 12)
							if route == putDraft {
								kept = marked(sentMark, 13)
							}
							if out := got.draft(t); string(out.Draft) != asJSON(cardBody(kept)) {
								t.Errorf("%s: %s answered the writer %s", mix, route, got)
							}
						}

						// Then the group's other player asks, with the recap back.
						s.st.fail = nil
						otherWrites := !designated || changes && route == postFoundryGroup
						up, card := published, marked(shownMark, 11)
						switch {
						case changes && route == publish:
							up, card = true, marked(draftMark, 12)
						case changes && route == withdraw, changes && route == postFoundryGroup && designated:
							up = false
						}
						want := noRecap
						if up {
							want = shownTo(card, otherWrites)
						} else if otherWrites {
							want = `{"recap":null,"writer":true}`
						}
						s.want(mix+": then the other player, after "+route, s.recapFor(other), http.StatusOK, want)
						if t.Failed() {
							return
						}
					}
				}
			}
		}
	}
	if mixes != 768 || drafts == 0 || shown == 0 {
		t.Errorf("%d mixes, the draft in %d answers and the published card in %d", mixes, drafts, shown)
	}
}

func (s *recapSite) post(who, path string, body any) recapAnswer {
	s.t.Helper()
	return s.askWith(who, "POST "+path, "application/json", "same-origin", asJSON(body))
}

func (s *recapSite) changeGroup(name string, emails []string, writer string) recapAnswer {
	s.t.Helper()
	return s.post(recapOwner, recap.GroupPath, map[string]any{"revision": s.stored().Revision, "name": name, "members": emails, "writer": writer})
}

// changeFoundryGroup is changeGroup on the Foundry page, by an admin who is
// outside the group.
func (s *recapSite) changeFoundryGroup(name string, emails []string, writer string) recapAnswer {
	s.t.Helper()
	return s.post(quill, recap.FoundryGroupPath, map[string]any{"revision": s.stored().Revision, "name": name, "members": emails, "writer": writer})
}

// grant gives or takes a Member's grant through Lobby Admin.
func (s *recapSite) grant(email, tool string, granted bool) {
	s.t.Helper()
	if got := s.post(recapOwner, members.GrantPath, map[string]any{"email": email, "tool": tool, "granted": granted}); got.status != http.StatusOK {
		s.t.Fatalf("%s to %t for %s: %s", tool, granted, email, got)
	}
}

func (s *recapSite) remove(email string) {
	s.t.Helper()
	if got := s.post(recapOwner, members.RemovePath, map[string]any{"email": email}); got.status != http.StatusOK {
		s.t.Fatalf("removing %s: %s", email, got)
	}
}

// The events of decision 2, each through the way the site is asked for it.
func TestRecapIsWithdrawnWithItsWriter(t *testing.T) {
	everyone := []string{juniper, marlow, tamsin}
	s := newRecapSite(t)
	for name, c := range map[string]struct {
		do        func() recapAnswer
		keepDraft bool
		writer    string // who the record then names
	}{
		"the Owner names another writer": {func() recapAnswer { return s.changeGroup("Lantern Road", everyone, tamsin) }, false, tamsin},
		"the Owner names no writer":      {func() recapAnswer { return s.changeGroup("Lantern Road", everyone, "") }, false, ""},
		"the Owner takes the writer out of the group": {func() recapAnswer {
			return s.changeGroup("Lantern Road", []string{marlow, tamsin}, juniper)
		}, true, juniper},
		"a Foundry Admin names another writer": {func() recapAnswer { return s.changeFoundryGroup("Lantern Road", everyone, tamsin) }, false, tamsin},
		"a Foundry Admin names no writer":      {func() recapAnswer { return s.changeFoundryGroup("Lantern Road", everyone, "") }, false, ""},
		"a Foundry Admin takes the writer out of the group": {func() recapAnswer {
			return s.changeFoundryGroup("Lantern Road", []string{marlow, tamsin}, juniper)
		}, true, juniper},
		"Lobby Admin takes Foundry from the writer": {func() recapAnswer {
			return s.post(recapOwner, members.GrantPath, map[string]any{"email": juniper, "tool": "foundry", "granted": false})
		}, true, juniper},
		"Lobby Admin removes the writer": {func() recapAnswer { return s.post(recapOwner, members.RemovePath, map[string]any{"email": juniper}) }, false, ""},
	} {
		t.Run(name, func(t *testing.T) {
			s.lanternRoad(store.RecapPublished)
			was := s.stored()
			if got := c.do(); got.status != http.StatusOK || strings.Contains(got.body, "brass key") {
				t.Fatalf("the change: %s", got)
			}
			now := s.stored()
			draft := store.RecapCard{}
			if c.keepDraft {
				draft = recapSession12
			}
			if now.Shown != nil || now.Draft != draft || now.Writer.Email != c.writer || now.Standing() != store.RecapWithdrawn || now.Revision != was.Revision+1 {
				t.Errorf("the store keeps %+v, want the draft %+v and the writer %q", now, draft, c.writer)
			}
			for _, who := range []string{marlow, bexley} {
				s.want(who, s.recapFor(who), http.StatusOK, noRecap)
			}
			if got := s.recapFor(juniper); strings.Contains(got.body, "writer") || strings.Contains(got.body, "brass key") {
				t.Errorf("the writer that was: %s", got)
			}
			if got := s.ask(juniper, getDraft, store.RecapCard{}); got.status == http.StatusOK {
				t.Errorf("the writer that was reads the draft: %s", got)
			}
			if c.writer == tamsin {
				if out := s.ask(tamsin, getDraft, store.RecapCard{}).draft(t); string(out.Draft) != asJSON(cardBody(store.RecapCard{})) || out.Standing.Kind != "withdrawn" {
					t.Errorf("the next writer starts from %+v", out)
				}
			}
		})
	}
}

func TestRecapStaysWithdrawnWhenFoundryComesBack(t *testing.T) {
	s := newRecapSite(t)
	s.lanternRoad(store.RecapPublished)
	for _, granted := range []bool{false, true} {
		if got := s.post(recapOwner, members.GrantPath, map[string]any{"email": juniper, "tool": "foundry", "granted": granted}); got.status != http.StatusOK {
			t.Fatal(got)
		}
		s.want("a player", s.recapFor(marlow), http.StatusOK, noRecap)
	}
	s.want("the writer", s.recapFor(juniper), http.StatusOK, `{"recap":null,"writer":true}`)
	out := s.ask(juniper, getDraft, store.RecapCard{}).draft(t)
	if out.Standing.Kind != "withdrawn" || out.Changed || string(out.Draft) != asJSON(cardBody(recapSession12)) {
		t.Errorf("the writer finds %+v", out)
	}
}

// Foundry that came with Foundry Admin can't be taken alone (#356). So the
// writer's card stays up until the admin Tool is taken, and Foundry after it.
func TestRecapStaysUpWhileFoundryComesWithFoundryAdmin(t *testing.T) {
	s := newRecapSite(t)
	s.lanternRoad(store.RecapPublished)
	grant := func(tool string, granted bool) recapAnswer {
		return s.post(recapOwner, members.GrantPath, map[string]any{"email": juniper, "tool": tool, "granted": granted})
	}
	card := shownTo(recapSession11, false)
	was := s.stored().Revision
	if got := grant("foundry-admin", true); got.status != http.StatusOK {
		t.Fatal(got)
	}
	s.wantCode("taking Foundry while Foundry Admin is held", grant("foundry", false), "409 included")
	s.want("a player, after the refusal", s.recapFor(marlow), http.StatusOK, card)
	if got := grant("foundry-admin", false); got.status != http.StatusOK {
		t.Fatal(got)
	}
	s.want("a player, with Foundry Admin taken", s.recapFor(marlow), http.StatusOK, card)
	if now := s.stored(); now.Standing() != store.RecapPublished || now.Revision != was {
		t.Errorf("the store keeps %+v, want the card still published at revision %d", now, was)
	}
	if got := grant("foundry", false); got.status != http.StatusOK {
		t.Fatal(got)
	}
	s.want("a player, with Foundry taken", s.recapFor(marlow), http.StatusOK, noRecap)
}

// A removal that stopped after its mark: the store still has the card, and
// nobody can read it.
func TestRecapIsGoneFromTheRemovalsMark(t *testing.T) {
	s := newRecapSite(t)
	s.lanternRoad(store.RecapPublished)
	s.st.FailCleanup(errors.New("the table did not answer"))
	if got := s.post(recapOwner, members.RemovePath, map[string]any{"email": juniper}); got.status == http.StatusOK {
		t.Fatalf("the removal finished: %s", got)
	}
	if s.stored().Shown == nil {
		t.Fatal("the cleanup ran")
	}
	for _, who := range []string{marlow, bexley} {
		s.want(who, s.recapFor(who), http.StatusOK, noRecap)
	}
	for _, who := range recapAdmins {
		s.want(who, s.recapFor(who), http.StatusOK, noRecapAdmin)
	}
	s.wantCode("the writer being removed", s.recapFor(juniper), "401 signed_out")
	var group struct {
		Published bool
		Writer    string
		Members   []string
	}
	if got := s.ask(recapOwner, getGroup, store.RecapCard{}); json.Unmarshal([]byte(got.body), &group) != nil || group.Published || group.Writer != "" || slices.Contains(group.Members, juniper) {
		t.Errorf("the Owner's answer: %s", got)
	}
	s.st.FailCleanup(nil)
	if got := s.post(recapOwner, members.RemovePath, map[string]any{"email": juniper}); got.status != http.StatusOK {
		t.Fatalf("the removal, again: %s", got)
	}
	if now := s.stored(); now.Shown != nil || now.Draft != (store.RecapCard{}) || now.Writer != (store.RecapMember{}) || slices.Contains(now.Members, place(juniper)) {
		t.Errorf("after the cleanup the store keeps %+v", now)
	}
}

// A player's access ends while their request is on its way, and only then
// does the writer publish the next card. The request passed its access check
// before both, and it still answers as the next request does.
func TestRecapPublishedAfterAccessEndedStaysFromARequestOnItsWay(t *testing.T) {
	for name, c := range map[string]struct {
		end  func(s *recapSite)
		want string
	}{
		"the Owner takes foundry from the player": {func(s *recapSite) {
			if got := s.post(recapOwner, members.GrantPath, map[string]any{"email": marlow, "tool": "foundry", "granted": false}); got.status != http.StatusOK {
				s.t.Fatalf("taking foundry away: %s", got)
			}
		}, "403 no_access"},
		"the player's removal is marked and goes no further": {func(s *recapSite) {
			s.st.FailCleanup(errors.New("the table did not answer"))
			if got := s.post(recapOwner, members.RemovePath, map[string]any{"email": marlow}); got.status == http.StatusOK {
				s.t.Fatalf("the removal finished: %s", got)
			}
		}, "401 signed_out"},
	} {
		t.Run(name, func(t *testing.T) {
			s := newRecapSite(t)
			s.lanternRoad(store.RecapWithdrawn)
			s.want("before, with nothing published", s.recapFor(marlow), http.StatusOK, noRecap)
			s.st.beforeRead = func() {
				c.end(s)
				if got := s.ask(juniper, publish, store.RecapCard{}); got.status != http.StatusOK {
					t.Fatalf("publishing session 12: %s", got)
				}
			}
			onItsWay := s.recapFor(marlow)
			if now := s.stored(); now.Shown == nil || *now.Shown != recapSession12 {
				t.Fatalf("session 12 was not published: %+v", now)
			}
			s.wantCode("the request on its way", onItsWay, c.want)
			if strings.Contains(onItsWay.body, "Hollow Bell") {
				t.Errorf("a card published after the player's access ended went to the player: %s", onItsWay)
			}
			s.wantCode("the next request", s.recapFor(marlow), c.want)
			s.want("another player", s.recapFor(tamsin), http.StatusOK, shownToAdmin(recapSession12))
		})
	}
}

// The Owner takes foundry from someone and only then gives them a place in
// the group, while their request is on its way. They never held both at one
// moment, so the request gives them no text.
func TestRecapAccessThatNeverHeldAtOnceReadsNothing(t *testing.T) {
	s := newRecapSite(t)
	withoutFoundry := func(email string) {
		t.Helper()
		if got := s.post(recapOwner, members.GrantPath, map[string]any{"email": email, "tool": "foundry", "granted": false}); got.status != http.StatusOK {
			t.Fatalf("taking foundry from %s: %s", email, got)
		}
	}
	group := func(emails ...string) {
		t.Helper()
		if got := s.changeGroup("Lantern Road", emails, juniper); got.status != http.StatusOK {
			t.Fatalf("changing the group: %s", got)
		}
	}

	s.lanternRoad(store.RecapPublished)
	s.st.beforeRead = func() {
		withoutFoundry(bexley)
		group(juniper, marlow, tamsin, okon, bexley)
	}
	card := s.recapFor(bexley)
	if now := s.stored(); now.Shown == nil || !slices.Contains(now.Members, place(bexley)) {
		t.Fatalf("the card is not up with a place for the asker: %+v", now)
	}
	s.wantCode("the card, for a new place without foundry", card, "403 no_access")
	if strings.Contains(card.body, "brass key") {
		t.Errorf("the card went to someone who never held foundry and a place at once: %s", card)
	}

	s.lanternRoad(store.RecapPublished)
	group(marlow, tamsin, okon)
	if now := s.stored(); now.Shown != nil || now.Draft != recapSession12 || now.Writer != place(juniper) {
		t.Fatalf("the writer without a place does not keep the draft alone: %+v", now)
	}
	s.st.beforeRead = func() {
		withoutFoundry(juniper)
		group(juniper, marlow, tamsin, okon)
	}
	draft := s.ask(juniper, getDraft, store.RecapCard{})
	if now := s.stored(); now.Draft != recapSession12 || !slices.Contains(now.Members, place(juniper)) {
		t.Fatalf("the draft is not kept with a place for the writer: %+v", now)
	}
	s.wantCode("the draft, for a place given back without foundry", draft, "403 no_access")
	if strings.Contains(draft.body, "Sister Avel") {
		t.Errorf("the draft went to someone who never held foundry and a place at once: %s", draft)
	}
}

// What a change itself refuses comes last. A publish or a withdrawal that the
// record as read would refuse answers a conflict when another change got in
// first, and refuses a writer who lost the grant meanwhile.
func TestRecapRefusalsOfTheChangeItselfComeLast(t *testing.T) {
	s := newRecapSite(t)
	ctx := context.Background()
	unfinished := recapSession12
	unfinished.Objective = ""
	losesFoundry := func() {
		read, _ := s.st.GetMember(ctx, juniper)
		without := read
		without.Tools = nil
		if err := s.st.ReplaceMember(ctx, read, without); err != nil {
			t.Fatal(err)
		}
	}
	for route, c := range map[string]struct {
		refusal string
		first   func()
	}{
		withdraw: {"409 not_published", func() {
			s.kept(s.st.Memory.PublishFoundryRecap(ctx, place(juniper), s.stored(), time.Now()))
		}},
		publish: {"400 incomplete", func() {
			s.kept(s.st.Memory.SaveFoundryRecapDraft(ctx, place(juniper), s.stored(), recapSession12))
		}},
	} {
		start := func() {
			s.lanternRoad(store.RecapWithdrawn)
			if route == publish {
				s.kept(s.st.Memory.SaveFoundryRecapDraft(ctx, place(juniper), s.stored(), unfinished))
			}
		}
		start()
		s.wantCode(route+" that the record refuses", s.ask(juniper, route, store.RecapCard{}), c.refusal)

		start()
		s.st.afterRead = c.first
		was := s.stored().Revision
		s.wantCode(route+" after another change", s.ask(juniper, route, store.RecapCard{}), "409 conflict")
		if now := s.stored(); now.Revision != was+1 {
			t.Errorf("%s: the change that got in first is not what the store keeps: %+v", route, now)
		}

		// Losing the grant moves the revision. The refused change writes nothing.
		start()
		s.st.afterRead = losesFoundry
		kept := s.stored()
		kept.Revision++
		s.wantCode(route+" after losing the grant", s.ask(juniper, route, store.RecapCard{}), "403 no_access")
		if now := s.stored(); !reflect.DeepEqual(now, kept) {
			t.Errorf("%s: a refused change was written: %+v, want %+v", route, now, kept)
		}
	}
}

func TestRecapPlaceDoesNotPassToALaterInvitation(t *testing.T) {
	s := newRecapSite(t)
	for name, invite := range map[string]func(email string){
		// The site's own way, which cleans the group up.
		"removed and invited again": func(email string) {
			if got := s.post(recapOwner, members.RemovePath, map[string]any{"email": email}); got.status != http.StatusOK {
				t.Fatalf("the removal: %s", got)
			}
			if got := s.post(recapOwner, members.AddPath, map[string]any{"email": email, "tools": []string{"foundry"}}); got.status != http.StatusOK {
				t.Fatalf("the invitation: %s", got)
			}
		},
		// A record that still names the earlier membership.
		"the record names the earlier invitation": func(email string) {
			if err := s.st.PutMember(context.Background(), store.Member{Email: email, Tools: []string{"foundry"}, Generation: "second"}); err != nil {
				t.Fatal(err)
			}
		},
	} {
		s.lanternRoad(store.RecapPublished)
		invite(marlow)
		s.signIn(marlow)
		s.want(name+", a player", s.recapFor(marlow), http.StatusOK, noRecap)
		s.want(name+", another player keeps the card", s.recapFor(tamsin), http.StatusOK, shownToAdmin(recapSession11))

		invite(juniper)
		s.signIn(juniper)
		s.want(name+", the writer", s.recapFor(juniper), http.StatusOK, noRecap)
		for _, route := range writerRoutes {
			s.wantCode(name+", the writer "+route, s.ask(juniper, route, recapSession11), "403 no_access")
		}
		s.want(name+", the card went with its writer", s.recapFor(tamsin), http.StatusOK, noRecapAdmin)
		if got := s.ask(recapOwner, getGroup, store.RecapCard{}).body; strings.Contains(got, marlow) || strings.Contains(got, juniper) || !strings.Contains(got, `"writer":""`) {
			t.Errorf("%s: the Owner's answer names a membership that ended: %s", name, got)
		}
	}
}

func TestRecapOwnerNamesTheGroup(t *testing.T) {
	s := newRecapSite(t)
	s.lanternRoad(store.RecapPublished)
	revision := s.stored().Revision
	s.want("the group", s.ask(recapOwner, getGroup, store.RecapCard{}), http.StatusOK,
		fmt.Sprintf(`{"name":"Lantern Road","members":["%s","%s","%s","%s"],"writer":"%s","published":true,"draft":true,"revision":%d,"campaign":null,"campaigns":[]}`, juniper, marlow, okon, tamsin, juniper, revision))

	// Addresses are read as sign-in reads them, once each, and the name is tidied.
	got := s.changeGroup("  The \n Hollow   Bell "+strings.Repeat("x", 80), []string{"  Tamsin@Example.test ", juniper, tamsin}, "JUNIPER@example.test")
	s.want("a change", got, http.StatusOK,
		fmt.Sprintf(`{"name":"The Hollow Bell %s","members":["%s","%s"],"writer":"%s","published":true,"draft":true,"revision":%d,"campaign":null,"campaigns":[]}`, strings.Repeat("x", 44), juniper, tamsin, juniper, revision+1))
	s.want("a player who left the group", s.recapFor(marlow), http.StatusOK, noRecap)
	s.want("a player who stays", s.recapFor(tamsin), http.StatusOK, shownToAdmin(recapSession11))

	// A writer may be outside the group and without Foundry.
	s.want("nobody in the group", s.changeGroup("", []string{}, okon), http.StatusOK,
		fmt.Sprintf(`{"name":"","members":[],"writer":"%s","published":false,"draft":false,"revision":%d,"campaign":null,"campaigns":[]}`, okon, revision+2))
	s.wantCode("that writer", s.ask(okon, getDraft, store.RecapCard{}), "403 no_access")

	s.people(map[string][]string{recapOwner: {"lobby-admin"}})
	s.want("a site with no recap", s.ask(recapOwner, getGroup, store.RecapCard{}), http.StatusOK, `{"name":"","members":[],"writer":"","published":false,"draft":false,"revision":0,"campaign":null,"campaigns":[]}`)
	s.want("its first change", s.changeGroup("Lantern Road", nil, ""), http.StatusBadRequest, `{"code":"bad_request","message":"the change couldn't be read"}`)
	s.want("its first change", s.changeGroup("Lantern Road", []string{recapOwner}, ""), http.StatusOK,
		fmt.Sprintf(`{"name":"Lantern Road","members":["%s"],"writer":"","published":false,"draft":false,"revision":1,"campaign":null,"campaigns":[]}`, recapOwner))
}

func TestRecapOwnerCanNameOnlyCurrentMembers(t *testing.T) {
	s := newRecapSite(t)
	s.lanternRoad(store.RecapPublished)
	s.st.FailCleanup(errors.New("the table did not answer"))
	_ = s.st.DeleteMember(context.Background(), bexley)
	before := s.stored()
	for _, unknown := range []string{"nobody@example.test", bexley, "not an address"} {
		s.wantCode(unknown+" as a player", s.changeGroup("Lantern Road", []string{juniper, unknown}, juniper), "404 not_member")
		s.wantCode(unknown+" as the writer", s.changeGroup("Lantern Road", []string{juniper}, unknown), "404 not_member")
	}
	s.wantCode("a blank address as a player", s.changeGroup("Lantern Road", []string{juniper, ""}, juniper), "404 not_member")
	if after := s.stored(); !reflect.DeepEqual(after, before) {
		t.Errorf("a refused change was written: %+v", after)
	}
}

// Every changing route refuses another site before anything else but who is
// asking, then someone who can't write, then the body.
func TestRecapRefusalsComeInOrder(t *testing.T) {
	s := newRecapSite(t)
	changes := map[string]string{putDraft: juniper, publish: juniper, withdraw: juniper, postGroup: recapOwner, postFoundryGroup: quill}
	for route, who := range changes {
		s.lanternRoad(store.RecapPublished)
		before := s.stored()
		whole := asJSON(map[string]any{"revision": before.Revision, "draft": cardBody(recapSession11), "name": "", "members": []string{}, "writer": ""})
		s.st.fail = errors.New("the table did not answer")
		for _, from := range []string{"cross-site", "same-site", "none"} {
			s.wantCode(route+" from another site", s.askWith(who, route, "text/plain", from, "not JSON"), "403 cross_site")
		}
		s.wantCode(route+" from another site, signed out", s.askWith(visitor, route, "text/plain", "cross-site", "not JSON"), "401 signed_out")
		s.wantCode(route+" from another site, without the grant", s.askWith(okon, route, "text/plain", "cross-site", "not JSON"), "403 no_access")
		s.st.fail = nil
		s.wantCode(route+" from another site, whole", s.askWith(who, route, "application/json", "cross-site", whole), "403 cross_site")
		if route != postGroup {
			s.wantCode(route+" by a player, unreadable", s.askWith(marlow, route, "text/plain", "same-origin", "not JSON"), "403 no_access")
		}

		s.wantCode(route+" without JSON", s.askWith(who, route, "text/plain", "same-origin", whole), "415 bad_request")
		s.wantCode(route+" without a type", s.askWith(who, route, "", "same-origin", whole), "415 bad_request")
		at := fmt.Sprint(before.Revision)
		for _, body := range []string{
			"", "not JSON", "null", "[]", "{}", `{"revision":null}`, `{"revision":"` + at + `"}`, `{"revision":` + at + `.5}`,
			`{"revision":` + at + `,"draft":{},"name":"","members":[],"writer":""} {}`,
			whole[:len(whole)-1] + `,"padding":"` + strings.Repeat("x", 40<<10) + `"}`,
		} {
			s.wantCode(route+" with an unreadable body", s.askWith(who, route, "application/json", "same-origin", body), "400 bad_request")
		}
		if after := s.stored(); !reflect.DeepEqual(after, before) {
			t.Errorf("%s: a refused request changed the recap: %+v", route, after)
		}
		s.wantCode(route+" from a page that is behind", s.askWith(who, route, "application/json", "same-origin", strings.Replace(whole, `"revision":`+at, `"revision":0`, 1)), "409 conflict")
		if got := s.askWith(who, route, "application/json", "", whole); got.status != http.StatusOK {
			t.Errorf("%s: control, the same request from The Lobby: %s", route, got)
		}
	}
	s.lanternRoad(store.RecapPublished)
	for _, draft := range []string{`null`, `"text"`, `[]`, `7`} {
		s.wantCode("a draft that is "+draft, s.askWith(juniper, putDraft, "application/json", "same-origin", fmt.Sprintf(`{"revision":%d,"draft":%s}`, s.stored().Revision, draft)), "400 bad_request")
	}
	for _, part := range []string{`"name"`, `"members"`, `"writer"`} {
		body := strings.Replace(asJSON(map[string]any{"revision": s.stored().Revision, "name": "", "members": []string{}, "writer": ""}), part, `"other"`, 1)
		s.wantCode("the Owner's change without "+part, s.askWith(recapOwner, postGroup, "application/json", "same-origin", body), "400 bad_request")
		s.wantCode("a Foundry Admin's change without "+part, s.askWith(quill, postFoundryGroup, "application/json", "same-origin", body), "400 bad_request")
	}
	s.wantCode("a conflict comes before what the change refuses", s.askAt(juniper, withdraw, 0, store.RecapCard{}), "409 conflict")
}

func TestRecapRefusesWhoLosesARace(t *testing.T) {
	s := newRecapSite(t)
	ctx := context.Background()
	for route, who := range map[string]string{putDraft: juniper, publish: juniper, withdraw: juniper, postGroup: recapOwner, postFoundryGroup: quill} {
		s.lanternRoad(store.RecapPublished)
		s.st.afterRead = func() { s.kept(s.st.Memory.SaveFoundryRecapDraft(ctx, place(juniper), s.stored(), recapSession11)) }
		s.wantCode(route+" after another change", s.ask(who, route, recapSession12), "409 conflict")
		if now := s.stored(); now.Draft != recapSession11 || now.Shown == nil {
			t.Errorf("%s: the later request wrote over the earlier: %+v", route, now)
		}

		s.lanternRoad(store.RecapPublished)
		s.st.afterRead = func() {
			read, _ := s.st.GetMember(ctx, who)
			without := read
			without.Tools = nil
			if err := s.st.ReplaceMember(ctx, read, without); err != nil {
				t.Fatal(err)
			}
		}
		was := s.stored()
		s.wantCode(route+" after losing the grant", s.ask(who, route, recapSession12), "403 no_access")
		if now := s.stored(); now.Draft != was.Draft || !slices.Equal(now.Members, was.Members) || (now.Shown == nil) != (who == juniper) {
			t.Errorf("%s: a request by someone without the grant was written: %+v", route, now)
		}
	}
}

func TestRequestLogKeepsRecapsOut(t *testing.T) {
	s := newRecapSite(t)
	var bodies strings.Builder
	for _, fail := range []error{nil, errors.New("the table did not answer")} {
		for _, who := range append(slices.Clone(recapPeople), recapOwner) {
			s.lanternRoad(store.RecapPublished)
			for _, route := range slices.Concat([]string{getRecap}, groupRoutes, writerRoutes) {
				s.st.fail = fail
				bodies.WriteString(s.ask(who, route, recapSession12).body)
			}
		}
		s.changeGroup("Lantern Road", []string{"nobody@example.test"}, juniper)
		s.changeFoundryGroup("Lantern Road", []string{okon}, juniper)
	}
	s.lanternRoad(store.RecapPublished)
	s.st.failWrite = errors.New("the table did not answer")
	s.ask(juniper, putDraft, recapSession12)
	s.st.failList = errors.New("the table did not answer")
	s.ask(quill, getFoundryGroup, store.RecapCard{})

	out, _ := io.ReadAll(s.logged)
	for _, want := range []string{"path=" + recap.Path + " status=200", "path=" + recap.PublishPath + " status=200", "path=" + recap.GroupPath + " status=200", "path=" + recap.FoundryGroupPath + " status=200", "path=" + recap.FoundryGroupPath + " status=503", "path=" + recap.DraftPath + " status=503"} {
		if !bytes.Contains(out, []byte(want)) {
			t.Errorf("the log lacks %q", want)
		}
	}
	private := []string{"@", "example.test", "Lantern Road", "first", "brass key", "Hollow Bell", "lanterns", "Sister Avel", "2026-12-12", "2026-12-19"}
	for _, each := range private {
		if each != "first" && each != "@" && !strings.Contains(bodies.String(), each) {
			t.Errorf("no answer carried %q, so the log had nothing to keep out", each)
		}
		if i := bytes.Index(out, []byte(each)); i >= 0 {
			t.Errorf("the log carries %q: %s", each, out[max(0, i-200):min(len(out), i+80)])
		}
	}
}

// A Foundry Admin writes beside the named writer, and with no writer named,
// whether or not they have a place in the group.
func TestRecapIsWrittenByFoundryAdminsToo(t *testing.T) {
	s := newRecapSite(t)
	for _, who := range recapAdmins {
		for _, writer := range []string{juniper, ""} {
			what := fmt.Sprintf("%s, with the writer %q", who, writer)
			s.lanternRoad(store.RecapDraft)
			if got := s.changeGroup("Lantern Road", []string{marlow, tamsin}, writer); got.status != http.StatusOK {
				t.Fatal(got)
			}
			if out := s.ask(who, putDraft, recapSession12).draft(t); string(out.Draft) != asJSON(cardBody(recapSession12)) || out.Standing.Kind != "draft" {
				t.Errorf("%s saves %+v", what, out)
			}
			s.want(what+", before the publish", s.recapFor(marlow), http.StatusOK, noRecap)
			s.want(what+", for the admin", s.recapFor(who), http.StatusOK, noRecapAdmin)
			if out := s.ask(who, publish, store.RecapCard{}).draft(t); out.Standing.Kind != "published" {
				t.Errorf("%s publishes %+v", what, out)
			}
			s.want(what+", a player", s.recapFor(marlow), http.StatusOK, shownTo(recapSession12, false))
			s.want(what+", an outsider", s.recapFor(bexley), http.StatusOK, noRecap)
			s.want(what+", the admin", s.recapFor(who), http.StatusOK, shownToAdmin(recapSession12))
			if out := s.ask(who, withdraw, store.RecapCard{}).draft(t); out.Standing.Kind != "withdrawn" {
				t.Errorf("%s withdraws %+v", what, out)
			}
			s.want(what+", withdrawn", s.recapFor(marlow), http.StatusOK, noRecap)
		}
	}
}

// The draft, the card and the group's settings share a revision, so whoever
// is behind is refused, whichever of them the other person changed.
func TestRecapRefusesTheSecondOfTwoWriters(t *testing.T) {
	s := newRecapSite(t)
	for _, pair := range [][2]string{{juniper, quill}, {quill, juniper}, {tamsin, quill}} {
		first, second := pair[0], pair[1]
		for change, do := range map[string]func() recapAnswer{
			"a draft":      func() recapAnswer { return s.ask(first, putDraft, recapSession11) },
			"the settings": func() recapAnswer { return s.changeFoundryGroup("Bell Road", []string{juniper, marlow}, juniper) },
		} {
			s.lanternRoad(store.RecapPublished)
			read := s.ask(second, getDraft, store.RecapCard{}).draft(t).Revision
			if got := do(); got.status != http.StatusOK {
				t.Fatalf("%s by %s: %s", change, first, got)
			}
			saved := s.stored()
			for _, route := range []string{putDraft, publish, withdraw} {
				s.wantCode(second+" "+route+" after "+change+" by "+first, s.askAt(second, route, read, recapSession12), "409 conflict")
			}
			s.wantCode("the settings after "+change, s.askAt(quill, postFoundryGroup, read, store.RecapCard{}), "409 conflict")
			if now := s.stored(); !reflect.DeepEqual(now, saved) {
				t.Errorf("%s wrote over %s by %s: %+v", second, change, first, now)
			}
			again := s.ask(second, getDraft, store.RecapCard{}).draft(t)
			if string(again.Draft) != asJSON(cardBody(saved.Draft)) {
				t.Errorf("%s reads %s, want what %s left", second, again.Draft, first)
			}
			s.askAt(second, putDraft, again.Revision, recapSession12).draft(t)
		}
	}
}

// Decision 6: a card goes down with whoever published it, and with nobody else.
func TestRecapIsWithdrawnWithTheAdminWhoPublishedIt(t *testing.T) {
	s := newRecapSite(t)
	for name, c := range map[string]struct {
		publisher string
		do        func()
		stays     bool
		draftGoes bool
	}{
		"the admin loses Foundry Admin":             {publisher: quill, do: func() { s.grant(quill, "foundry-admin", false) }},
		"the admin is removed":                      {publisher: quill, do: func() { s.remove(quill) }},
		"an admin in the group loses Foundry Admin": {publisher: tamsin, do: func() { s.grant(tamsin, "foundry-admin", false) }},
		"another writer is named": {publisher: quill, do: func() {
			s.changeGroup("Lantern Road", []string{juniper, marlow}, marlow)
		}, draftGoes: true},
		"another admin loses Foundry Admin":                      {publisher: quill, do: func() { s.grant(tamsin, "foundry-admin", false) }, stays: true},
		"the writer loses Foundry":                               {publisher: quill, do: func() { s.grant(juniper, "foundry", false) }, stays: true},
		"the writer published, and an admin loses Foundry Admin": {publisher: juniper, do: func() { s.grant(quill, "foundry-admin", false) }, stays: true},
		"the writer published, and an admin is removed":          {publisher: juniper, do: func() { s.remove(quill) }, stays: true},
	} {
		s.lanternRoad(store.RecapDraft)
		s.ask(c.publisher, publish, store.RecapCard{}).draft(t)
		s.want(name+", before", s.recapFor(marlow), http.StatusOK, shownTo(recapSession12, false))
		c.do()
		want, draft := noRecap, recapSession12
		if c.stays {
			want = shownTo(recapSession12, false)
		}
		if c.draftGoes {
			draft, want = store.RecapCard{}, `{"recap":null,"writer":true}`
		}
		s.want(name+", a player", s.recapFor(marlow), http.StatusOK, want)
		if now := s.stored(); (now.Shown != nil) != c.stays || now.Draft != draft {
			t.Errorf("%s: the store keeps %+v", name, now)
		}
	}

	// The grant that comes back does not bring the card with it.
	s.lanternRoad(store.RecapDraft)
	s.ask(quill, publish, store.RecapCard{}).draft(t)
	s.grant(quill, "foundry-admin", false)
	s.grant(quill, "foundry-admin", true)
	s.want("an admin again", s.recapFor(quill), http.StatusOK, noRecapAdmin)
}

// The group as a Foundry Admin gets it: okon has a place and no Foundry, and
// the Owner has no Foundry either, so neither is in the answer.
func TestRecapFoundryAdminNamesTheGroup(t *testing.T) {
	s := newRecapSite(t)
	s.lanternRoad(store.RecapPublished)
	roster := []string{bexley, juniper, marlow, quill, tamsin}
	want := groupAnswer{Name: "Lantern Road", Members: []string{juniper, marlow, tamsin}, Writer: juniper, Published: true, Draft: true,
		Revision: s.stored().Revision, Campaigns: []string{}, Roster: &roster}
	for _, who := range recapAdmins {
		s.want(who, s.ask(who, getFoundryGroup, store.RecapCard{}), http.StatusOK, asJSON(want))
	}

	got := s.changeFoundryGroup("  The \n Hollow   Bell ", []string{"  Bexley@Example.test ", juniper, bexley}, "JUNIPER@example.test")
	want.Name, want.Members = "The Hollow Bell", []string{bexley, juniper}
	want.Revision++
	s.want("a change", got, http.StatusOK, asJSON(want))
	s.want("a player who was added", s.recapFor(bexley), http.StatusOK, shownTo(recapSession11, false))
	s.want("a player who left", s.recapFor(marlow), http.StatusOK, noRecap)

	// Whoever can't be named is refused in the same words.
	s.lanternRoad(store.RecapPublished)
	s.st.FailCleanup(errors.New("the table did not answer"))
	_ = s.st.DeleteMember(context.Background(), bexley)
	before := s.stored()
	refused := s.changeFoundryGroup("Lantern Road", []string{"nobody@example.test"}, juniper)
	s.wantCode("nobody", refused, "404 not_member")
	for _, unlisted := range []string{okon, recapOwner, bexley, "not an address"} {
		for what, got := range map[string]recapAnswer{
			"a player":   s.changeFoundryGroup("Lantern Road", []string{juniper, unlisted}, juniper),
			"the writer": s.changeFoundryGroup("Lantern Road", []string{juniper}, unlisted),
		} {
			if !reflect.DeepEqual(got, refused) {
				t.Errorf("%s as %s: %s, want %s", unlisted, what, got, refused)
			}
		}
	}
	if after := s.stored(); !reflect.DeepEqual(after, before) {
		t.Errorf("a refused change was written: %+v", after)
	}
}

// A place or a writer without Foundry is not in a Foundry Admin's answer, so
// a save made from that answer keeps them, and the draft with them.
func TestRecapFoundryAdminKeepsWhoTheyAreNotShown(t *testing.T) {
	s := newRecapSite(t)
	untold := func(what string, got recapAnswer, hidden ...string) groupAnswer {
		t.Helper()
		var out groupAnswer
		if err := json.Unmarshal([]byte(got.body), &out); err != nil || got.status != http.StatusOK || out.Roster == nil {
			t.Fatalf("%s: %s", what, got)
		}
		for _, email := range hidden {
			if strings.Contains(got.body, email) {
				t.Errorf("%s names %s: %s", what, email, got)
			}
		}
		return out
	}
	holdsPlaces := func(what string, emails ...string) {
		t.Helper()
		var now []string
		for _, m := range s.stored().Members {
			now = append(now, m.Email)
		}
		if slices.Sort(now); !slices.Equal(now, emails) {
			t.Errorf("%s: the group is %v, want %v", what, now, emails)
		}
	}

	s.lanternRoad(store.RecapPublished)
	s.grant(juniper, "foundry", false)
	form := untold("the settings", s.ask(quill, getFoundryGroup, store.RecapCard{}), juniper, okon)
	if form.Writer != "" || !form.Draft || !slices.Equal(form.Members, []string{marlow, tamsin}) {
		t.Errorf("the settings: %+v", form)
	}
	form = untold("a new name", s.changeFoundryGroup("Bell Road", form.Members, form.Writer), juniper, okon)
	holdsPlaces("a new name", juniper, marlow, okon, tamsin)
	if now := s.stored(); now.Name != "Bell Road" || now.Writer != place(juniper) || now.Draft != recapSession12 {
		t.Errorf("a new name: the store keeps %+v", now)
	}
	untold("a player taken out", s.changeFoundryGroup("Bell Road", []string{tamsin}, form.Writer), juniper, okon)
	holdsPlaces("a player taken out", juniper, okon, tamsin)
	s.grant(juniper, "foundry", true)
	if out := s.ask(juniper, getDraft, store.RecapCard{}).draft(t); string(out.Draft) != asJSON(cardBody(recapSession12)) {
		t.Errorf("the writer comes back to %+v", out)
	}

	// Naming someone is a change of writer, whoever it was before.
	s.grant(juniper, "foundry", false)
	untold("another writer", s.changeFoundryGroup("Bell Road", []string{tamsin}, tamsin), juniper, okon)
	holdsPlaces("another writer", juniper, okon, tamsin)
	if now := s.stored(); now.Writer != place(tamsin) || now.Draft != (store.RecapCard{}) {
		t.Errorf("another writer: the store keeps %+v", now)
	}

	// A writer with no place is kept as that and given none.
	s.lanternRoad(store.RecapDraft)
	s.changeGroup("Lantern Road", []string{marlow}, okon)
	untold("a writer outside the group", s.changeFoundryGroup("Bell Road", []string{marlow, bexley}, ""), okon)
	holdsPlaces("a writer outside the group", bexley, marlow)
	if now := s.stored(); now.Writer != place(okon) {
		t.Errorf("a writer outside the group: the store keeps %+v", now)
	}

	// A place whose invitation ended is no Member's, so it goes as it does
	// when the Owner saves.
	s.lanternRoad(store.RecapDraft)
	if err := s.st.PutMember(context.Background(), store.Member{Email: okon, Tools: []string{"minecraft"}, Generation: "second"}); err != nil {
		t.Fatal(err)
	}
	s.changeFoundryGroup("Bell Road", []string{juniper, marlow}, juniper)
	holdsPlaces("an invitation that ended", juniper, marlow)
}

// Settings read while someone in the group has no Foundry don't show them, so
// a save made from that read once they have it again would drop them.
func TestRecapRefusesSettingsReadBeforeFoundryCameBack(t *testing.T) {
	s := newRecapSite(t)
	settings := func() groupAnswer {
		t.Helper()
		var out groupAnswer
		if got := s.ask(quill, getFoundryGroup, store.RecapCard{}); got.status != http.StatusOK || json.Unmarshal([]byte(got.body), &out) != nil {
			t.Fatalf("the settings: %s", got)
		}
		return out
	}
	save := func(form groupAnswer) recapAnswer {
		t.Helper()
		return s.post(quill, recap.FoundryGroupPath, map[string]any{"revision": form.Revision, "name": "Bell Road", "members": form.Members, "writer": form.Writer, "campaign": form.Campaign})
	}
	loses := func(who string) { s.grant(who, "foundry", false) }
	neverHad := func(string) {}
	invitedAgain := func(who string) {
		if err := s.st.PutMember(context.Background(), store.Member{Email: who, Tools: []string{"minecraft"}, Generation: "second"}); err != nil {
			t.Fatal(err)
		}
	}
	everyone := []string{juniper, marlow, tamsin, okon}
	for name, c := range map[string]struct {
		places  []string
		who     string
		without func(who string) // how they come to have no Foundry
		given   string           // the Tool that gives it to them
		inGroup bool
	}{
		"the writer":                     {everyone, juniper, loses, "foundry", true},
		"the writer, who has no place":   {[]string{marlow}, juniper, loses, "foundry", true},
		"a player":                       {everyone, marlow, loses, "foundry", true},
		"a player, with Foundry Admin":   {everyone, marlow, loses, "foundry-admin", true},
		"a player who never had Foundry": {everyone, okon, neverHad, "foundry", true},
		"a Member outside the group":     {everyone, bexley, loses, "foundry", false},
		"a player since invited again":   {everyone, okon, invitedAgain, "foundry", false},
	} {
		t.Run(name, func(t *testing.T) {
			s.lanternRoad(store.RecapDraft)
			if got := s.changeGroup("Lantern Road", c.places, juniper); got.status != http.StatusOK {
				t.Fatal(got)
			}
			c.without(c.who)
			form, before := settings(), s.stored()
			if form.Writer == c.who || slices.Contains(form.Members, c.who) {
				t.Fatalf("the settings show %s without Foundry: %+v", c.who, form)
			}
			s.grant(c.who, c.given, true)

			if c.inGroup {
				before.Revision++
			}
			if now := s.stored(); !reflect.DeepEqual(now, before) {
				t.Errorf("Foundry given: the store keeps %+v, want %+v", now, before)
			}
			got := save(form)
			if !c.inGroup {
				if now := s.stored(); got.status != http.StatusOK || now.Name != "Bell Road" || now.Writer != before.Writer || now.Draft != before.Draft {
					t.Errorf("a save the grant has no part in: %s, and the store keeps %+v", got, now)
				}
				return
			}
			s.wantCode("a save from before", got, "409 conflict")
			if now := s.stored(); !reflect.DeepEqual(now, before) {
				t.Errorf("a save from before: the store keeps %+v, want %+v", now, before)
			}

			if got := save(settings()); got.status != http.StatusOK {
				t.Errorf("a save from now: %s", got)
			}
			before.Name = "Bell Road"
			before.Revision++
			if now := s.stored(); !reflect.DeepEqual(now, before) {
				t.Errorf("a save from now: the store keeps %+v, want %+v", now, before)
			}
		})
	}
}

// Giving Foundry makes no record for a group that has none.
func TestRecapFoundryGivenBeforeThereIsAGroup(t *testing.T) {
	s := newRecapSite(t)
	s.people(map[string][]string{recapOwner: {"lobby-admin"}, juniper: {"minecraft"}})
	s.grant(juniper, "foundry", true)
	if now := s.stored(); !reflect.DeepEqual(now, store.FoundryRecap{Group: store.RecapGroup}) {
		t.Errorf("the store keeps %+v", now)
	}
	if got := s.changeGroup("Lantern Road", []string{juniper}, juniper); got.status != http.StatusOK || s.stored().Revision != 1 {
		t.Errorf("the group's first save: %s", got)
	}
}

func TestRecapRosterIsWhoHoldsFoundryNow(t *testing.T) {
	s := newRecapSite(t)
	s.lanternRoad(store.RecapPublished)
	s.st.FailCleanup(errors.New("the table did not answer"))
	_ = s.st.DeleteMember(context.Background(), marlow)
	want := groupAnswer{Name: "Lantern Road", Members: []string{juniper, tamsin}, Writer: juniper, Published: true, Draft: true,
		Revision: s.stored().Revision, Campaigns: []string{}, Roster: &[]string{bexley, juniper, quill, tamsin}}
	s.want("with a player being removed", s.ask(quill, getFoundryGroup, store.RecapCard{}), http.StatusOK, asJSON(want))

	// The list is in no order, and may be behind the records it lists.
	s.st.list = &[]store.Member{{Email: tamsin}, {Email: marlow, Tools: []string{"foundry"}}, {Email: okon, Tools: []string{"foundry"}}, {Email: bexley}, {Email: tamsin}}
	want.Members, want.Writer, want.Roster = []string{tamsin}, "", &[]string{bexley, tamsin}
	s.want("listed out of order", s.ask(quill, getFoundryGroup, store.RecapCard{}), http.StatusOK, asJSON(want))
	s.st.list = &[]store.Member{}
	want.Members, want.Roster = []string{}, &[]string{}
	s.want("nobody listed", s.ask(quill, getFoundryGroup, store.RecapCard{}), http.StatusOK, asJSON(want))
}

// Foundry Admin is taken, or someone's Foundry, while a request is on its way.
func TestRecapAnswersAFoundryAdminAsTheyAreNow(t *testing.T) {
	s := newRecapSite(t)
	private := func(what string, got recapAnswer) {
		t.Helper()
		for _, each := range []string{"example.test", "Lantern Road", "brass key", "Sister Avel"} {
			if strings.Contains(got.body, each) {
				t.Errorf("%s carries %q: %s", what, each, got)
			}
		}
	}
	taken := func(who string) func() { return func() { s.grant(who, "foundry-admin", false) } }

	for _, route := range []string{getRecap, getDraft, putDraft, publish, withdraw, getFoundryGroup, postFoundryGroup} {
		s.lanternRoad(store.RecapPublished)
		before := s.stored()
		s.st.afterRead = taken(quill)
		got := s.ask(quill, route, recapSession11)
		s.wantCode(route+" by an admin who was", got, "403 no_access")
		private(route+" by an admin who was", got)
		if now := s.stored(); !reflect.DeepEqual(now, before) {
			t.Errorf("%s by an admin who was: written: %+v", route, now)
		}
	}
	s.lanternRoad(store.RecapPublished)
	s.st.afterRead = taken(tamsin)
	s.want("an admin who is now a player", s.recapFor(tamsin), http.StatusOK, shownTo(recapSession11, false))

	// The change was saved, and its answer is still not theirs to have.
	s.lanternRoad(store.RecapPublished)
	was := s.stored().Revision
	s.st.afterSet = taken(quill)
	got := s.changeFoundryGroup("Bell Road", []string{juniper}, juniper)
	s.wantCode("taken once the change is saved", got, "403 no_access")
	private("taken once the change is saved", got)
	if now := s.stored(); now.Name != "Bell Road" || now.Revision != was+1 {
		t.Errorf("the change was not saved: %+v", now)
	}

	for route, hook := range map[string]*func(){getFoundryGroup: &s.st.afterRead, postFoundryGroup: &s.st.afterSet} {
		s.lanternRoad(store.RecapPublished)
		*hook = func() { s.grant(juniper, "foundry", false) }
		got := s.ask(quill, route, store.RecapCard{})
		if got.status != http.StatusOK || strings.Contains(got.body, juniper) || !strings.Contains(got.body, bexley) {
			t.Errorf("%s while someone loses Foundry: %s", route, got)
		}
	}
}

// The settings are their own request: when the Members can't be listed, only
// they fail.
func TestRecapGroupFailureIsTheSettingsAlone(t *testing.T) {
	s := newRecapSite(t)
	const failure = `{"code":"unavailable","message":"the recap isn't available right now"}`
	s.lanternRoad(store.RecapPublished)
	others := []string{getRecap, getDraft, getServer}
	var fine []recapAnswer
	for _, route := range others {
		fine = append(fine, s.ask(quill, route, store.RecapCard{}))
	}
	s.st.failList = errors.New("the table did not answer")
	s.want("the settings", s.ask(quill, getFoundryGroup, store.RecapCard{}), http.StatusServiceUnavailable, failure)
	for i, route := range others {
		if got := s.ask(quill, route, store.RecapCard{}); got.status != http.StatusOK || !reflect.DeepEqual(got, fine[i]) {
			t.Errorf("%s with the settings failing: %s, want %s", route, got, fine[i])
		}
	}
	if got := s.ask(recapOwner, getGroup, store.RecapCard{}); got.status != http.StatusOK {
		t.Errorf("the Owner's settings: %s", got)
	}
	s.wantCode("a player", s.ask(marlow, getFoundryGroup, store.RecapCard{}), "403 no_access")

	// A save is made before its answer is, so sending it again meets it.
	was := s.stored().Revision
	s.want("a save", s.askAt(quill, postFoundryGroup, was, store.RecapCard{}), http.StatusServiceUnavailable, failure)
	s.st.failList = nil
	s.wantCode("the save again", s.askAt(quill, postFoundryGroup, was, store.RecapCard{}), "409 conflict")
}
