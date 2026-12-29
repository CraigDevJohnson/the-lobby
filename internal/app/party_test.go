package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/members"
	"github.com/CraigDevJohnson/the-lobby/internal/party"
	"github.com/CraigDevJohnson/the-lobby/internal/recap"
	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const (
	partyWorldA   = "secret-world-alpha"
	partyWorldB   = "secret-world-beta"
	partyWorldC   = "secret-world-gamma"
	partyWorldD   = "secret-world-delta"
	partyExportID = "c9491f50-391f-46e9-a955-8577665723e2"
	partyAsOf     = "2026-12-28T19:05:00Z"
	nullPartyBody = "{\"party\":null}\n"
)

func partySampleJPEG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 8, 8))
	for y := range 8 {
		for x := range 8 {
			img.Set(x, y, color.RGBA{R: uint8(x * 20), G: uint8(y * 25), B: 140, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85}); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

type partyBackend struct {
	mu           sync.Mutex
	hostState    string
	worlds       []string
	parties      map[string]string
	portraits    map[string][]byte
	failParties  bool
	failParty    bool
	failPortrait bool
	onRequest    func(r *http.Request)
	seen         []string
}

func (b *partyBackend) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	b.mu.Lock()
	b.seen = append(b.seen, r.Method+" "+r.URL.Path)
	hook := b.onRequest
	b.onRequest = nil
	b.mu.Unlock()
	if hook != nil {
		hook(r)
	}

	b.mu.Lock()
	defer b.mu.Unlock()
	switch {
	case r.URL.Path == "/server":
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprintf(w, `{"state":%q,"join_url":"https://foundry.example.test/join","checked_at":"2026-12-28T19:00:00Z"}`, b.hostState)
	case r.URL.Path == "/parties":
		if b.failParties {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string][]string{"worlds": b.worlds})
	case strings.HasPrefix(r.URL.Path, "/parties/") && strings.Contains(r.URL.Path, "/portraits/"):
		if b.failPortrait {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		key := strings.TrimPrefix(r.URL.Path, "/parties/")
		img, ok := b.portraits[key]
		if !ok {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"code":"no_portrait"}`))
			return
		}
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = w.Write(img)
	case strings.HasPrefix(r.URL.Path, "/parties/"):
		if b.failParty {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		world := strings.TrimPrefix(r.URL.Path, "/parties/")
		body, ok := b.parties[world]
		if !ok {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"code":"no_party"}`))
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(body))
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

func (b *partyBackend) requests() []string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return slices.Clone(b.seen)
}

func (b *partyBackend) clearRequests() {
	b.mu.Lock()
	b.seen = nil
	b.mu.Unlock()
}

type partySite struct {
	t       *testing.T
	st      *recapStore
	router  http.Handler
	backend *partyBackend
	logged  *bytes.Buffer
	cookies map[string]*http.Cookie
	jpg     []byte
}

func newPartySite(t *testing.T, campaignsJSON string) *partySite {
	t.Helper()
	jpg := partySampleJPEG(t)
	be := &partyBackend{
		hostState: "stopped",
		worlds:    []string{partyWorldA, partyWorldB, partyWorldC, partyWorldD, "unmapped-world"},
		parties: map[string]string{
			partyWorldA: `{"export":"` + partyExportID + `","exported_at":"` + partyAsOf + `","members":[{"id":"m1","name":"Skylark","summary":"Level 5 dwarf cleric","portrait":true,"companions":[{"id":"m1c1","name":"Reed","portrait":false}]},{"id":"m2","name":"Bramble","portrait":false,"companions":[]}]}`,
			partyWorldB: `{"export":"e-beta","exported_at":"` + partyAsOf + `","members":[]}`,
		},
		portraits: map[string][]byte{
			partyWorldA + "/" + partyExportID + "/portraits/m1": jpg,
		},
	}
	srv := httptest.NewServer(be)
	t.Cleanup(srv.Close)

	st := &recapStore{Memory: store.NewMemory()}
	logged := &bytes.Buffer{}
	site, err := newSite(context.Background(), Config{
		Env:              "local",
		FoundryURL:       srv.URL,
		FoundryJoinURL:   "https://foundry.example.test/join",
		FoundryCampaigns: campaignsJSON,
	}, st, slog.New(slog.NewTextHandler(logged, nil)))
	if err != nil {
		t.Fatal(err)
	}
	s := &partySite{t: t, st: st, router: site.Handler, backend: be, logged: logged, cookies: map[string]*http.Cookie{}, jpg: jpg}
	for email, tools := range map[string][]string{
		recapOwner: {"lobby-admin"},
		juniper:    {"foundry"},
		marlow:     {"foundry"},
		bexley:     {"foundry"},
		quill:      {"foundry", "foundry-admin"},
		okon:       {"minecraft"},
	} {
		if err := st.PutMember(context.Background(), store.Member{Email: email, Tools: tools, Generation: "first"}); err != nil {
			t.Fatal(err)
		}
		rec := httptest.NewRecorder()
		if _, err := (&session.Manager{Store: st}).Start(context.Background(), rec, httptest.NewRequest(http.MethodGet, "/signin", nil), email); err != nil {
			t.Fatal(err)
		}
		s.cookies[email] = rec.Result().Cookies()[0]
	}
	owner := store.WishEditor{Email: recapOwner, Generation: "first", Need: []string{members.Grant}}
	r, err := st.GetFoundryRecap(context.Background(), store.RecapGroup)
	if err != nil {
		t.Fatal(err)
	}
	r, err = st.SetFoundryRecapGroup(context.Background(), owner, r, store.RecapGroupSettings{
		Name:    "Lantern Road",
		Members: []store.RecapMember{place(juniper), place(marlow)},
		Writer:  place(juniper),
	}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	r, err = st.SaveFoundryRecapDraft(context.Background(), place(juniper), r, recapSession11)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = st.PublishFoundryRecap(context.Background(), place(juniper), r, time.Now()); err != nil {
		t.Fatal(err)
	}
	return s
}

func (s *partySite) do(who, method, target, body string) *httptest.ResponseRecorder {
	s.t.Helper()
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	if c := s.cookies[who]; c != nil {
		req.AddCookie(c)
	}
	rec := httptest.NewRecorder()
	s.router.ServeHTTP(rec, req)
	return rec
}

func (s *partySite) assertCleanLogsAndBody(label string, rec *httptest.ResponseRecorder) {
	s.t.Helper()
	for _, world := range []string{partyWorldA, partyWorldB, partyWorldC, partyWorldD, "unmapped-world"} {
		if strings.Contains(rec.Body.String(), world) {
			s.t.Errorf("%s body leaked world ID %q: %s", label, world, rec.Body.String())
		}
		for k, vals := range rec.Header() {
			for _, v := range vals {
				if strings.Contains(v, world) {
					s.t.Errorf("%s header %s leaked world ID %q: %s", label, k, world, v)
				}
			}
		}
		if strings.Contains(s.logged.String(), world) {
			s.t.Errorf("%s log leaked world ID %q:\n%s", label, world, s.logged.String())
		}
	}
}

func TestPartyEndToEndAndBackendVerbAudit(t *testing.T) {
	campaignsJSON := fmt.Sprintf(`{%q:"Lantern Road",%q:"Empty Harbor",%q:"Duplicate Name",%q:"Duplicate Name"}`, partyWorldA, partyWorldB, partyWorldC, partyWorldD)
	s := newPartySite(t, campaignsJSON)

	// 1. Owner reads GET /api/lobby/recap: sorted campaigns without duplicates or unmapped worlds.
	rec := s.do(recapOwner, http.MethodGet, recap.GroupPath, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET group: %d %s", rec.Code, rec.Body.String())
	}
	s.assertCleanLogsAndBody("GET group", rec)
	var grp struct {
		Revision  int64    `json:"revision"`
		Campaign  *string  `json:"campaign"`
		Campaigns []string `json:"campaigns"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &grp); err != nil {
		t.Fatal(err)
	}
	if grp.Campaign != nil || !slices.Equal(grp.Campaigns, []string{"Empty Harbor", "Lantern Road"}) {
		t.Fatalf("initial group campaigns: campaign=%v campaigns=%v", grp.Campaign, grp.Campaigns)
	}

	// 2. Before a campaign is chosen, a group player gets null party.
	noWorldAns := s.do(marlow, http.MethodGet, party.Path, "")
	if noWorldAns.Code != http.StatusOK || noWorldAns.Body.String() != nullPartyBody {
		t.Fatalf("player with no world: %d %q", noWorldAns.Code, noWorldAns.Body.String())
	}

	// 3. Owner picks "Lantern Road" via POST /api/lobby/recap. Recap stays intact.
	rec = s.do(recapOwner, http.MethodPost, recap.GroupPath, fmt.Sprintf(`{"revision":%d,"name":"Lantern Road","members":[%q,%q],"writer":%q,"campaign":"Lantern Road"}`, grp.Revision, juniper, marlow, juniper))
	if rec.Code != http.StatusOK {
		t.Fatalf("POST group pick campaign: %d %s", rec.Code, rec.Body.String())
	}
	s.assertCleanLogsAndBody("POST group pick", rec)
	if err := json.Unmarshal(rec.Body.Bytes(), &grp); err != nil {
		t.Fatal(err)
	}
	if grp.Campaign == nil || *grp.Campaign != "Lantern Road" {
		t.Fatalf("after pick: campaign=%v", grp.Campaign)
	}
	if stored := s.st.StoredFoundryRecap(store.RecapGroup); stored.World != partyWorldA || stored.Shown == nil || *stored.Shown != recapSession11 {
		t.Fatalf("picking campaign altered recap: %+v", stored)
	}

	// 4. Party and portrait work across host states stopped, starting and ready,
	//    and only GET requests on party routes reach the backend.
	s.backend.clearRequests()
	portraitAddr := party.PortraitPrefix + partyExportID + "/m1"
	for _, host := range []string{"stopped", "starting", "ready"} {
		s.backend.mu.Lock()
		s.backend.hostState = host
		s.backend.mu.Unlock()

		pRec := s.do(marlow, http.MethodGet, party.Path, "")
		wantParty := `{"party":{"as_of":"` + partyAsOf + `","members":[{"name":"Skylark","summary":"Level 5 dwarf cleric","portrait":"` + portraitAddr + `","companions":[{"name":"Reed","portrait":null}]},{"name":"Bramble","portrait":null,"companions":[]}]}}` + "\n"
		if pRec.Code != http.StatusOK || pRec.Body.String() != wantParty {
			t.Fatalf("host %s party: %d %s", host, pRec.Code, pRec.Body.String())
		}
		s.assertCleanLogsAndBody("party/"+host, pRec)

		imgRec := s.do(marlow, http.MethodGet, portraitAddr, "")
		if imgRec.Code != http.StatusOK || !bytes.Equal(imgRec.Body.Bytes(), s.jpg) {
			t.Fatalf("host %s portrait: %d (%d bytes)", host, imgRec.Code, imgRec.Body.Len())
		}
		if imgRec.Header().Get("Content-Type") != "image/jpeg" ||
			imgRec.Header().Get("X-Content-Type-Options") != "nosniff" ||
			imgRec.Header().Get("Cache-Control") != "private, max-age=86400, immutable" {
			t.Errorf("host %s portrait headers: %v", host, imgRec.Header())
		}
		s.assertCleanLogsAndBody("portrait/"+host, imgRec)
	}

	// Verify exact count, verbs, and paths reaching the fake backend.
	wantCalls := []string{
		"GET /parties/" + partyWorldA,
		"GET /parties/" + partyWorldA + "/" + partyExportID + "/portraits/m1",
		"GET /parties/" + partyWorldA,
		"GET /parties/" + partyWorldA + "/" + partyExportID + "/portraits/m1",
		"GET /parties/" + partyWorldA,
		"GET /parties/" + partyWorldA + "/" + partyExportID + "/portraits/m1",
	}
	if got := s.backend.requests(); !slices.Equal(got, wantCalls) {
		t.Fatalf("backend saw %v, want %v", got, wantCalls)
	}

	// 5. A Foundry Admin outside the group gets the party and its portraits as
	//    a player does, by the recap's own rule.
	for _, target := range []string{party.Path, portraitAddr} {
		player, admin := s.do(marlow, http.MethodGet, target, ""), s.do(quill, http.MethodGet, target, "")
		if admin.Code != http.StatusOK || !bytes.Equal(admin.Body.Bytes(), player.Body.Bytes()) || !reflect.DeepEqual(admin.Header(), player.Header()) {
			t.Errorf("Foundry Admin %s: %d %q %v", target, admin.Code, admin.Body.String(), admin.Header())
		}
		s.assertCleanLogsAndBody("admin "+target, admin)
	}

	//    An outsider gets the byte-identical null party and a 404 on a copied
	//    portrait address, with zero backend calls.
	s.backend.clearRequests()
	pRec := s.do(bexley, http.MethodGet, party.Path, "")
	if pRec.Code != http.StatusOK || pRec.Body.String() != noWorldAns.Body.String() || !reflect.DeepEqual(pRec.Header(), noWorldAns.Header()) {
		t.Errorf("outsider party differs from player with no world: %d %q %v", pRec.Code, pRec.Body.String(), pRec.Header())
	}
	outsider404 := s.do(bexley, http.MethodGet, portraitAddr, "")
	if outsider404.Code != http.StatusNotFound || strings.Contains(outsider404.Body.String(), "Skylark") {
		t.Errorf("outsider portrait: %d %s", outsider404.Code, outsider404.Body.String())
	}
	if len(s.backend.requests()) != 0 {
		t.Errorf("outsider requests reached backend: %v", s.backend.requests())
	}

	// Compare outsider 404 against a player's 404 for a missing portrait.
	missingPortrait := s.do(marlow, http.MethodGet, party.PortraitPrefix+partyExportID+"/m2", "")
	if missingPortrait.Code != http.StatusNotFound || missingPortrait.Body.String() != outsider404.Body.String() || !reflect.DeepEqual(missingPortrait.Header(), outsider404.Header()) {
		t.Errorf("404 words differ: outsider=%q (%v) vs missing=%q (%v)", outsider404.Body.String(), outsider404.Header(), missingPortrait.Body.String(), missingPortrait.Header())
	}

	// 6. Save with absent campaign field (older open page) keeps stored world.
	rec = s.do(recapOwner, http.MethodPost, recap.GroupPath, fmt.Sprintf(`{"revision":%d,"name":"Lantern Road","members":[%q,%q],"writer":%q}`, grp.Revision, juniper, marlow, juniper))
	if rec.Code != http.StatusOK || s.st.StoredFoundryRecap(store.RecapGroup).World != partyWorldA {
		t.Fatalf("absent campaign cleared world: %d %s (world=%q)", rec.Code, rec.Body.String(), s.st.StoredFoundryRecap(store.RecapGroup).World)
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &grp)

	// 7. Unchanged save succeeds when backend /parties fails.
	s.backend.mu.Lock()
	s.backend.failParties = true
	s.backend.mu.Unlock()
	rec = s.do(recapOwner, http.MethodGet, recap.GroupPath, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET group while backend down: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &grp)
	if grp.Campaign == nil || *grp.Campaign != "Lantern Road" || !slices.Equal(grp.Campaigns, []string{"Lantern Road"}) {
		t.Fatalf("GET group while backend down: campaign=%v campaigns=%v", grp.Campaign, grp.Campaigns)
	}
	rec = s.do(recapOwner, http.MethodPost, recap.GroupPath, fmt.Sprintf(`{"revision":%d,"name":"Lantern Road","members":[%q,%q],"writer":%q,"campaign":"Lantern Road"}`, grp.Revision, juniper, marlow, juniper))
	if rec.Code != http.StatusOK || s.st.StoredFoundryRecap(store.RecapGroup).World != partyWorldA {
		t.Fatalf("unchanged save while backend down failed: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &grp)
	s.backend.mu.Lock()
	s.backend.failParties = false
	s.backend.mu.Unlock()

	// 8. Unoffered campaign name and duplicate name are refused with 400; stale revision is 409.
	for _, bad := range []string{`"Duplicate Name"`, `"Not Offered"`, `""`, `123`} {
		rec = s.do(recapOwner, http.MethodPost, recap.GroupPath, fmt.Sprintf(`{"revision":%d,"name":"Lantern Road","members":[%q,%q],"writer":%q,"campaign":%s}`, grp.Revision, juniper, marlow, juniper, bad))
		if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), `"code":"bad_request"`) {
			t.Errorf("campaign %s: got %d %s, want 400 bad_request", bad, rec.Code, rec.Body.String())
		}
	}
	rec = s.do(recapOwner, http.MethodPost, recap.GroupPath, fmt.Sprintf(`{"revision":%d,"name":"Lantern Road","members":[%q,%q],"writer":%q,"campaign":null}`, grp.Revision-1, juniper, marlow, juniper))
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), `"code":"conflict"`) {
		t.Errorf("stale revision: got %d %s, want 409 conflict", rec.Code, rec.Body.String())
	}

	// 9. Setting campaign to null clears the world and removes the strip on next read.
	rec = s.do(recapOwner, http.MethodPost, recap.GroupPath, fmt.Sprintf(`{"revision":%d,"name":"Lantern Road","members":[%q,%q],"writer":%q,"campaign":null}`, grp.Revision, juniper, marlow, juniper))
	if rec.Code != http.StatusOK || s.st.StoredFoundryRecap(store.RecapGroup).World != "" {
		t.Fatalf("clearing campaign: %d %s", rec.Code, rec.Body.String())
	}
	s.backend.clearRequests()
	afterClear := s.do(marlow, http.MethodGet, party.Path, "")
	if afterClear.Code != http.StatusOK || afterClear.Body.String() != nullPartyBody || len(s.backend.requests()) != 0 {
		t.Fatalf("after clear: %d %q calls=%v", afterClear.Code, afterClear.Body.String(), s.backend.requests())
	}

	// 10. Empty export, missing export, backend failure, and malformed answer
	//     all return the exact same bytes and headers through the full site router.
	for _, tc := range []struct {
		name  string
		setup func()
	}{
		{"empty export", func() {
			s.backend.mu.Lock()
			s.backend.failParty = false
			s.backend.mu.Unlock()
			owner := store.WishEditor{Email: recapOwner, Generation: "first", Need: []string{members.Grant}}
			cur := s.st.StoredFoundryRecap(store.RecapGroup)
			_, _ = s.st.SetFoundryRecapGroup(context.Background(), owner, cur, store.RecapGroupSettings{
				Name: cur.Name, World: partyWorldB, Members: cur.Members, Writer: cur.Writer,
			}, time.Now())
		}},
		{"no export", func() {
			s.backend.mu.Lock()
			delete(s.backend.parties, partyWorldB)
			s.backend.mu.Unlock()
		}},
		{"backend failed", func() {
			s.backend.mu.Lock()
			s.backend.failParty = true
			s.backend.mu.Unlock()
		}},
		{"malformed answer", func() {
			s.backend.mu.Lock()
			s.backend.failParty = false
			s.backend.parties[partyWorldB] = `{"export":"bad","exported_at":"nope","members":[]}`
			s.backend.mu.Unlock()
		}},
	} {
		tc.setup()
		ans := s.do(marlow, http.MethodGet, party.Path, "")
		if ans.Code != http.StatusOK || ans.Body.String() != noWorldAns.Body.String() || !reflect.DeepEqual(ans.Header(), noWorldAns.Header()) {
			t.Errorf("%s differed from no-world null answer: %d %q %v", tc.name, ans.Code, ans.Body.String(), ans.Header())
		}
		s.assertCleanLogsAndBody(tc.name, ans)
	}

	// 11. Switching off a stored world that has no export drops it from campaigns in the POST response.
	s.backend.mu.Lock()
	s.backend.worlds = []string{partyWorldA}
	s.backend.mu.Unlock()
	cur := s.st.StoredFoundryRecap(store.RecapGroup)
	rec = s.do(recapOwner, http.MethodPost, recap.GroupPath, fmt.Sprintf(`{"revision":%d,"name":"Lantern Road","members":[%q,%q],"writer":%q,"campaign":"Lantern Road"}`, cur.Revision, juniper, marlow, juniper))
	if rec.Code != http.StatusOK {
		t.Fatalf("switch campaign: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &grp)
	if grp.Campaign == nil || *grp.Campaign != "Lantern Road" || !slices.Equal(grp.Campaigns, []string{"Lantern Road"}) {
		t.Errorf("after switch from unexported world: campaign=%v campaigns=%v", grp.Campaign, grp.Campaigns)
	}
	s.assertCleanLogsAndBody("final", rec)
}

// A Foundry Admin picks the campaign on the Foundry page by the rules of the
// Owner's form. Only those settings ask the backend, and only for the list.
func TestPartyCampaignIsAFoundryAdminsToPick(t *testing.T) {
	s := newPartySite(t, fmt.Sprintf(`{%q:"Lantern Road",%q:"Empty Harbor",%q:"Duplicate Name",%q:"Duplicate Name"}`, partyWorldA, partyWorldB, partyWorldC, partyWorldD))
	revision := func() int64 { return s.st.StoredFoundryRecap(store.RecapGroup).Revision }
	want := groupAnswer{Name: "Lantern Road", Members: []string{juniper, marlow}, Writer: juniper, Published: true, Draft: true,
		Campaigns: []string{"Empty Harbor", "Lantern Road"}, Roster: &[]string{bexley, juniper, marlow, quill}}
	answers := func(what string, rec *httptest.ResponseRecorder, campaign string) {
		t.Helper()
		want.Campaign, want.Revision = nil, revision()
		if campaign != "" {
			want.Campaign = &campaign
		}
		if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != asJSON(want) {
			t.Errorf("%s: %d %s, want %s", what, rec.Code, rec.Body.String(), asJSON(want))
		}
		s.assertCleanLogsAndBody(what, rec)
	}
	save := func(campaign string) *httptest.ResponseRecorder {
		return s.do(quill, http.MethodPost, recap.FoundryGroupPath, fmt.Sprintf(`{"revision":%d,"name":"Lantern Road","members":[%q,%q],"writer":%q%s}`, revision(), juniper, marlow, juniper, campaign))
	}
	holds := func(what, world string) {
		t.Helper()
		if now := s.st.StoredFoundryRecap(store.RecapGroup); now.World != world || now.Shown == nil || *now.Shown != recapSession11 {
			t.Errorf("%s: the store keeps %+v", what, now)
		}
	}

	answers("no campaign yet", s.do(quill, http.MethodGet, recap.FoundryGroupPath, ""), "")
	if got := s.backend.requests(); !slices.Equal(got, []string{"GET /parties"}) {
		t.Errorf("the settings asked the backend for %v", got)
	}
	answers("a pick", save(`,"campaign":"Lantern Road"`), "Lantern Road")
	holds("a pick", partyWorldA)
	answers("a save without the field", save(""), "Lantern Road")
	holds("a save without the field", partyWorldA)
	for _, bad := range []string{`"Duplicate Name"`, `"Not Offered"`, `""`, `123`} {
		if rec := save(`,"campaign":` + bad); rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), `"code":"bad_request"`) {
			t.Errorf("campaign %s: %d %s", bad, rec.Code, rec.Body.String())
		}
	}
	holds("a refused pick", partyWorldA)

	s.backend.mu.Lock()
	s.backend.failParties = true
	s.backend.mu.Unlock()
	want.Campaigns = []string{"Lantern Road"}
	answers("with the backend down", s.do(quill, http.MethodGet, recap.FoundryGroupPath, ""), "Lantern Road")
	answers("an unchanged save with the backend down", save(`,"campaign":"Lantern Road"`), "Lantern Road")
	holds("an unchanged save with the backend down", partyWorldA)
	want.Campaigns = []string{}
	answers("none", save(`,"campaign":null`), "")
	holds("none", "")

	// The card and the draft are the table's own, whoever asks.
	s.backend.clearRequests()
	for _, who := range []string{juniper, quill, bexley, recapOwner} {
		s.do(who, http.MethodGet, recap.Path, "")
		s.do(who, http.MethodGet, recap.DraftPath, "")
		s.do(who, http.MethodPut, recap.DraftPath, fmt.Sprintf(`{"revision":%d,"draft":%s}`, revision(), asJSON(cardBody(recapSession12))))
		s.do(who, http.MethodPost, recap.PublishPath, fmt.Sprintf(`{"revision":%d}`, revision()))
		s.do(who, http.MethodPost, recap.WithdrawPath, fmt.Sprintf(`{"revision":%d}`, revision()))
	}
	// Nor does anyone who doesn't manage the group get it asked.
	for _, who := range []string{juniper, marlow, bexley, recapOwner} {
		if rec := s.do(who, http.MethodGet, recap.FoundryGroupPath, ""); rec.Code != http.StatusForbidden {
			t.Errorf("%s: %d %s", who, rec.Code, rec.Body.String())
		}
	}
	if got := s.backend.requests(); len(got) != 0 {
		t.Errorf("the recap asked the backend for %v", got)
	}
}

// The backend can take seconds to list the campaigns. Access that ends
// meanwhile, the asker's or anyone's on the roster, is seen in the answer.
func TestPartyCampaignLookupDoesNotOutliveAccess(t *testing.T) {
	for _, method := range []string{http.MethodGet, http.MethodPost} {
		for _, c := range []struct {
			who, tool string
			status    int
		}{{quill, "foundry-admin", http.StatusForbidden}, {marlow, "foundry", http.StatusOK}} {
			t.Run(method+" while "+c.who+" loses "+c.tool, func(t *testing.T) {
				s := newPartySite(t, fmt.Sprintf(`{%q:"Lantern Road"}`, partyWorldA))
				s.backend.mu.Lock()
				s.backend.onRequest = func(*http.Request) {
					if rec := s.do(recapOwner, http.MethodPost, members.GrantPath, fmt.Sprintf(`{"email":%q,"tool":%q,"granted":false}`, c.who, c.tool)); rec.Code != http.StatusOK {
						t.Errorf("taking %s: %d %s", c.tool, rec.Code, rec.Body.String())
					}
				}
				s.backend.mu.Unlock()
				body := ""
				if method == http.MethodPost {
					body = fmt.Sprintf(`{"revision":%d,"name":"Lantern Road","members":[%q,%q],"writer":%q}`, s.st.StoredFoundryRecap(store.RecapGroup).Revision, juniper, marlow, juniper)
				}
				rec := s.do(quill, method, recap.FoundryGroupPath, body)
				if rec.Code != c.status || strings.Contains(rec.Body.String(), c.who) || strings.Contains(rec.Body.String(), juniper) != (c.status == http.StatusOK) {
					t.Errorf("%d %s", rec.Code, rec.Body.String())
				}
				if len(s.backend.requests()) == 0 {
					t.Error("the campaigns were not looked up")
				}
			})
		}
	}
}

func TestPartyWorldRemovedFromMapStaysStoredUntilSaved(t *testing.T) {
	// Group already stores partyWorldA, which is no longer in FOUNDRY_CAMPAIGNS.
	campaignsJSON := fmt.Sprintf(`{%q:"Empty Harbor"}`, partyWorldB)
	s := newPartySite(t, campaignsJSON)
	owner := store.WishEditor{Email: recapOwner, Generation: "first", Need: []string{members.Grant}}
	cur := s.st.StoredFoundryRecap(store.RecapGroup)
	if _, err := s.st.SetFoundryRecapGroup(context.Background(), owner, cur, store.RecapGroupSettings{
		Name: cur.Name, World: partyWorldA, Members: cur.Members, Writer: cur.Writer,
	}, time.Now()); err != nil {
		t.Fatal(err)
	}

	// GET /api/lobby/recap answers campaign: null, leaves stored world intact.
	rec := s.do(recapOwner, http.MethodGet, recap.GroupPath, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("GET group: %d %s", rec.Code, rec.Body.String())
	}
	s.assertCleanLogsAndBody("removed world GET group", rec)
	var grp struct {
		Revision  int64    `json:"revision"`
		Campaign  *string  `json:"campaign"`
		Campaigns []string `json:"campaigns"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &grp)
	if grp.Campaign != nil || !slices.Equal(grp.Campaigns, []string{"Empty Harbor"}) {
		t.Fatalf("got campaign=%v campaigns=%v", grp.Campaign, grp.Campaigns)
	}
	if s.st.StoredFoundryRecap(store.RecapGroup).World != partyWorldA {
		t.Fatal("GET group cleared unmapped world")
	}

	// Player gets null party without calling backend.
	s.backend.clearRequests()
	pRec := s.do(marlow, http.MethodGet, party.Path, "")
	if pRec.Code != http.StatusOK || pRec.Body.String() != nullPartyBody || len(s.backend.requests()) != 0 {
		t.Fatalf("unmapped world party: %d %q calls=%v", pRec.Code, pRec.Body.String(), s.backend.requests())
	}
	s.assertCleanLogsAndBody("removed world party", pRec)
}

func TestPartyAccessChangeBetweenChecksGivesNoContent(t *testing.T) {
	campaignsJSON := fmt.Sprintf(`{%q:"Lantern Road"}`, partyWorldA)
	portraitAddr := party.PortraitPrefix + partyExportID + "/m1"

	for _, target := range []string{party.Path, portraitAddr} {
		for _, c := range []struct {
			name   string
			end    func(s *partySite)
			status int
			code   string
		}{
			{
				name: "foundry grant revoked during backend read",
				end: func(s *partySite) {
					rec := s.do(recapOwner, http.MethodPost, members.GrantPath, fmt.Sprintf(`{"email":%q,"tool":"foundry","granted":false}`, marlow))
					if rec.Code != http.StatusOK {
						s.t.Fatalf("revoke foundry: %d %s", rec.Code, rec.Body.String())
					}
				},
				status: http.StatusForbidden, code: "no_access",
			},
			{
				name: "member removal marked during backend read",
				end: func(s *partySite) {
					s.st.FailCleanup(errors.New("cleanup stopped"))
					rec := s.do(recapOwner, http.MethodPost, members.RemovePath, fmt.Sprintf(`{"email":%q}`, marlow))
					if rec.Code == http.StatusOK {
						s.t.Fatalf("removal unexpectedly finished: %d %s", rec.Code, rec.Body.String())
					}
				},
				status: http.StatusUnauthorized, code: "signed_out",
			},
		} {
			t.Run(target+"/"+c.name, func(t *testing.T) {
				s := newPartySite(t, campaignsJSON)
				owner := store.WishEditor{Email: recapOwner, Generation: "first", Need: []string{members.Grant}}
				cur := s.st.StoredFoundryRecap(store.RecapGroup)
				if _, err := s.st.SetFoundryRecapGroup(context.Background(), owner, cur, store.RecapGroupSettings{
					Name: cur.Name, World: partyWorldA, Members: cur.Members, Writer: cur.Writer,
				}, time.Now()); err != nil {
					t.Fatal(err)
				}

				// Revoke access while the backend request is in flight (between check 1 and check 2).
				s.backend.mu.Lock()
				s.backend.onRequest = func(*http.Request) { c.end(s) }
				s.backend.mu.Unlock()

				rec := s.do(marlow, http.MethodGet, target, "")
				var errBody struct{ Code string }
				_ = json.Unmarshal(rec.Body.Bytes(), &errBody)
				if rec.Code != c.status || errBody.Code != c.code {
					t.Fatalf("got %d %q, want %d %s", rec.Code, rec.Body.String(), c.status, c.code)
				}
				if strings.Contains(rec.Body.String(), "Skylark") || bytes.Contains(rec.Body.Bytes(), s.jpg) {
					t.Errorf("party content leaked after access ended")
				}
				s.assertCleanLogsAndBody("mid-flight/"+c.name, rec)
			})
		}

		// The Member keeps Foundry, and the group's record changes under the
		// read: they get what anyone who may not read gets.
		for _, c := range []struct {
			name   string
			change func(*store.RecapGroupSettings)
		}{
			{"place in the group lost during backend read", func(to *store.RecapGroupSettings) {
				to.Members = slices.DeleteFunc(slices.Clone(to.Members), func(m store.RecapMember) bool { return m.Email == marlow })
			}},
			{"campaign cleared during backend read", func(to *store.RecapGroupSettings) { to.World = "" }},
		} {
			t.Run(target+"/"+c.name, func(t *testing.T) {
				s := newPartySite(t, campaignsJSON)
				owner := store.WishEditor{Email: recapOwner, Generation: "first", Need: []string{members.Grant}}
				save := func(change func(*store.RecapGroupSettings)) {
					cur := s.st.StoredFoundryRecap(store.RecapGroup)
					to := store.RecapGroupSettings{Name: cur.Name, World: partyWorldA, Members: cur.Members, Writer: cur.Writer}
					change(&to)
					if _, err := s.st.SetFoundryRecapGroup(context.Background(), owner, cur, to, time.Now()); err != nil {
						t.Error(err)
					}
				}
				save(func(*store.RecapGroupSettings) {})
				s.backend.mu.Lock()
				s.backend.onRequest = func(*http.Request) { save(c.change) }
				s.backend.mu.Unlock()

				rec := s.do(marlow, http.MethodGet, target, "")
				var errBody struct{ Code string }
				_ = json.Unmarshal(rec.Body.Bytes(), &errBody)
				if target == party.Path {
					if rec.Code != http.StatusOK || rec.Body.String() != "{\"party\":null}\n" {
						t.Errorf("got %d %q, want 200 and the null answer", rec.Code, rec.Body.String())
					}
				} else if rec.Code != http.StatusNotFound || errBody.Code != "no_portrait" {
					t.Errorf("got %d %q, want 404 no_portrait", rec.Code, rec.Body.String())
				}
				s.assertCleanLogsAndBody("mid-flight/"+c.name, rec)
			})
		}

		// Outsider loses foundry and only then gets added to the group before the read.
		t.Run(target+"/never held foundry and place at once", func(t *testing.T) {
			s := newPartySite(t, campaignsJSON)
			owner := store.WishEditor{Email: recapOwner, Generation: "first", Need: []string{members.Grant}}
			cur := s.st.StoredFoundryRecap(store.RecapGroup)
			if _, err := s.st.SetFoundryRecapGroup(context.Background(), owner, cur, store.RecapGroupSettings{
				Name: cur.Name, World: partyWorldA, Members: cur.Members, Writer: cur.Writer,
			}, time.Now()); err != nil {
				t.Fatal(err)
			}

			s.st.beforeRead = func() {
				if rec := s.do(recapOwner, http.MethodPost, members.GrantPath, fmt.Sprintf(`{"email":%q,"tool":"foundry","granted":false}`, bexley)); rec.Code != http.StatusOK {
					t.Fatalf("revoke foundry: %d %s", rec.Code, rec.Body.String())
				}
				latest := s.st.StoredFoundryRecap(store.RecapGroup)
				if _, err := s.st.SetFoundryRecapGroup(context.Background(), owner, latest, store.RecapGroupSettings{
					Name: latest.Name, World: partyWorldA, Members: append(latest.Members, place(bexley)), Writer: latest.Writer,
				}, time.Now()); err != nil {
					t.Fatal(err)
				}
			}

			rec := s.do(bexley, http.MethodGet, target, "")
			var errBody struct{ Code string }
			_ = json.Unmarshal(rec.Body.Bytes(), &errBody)
			if rec.Code != http.StatusForbidden || errBody.Code != "no_access" {
				t.Fatalf("got %d %q, want 403 no_access", rec.Code, rec.Body.String())
			}
			if strings.Contains(rec.Body.String(), "Skylark") || bytes.Contains(rec.Body.Bytes(), s.jpg) {
				t.Errorf("party content leaked to someone who never held foundry and a place at once")
			}
			s.assertCleanLogsAndBody("never-at-once", rec)
		})
	}
}
