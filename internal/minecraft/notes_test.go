package minecraft

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// noteSite is a goalSite that offers Build notes, in front of a backend that
// only knows the worlds' status.
func noteSite(t *testing.T, with ...func(*Tool)) *goalSite {
	t.Helper()
	offered := func(tool *Tool) { tool.Notes = tool.Goals.(NoteStore) }
	return goalSiteWithClock(t, statusBackend, func() time.Time { return goalNow }, append([]func(*Tool){offered}, with...)...)
}

// from is a write's body as who's own page sends it, with its reader.
func from(who, body string) string {
	return `{"reader":"` + who + `@example.test",` + strings.TrimPrefix(body, "{")
}

func leave(t *testing.T, s *goalSite, who, body string) string {
	t.Helper()
	status, got := s.send(t, who, http.MethodPost, NotesPath, from(who, body))
	if status != http.StatusOK {
		t.Fatalf("%s leaves %s: %d %s", who, body, status, got)
	}
	return strings.TrimSpace(got)
}

func readNotes(t *testing.T, s *goalSite, who, query string) string {
	t.Helper()
	status, got := s.send(t, who, http.MethodGet, NotesPath+query, "")
	if status != http.StatusOK {
		t.Fatalf("%s reads %s: %d %s", who, query, status, got)
	}
	return strings.TrimSpace(got)
}

func TestANoteIsPassedFromPlayerToPlayer(t *testing.T) {
	s := noteSite(t)
	if got, want := readNotes(t, s, "player", "?world=survival&world=creative"),
		`{"notes":[{"world":"survival","revision":0,"note":null},{"world":"creative","revision":0,"note":null}],"reader":"player@example.test"}`; got != want {
		t.Errorf("no notes yet\n got %s\nwant %s", got, want)
	}
	first := `{"world":"survival","revision":1,"note":{"changed":"The bridge has two pillars.","next":"Build the third.","written_at":"2026-12-20T20:00:00Z","mine":true}}`
	if got := leave(t, s, "player", `{"world":"survival","changed":"  The bridge\n has two\tpillars. ","next":" Build the third. ","revision":0}`); got != first {
		t.Errorf("as saved\n got %s\nwant %s", got, first)
	}
	// The next player sees it as someone else's, and only on its own World.
	if got, want := readNotes(t, s, "both", "?world=creative&world=survival"),
		`{"notes":[{"world":"creative","revision":0,"note":null},`+strings.Replace(first, `"mine":true`, `"mine":false`, 1)+`],"reader":"both@example.test"}`; got != want {
		t.Errorf("the next player\n got %s\nwant %s", got, want)
	}
	// Anyone with the grant may leave the next one. A next step is optional.
	second := `{"world":"survival","revision":2,"note":{"changed":"The bridge is finished.","next":"","written_at":"2026-12-20T20:00:00Z","mine":true}}`
	if got := leave(t, s, "both", `{"world":"survival","changed":"The bridge is finished.","revision":1}`); got != second {
		t.Errorf("the next note\n got %s\nwant %s", got, second)
	}
	if calls := s.seen(); len(calls) != 0 {
		t.Errorf("notes reached the backend: %v", calls)
	}
	// The reader's own address is the only one an answer names.
	if got := readNotes(t, s, "player", "?world=survival"); strings.Contains(got, "both@") {
		t.Errorf("an answer names another Member: %s", got)
	}
	for _, leak := range []string{"bridge", "pillar", "example.test"} {
		if strings.Contains(s.logs.String(), leak) {
			t.Errorf("the log says %q: %s", leak, s.logs.String())
		}
	}
}

func TestAStaleNoteNeverReplacesANewerOne(t *testing.T) {
	s := noteSite(t)
	leave(t, s, "player", `{"world":"creative","changed":"The tower has walls.","revision":0}`)
	newer := leave(t, s, "both", `{"world":"creative","changed":"The tower has a roof.","revision":1}`)
	for _, c := range []struct{ path, body string }{
		{NotesPath, `{"world":"creative","changed":"The tower has windows.","revision":1}`},
		{NotesPath, `{"world":"creative","changed":"The tower has windows.","revision":0}`},
		{WithdrawNotePath, `{"world":"creative","revision":1}`},
	} {
		if status, body := s.send(t, "player", http.MethodPost, c.path, from("player", c.body)); status != http.StatusConflict || code(t, body) != "conflict" {
			t.Errorf("%s %s: %d %s", c.path, c.body, status, body)
		}
	}
	if got := readNotes(t, s, "both", "?world=creative"); got != `{"notes":[`+newer+`],"reader":"both@example.test"}` {
		t.Errorf("after the stale writes: %s", got)
	}
}

func TestOnlyTheWriterWithdrawsANote(t *testing.T) {
	s := noteSite(t)
	leave(t, s, "player", `{"world":"survival","changed":"The bridge has two pillars.","next":"Build the third.","revision":0}`)
	if status, body := s.send(t, "both", http.MethodPost, WithdrawNotePath, from("both", `{"world":"survival","revision":1}`)); status != http.StatusForbidden || code(t, body) != "not_writer" {
		t.Errorf("someone else: %d %s", status, body)
	}
	gone := `{"world":"survival","revision":2,"note":null}`
	for _, revision := range []string{"1", "2"} {
		status, body := s.send(t, "player", http.MethodPost, WithdrawNotePath, from("player", `{"world":"survival","revision":`+revision+`}`))
		if status != http.StatusOK || strings.TrimSpace(body) != gone {
			t.Errorf("the writer, from revision %s: %d %s", revision, status, body)
		}
	}
	// A form opened before the withdrawal can't bring a note back.
	if status, body := s.send(t, "both", http.MethodPost, NotesPath, from("both", `{"world":"survival","changed":"Third pillar.","revision":1}`)); status != http.StatusConflict {
		t.Errorf("a save from before the withdrawal: %d %s", status, body)
	}
	if n, _ := s.store.GetMinecraftNote(context.Background(), "survival"); n != (store.MinecraftNote{World: "survival", Revision: 2}) {
		t.Errorf("the withdrawal kept something: %+v", n)
	}
}

func TestNotesNeedTheLaunchersGrant(t *testing.T) {
	s := noteSite(t)
	leave(t, s, "player", `{"world":"survival","changed":"The bridge has two pillars.","revision":0}`)
	for who, want := range map[string]struct {
		status int
		code   string
	}{
		"":      {http.StatusUnauthorized, "signed_out"},
		"none":  {http.StatusForbidden, "no_access"},
		"admin": {http.StatusForbidden, "no_access"},
	} {
		for _, c := range []struct{ method, path, body string }{
			{http.MethodGet, NotesPath + "?world=survival", ""},
			{http.MethodPost, NotesPath, from(who, `{"world":"survival","changed":"Mine now.","revision":1}`)},
			{http.MethodPost, WithdrawNotePath, from(who, `{"world":"survival","revision":1}`)},
		} {
			status, body := s.send(t, who, c.method, c.path, c.body)
			if status != want.status || code(t, body) != want.code || strings.Contains(body, "bridge") {
				t.Errorf("%q, %s %s: %d %s", who, c.method, c.path, status, body)
			}
		}
	}
	if n, _ := s.store.GetMinecraftNote(context.Background(), "survival"); n.Revision != 1 {
		t.Errorf("a refused write reached the note: %+v", n)
	}
}

// A page read for one Member can't write as the next, who signed in from
// another tab after it last asked. The refusal comes before anything the site
// says about the words or the note.
func TestANoteIsNeverWrittenAsAnotherMember(t *testing.T) {
	s := noteSite(t)
	leave(t, s, "both", `{"world":"creative","changed":"The tower has walls.","revision":0}`)
	kept := readNotes(t, s, "both", "?world=survival&world=creative")
	for _, c := range []struct{ path, body string }{
		{NotesPath, `{"world":"survival","changed":"The bridge has two pillars.","revision":0}`},
		{NotesPath, `{"world":"creative","changed":"The tower has a roof.","revision":1}`},
		{NotesPath, `{"world":"creative","changed":"The tower has a roof.","revision":0}`},
		{NotesPath, `{"world":"creative","changed":"","revision":1}`},
		{WithdrawNotePath, `{"world":"creative","revision":1}`},
	} {
		status, got := s.send(t, "both", http.MethodPost, c.path, from("player", c.body))
		if status != http.StatusConflict || code(t, got) != "reader_changed" || strings.Contains(got, "example.test") {
			t.Errorf("%s %s: %d %s", c.path, c.body, status, got)
		}
	}
	if got := readNotes(t, s, "both", "?world=survival&world=creative"); got != kept {
		t.Errorf("a refused write changed a note\n got %s\nwant %s", got, kept)
	}
}

// A Member who loses the grant between the site's check and the write changes
// nothing.
func TestANoteWriteHoldsToTheCheckedMembership(t *testing.T) {
	s := noteSite(t, func(tool *Tool) {
		current := tool.Current
		tool.Current = func(w http.ResponseWriter, r *http.Request) (store.Member, bool, error) {
			m, ok, err := current(w, r)
			m.Generation = "g0"
			return m, ok, err
		}
	})
	ctx := context.Background()
	kept, err := s.store.SaveMinecraftNote(ctx, store.NoteEditor{Email: "player@example.test", Generation: "g1", Need: []string{Grant}},
		store.MinecraftNote{World: "survival", Changed: "The bridge has two pillars.", By: "player@example.test", WrittenAt: goalNow})
	if err != nil {
		t.Fatal(err)
	}
	for path, body := range map[string]string{
		NotesPath:        `{"world":"survival","changed":"The bridge is finished.","revision":1}`,
		WithdrawNotePath: `{"world":"survival","revision":1}`,
	} {
		if status, got := s.send(t, "player", http.MethodPost, path, from("player", body)); status != http.StatusForbidden || code(t, got) != "no_access" {
			t.Errorf("%s: %d %s", path, status, got)
		}
	}
	if n, _ := s.store.GetMinecraftNote(ctx, "survival"); n != kept {
		t.Errorf("a write under an older membership changed the note: %+v", n)
	}
}

func TestANoteIsShortPlainText(t *testing.T) {
	s := noteSite(t)
	send := func(changed, next string) (int, string) {
		cur, err := s.store.GetMinecraftNote(context.Background(), "survival")
		if err != nil {
			t.Fatal(err)
		}
		body, err := json.Marshal(map[string]any{"reader": "player@example.test", "world": "survival", "changed": changed, "next": next, "revision": cur.Revision})
		if err != nil {
			t.Fatal(err)
		}
		return s.send(t, "player", http.MethodPost, NotesPath, string(body))
	}
	// The limits are in characters, not bytes.
	// A letter and its combining mark are two characters.
	if status, body := send(strings.Repeat("e\u0301", 140), strings.Repeat("e\u0301", 70)); status != http.StatusOK {
		t.Errorf("combining marks to both limits: %d %s", status, body)
	}
	if status, body := send(strings.Repeat("e\u0301", 140)+"e", ""); status != http.StatusBadRequest || code(t, body) != "bad_changed" {
		t.Errorf("combining marks one over in what changed: %d %s", status, body)
	}
	for _, letter := range []string{"a", "é", "🧱"} {
		if status, body := send(strings.Repeat(letter, 280), strings.Repeat(letter, 140)); status != http.StatusOK {
			t.Errorf("%s to both limits: %d %s", letter, status, body)
		}
		if status, body := send(strings.Repeat(letter, 281), ""); status != http.StatusBadRequest || code(t, body) != "bad_changed" {
			t.Errorf("%s one over in what changed: %d %s", letter, status, body)
		}
		if status, body := send("Walls.", strings.Repeat(letter, 141)); status != http.StatusBadRequest || code(t, body) != "bad_next" {
			t.Errorf("%s one over in the next step: %d %s", letter, status, body)
		}
	}
	// Space around a line, U+0085 included, doesn't count.
	if status, body := send(strings.Repeat("a", 280)+" \u0085", "\u0085"+strings.Repeat("a", 140)); status != http.StatusOK {
		t.Errorf("both limits with space around them: %d %s", status, body)
	}
	// Markup is only characters.
	if status, body := send("<b>Walls</b> & <script>", ""); status != http.StatusOK {
		t.Errorf("markup as text: %d %s", status, body)
	}
	if n, _ := s.store.GetMinecraftNote(context.Background(), "survival"); n.Changed != "<b>Walls</b> & <script>" {
		t.Errorf("kept %q", n.Changed)
	}
}

// What a note may hold. web/src/minecraft/notes.test.ts holds the form to the
// same cases.
func TestANoteHoldsOnlyWhatTheFormTakes(t *testing.T) {
	raw, err := os.ReadFile("testdata/note_text.json")
	if err != nil {
		t.Fatal(err)
	}
	type text struct{ Changed, Next string }
	var cases []struct {
		About string
		text
		Refused string
		Kept    text
	}
	if err := json.Unmarshal(raw, &cases); err != nil || len(cases) == 0 {
		t.Fatalf("%d cases: %v", len(cases), err)
	}
	for _, c := range cases {
		s := noteSite(t)
		body, err := json.Marshal(map[string]any{"reader": "player@example.test", "world": "survival", "changed": c.Changed, "next": c.Next, "revision": 0})
		if err != nil {
			t.Fatal(err)
		}
		status, got := s.send(t, "player", http.MethodPost, NotesPath, string(body))
		if c.Refused != "" {
			if status != http.StatusBadRequest || code(t, got) != "bad_"+c.Refused {
				t.Errorf("%s: %d %s", c.About, status, got)
			}
			continue
		}
		n, _ := s.store.GetMinecraftNote(context.Background(), "survival")
		if status != http.StatusOK || (text{n.Changed, n.Next}) != c.Kept {
			t.Errorf("%s: %d, kept %+q", c.About, status, []string{n.Changed, n.Next})
		}
	}
}

func TestNoteRequestsThatAreNotOne(t *testing.T) {
	s := noteSite(t)
	for _, query := range []string{"", "?world=", "?world=Survival", "?world=survival&world=survival", "?world=survival&extra=1",
		"?world=a&world=b&world=c&world=d&world=e&world=f&world=g&world=h&world=i", "?world=survival;world=creative"} {
		if status, body := s.send(t, "player", http.MethodGet, NotesPath+query, ""); status != http.StatusBadRequest || code(t, body) != "bad_request" {
			t.Errorf("GET %s: %d %s", query, status, body)
		}
	}
	readNotes(t, s, "player", "?world=a&world=b&world=c&world=d&world=e&world=f&world=g&world=h")
	bad := []string{"", "[]"}
	for _, body := range []string{`{"world":"survival","changed":"Walls."}`, `{"world":"survival","revision":0}`, `{"changed":"Walls.","revision":0}`,
		`{"world":"No","changed":"Walls.","revision":0}`, `{"world":"survival","changed":"Walls.","revision":-1}`, `{"world":"survival","changed":7,"revision":0}`,
		`{"world":"survival","changed":"` + strings.Repeat(" ", maxNoteBody) + `Walls.","revision":0}`} {
		bad = append(bad, from("player", body))
	}
	for _, body := range bad {
		if status, got := s.send(t, "player", http.MethodPost, NotesPath, body); status != http.StatusBadRequest || code(t, got) != "bad_request" {
			t.Errorf("POST %.80s: %d %s", body, status, got)
		}
	}
	for _, path := range []string{NotesPath, WithdrawNotePath} {
		for _, reader := range []string{``, `"reader":"",`, `"reader":null,`, `"reader":7,`} {
			body := `{` + reader + `"world":"survival","changed":"Walls.","revision":0}`
			if status, got := s.send(t, "player", http.MethodPost, path, body); status != http.StatusBadRequest || code(t, got) != "bad_request" {
				t.Errorf("%s %s: %d %s", path, body, status, got)
			}
		}
		body := from("player", `{"world":"survival","changed":"Walls.","revision":0}`)
		if status, got := s.send(t, "player", http.MethodPost, path, body, "Sec-Fetch-Site", "cross-site"); status != http.StatusForbidden || code(t, got) != "cross_site" {
			t.Errorf("%s from another site: %d %s", path, status, got)
		}
		if status, _ := s.send(t, "player", http.MethodPost, path, body, "Content-Type", "text/plain"); status != http.StatusUnsupportedMediaType {
			t.Errorf("%s as text: %d", path, status)
		}
	}
	if n, _ := s.store.GetMinecraftNote(context.Background(), "survival"); n.Revision != 0 {
		t.Errorf("a refused request changed the note: %+v", n)
	}
}

type brokenNotes struct{}

var errNoteStore = errors.New("the table is out")

func (brokenNotes) GetMinecraftNote(context.Context, string) (store.MinecraftNote, error) {
	return store.MinecraftNote{}, errNoteStore
}
func (brokenNotes) SaveMinecraftNote(context.Context, store.NoteEditor, store.MinecraftNote) (store.MinecraftNote, error) {
	return store.MinecraftNote{}, errNoteStore
}
func (brokenNotes) WithdrawMinecraftNote(context.Context, store.NoteEditor, string, int64) (store.MinecraftNote, error) {
	return store.MinecraftNote{}, errNoteStore
}

// Notes that can't be reached, or aren't offered, leave the worlds' own
// requests as they were.
func TestTheWorldsAnswerWhateverTheNotesDo(t *testing.T) {
	for name, c := range map[string]struct {
		with   func(*Tool)
		status int
		code   string
	}{
		"broken":      {func(tool *Tool) { tool.Notes = brokenNotes{} }, http.StatusServiceUnavailable, "tool_unavailable"},
		"not offered": {func(tool *Tool) { tool.Notes = nil }, http.StatusNotFound, "not_offered"},
	} {
		s := noteSite(t, c.with)
		for _, note := range []struct{ method, path, body string }{
			{http.MethodGet, NotesPath + "?world=survival", ""},
			{http.MethodPost, NotesPath, from("player", `{"world":"survival","changed":"Walls.","revision":0}`)},
			{http.MethodPost, WithdrawNotePath, from("player", `{"world":"survival","revision":0}`)},
		} {
			if status, body := s.send(t, "player", note.method, note.path, note.body); status != c.status || code(t, body) != c.code {
				t.Errorf("%s, %s %s: %d %s", name, note.method, note.path, status, body)
			}
		}
		if calls := s.seen(); len(calls) != 0 {
			t.Errorf("%s: notes reached the backend: %v", name, calls)
		}
		for _, control := range []struct {
			method, path, body string
			status             int
		}{
			{http.MethodGet, "/api/minecraft/server", "", http.StatusOK},
			{http.MethodPost, "/api/minecraft/server/start", `{"world":"survival"}`, http.StatusAccepted},
			{http.MethodPost, "/api/minecraft/server/stop", `{"world":"survival"}`, http.StatusAccepted},
		} {
			if status, body := s.send(t, "player", control.method, control.path, control.body); status != control.status {
				t.Errorf("%s, %s %s: %d %s", name, control.method, control.path, status, body)
			}
		}
		if calls := strings.Join(s.seen(), ", "); calls != "GET /server, POST /server/start, POST /server/stop" {
			t.Errorf("%s: the backend saw %s", name, calls)
		}
	}
}
