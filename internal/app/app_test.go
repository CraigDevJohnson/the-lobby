package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/foundry"
	"github.com/CraigDevJohnson/the-lobby/internal/invite"
	"github.com/CraigDevJohnson/the-lobby/internal/linkimage"
	"github.com/CraigDevJohnson/the-lobby/internal/minecraft"
	"github.com/CraigDevJohnson/the-lobby/internal/session"
	"github.com/CraigDevJohnson/the-lobby/internal/soccer"
	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/tools"
	"github.com/CraigDevJohnson/the-lobby/internal/web"
	"github.com/CraigDevJohnson/the-lobby/internal/wish"
)

func TestAPIResponsesIdentifyTheSiteEvenWhenTheBackendLooksLikeTheGateway(t *testing.T) {
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"message":"Service Unavailable"}`))
	}))
	defer backend.Close()
	site, err := New(t.Context(), Config{Env: "local", SoccerURL: backend.URL}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	for path, status := range map[string]int{
		"/api/me":            http.StatusOK,
		"/api/me/devices":    http.StatusUnauthorized,
		"/api/soccer/league": http.StatusServiceUnavailable,
	} {
		rec := httptest.NewRecorder()
		site.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != status || rec.Result().Header.Get("X-Lobby-Response") != "1" {
			t.Errorf("%s: got %d, want %d marked by the site", path, rec.Code, status)
		}
	}
}

func TestToolAPIMounts(t *testing.T) {
	site, err := New(t.Context(), Config{Env: "local"}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	var paths []string
	err = chi.Walk(site.Handler.(chi.Routes), func(_, path string, _ http.Handler, _ ...func(http.Handler) http.Handler) error {
		paths = append(paths, path)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, tool := range tools.All {
		prefix := tool.APIPrefix
		if prefix != "" && !slices.ContainsFunc(paths, func(path string) bool {
			return path == prefix || strings.HasPrefix(path, prefix+"/")
		}) {
			t.Errorf("%s: no route under %s. Check internal/app/app.go and web/src/tools.ts", tool.ID, prefix)
		}
	}
}

// A calendar link's token stays out of the request log whether or not the
// request matched a route: a wrong method or a longer path is logged as the
// route too.
func TestRequestLogLeavesOutLinkTokens(t *testing.T) {
	var logged bytes.Buffer
	h, err := New(context.Background(), Config{Env: "local", SoccerURL: "http://127.0.0.1:1"}, slog.New(slog.NewTextHandler(&logged, nil)))
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ method, path string }{
		{http.MethodGet, "/soccer/link/c2VjcmV0dG9rZW4.ics"},
		{http.MethodPost, "/soccer/link/c2VjcmV0dG9rZW4.ics"},
		{http.MethodGet, "/soccer/link/c2VjcmV0dG9rZW4/extra"},
	} {
		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(c.method, c.path, nil))
	}
	if n := strings.Count(logged.String(), "path=/soccer/link/{token}"); n != 3 {
		t.Fatalf("%d of 3 link requests were logged as the route: %s", n, logged.String())
	}
	if strings.Contains(logged.String(), "c2VjcmV0dG9rZW4") {
		t.Fatalf("log carries the token: %s", logged.String())
	}
}

func TestSessionLinkRetirementOnlyInDev(t *testing.T) {
	for _, env := range []string{"dev", "prod", "local", ""} {
		tool, err := newSoccer(t.Context(), Config{Env: env, SoccerURL: "https://backend.example", SoccerSigning: "off"}, nil, nil, nil, slog.New(slog.DiscardHandler))
		if err != nil {
			t.Fatalf("env %q: %v", env, err)
		}
		if retired := tool.RetiredSessionLinkSHA256 != ""; retired != (env == "dev") {
			t.Errorf("env %q: retirement enabled = %t", env, retired)
		}
	}
}

// Requests to the soccer backend are signed everywhere but a developer's
// computer unless SOCCER_BACKEND_SIGNING says otherwise: "lambda" signs even
// locally, "off" never signs, and anything else stops the site from starting.
func TestSoccerSigningFollowsTheEnvironmentUnlessTold(t *testing.T) {
	t.Setenv("AWS_REGION", "us-west-2")
	log := slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil))
	const backend = "https://backend.example"
	for _, c := range []struct {
		env, signing string
		signed       bool
	}{
		{"local", "", false},
		{"dev", "", true},
		{"prod", "", true},
		{"local", "lambda", true},
		{"dev", "off", false},
		{"prod", "lambda", true},
	} {
		tool, err := newSoccer(context.Background(), Config{Env: c.env, SoccerURL: backend, SoccerSigning: c.signing}, nil, nil, nil, log)
		if err != nil {
			t.Fatalf("%s %q: %v", c.env, c.signing, err)
		}
		if got := tool.Sign != nil; got != c.signed {
			t.Errorf("env %s, SOCCER_BACKEND_SIGNING %q: signed %v, want %v", c.env, c.signing, got, c.signed)
		}
	}
	for _, env := range []string{"local", "prod"} {
		if _, err := newSoccer(context.Background(), Config{Env: env, SoccerURL: backend, SoccerSigning: "Lambda "}, nil, nil, nil, log); err == nil {
			t.Errorf("env %s: an unknown SOCCER_BACKEND_SIGNING was accepted", env)
		}
	}
	// With no backend to call there is nothing to sign, but a bad value is still refused.
	if _, err := newSoccer(context.Background(), Config{Env: "prod", SoccerSigning: "sometimes"}, nil, nil, nil, log); err == nil {
		t.Error("an unknown SOCCER_BACKEND_SIGNING was accepted when no backend is set")
	}
}

// The Minecraft routes' access check reads the Member record: no session is
// signed out, a Member without the grant a route asks for has no access
// (neither Minecraft grant includes the other), and one with it is named.
func TestLauncherAccessFollowsTheGrant(t *testing.T) {
	ctx := context.Background()
	st := store.NewMemory()
	sessions := &session.Manager{Store: st}
	h := &web.Handler{Store: st, Sessions: sessions, Log: slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil))}
	check := launcherAccess(h)

	ask := func(email string, grants ...string) (minecraft.Access, string) {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/minecraft/server", nil)
		if email != "" {
			rec := httptest.NewRecorder()
			if _, err := sessions.Start(ctx, rec, httptest.NewRequest(http.MethodGet, "/signin", nil), email); err != nil {
				t.Fatal(err)
			}
			for _, c := range rec.Result().Cookies() {
				req.AddCookie(c)
			}
		}
		a, who, err := check(httptest.NewRecorder(), req, grants...)
		if err != nil {
			t.Fatal(err)
		}
		return a, who
	}
	_ = st.PutMember(ctx, store.Member{Email: "admin@example.com", Tools: []string{"soccer", "minecraft-admin"}})
	_ = st.PutMember(ctx, store.Member{Email: "kid@example.com", Tools: []string{"minecraft"}})

	if a, _ := ask("", minecraft.Grant); a != minecraft.SignedOut {
		t.Errorf("no session: %v", a)
	}
	if a, _ := ask("admin@example.com", minecraft.Grant); a != minecraft.NoAccess {
		t.Errorf("minecraft-admin only, Launcher: %v", a)
	}
	if a, who := ask("kid@example.com", minecraft.Grant); a != minecraft.Granted || who != "kid@example.com" {
		t.Errorf("granted: %v %q", a, who)
	}
	// Minecraft Admin's routes ask for minecraft-admin, which the Launcher's
	// grant doesn't include.
	if a, who := ask("admin@example.com", minecraft.AdminGrant); a != minecraft.Granted || who != "admin@example.com" {
		t.Errorf("minecraft-admin, Minecraft Admin: %v %q", a, who)
	}
	if a, _ := ask("kid@example.com", minecraft.AdminGrant); a != minecraft.NoAccess {
		t.Errorf("minecraft only, Minecraft Admin: %v", a)
	}
}

// Every Tool's access check reads the Member record the same way
// (web.Handler.Member), so a Member whose removal has begun is signed out of
// each of them, with a Sign-in session from before the removal and every
// grant still on their record.
func TestAMemberBeingRemovedIsSignedOutOfEveryTool(t *testing.T) {
	ctx := context.Background()
	st := store.NewMemory()
	sessions := &session.Manager{Store: st}
	h := &web.Handler{Store: st, Sessions: sessions, Log: slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil))}
	const email = "player@example.com"
	_ = st.PutMember(ctx, store.Member{Email: email, Tools: []string{soccer.Grant, minecraft.Grant, foundry.Grant}, Generation: "first"})
	// A Sign-in session for each check: the first check after the removal
	// began ends the one it was given.
	signedIn := func() *http.Request {
		t.Helper()
		rec := httptest.NewRecorder()
		if _, err := sessions.Start(ctx, rec, httptest.NewRequest(http.MethodGet, "/signin", nil), email); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		for _, c := range rec.Result().Cookies() {
			req.AddCookie(c)
		}
		return req
	}
	requests := []*http.Request{signedIn(), signedIn(), signedIn()}
	if a, who, err := soccerAccess(h)(httptest.NewRecorder(), signedIn()); err != nil || a != soccer.Granted || who != email {
		t.Fatalf("before the removal: %v %q %v", a, who, err)
	}

	st.FailCleanup(errors.New("the table stopped answering"))
	if err := st.DeleteMember(ctx, email); err == nil {
		t.Fatal("the removal didn't fail")
	}
	if a, who, err := soccerAccess(h)(httptest.NewRecorder(), requests[0]); err != nil || a != soccer.SignedOut || who != "" {
		t.Errorf("Let's Plan Soccer: %v %q %v", a, who, err)
	}
	if a, who, err := launcherAccess(h)(httptest.NewRecorder(), requests[1], minecraft.Grant); err != nil || a != minecraft.SignedOut || who != "" {
		t.Errorf("the Minecraft Launcher: %v %q %v", a, who, err)
	}
	if a, who, err := foundryAccess(h)(httptest.NewRecorder(), requests[2], foundry.Grant); err != nil || a != foundry.SignedOut || who != "" {
		t.Errorf("Foundry: %v %q %v", a, who, err)
	}
}

// The Minecraft backend's signing setting is read like the soccer one's, and
// a bad value stops the site from starting even before a backend is named.
func TestMinecraftSigningFollowsTheEnvironmentUnlessTold(t *testing.T) {
	t.Setenv("AWS_REGION", "us-west-2")
	log := slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil))
	h := &web.Handler{}
	for _, c := range []struct {
		env, signing string
		signed       bool
	}{
		{"local", "", false},
		{"prod", "", true},
		{"local", "lambda", true},
		{"dev", "off", false},
	} {
		tool, err := newMinecraft(context.Background(), Config{Env: c.env, MinecraftURL: "https://backend.example", MinecraftSigning: c.signing}, h, log)
		if err != nil {
			t.Fatalf("%s %q: %v", c.env, c.signing, err)
		}
		if got := tool.Sign != nil; got != c.signed {
			t.Errorf("env %s, MINECRAFT_BACKEND_SIGNING %q: signed %v, want %v", c.env, c.signing, got, c.signed)
		}
	}
	if _, err := newMinecraft(context.Background(), Config{Env: "prod", MinecraftSigning: "always"}, h, log); err == nil {
		t.Error("an unknown MINECRAFT_BACKEND_SIGNING was accepted")
	}
	tool, err := newMinecraft(context.Background(), Config{Env: "local"}, h, log)
	if err != nil || tool.Backend != "" {
		t.Errorf("no MINECRAFT_BACKEND_URL locally: backend %q, err %v; want none", tool.Backend, err)
	}
}

// Foundry's access check reads the Member record like the Launcher's, for
// the grant the route asks about: no session is signed out, a Member without
// that grant has no access (neither Foundry grant includes the other, and the
// minecraft grant counts for neither), and one with it is named for the
// backend.
func TestFoundryAccessFollowsTheGrant(t *testing.T) {
	ctx := context.Background()
	st := store.NewMemory()
	sessions := &session.Manager{Store: st}
	h := &web.Handler{Store: st, Sessions: sessions, Log: slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil))}
	check := foundryAccess(h)

	ask := func(email string, grants ...string) (foundry.Access, string) {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, "/api/foundry/server", nil)
		if email != "" {
			rec := httptest.NewRecorder()
			if _, err := sessions.Start(ctx, rec, httptest.NewRequest(http.MethodGet, "/signin", nil), email); err != nil {
				t.Fatal(err)
			}
			for _, c := range rec.Result().Cookies() {
				req.AddCookie(c)
			}
		}
		a, who, err := check(httptest.NewRecorder(), req, grants...)
		if err != nil {
			t.Fatal(err)
		}
		return a, who
	}
	_ = st.PutMember(ctx, store.Member{Email: "admin@example.com", Tools: []string{"soccer", "foundry-admin"}})
	_ = st.PutMember(ctx, store.Member{Email: "kid@example.com", Tools: []string{"minecraft"}})
	_ = st.PutMember(ctx, store.Member{Email: "player@example.com", Tools: []string{"foundry"}})

	status := []string{foundry.Grant, foundry.AdminGrant}
	for _, grants := range [][]string{status, {foundry.AdminGrant}} {
		if a, _ := ask("", grants...); a != foundry.SignedOut {
			t.Errorf("%v, no session: %v", grants, a)
		}
		if a, _ := ask("kid@example.com", grants...); a != foundry.NoAccess {
			t.Errorf("%v, minecraft only: %v", grants, a)
		}
		if a, who := ask("admin@example.com", grants...); a != foundry.Granted || who != "admin@example.com" {
			t.Errorf("%v, foundry-admin: %v %q", grants, a, who)
		}
	}
	if a, who := ask("player@example.com", status...); a != foundry.Granted || who != "player@example.com" {
		t.Errorf("status, foundry: %v %q", a, who)
	}
	if a, _ := ask("player@example.com", foundry.AdminGrant); a != foundry.NoAccess {
		t.Errorf("changes, foundry only: %v", a)
	}
}

// Foundry's backend signing setting is read like the other backends', and a
// bad value stops the site from starting even before a backend is named.
// There is no local default: without FOUNDRY_BACKEND_URL nothing is called.
func TestFoundrySigningFollowsTheEnvironmentUnlessTold(t *testing.T) {
	t.Setenv("AWS_REGION", "us-west-2")
	log := slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil))
	h := &web.Handler{}
	for _, c := range []struct {
		env, signing string
		signed       bool
	}{
		{"local", "", false},
		{"dev", "", true},
		{"prod", "", true},
		{"local", "lambda", true},
		{"dev", "off", false},
	} {
		tool, err := newFoundry(context.Background(), Config{Env: c.env, FoundryURL: "https://backend.example/", FoundrySigning: c.signing}, h, log)
		if err != nil {
			t.Fatalf("%s %q: %v", c.env, c.signing, err)
		}
		if got := tool.Sign != nil; got != c.signed {
			t.Errorf("env %s, FOUNDRY_BACKEND_SIGNING %q: signed %v, want %v", c.env, c.signing, got, c.signed)
		}
		if tool.Backend != "https://backend.example" {
			t.Errorf("env %s: backend %q, want it without the trailing slash", c.env, tool.Backend)
		}
	}
	if _, err := newFoundry(context.Background(), Config{Env: "prod", FoundrySigning: "always"}, h, log); err == nil {
		t.Error("an unknown FOUNDRY_BACKEND_SIGNING was accepted")
	}
	tool, err := newFoundry(context.Background(), Config{Env: "local"}, h, log)
	if err != nil || tool.Backend != "" || tool.Sign != nil {
		t.Errorf("no FOUNDRY_BACKEND_URL locally: backend %q, signed %v, err %v; want none", tool.Backend, tool.Sign != nil, err)
	}
}

// FOUNDRY_JOIN_URL reaches the Tool as it is, and one that is not exactly
// Foundry's join page stops the site from starting, as the controller does.
func TestFoundryJoinPageIsCheckedAtStart(t *testing.T) {
	log := slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil))
	h := &web.Handler{}
	tool, err := newFoundry(context.Background(), Config{Env: "local", FoundryJoinURL: "https://vtt.example.net:30000/join"}, h, log)
	if err != nil || tool.JoinURL != "https://vtt.example.net:30000/join" {
		t.Fatalf("join page: %q, err %v", tool.JoinURL, err)
	}
	if tool, err = newFoundry(context.Background(), Config{Env: "local"}, h, log); err != nil || tool.JoinURL != "" {
		t.Errorf("unset: join page %q, err %v; want none", tool.JoinURL, err)
	}
	for _, bad := range []string{"http://vtt.example.net/join", "https://vtt.example.net/", "https://vtt.example.net/join?world=x"} {
		if _, err := newFoundry(context.Background(), Config{Env: "local", FoundryJoinURL: bad}, h, log); err == nil {
			t.Errorf("FOUNDRY_JOIN_URL %q was accepted", bad)
		}
	}
}

// The site serves Foundry's status route behind its access check: a Visitor
// is told to sign in, and nothing is cached.
func TestFoundryStatusIsServedBehindItsGrant(t *testing.T) {
	h, err := New(context.Background(), Config{Env: "local"}, slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil)))
	if err != nil {
		t.Fatal(err)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/foundry/server", nil))
	var body struct{ Code string }
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	if rec.Code != http.StatusUnauthorized || body.Code != "signed_out" {
		t.Fatalf("visitor: %d %s", rec.Code, rec.Body.String())
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("must not be cached: %q", rec.Header().Get("Cache-Control"))
	}
}

// Build notes are a trial: the site offers their routes only where
// MINECRAFT_BUILD_NOTES is exactly on, and then behind the Launcher's grant.
func TestBuildNotesAreOfferedOnlyWhereSwitchedOn(t *testing.T) {
	for setting, want := range map[string]struct {
		status int
		code   string
	}{
		"":    {http.StatusNotFound, "not_offered"},
		"off": {http.StatusNotFound, "not_offered"},
		"yes": {http.StatusNotFound, "not_offered"},
		"on":  {http.StatusUnauthorized, "signed_out"},
	} {
		t.Setenv("MINECRAFT_BUILD_NOTES", setting)
		h, err := New(context.Background(), Config{Env: "local", MinecraftNotes: ConfigFromEnv().MinecraftNotes}, slog.New(slog.DiscardHandler))
		if err != nil {
			t.Fatal(err)
		}
		for _, route := range []struct{ method, path string }{
			{http.MethodGet, minecraft.NotesPath + "?world=survival"},
			{http.MethodPost, minecraft.NotesPath},
			{http.MethodPost, minecraft.WithdrawNotePath},
		} {
			req := httptest.NewRequest(route.method, route.path, strings.NewReader(`{}`))
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			var body struct{ Code string }
			_ = json.Unmarshal(rec.Body.Bytes(), &body)
			if rec.Code != want.status || body.Code != want.code || rec.Header().Get("Cache-Control") != "no-store" {
				t.Errorf("%q, %s %s: %d %s", setting, route.method, route.path, rec.Code, rec.Body.String())
			}
		}
	}
}

// Wish Lists is served behind its grant: a Visitor is signed out, with
// nothing cached, and so is a change from one.
func TestWishListsAreServedBehindTheirGrant(t *testing.T) {
	h, err := New(context.Background(), Config{Env: "local"}, slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil)))
	if err != nil {
		t.Fatal(err)
	}
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, wish.FamilyPath},
		{http.MethodPut, wish.ListsPath},
		{http.MethodDelete, wish.ListsPath},
		{http.MethodPost, wish.MovePath},
		{http.MethodPost, wish.SharePath},
		{http.MethodPost, wish.PurchasePath},
	} {
		req := httptest.NewRequest(route.method, route.path, strings.NewReader(`{}`))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		var body struct{ Code string }
		_ = json.Unmarshal(rec.Body.Bytes(), &body)
		if rec.Code != http.StatusUnauthorized || body.Code != "signed_out" || rec.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("%s %s: %d %s", route.method, route.path, rec.Code, rec.Body.String())
		}
	}
	req := httptest.NewRequest(http.MethodPost, wish.SharedPath, strings.NewReader(`{"token":"`+strings.Repeat("1", 64)+`"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound || !strings.Contains(rec.Body.String(), `"code":"not_found"`) {
		t.Errorf("guest shared lookup: %d %s", rec.Code, rec.Body.String())
	}
}

// Every site but production offers Whose wish? to a Member with Wish Lists.
func TestWishGameIsOfferedOutsideProduction(t *testing.T) {
	log := slog.New(slog.DiscardHandler)
	for _, c := range []struct {
		env  string
		want bool
	}{
		{"dev", true},
		{"local", true},
		{"prod", false},
	} {
		st := store.NewMemory()
		sessions := &session.Manager{Store: st}
		r := chi.NewRouter()
		newWish(&web.Handler{Env: c.env, Store: st, Sessions: sessions, Log: log}, st, log).Routes(r)
		if err := st.PutMember(t.Context(), store.Member{Email: "kid@example.com", Tools: []string{wish.Grant}, Generation: "kid-1"}); err != nil {
			t.Fatal(err)
		}
		started := httptest.NewRecorder()
		if _, err := sessions.Start(t.Context(), started, httptest.NewRequest(http.MethodGet, "/signin", nil), "kid@example.com"); err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest(http.MethodGet, wish.FamilyPath, nil)
		req.AddCookie(started.Result().Cookies()[0])
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		var got struct{ Game *bool }
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil || rec.Code != http.StatusOK {
			t.Fatalf("env %s: %d %s", c.env, rec.Code, rec.Body.String())
		}
		if got.Game == nil || *got.Game != c.want {
			t.Errorf("env %s: want game %t: %s", c.env, c.want, rec.Body.String())
		}
	}
}

// The request log records a wish list change as its method, route and
// outcome: the list's name, wishes, links, ids and the Member's address are
// in the body, which nothing logs. A save also looks for a picture at the
// wish's link, and that lookup's line says only whether it found one and
// why not. The link here is an address the lookup refuses without a
// connection, so the test asks nothing of another computer.
func TestRequestLogKeepsWishListsOut(t *testing.T) {
	var logged bytes.Buffer
	log := slog.New(slog.NewTextHandler(&logged, nil))
	ctx := context.Background()
	st := store.NewMemory()
	sessions := &session.Manager{Store: st}
	h := &web.Handler{Store: st, Sessions: sessions, Log: log}
	r := chi.NewRouter()
	r.Use(requestLogger(log))
	newWish(h, st, log).Routes(r)
	_ = st.PutMember(ctx, store.Member{Email: "kid@example.com", Tools: []string{wish.Grant}, Generation: "kid-1"})
	rec := httptest.NewRecorder()
	if _, err := sessions.Start(ctx, rec, httptest.NewRequest(http.MethodGet, "/signin", nil), "kid@example.com"); err != nil {
		t.Fatal(err)
	}
	cookie := rec.Result().Cookies()[0]
	const list = `{"id":"0123456789abcdef0123456789abcdef","kind":"personal","name":"Private Name","notes":"Private sizes","links":["https://lists.private.example/Private-list"],"revision":0,` +
		`"wishes":[{"id":"11111111111111111111111111111111","title":"Private Title","url":"https://127.0.0.1/Private-page","notes":"Private notes"}]}`
	var saved struct{ ID string }
	for _, c := range []struct{ method, body string }{
		{http.MethodPut, list},
		{http.MethodPut, list},
		{http.MethodGet, ""},
		{http.MethodDelete, ""},
	} {
		body := c.body
		if c.method == http.MethodDelete {
			body = `{"id":"` + saved.ID + `","kind":"personal","revision":1}`
		}
		req := httptest.NewRequest(c.method, wish.ListsPath, strings.NewReader(body))
		if c.method == http.MethodGet {
			req = httptest.NewRequest(c.method, wish.FamilyPath, nil)
		}
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(cookie)
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		if c.method == http.MethodPut && rec.Code == http.StatusOK {
			if err := json.Unmarshal(rec.Body.Bytes(), &saved); err != nil {
				t.Fatal(err)
			}
		}
	}
	if saved.ID == "" {
		t.Fatal("the list was not saved")
	}
	out := logged.String()
	lookup := `msg="wish lists: image lookup" found=false why="` + linkimage.ErrNotPublic.Error() + `"`
	for _, want := range []string{"path=/api/wish/lists status=200", "path=/api/wish/lists status=409", "path=/api/wish status=200", "path=/api/wish/lists status=204", lookup} {
		if !strings.Contains(out, want) {
			t.Errorf("the log lacks %q: %s", want, out)
		}
	}
	for _, private := range []string{"Private", "127.0.0.1", "private.example", "kid@", "0123456789abcdef", "1111111111", "kid-1", cookie.Value, saved.ID} {
		if strings.Contains(out, private) {
			t.Errorf("the log carries %q: %s", private, out)
		}
	}
}

// The site sends email only where SMTP_PARAMETERS and INVITE_FROM are both
// set. One sender is built and handed to both Tools that email: Lobby
// Admin, for the invite, from this environment's own address and with the
// Minecraft worlds only when the Launcher's backend is connected; and Let's
// Plan Soccer, for the daily iCloud update's email about moved games.
// Without it neither sends anything.
func TestEmailIsSentOnlyWhereSetUp(t *testing.T) {
	var logged bytes.Buffer
	log := slog.New(slog.NewTextHandler(&logged, nil))
	h := &web.Handler{}
	none := &minecraft.Tool{}
	ctx := context.Background()
	for _, cfg := range []Config{
		{Env: "local"},
		{Env: "local", SMTPParameters: "/the-lobby/dev/smtp/"},
		{Env: "local", InviteFrom: "The Lobby <lobby@example.com>"},
	} {
		send := emailSender(cfg, log)
		if send != nil {
			t.Errorf("%+v: an email sender without both settings", cfg)
		}
		if tool := newMembers(cfg, h, nil, none, send, log); tool.Invite != nil {
			t.Errorf("%+v: Lobby Admin has an invite sender without both settings", cfg)
		}
		if tool, err := newSoccer(ctx, cfg, h, nil, send, log); err != nil || tool.Email != nil {
			t.Errorf("%+v: Let's Plan Soccer has an email sender without both settings (%v)", cfg, err)
		}
	}
	if n := strings.Count(logged.String(), "the site sends no email"); n != 3 {
		t.Errorf("the missing settings were logged %d times, want once for each of 3: %s", n, logged.String())
	}

	cfg := Config{Env: "local", BaseURL: "https://next.example.com/", SMTPParameters: "/the-lobby/dev/smtp/", InviteFrom: "The Lobby <lobby@example.com>"}
	send := emailSender(cfg, log)
	if send == nil {
		t.Fatal("both settings are set, and there is no email sender")
	}
	tool := newMembers(cfg, h, nil, none, send, log)
	if tool.Invite == nil || tool.BaseURL != "https://next.example.com" || tool.Worlds != nil {
		t.Errorf("set up, no Launcher backend: invite %v, base %q, worlds %v", tool.Invite != nil, tool.BaseURL, tool.Worlds != nil)
	}
	if tool := newMembers(cfg, h, nil, &minecraft.Tool{Backend: "https://backend.example"}, send, log); tool.Worlds == nil {
		t.Error("set up with a Launcher backend: the worlds aren't read")
	}
	games, err := newSoccer(ctx, cfg, h, nil, send, log)
	if err != nil || games.Email == nil || games.BaseURL != "https://next.example.com/" {
		t.Errorf("set up: Let's Plan Soccer's email sender %v, base %q, err %v", games != nil && games.Email != nil, games.BaseURL, err)
	}
}

// The sender the site builds is the one both Tools are given: an email
// either of them sends goes through it. Here INVITE_FROM can't be read as
// an address, which the sender refuses before it reads the login or dials,
// so both Tools get that same refusal.
func TestBothToolsSendThroughTheOneSender(t *testing.T) {
	log := slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil))
	cfg := Config{Env: "local", SMTPParameters: "/the-lobby/dev/smtp/", InviteFrom: "not an address"}
	send := emailSender(cfg, log)
	owner := newMembers(cfg, &web.Handler{}, nil, &minecraft.Tool{}, send, log)
	games, err := newSoccer(context.Background(), cfg, &web.Handler{}, nil, send, log)
	if err != nil {
		t.Fatal(err)
	}
	for name, sending := range map[string]func(context.Context, invite.Email) error{"Lobby Admin": owner.Invite, "Let's Plan Soccer": games.Email} {
		err := sending(context.Background(), invite.Email{To: "friend@example.com", Subject: "x", Body: "x"})
		var e *invite.Error
		if !errors.As(err, &e) || e.Stage != "message" {
			t.Errorf("%s: %v, want the sender's own refusal of its From address", name, err)
		}
	}
}

// The site hands cmd/site the daily iCloud update beside its HTTP handler.
// Where Add to iCloud Calendar isn't set up, a run does nothing and ends
// successfully.
func TestTheSiteCarriesTheDailyICloudUpdate(t *testing.T) {
	var logged bytes.Buffer
	site, err := New(context.Background(), Config{Env: "local"}, slog.New(slog.NewTextHandler(&logged, nil)))
	if err != nil {
		t.Fatal(err)
	}
	if err := site.DailyICloud(context.Background()); err != nil || !strings.Contains(logged.String(), "the daily iCloud update isn't set up here") {
		t.Fatalf("daily: %v, logged %s", err, logged.String())
	}
}
