package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/aws/aws-lambda-go/events"

	"github.com/CraigDevJohnson/the-lobby/internal/app"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// TestMain runs the site itself when a test starts this binary as the site.
// SITE_TEST_CA is a certificate the site then trusts.
func TestMain(m *testing.M) {
	ca, asSite := os.LookupEnv("SITE_TEST_CA")
	if !asSite {
		os.Exit(m.Run())
	}
	roots := x509.NewCertPool()
	roots.AppendCertsFromPEM([]byte(ca))
	http.DefaultTransport.(*http.Transport).TLSClientConfig = &tls.Config{RootCAs: roots}
	main()
}

// notReady is what the site logs when a start-up connection went wrong.
const notReady = "the table or the Minecraft backend was not ready at start-up"

// refusal is what DynamoDB says to a role without the permission. On AWS it
// also has the account's number.
const refusal = `{"__type":"com.amazon.coral.service#AccessDeniedException","Message":"User: arn:aws:sts::ACCOUNT:assumed-role/site is not authorized"}`

// standIns are a table and a Minecraft backend that answer, fail or hang. They
// count the table's reads, and the connections and requests of a backend that
// answers. env is the site's settings beside them.
type standIns struct {
	reads, connections, requests atomic.Int32
	env                          []string
}

func newStandIns(t *testing.T, table, backend string) *standIns {
	t.Helper()
	s := &standIns{}
	hang := make(chan struct{})
	tableServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.reads.Add(1)
		body, _ := io.ReadAll(r.Body)
		if r.Header.Get("X-Amz-Target") != "DynamoDB_20120810.GetItem" || !strings.Contains(string(body), `"session#start-up"`) {
			t.Errorf("the table was asked %s %s", r.Header.Get("X-Amz-Target"), body)
		}
		switch table {
		case "fails":
			w.Header().Set("Content-Type", "application/x-amz-json-1.0")
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, refusal)
		case "hangs":
			<-hang
		default:
			w.Header().Set("Content-Type", "application/x-amz-json-1.0")
			_, _ = io.WriteString(w, "{}")
		}
	}))
	t.Cleanup(tableServer.Close)
	t.Cleanup(func() { close(hang) })

	launcher := httptest.NewUnstartedServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { s.requests.Add(1) }))
	launcher.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			s.connections.Add(1)
		}
	}
	launcher.StartTLS()
	t.Cleanup(launcher.Close)
	address := launcher.Listener.Addr().String()
	if backend != "answers" {
		silent, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { silent.Close() })
		address = silent.Addr().String()
		if backend == "fails" {
			silent.Close()
		}
	}
	s.env = []string{
		"SITE_TEST_CA=" + string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: launcher.Certificate().Raw})),
		"SITE_ENV=dev",
		"SESSIONS_TABLE=site-test-sessions",
		"MINECRAFT_BACKEND_URL=https://" + address,
		"AWS_ENDPOINT_URL=" + tableServer.URL,
		"AWS_REGION=us-west-2",
		"AWS_ACCESS_KEY_ID=AKIDEXAMPLE",
		"AWS_SECRET_ACCESS_KEY=secret",
	}
	return s
}

// On Lambda the site opens its table's and the Minecraft backend's
// connections before it asks for its first event: one read of the table and
// no request to the backend. It asks for the event all the same when either
// fails or never answers, and logs that once, with the kind of failure and
// nothing of what AWS said.
func TestTheLambdaConnectsBeforeItsFirstEvent(t *testing.T) {
	for _, c := range []struct {
		name, table, backend string
		connections          int32
		logged               string
	}{
		{"both answer", "answers", "answers", 1, ""},
		{"both fail", "fails", "fails", 0, `"table":"refused: AccessDeniedException","minecraft":"could not connect"`},
		{"both hang", "hangs", "hangs", 0, `"table":"not in time","minecraft":"not in time"`},
		{"only the table fails", "fails", "answers", 1, `"table":"refused: AccessDeniedException","minecraft":"ready"`},
		{"only the table hangs", "hangs", "answers", 1, `"table":"not in time","minecraft":"ready"`},
		{"only the backend fails", "answers", "fails", 0, `"table":"ready","minecraft":"could not connect"`},
		{"only the backend hangs", "answers", "hangs", 0, `"table":"ready","minecraft":"not in time"`},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			s := newStandIns(t, c.table, c.backend)
			asked := make(chan struct{}, 1)
			events := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
				asked <- struct{}{}
				<-r.Context().Done()
			}))
			t.Cleanup(events.Close)

			var logged bytes.Buffer
			site := exec.Command(os.Args[0])
			site.Env = append(s.env, "AWS_LAMBDA_RUNTIME_API="+events.Listener.Addr().String())
			site.Stderr = &logged
			if err := site.Start(); err != nil {
				t.Fatal(err)
			}
			select {
			case <-asked:
			case <-time.After(8 * time.Second):
				t.Error("the site did not ask for its first event")
			}
			_ = site.Process.Kill()
			_ = site.Wait()

			if s.reads.Load() != 1 || s.connections.Load() != c.connections || s.requests.Load() != 0 {
				t.Errorf("%d table reads, %d backend connections and %d backend requests, want 1, %d and 0", s.reads.Load(), s.connections.Load(), s.requests.Load(), c.connections)
			}
			want := 1
			if c.logged == "" {
				want = 0
			}
			if n := strings.Count(logged.String(), notReady); n != want || !strings.Contains(logged.String(), c.logged) {
				t.Errorf("logged %d times, want %d with %s: %s", n, want, c.logged, logged.String())
			}
			if strings.Contains(logged.String(), "arn:") {
				t.Errorf("the log has what AWS said: %s", logged.String())
			}
		})
	}
}

// Off Lambda the site opens neither connection. Its address is taken here, so
// it stops as soon as it has started.
func TestALocalSiteDoesNotConnect(t *testing.T) {
	s := newStandIns(t, "answers", "answers")
	taken, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { taken.Close() })
	site := exec.Command(os.Args[0])
	site.Env = append(s.env, "SITE_ADDR="+taken.Addr().String())
	logged, err := site.CombinedOutput()
	if err == nil || !strings.Contains(string(logged), `"msg":"listening"`) {
		t.Fatalf("the site did not start: %v, %s", err, logged)
	}
	if s.reads.Load() != 0 || s.connections.Load() != 0 {
		t.Errorf("%d table reads and %d backend connections, want none", s.reads.Load(), s.connections.Load())
	}
}

// On Lambda the daily rule's event runs the daily iCloud update, an API
// Gateway HTTP request goes to the site, and an event the site doesn't know
// is an error, not an answer that looks like a success.
func TestLambdaTellsTheDailyEventFromARequest(t *testing.T) {
	var daily, google, served int
	handle := lambdaHandler(&app.Site{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodGet && r.URL.Path == "/healthz" {
				served++
			}
			w.WriteHeader(http.StatusNoContent)
		}),
		DailyGoogle: func(context.Context) error { google++; return nil },
		DailyICloud: func(context.Context) error {
			daily++
			return nil
		},
	})
	ctx := context.Background()

	if out, err := handle(ctx, json.RawMessage(`{"task":"icloud-daily"}`)); err != nil || out != nil || daily != 1 || served != 0 {
		t.Fatalf("the daily event: %v, %v; %d daily runs, %d requests", out, err, daily, served)
	}

	if out, err := handle(ctx, json.RawMessage(`{"task":"google-daily"}`)); err != nil || out != nil || google != 1 || daily != 1 || served != 0 {
		t.Fatalf("Google task: %v, %v; Google %d, iCloud %d, HTTP %d", out, err, google, daily, served)
	}
	request, _ := json.Marshal(events.APIGatewayV2HTTPRequest{
		Version: "2.0",
		RawPath: "/healthz",
		RequestContext: events.APIGatewayV2HTTPRequestContext{
			HTTP: events.APIGatewayV2HTTPRequestContextHTTPDescription{Method: http.MethodGet, Path: "/healthz"},
		},
	})
	out, err := handle(ctx, request)
	if res, ok := out.(events.APIGatewayV2HTTPResponse); err != nil || !ok || res.StatusCode != http.StatusNoContent || served != 1 || daily != 1 {
		t.Fatalf("a request: %v, %v; %d daily runs, %d requests", out, err, daily, served)
	}
	// A request is never the daily event, whatever else it carries.
	var both map[string]any
	_ = json.Unmarshal(request, &both)
	both["task"] = "icloud-daily"
	request, _ = json.Marshal(both)
	if _, err := handle(ctx, request); err != nil || served != 2 || daily != 1 {
		t.Fatalf("a request carrying the task: %v; %d daily runs, %d requests", err, daily, served)
	}

	for _, raw := range []string{`{}`, `{"task":"something-else"}`, `{"source":"aws.events","detail-type":"Scheduled Event"}`, `"icloud-daily"`, `not json`} {
		if out, err := handle(ctx, json.RawMessage(raw)); err == nil || out != nil {
			t.Errorf("%s: %v, %v; want an error", raw, out, err)
		}
	}
	if served != 2 || daily != 1 {
		t.Fatalf("an unknown event ran something: %d daily runs, %d requests", daily, served)
	}
}

// changedAfterRead is a store where something else changes the Members just
// after `site member add` has read one: then runs once, after GetMember.
type changedAfterRead struct {
	*store.Memory
	then func()
}

func (c *changedAfterRead) GetMember(ctx context.Context, email string) (store.Member, error) {
	m, err := c.Memory.GetMember(ctx, email)
	if then := c.then; then != nil {
		c.then = nil
		then()
	}
	return m, err
}

// `site member add` writes only over what it read: a new Member where the
// address had no record, and new Tools over the same invitation, a record
// made before generations included. When the Member was added, removed or
// invited again meanwhile, it writes nothing and says to run it again, so it
// never brings back a removed Member or replaces the new invitation's Tools
// and generation.
func TestMemberAddWritesOnlyOverWhatItRead(t *testing.T) {
	ctx := context.Background()
	const email = "member@example.com"
	add := func(st store.Store, tool string) error {
		return memberCommand(ctx, st, []string{"add", "Member@Example.com", tool})
	}

	st := store.NewMemory()
	if err := add(st, "soccer"); err != nil {
		t.Fatal(err)
	}
	first, err := st.GetMember(ctx, email)
	if err != nil || first.Generation == "" || !slices.Equal(first.Tools, []string{"soccer"}) {
		t.Fatalf("a new Member: %+v, %v", first, err)
	}
	if err := add(st, "minecraft"); err != nil {
		t.Fatal(err)
	}
	if m, _ := st.GetMember(ctx, email); m.Generation != first.Generation || !slices.Equal(m.Tools, []string{"minecraft"}) {
		t.Fatalf("new Tools for the same invitation: %+v", m)
	}
	_ = st.PutMember(ctx, store.Member{Email: email, Tools: []string{"soccer"}})
	if err := add(st, "minecraft"); err != nil {
		t.Fatal(err)
	}
	if m, _ := st.GetMember(ctx, email); m.Generation != "" || !slices.Equal(m.Tools, []string{"minecraft"}) {
		t.Fatalf("new Tools for a Member from before generations: %+v", m)
	}

	theirs := store.Member{Email: email, Tools: []string{"foundry"}, Generation: "theirs"}
	for _, c := range []struct {
		name     string
		before   *store.Member // the record the command reads, nil for none
		reinvite bool          // whether the address is invited again meanwhile, or only removed
	}{
		{"added meanwhile", nil, true},
		{"removed meanwhile", &store.Member{Email: email, Tools: []string{"soccer"}, Generation: "first"}, false},
		{"invited again meanwhile", &store.Member{Email: email, Tools: []string{"soccer"}, Generation: "first"}, true},
		{"from before generations, removed meanwhile", &store.Member{Email: email, Tools: []string{"soccer"}}, false},
		{"from before generations, invited again meanwhile", &store.Member{Email: email, Tools: []string{"soccer"}}, true},
	} {
		st := store.NewMemory()
		if c.before != nil {
			_ = st.PutMember(ctx, *c.before)
		}
		err := add(&changedAfterRead{Memory: st, then: func() {
			_ = st.DeleteMember(ctx, email)
			if c.reinvite {
				_ = st.PutMember(ctx, theirs)
			}
		}}, "minecraft")
		if err == nil || !strings.Contains(err.Error(), "run the command again") {
			t.Errorf("%s: %v, want to be told to run the command again", c.name, err)
		}
		m, err := st.GetMember(ctx, email)
		switch {
		case c.reinvite && (err != nil || m.Generation != "theirs" || !slices.Equal(m.Tools, []string{"foundry"})):
			t.Errorf("%s: the command wrote over the new invitation: %+v, %v", c.name, m, err)
		case !c.reinvite && !errors.Is(err, store.ErrNotFound):
			t.Errorf("%s: the command brought the removed Member back: %+v, %v", c.name, m, err)
		}
	}
}

// `site member add` with an admin Tool also gives the Tool it runs, to a new
// Member and to one it changes, never the reverse (#356).
func TestMemberAddGivesTheToolAnAdminToolRuns(t *testing.T) {
	ctx := context.Background()
	const email = "member@example.com"
	for _, c := range []struct{ admin, tool string }{{"minecraft-admin", "minecraft"}, {"foundry-admin", "foundry"}} {
		st := store.NewMemory()
		for _, step := range []struct{ typed, want []string }{
			{[]string{c.admin}, []string{c.admin, c.tool}},
			{[]string{c.tool}, []string{c.tool}},
			{[]string{"wish", c.admin}, []string{"wish", c.admin, c.tool}},
			{nil, []string{}},
		} {
			if err := memberCommand(ctx, st, append([]string{"add", email}, step.typed...)); err != nil {
				t.Fatal(err)
			}
			if m, _ := st.GetMember(ctx, email); !slices.Equal(m.Tools, step.want) || m.Tools == nil {
				t.Errorf("add %v: %v, want %v", step.typed, m.Tools, step.want)
			}
		}
	}
}

// `site member remove` that fails once the Member's record is marked leaves
// them listed and without access. Until it is run again, `site member add`
// for the address writes nothing and says to remove it again. Run again, it
// finishes: the record and what was left of their calendar go, and the
// address is then added as a new Member with nothing of the old one's.
func TestMemberRemoveThatFailedIsFinishedByRunningItAgain(t *testing.T) {
	ctx := context.Background()
	const email = "member@example.com"
	st := store.NewMemory()
	run := func(args ...string) error { return memberCommand(ctx, st, args) }
	if err := run("add", email, "soccer"); err != nil {
		t.Fatal(err)
	}
	first, _ := st.GetMember(ctx, email)
	_ = st.PutGoogle(ctx, store.Google{Email: email, Token: "sealed", ConnectionID: "google-1"})
	_ = st.PutSession(ctx, store.Session{ID: "cookie", Email: email, MemberGeneration: first.Generation, ExpiresAt: time.Now().Add(time.Hour)})

	failed := errors.New("the table stopped answering")
	st.FailCleanup(failed)
	if err := run("remove", "Member@Example.com"); !errors.Is(err, failed) {
		t.Fatalf("the removal: %v, want its cleanup's failure", err)
	}
	if _, err := st.GetSession(ctx, "cookie"); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("their Sign-in session stayed: %v", err)
	}
	if _, err := st.GetMember(ctx, email); !errors.Is(err, store.ErrRemoving) {
		t.Errorf("the Member after the failed removal: %v, want ErrRemoving", err)
	}
	if all, _ := st.ListMembers(ctx); len(all) != 1 || all[0].Email != email {
		t.Errorf("member list no longer shows them: %+v", all)
	}
	if err := run("add", email, "minecraft"); err == nil || !strings.Contains(err.Error(), "member remove") || strings.Contains(err.Error(), email) {
		t.Errorf("an add meanwhile: %v, want to be told to remove the address again", err)
	}
	if _, err := st.GetMember(ctx, email); !errors.Is(err, store.ErrRemoving) {
		t.Errorf("the add took the mark off: %v", err)
	}

	st.FailCleanup(nil)
	if err := run("remove", email); err != nil {
		t.Fatalf("removing again: %v", err)
	}
	if all, _ := st.ListMembers(ctx); len(all) != 0 {
		t.Errorf("the record stayed: %+v", all)
	}
	if err := run("add", email, "minecraft"); err != nil {
		t.Fatalf("adding the address once the removal finished: %v", err)
	}
	if m, err := st.GetMember(ctx, email); err != nil || m.Generation == "" || m.Generation == first.Generation || !slices.Equal(m.Tools, []string{"minecraft"}) {
		t.Errorf("the new Member: %+v, %v", m, err)
	}
	if _, err := st.GetGoogle(ctx, email); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("the new Member has the old one's Google connection: %v", err)
	}
}

// The Owner command withdraws the recap card a Member published when it takes
// Foundry from them or removes them. Giving Foundry back leaves the card
// withdrawn.
func TestMemberCommandWithdrawsTheRecapOfItsWriter(t *testing.T) {
	ctx := context.Background()
	const writer, player = "juniper@example.test", "marlow@example.test"
	st := store.NewMemory()
	run := func(args ...string) {
		t.Helper()
		if err := memberCommand(ctx, st, args); err != nil {
			t.Fatal(err)
		}
	}
	member := func(email string) store.Member {
		t.Helper()
		m, err := st.GetMember(ctx, email)
		if err != nil {
			t.Fatal(err)
		}
		return m
	}
	kept := func(r store.FoundryRecap, err error) store.FoundryRecap {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	run("add", "owner@example.test", "lobby-admin")
	run("add", writer, "foundry", "minecraft")
	run("add", player, "foundry")
	by := store.NewRecapMember(writer, member(writer).Generation)
	card := store.RecapCard{Session: 11, PlayedOn: "2026-12-12", LastDecision: "You kept the brass key.", Objective: "Reach the Hollow Bell.", OpenQuestion: "Who puts out the lanterns?"}
	publish := func() {
		t.Helper()
		r := kept(st.GetFoundryRecap(ctx, store.RecapGroup))
		r = kept(st.SetFoundryRecapGroup(ctx, store.WishEditor{Email: "owner@example.test", Generation: member("owner@example.test").Generation, Need: []string{"lobby-admin"}}, r,
			store.RecapGroupSettings{Members: []store.RecapMember{by, store.NewRecapMember(player, member(player).Generation)}, Writer: by}, time.Now()))
		r = kept(st.SaveFoundryRecapDraft(ctx, by, r, card))
		kept(st.PublishFoundryRecap(ctx, by, r, time.Now()))
	}

	publish()
	run("add", writer, "foundry")
	if now := st.StoredFoundryRecap(store.RecapGroup); now.Standing() != store.RecapPublished {
		t.Fatalf("taking another Tool changed the recap: %+v", now)
	}
	for _, tools := range [][]string{{"minecraft"}, {"foundry", "minecraft"}} {
		run(append([]string{"add", writer}, tools...)...)
		if now := st.StoredFoundryRecap(store.RecapGroup); now.Standing() != store.RecapWithdrawn || now.Draft != card || now.Writer != by {
			t.Errorf("with %v the store keeps %+v, want the draft alone", tools, now)
		}
	}

	publish()
	run("remove", writer)
	if now := st.StoredFoundryRecap(store.RecapGroup); now.Standing() != store.RecapWithdrawn || now.Draft != (store.RecapCard{}) || now.Writer != (store.RecapMember{}) || len(now.Members) != 1 {
		t.Errorf("after the removal the store keeps %+v", now)
	}
}
