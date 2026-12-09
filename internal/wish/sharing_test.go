package wish

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

func (s *site) post(path string, cookie *http.Cookie, data any) answer {
	s.t.Helper()
	body, err := json.Marshal(data)
	if err != nil {
		s.t.Fatal(err)
	}
	return s.do(http.MethodPost, path, cookie, string(body))
}

func (s *site) share(cookie *http.Cookie, l listJSON, action string, showNotes bool) answer {
	s.t.Helper()
	return s.post(SharePath, cookie, map[string]any{
		"id": l.ID, "kind": l.Kind, "revision": l.Revision, "action": action, "show_notes": showNotes,
	})
}

func (s *site) shared(token string, cookie *http.Cookie) answer {
	s.t.Helper()
	return s.post(SharedPath, cookie, map[string]string{"token": token})
}

func (s *site) purchase(path, listKey, list, wishID string, cookie *http.Cookie, purchased bool) answer {
	s.t.Helper()
	return s.post(path, cookie, map[string]any{
		listKey: list, "wish_id": wishID, "purchased": purchased,
	})
}

func requireList(t *testing.T, a answer) listJSON {
	t.Helper()
	l := listOf(a)
	if a.status != http.StatusOK || l.ID == "" || l.Wishes == nil {
		t.Fatalf("want a list: %d %s", a.status, a.body)
	}
	return l
}

func requireShared(t *testing.T, a answer) sharedJSON {
	t.Helper()
	var l sharedJSON
	if a.status != http.StatusOK || json.Unmarshal([]byte(a.body), &l) != nil || l.Name == "" || l.Wishes == nil {
		t.Fatalf("want a shared list: %d %s", a.status, a.body)
	}
	if a.header.Get("X-Robots-Tag") != "noindex, nofollow" || a.header.Get("Referrer-Policy") != "no-referrer" {
		t.Fatal("shared response can be indexed or sent as a referrer")
	}
	return l
}

func requireShare(t *testing.T, l listJSON) string {
	t.Helper()
	if l.Share == nil || !secretPattern.MatchString(l.Share.Token) {
		t.Fatalf("expected an active share for %q", l.Name)
	}
	return l.Share.Token
}

func requireGuest(t *testing.T, a answer) *http.Cookie {
	t.Helper()
	res := &http.Response{Header: a.header}
	for _, cookie := range res.Cookies() {
		if cookie.Name == guestCookie && cookie.HttpOnly && cookie.Secure && cookie.SameSite == http.SameSiteLaxMode &&
			cookie.Path == SharedPath && cookie.MaxAge > 0 && secretPattern.MatchString(cookie.Value) {
			return cookie
		}
	}
	t.Fatal("missing guest shopper cookie")
	return nil
}

func TestShareProjectionAndRevocation(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{
		{ID: wish1, Title: "A kite", URL: "https://shop.example/kite", Notes: "The red one", Occasion: " Birthday ", Priority: "high", Category: " Toys ", Budget: "25-49"},
		{ID: wish2, Title: "A book", Purchase: &purchaseJSON{Purchased: true, CanUndo: true}},
	}}))
	requireList(t, s.save(sib, input{ID: listB, Kind: store.WishPersonal, Name: "Sibling", Wishes: []wishJSON{}}))
	if l.Share != nil {
		t.Fatal("new lists should be private")
	}
	if a := s.share(sib, l, "enable", false); a.status != http.StatusForbidden {
		t.Fatalf("another Member enabled sharing: %d %s", a.status, a.body)
	}
	if a := s.share(nil, l, "enable", false); a.status != http.StatusUnauthorized {
		t.Fatalf("guest enabled sharing: %d %s", a.status, a.body)
	}
	l = requireList(t, s.share(kid, l, "enable", false))
	token := requireShare(t, l)
	family := s.do(http.MethodGet, FamilyPath, sib, "")
	if strings.Contains(family.body, token) {
		t.Fatal("a shopper received the list editor's share token")
	}
	public := s.shared(token, nil)
	guest := requireGuest(t, public)
	shared := requireShared(t, public)
	first := shared.Wishes[0]
	if shared.Name != "Kid" || len(shared.Wishes) != 2 || first.ID != wish1 || first.Title != "A kite" ||
		first.URL != "https://shop.example/kite" || first.Notes != "" || first.Occasion != "Birthday" ||
		first.Category != "Toys" || first.Priority != "high" || first.Budget != "25-49" {
		t.Fatalf("public projection: %+v", shared)
	}
	if got := shared.Wishes[1].Purchase; got == nil || got.Purchased || got.CanUndo {
		t.Fatal("list edits can set purchase marks")
	}
	for _, private := range []string{token, guest.Value, kidEmail, l.ID, "Sibling", "\"editable\"", "\"revision\"", "\"share\""} {
		if strings.Contains(public.body, private) {
			t.Fatalf("public projection contains %q", private)
		}
	}
	if got := requireShared(t, s.shared(token, kid)).Wishes[0].Purchase; got != nil {
		t.Fatal("the signed-in recipient saw purchase details through the share")
	}
	l = requireList(t, s.share(kid, l, "update", true))
	if requireShare(t, l) != token || requireShared(t, s.shared(token, guest)).Wishes[0].Notes != "The red one" {
		t.Fatal("opting into notes should update the active link")
	}
	l = requireList(t, s.share(kid, l, "replace", false))
	newToken := requireShare(t, l)
	if newToken == token || s.shared(token, nil).status != http.StatusNotFound {
		t.Fatal("a replaced link still opens the list")
	}
	if a := s.purchase(SharedPurchasePath, "token", token, wish1, guest, true); a.status != http.StatusNotFound {
		t.Fatalf("a replaced link can still mark wishes: %d %s", a.status, a.body)
	}
	if requireShared(t, s.shared(newToken, guest)).Wishes[0].Notes != "" {
		t.Fatal("the replacement link should honor the new notes setting")
	}
	l = requireList(t, s.share(kid, l, "revoke", false))
	if l.Share != nil || s.shared(newToken, nil).status != http.StatusNotFound {
		t.Fatal("a revoked share link still opens the list")
	}
}

func TestOwnerCanShareAndShopAManagedList(t *testing.T) {
	s := newSite(t)
	owner, sib := s.signIn(ownerEmail), s.signIn(sibEmail)
	l := requireList(t, s.save(owner, input{ID: listA, Kind: store.WishManaged, Name: "Elliott", Wishes: []wishJSON{{ID: wish1, Title: "A kite"}}}))
	if a := s.share(sib, l, "enable", false); a.status != http.StatusForbidden || a.code() != "not_editable" {
		t.Fatalf("a family shopper changed a managed share: %d %s", a.status, a.body)
	}
	token := requireShare(t, requireList(t, s.share(owner, l, "enable", false)))
	marked := s.purchase(PurchasePath, "id", l.ID, wish1, owner, true)
	if got := requireList(t, marked).Wishes[0].Purchase; got == nil || !got.Purchased || !got.CanUndo {
		t.Fatal("the Owner could not shop from the managed list")
	}
	if got := requireShared(t, s.shared(token, nil)).Wishes[0].Purchase; got == nil || !got.Purchased || got.CanUndo {
		t.Fatal("the managed link did not show the purchase to a guest")
	}
}

func TestPurchaseMarksBelongToTheShopperAndSurviveShareChanges(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{
		{ID: wish1, Title: "A kite"}, {ID: wish2, Title: "A book"},
	}}))
	l = requireList(t, s.share(kid, l, "enable", false))
	beforePurchase := l.Revision
	token := requireShare(t, l)
	guest := requireGuest(t, s.shared(token, nil))
	purchase := func(token string, cookie *http.Cookie, mark bool) answer {
		return s.purchase(SharedPurchasePath, "token", token, wish1, cookie, mark)
	}
	if got := requireShared(t, purchase(token, guest, true)).Wishes[0].Purchase; got == nil || !got.Purchased || !got.CanUndo {
		t.Fatal("the buyer should see their mark and be able to undo it")
	}
	if a := s.purchase(PurchasePath, "id", l.ID, wish1, kid, false); a.status != http.StatusForbidden || a.code() != "not_shopper" {
		t.Fatalf("recipient changed their own purchase mark: %d %s", a.status, a.body)
	}
	if a := purchase(token, kid, true); a.status != http.StatusForbidden || a.code() != "not_shopper" {
		t.Fatalf("recipient changed purchase marks through their share: %d %s", a.status, a.body)
	}
	if a := s.purchase(PurchasePath, "id", l.ID, wish1, sib, true); a.code() != "already_purchased" {
		t.Fatalf("a second shopper accepted: %d %s", a.status, a.body)
	}
	if a := purchase(token, nil, false); a.code() != "not_buyer" {
		t.Fatalf("a different browser undid a guest's mark: %d %s", a.status, a.body)
	}
	if got := s.family(sib).Lists[0].Wishes[0].Purchase; got == nil || !got.Purchased || got.CanUndo {
		t.Fatal("another Member should see the mark, without undo")
	}
	l = s.family(kid).Lists[0]
	if l.Wishes[0].Purchase != nil || l.Revision != beforePurchase {
		t.Fatal("the recipient's view changed when a guest bought a wish")
	}
	l = requireList(t, s.share(kid, l, "revoke", false))
	l = requireList(t, s.share(kid, l, "enable", false))
	token = requireShare(t, l)
	if got := requireShared(t, s.shared(token, guest)).Wishes[0].Purchase; got == nil || !got.Purchased || !got.CanUndo {
		t.Fatal("revoking and re-enabling sharing lost the mark or its owner")
	}
	if got := requireShared(t, purchase(token, guest, false)).Wishes[0].Purchase; got == nil || got.Purchased || got.CanUndo {
		t.Fatal("the guest buyer could not undo their mark from the same browser")
	}
	a := s.purchase(PurchasePath, "id", l.ID, wish1, sib, true)
	if got := requireList(t, a).Wishes[0].Purchase; got == nil || !got.Purchased || !got.CanUndo {
		t.Fatal("a Member could not mark a wish purchased")
	}
	if got := requireShared(t, s.shared(token, sib)).Wishes[0].Purchase; got == nil || !got.Purchased || !got.CanUndo {
		t.Fatal("a signed-in buyer lost ownership when shopping through the link")
	}
	l = s.family(kid).Lists[0]
	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: []wishJSON{l.Wishes[1], l.Wishes[0]}}))
	shared := requireShared(t, s.shared(token, nil))
	if len(shared.Wishes) != 2 || shared.Wishes[0].ID != wish2 || !shared.Wishes[1].Purchase.Purchased {
		t.Fatal("reordering did not preserve the mark and new order for guests")
	}
	removed := l.Wishes[1]
	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: l.Wishes[:1]}))
	requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: append(l.Wishes, removed)}))
	if got := requireShared(t, s.shared(token, nil)).Wishes[1].Purchase; got == nil || got.Purchased {
		t.Fatal("a removed wish's purchase mark survived")
	}
}

func TestShoppersSeeWhenEachWishWasAdded(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Notes: new("Shoes 7"), Wishes: []wishJSON{{ID: wish1, Title: "A kite", Notes: "The red one"}}}))
	bookAt := s.at("2026-12-08T09:00:00Z")
	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: append(l.Wishes, wishJSON{ID: wish2, Title: "A book"})}))
	want := map[string]string{wish1: openedAt, wish2: bookAt}
	l = requireList(t, s.share(kid, l, "enable", false))
	token := requireShare(t, l)
	for _, notes := range []struct{ list, wishes bool }{{false, false}, {true, false}, {false, true}, {true, true}} {
		l = requireList(t, s.shareNotes(kid, l, "update", notes.wishes, notes.list))
		if shared := requireShared(t, s.shared(token, nil)); (shared.Notes != "") != notes.list || (shared.Wishes[0].Notes != "") != notes.wishes {
			t.Fatalf("with notes %+v the link shows %+v", notes, shared)
		}
		for who, a := range map[string]answer{
			"another Member":             s.do(http.MethodGet, FamilyPath, sib, ""),
			"a guest":                    s.shared(token, nil),
			"another Member by the link": s.shared(token, sib),
		} {
			if got := added(t, a); !maps.Equal(got, want) {
				t.Errorf("with notes %+v, %s sees %v, want %v", notes, who, got, want)
			}
		}
	}
}

func TestPurchasesChangeNothingTheRecipientReads(t *testing.T) {
	s := newSite(t)
	kid, sib, owner := s.signIn(kidEmail), s.signIn(sibEmail), s.signIn(ownerEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{{ID: wish1, Title: "Kites", Quantity: 3}, {ID: wish2, Title: "A book"}}}))
	token := requireShare(t, requireList(t, s.share(kid, l, "enable", false)))
	guest := requireGuest(t, s.shared(token, nil))
	recipient := s.do(http.MethodGet, FamilyPath, kid, "").body
	want := map[string]string{wish1: openedAt, wish2: openedAt}
	s.at("2026-12-24T18:00:00Z")
	for _, by := range []struct {
		who  string
		path string
		key  string
		list string
		as   *http.Cookie
	}{
		{"a Member", PurchasePath, "id", l.ID, sib},
		{"a guest", SharedPurchasePath, "token", token, guest},
		{"a Member through the link", SharedPurchasePath, "token", token, owner},
	} {
		for _, c := range []struct {
			what  string
			wish  string
			ask   string
			value any
			total int
		}{
			{"mark", wish2, "purchased", true, 1},
			{"undo", wish2, "purchased", false, 0},
			{"count of some", wish1, "quantity", 1, 1},
			{"new count", wish1, "quantity", 2, 2},
			{"undo of a count", wish1, "quantity", 0, 0},
		} {
			what := by.who + "'s " + c.what
			a := s.post(by.path, by.as, map[string]any{by.key: by.list, "wish_id": c.wish, c.ask: c.value})
			if got := added(t, a); !maps.Equal(got, want) {
				t.Errorf("%s answered %v, want %v", what, got, want)
			}
			var shopped struct{ Wishes []wishJSON }
			_ = json.Unmarshal([]byte(a.body), &shopped)
			if i := slices.IndexFunc(shopped.Wishes, func(w wishJSON) bool { return w.ID == c.wish }); i < 0 || counted(t, shopped.Wishes[i]).Total != c.total {
				t.Fatalf("%s answered %s, want %d bought", what, a.body, c.total)
			}
			if body := s.do(http.MethodGet, FamilyPath, kid, "").body; body != recipient {
				t.Errorf("after %s the recipient reads %s, before %s", what, body, recipient)
			}
			for who, a := range map[string]answer{"another Member": s.do(http.MethodGet, FamilyPath, sib, ""), "a guest": s.shared(token, guest)} {
				if got := added(t, a); !maps.Equal(got, want) {
					t.Errorf("after %s %s sees %v, want %v", what, who, got, want)
				}
			}
		}
	}
}

func TestTwoShoppersCanMarkAWishOnlyOnce(t *testing.T) {
	s := newSite(t)
	kid, sib, owner := s.signIn(kidEmail), s.signIn(sibEmail), s.signIn(ownerEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{{ID: wish1, Title: "A kite"}}}))
	responses := make(chan answer, 2)
	start := make(chan struct{})
	for _, cookie := range []*http.Cookie{sib, owner} {
		go func() {
			var a answer
			defer func() { responses <- a }()
			<-start
			a = s.purchase(PurchasePath, "id", l.ID, wish1, cookie, true)
		}()
	}
	close(start)
	a, b := <-responses, <-responses
	if a.status != http.StatusOK {
		a, b = b, a
	}
	if a.status != http.StatusOK || b.status != http.StatusConflict || b.code() != "already_purchased" {
		t.Fatalf("concurrent mark: %d %s, %d %s", a.status, a.body, b.status, b.body)
	}
}

func TestGuestCanUndoAfterSigningInOnTheSameBrowser(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{{ID: wish1, Title: "A kite"}}}))
	token := requireShare(t, requireList(t, s.share(kid, l, "enable", false)))
	guest := requireGuest(t, s.shared(token, nil))
	marked := s.purchase(SharedPurchasePath, "token", token, wish1, guest, true)
	requireShared(t, marked)
	if renewed := requireGuest(t, marked); renewed.Value != guest.Value {
		t.Fatal("marking a wish changed the guest's browser key")
	}
	cookies := sib.Name + "=" + sib.Value + "; " + guest.Name + "=" + guest.Value
	shared := requireShared(t, s.do(http.MethodPost, SharedPath, nil, `{"token":"`+token+`"}`, "Cookie", cookies))
	if got := shared.Wishes[0].Purchase; got == nil || !got.Purchased || !got.CanUndo {
		t.Fatal("signing in on the same browser hid undo for the guest's mark")
	}
	undo := s.do(http.MethodPost, SharedPurchasePath, nil, `{"token":"`+token+`","wish_id":"`+wish1+`","purchased":false}`, "Cookie", cookies)
	if got := requireShared(t, undo).Wishes[0].Purchase; got == nil || got.Purchased {
		t.Fatal("same-browser undo did not clear the guest's mark")
	}
}

func (r *racing) SetWishPurchase(ctx context.Context, l store.WishList, token string, shopper *store.WishEditor, p store.WishPurchase) (store.WishList, error) {
	r.first()
	return r.Store.SetWishPurchase(ctx, l, token, shopper, p)
}

func (r *racing) SetWishShare(ctx context.Context, by store.WishEditor, l store.WishList, share store.WishShare) (store.WishList, error) {
	r.first()
	return r.Store.SetWishShare(ctx, by, l, share)
}

func TestAnInFlightPurchaseDoesNotConflictWithTheRecipientsShareChange(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{{ID: wish1, Title: "A kite"}}}))
	s.wrap.mu.Lock()
	s.wrap.before = func() {
		requireList(t, s.purchase(PurchasePath, "id", l.ID, wish1, sib, true))
	}
	s.wrap.mu.Unlock()
	token := requireShare(t, requireList(t, s.share(kid, l, "enable", false)))
	if got := requireShared(t, s.shared(token, nil)).Wishes[0].Purchase; got == nil || !got.Purchased {
		t.Fatal("enabling sharing lost a concurrent purchase")
	}
}

func TestShareRevocationStopsAnInFlightPurchase(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{{ID: wish1, Title: "A kite"}}}))
	l = requireList(t, s.share(kid, l, "enable", false))
	token := requireShare(t, l)
	guest := requireGuest(t, s.shared(token, nil))
	s.wrap.mu.Lock()
	s.wrap.before = func() { requireList(t, s.share(kid, l, "revoke", false)) }
	s.wrap.mu.Unlock()
	if a := s.purchase(SharedPurchasePath, "token", token, wish1, guest, true); a.status != http.StatusNotFound {
		t.Fatalf("revoked in-flight purchase: %d %s", a.status, a.body)
	}
	if got := s.family(sib).Lists[0].Wishes[0].Purchase; got == nil || got.Purchased {
		t.Fatal("a purchase was recorded through a revoked link")
	}
}

func TestRemovingAMemberClosesTheirShareLink(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{{ID: wish1, Title: "A kite"}}}))
	token := requireShare(t, requireList(t, s.share(kid, l, "enable", false)))
	requireShared(t, s.shared(token, nil))
	s.grants(kidEmail)
	if a := s.shared(token, nil); a.status != http.StatusNotFound {
		t.Fatalf("a Member's share stays usable without the wish grant: %d %s", a.status, a.body)
	}
	if a := s.purchase(SharedPurchasePath, "token", token, wish1, nil, true); a.status != http.StatusNotFound {
		t.Fatalf("a guest bought a wish after the recipient lost the grant: %d %s", a.status, a.body)
	}
	if len(s.family(sib).Lists) != 1 {
		t.Fatal("losing the wish grant hid the list from family Members")
	}
	s.grants(kidEmail, Grant)
	requireShared(t, s.shared(token, nil))
	if err := s.store.DeleteMember(context.Background(), kidEmail); err != nil {
		t.Fatal(err)
	}
	s.member(kidEmail, "kid-2", Grant)
	if a := s.shared(token, nil); a.status != http.StatusNotFound {
		t.Fatalf("removed Member's link still opens after a new invitation: %d %s", a.status, a.body)
	}
}

func TestSharedRoutesFailClosedWhenSignInCannotBeChecked(t *testing.T) {
	s := newSite(t)
	kid := s.signIn(kidEmail)
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{{ID: wish1, Title: "A kite"}}}))
	token := requireShare(t, requireList(t, s.share(kid, l, "enable", false)))
	r := chi.NewRouter()
	tool := &Tool{
		Store: s.store,
		Check: func(http.ResponseWriter, *http.Request) (store.Member, bool, error) {
			return store.Member{}, false, errors.New("sign-in store unavailable")
		},
		Log: slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	tool.Routes(r)
	body := `{"token":"` + token + `","wish_id":"` + wish1 + `","purchased":true}`
	for _, path := range []string{SharedPath, SharedPurchasePath} {
		req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), `"code":"access_unavailable"`) {
			t.Errorf("%s: %d %s", path, rec.Code, rec.Body.String())
		}
	}
	if got := requireShared(t, s.shared(token, nil)).Wishes[0].Purchase; got == nil || got.Purchased {
		t.Fatal("a request whose sign-in could not be checked changed a purchase mark")
	}
}

func TestGuestRoutesRejectCrossSiteAndInvalidRequests(t *testing.T) {
	s := newSite(t)
	body := `{"token":"` + strings.Repeat("1", 64) + `","wish_id":"` + wish1 + `","purchased":true}`
	for _, path := range []string{SharedPath, SharedPurchasePath} {
		for _, test := range []struct {
			header, value string
			status        int
		}{
			{"Sec-Fetch-Site", "cross-site", http.StatusForbidden},
			{"Content-Type", "text/plain", http.StatusUnsupportedMediaType},
			{"Sec-Fetch-Site", "same-origin", http.StatusNotFound},
		} {
			if a := s.do(http.MethodPost, path, nil, body, test.header, test.value); a.status != test.status {
				t.Errorf("%s with %s: %d %s", path, test.value, a.status, a.body)
			}
		}
	}
}

// shareNotes changes sharing from a page that knows list notes, which sends
// both notes settings. share sends only the wishes' notes, as a page made
// before list notes does.
func (s *site) shareNotes(cookie *http.Cookie, l listJSON, action string, showNotes, showListNotes bool) answer {
	s.t.Helper()
	return s.post(SharePath, cookie, map[string]any{
		"id": l.ID, "kind": l.Kind, "revision": l.Revision, "action": action, "show_notes": showNotes, "show_list_notes": showListNotes,
	})
}

func TestListNotesReachTheFamilyAndOnlyLinksThatIncludeThem(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	const notes = "Shirt M\nShoes 7"
	wishes := []wishJSON{{ID: wish1, Title: "A kite", Notes: "The red one"}, {ID: wish2, Title: "A book"}}
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Notes: new("  " + notes + "\n"), Wishes: wishes}))
	if l.Notes != notes {
		t.Fatalf("saved list notes %q", l.Notes)
	}
	if f := s.family(sib); len(f.Lists) != 1 || f.Lists[0].Notes != notes {
		t.Fatalf("the family reads %+v", f.Lists)
	}
	full := strings.Repeat("é", maxNotes)
	if a := s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: "Kid", Revision: l.Revision, Notes: new(full + "é"), Wishes: wishes}); a.status != http.StatusBadRequest || a.code() != "bad_request" {
		t.Fatalf("list notes over the limit: %d %s", a.status, a.body)
	}
	if got := requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: "Kid", Revision: l.Revision, Notes: new(full), Wishes: wishes})); got.Notes != full {
		t.Fatal("list notes at the limit weren't kept")
	}
	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: "Kid", Revision: l.Revision + 1, Notes: new(notes), Wishes: wishes}))

	// A save without notes keeps the ones at the revision it read, and one
	// from an earlier revision is a conflict that changes nothing.
	legacy := input{ID: l.ID, Kind: l.Kind, Name: "Kid renamed", Revision: l.Revision, Wishes: wishes}
	if l = requireList(t, s.save(kid, legacy)); l.Notes != notes || l.Name != "Kid renamed" {
		t.Fatalf("a save without notes: %+v", l)
	}
	if a := s.save(kid, legacy); a.status != http.StatusConflict {
		t.Fatalf("a stale save without notes: %d %s", a.status, a.body)
	}
	l = requireList(t, s.share(kid, l, "enable", true))
	token := requireShare(t, l)
	public := s.shared(token, nil)
	if shared := requireShared(t, public); shared.Notes != "" || shared.Wishes[0].Notes != "The red one" || strings.Contains(public.body, "Shoes") || l.Share.ShowListNotes {
		t.Fatalf("a link without list notes: %s", public.body)
	}

	// Each kind of notes is included apart from the other.
	l = requireList(t, s.shareNotes(kid, l, "update", false, true))
	if shared := requireShared(t, s.shared(token, nil)); !l.Share.ShowListNotes || l.Share.ShowNotes || shared.Notes != notes || shared.Wishes[0].Notes != "" {
		t.Fatalf("a link with list notes only: %+v, %+v", l.Share, shared)
	}

	// A page from before list notes changing the wishes' notes, or replacing
	// the link, keeps list notes included.
	l = requireList(t, s.share(kid, l, "update", true))
	l = requireList(t, s.share(kid, l, "replace", true))
	token = requireShare(t, l)
	if shared := requireShared(t, s.shared(token, nil)); !l.Share.ShowListNotes || !l.Share.ShowNotes || shared.Notes != notes || shared.Wishes[0].Notes != "The red one" {
		t.Fatalf("after changes from an older page: %+v, %+v", l.Share, shared)
	}

	// Purchase marks, from the family or through the link, keep the notes.
	if got := requireList(t, s.purchase(PurchasePath, "id", l.ID, wish1, sib, true)); got.Notes != notes {
		t.Fatalf("the family's purchase answered %+v", got)
	}
	guest := requireGuest(t, s.shared(token, nil))
	if got := requireShared(t, s.purchase(SharedPurchasePath, "token", token, wish2, guest, true)); got.Notes != notes {
		t.Fatalf("the guest's purchase answered %+v", got)
	}
	if got := s.family(kid).Lists[0]; got.Notes != notes || got.Revision != l.Revision || !got.Share.ShowListNotes {
		t.Fatalf("after the purchases: %+v", got)
	}

	// Clearing the notes leaves none to show anywhere, and a link turned off
	// and on again starts with list notes hidden.
	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: "Kid", Revision: l.Revision, Notes: new(" "), Wishes: wishes}))
	if l.Notes != "" || requireShared(t, s.shared(token, nil)).Notes != "" {
		t.Fatalf("cleared notes: %+v", l)
	}
	l = requireList(t, s.share(kid, l, "revoke", false))
	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: "Kid", Revision: l.Revision, Notes: new(notes), Wishes: wishes}))
	l = requireList(t, s.share(kid, l, "enable", true))
	if l.Share.ShowListNotes || requireShared(t, s.shared(requireShare(t, l), nil)).Notes != "" {
		t.Fatalf("a link turned on again: %+v", l.Share)
	}
}

// The Owner keeps list notes on a managed list, which the family reads.
func TestManagedListsHaveListNotes(t *testing.T) {
	s := newSite(t)
	owner, kid := s.signIn(ownerEmail), s.signIn(kidEmail)
	l := requireList(t, s.save(owner, input{ID: listA, Kind: store.WishManaged, Name: "Elliott", Notes: new("Size 2T"), Wishes: []wishJSON{}}))
	if got := s.family(kid).Lists; len(got) != 1 || got[0].Notes != "Size 2T" || got[0].Editable {
		t.Fatalf("the family reads %+v", got)
	}
	if got := requireList(t, s.save(owner, input{ID: l.ID, Kind: l.Kind, Name: "Elliott", Revision: l.Revision, Wishes: []wishJSON{{ID: wish1, Title: "Blocks"}}})); got.Notes != "Size 2T" {
		t.Fatalf("a save without notes: %+v", got)
	}
}

func TestShareLinksShowExternalWishLists(t *testing.T) {
	s := newSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	wishes := []wishJSON{{ID: wish1, Title: "A kite"}}
	l := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: wishes}))
	l = requireList(t, s.share(kid, l, "enable", false))
	token := requireShare(t, l)
	if a := s.shared(token, nil); strings.Contains(a.body, `"links"`) {
		t.Fatalf("a link to a list without links: %s", a.body)
	}

	links := []string{amazonList, storeList}
	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: "Kid", Revision: l.Revision, Links: &links, Wishes: wishes}))
	for name, cookie := range map[string]*http.Cookie{"a guest": nil, "a Member": sib} {
		if got := requireShared(t, s.shared(token, cookie)); !slices.Equal(got.Links, links) {
			t.Errorf("%s reads links %q", name, got.Links)
		}
	}
	guest := requireGuest(t, s.shared(token, nil))
	if got := requireShared(t, s.purchase(SharedPurchasePath, "token", token, wish1, guest, true)); !slices.Equal(got.Links, links) {
		t.Fatalf("the guest's purchase answered links %q", got.Links)
	}

	l = requireList(t, s.save(kid, input{ID: l.ID, Kind: l.Kind, Name: "Kid", Revision: l.Revision, Links: &[]string{}, Wishes: wishes}))
	if a := s.shared(token, nil); strings.Contains(a.body, `"links"`) {
		t.Fatalf("a link after the links were cleared: %s", a.body)
	}
}
