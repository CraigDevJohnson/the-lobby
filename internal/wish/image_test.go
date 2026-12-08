package wish

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

const (
	kiteLink  = "https://shop.example/kite"
	kiteImage = "https://images.shop.example/kite.jpg"
	bookLink  = "https://shop.example/book"
	bookImage = "https://images.shop.example/book.jpg"
	lostLink  = "https://gone.example/kite"
)

var errNoPicture = errors.New("no picture on the page")

type finder struct {
	mu    sync.Mutex
	asked []string
}

func (f *finder) find(_ context.Context, link string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.asked = append(f.asked, link)
	switch link {
	case kiteLink:
		return kiteImage, nil
	case bookLink:
		return bookImage, nil
	}
	return "", errNoPicture
}

func (f *finder) links() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.asked)
}

func newFindingSite(t *testing.T) (*site, *finder) {
	t.Helper()
	s := newSite(t)
	f := &finder{}
	s.tool.FindImage = f.find
	return s, f
}

func (s *site) started(kid *http.Cookie) listJSON {
	s.t.Helper()
	return requireList(s.t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{}}))
}

func (s *site) saveWishes(cookie *http.Cookie, l listJSON, wishes ...wishJSON) listJSON {
	s.t.Helper()
	return requireList(s.t, s.save(cookie, input{ID: l.ID, Kind: l.Kind, Name: l.Name, Revision: l.Revision, Wishes: wishes}))
}

func pictures(wishes []wishJSON) []string {
	out := []string{}
	for _, x := range wishes {
		out = append(out, x.Image)
	}
	return out
}

func TestANewLinkGetsAPictureEveryoneSees(t *testing.T) {
	s, f := newFindingSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l := s.saveWishes(kid, s.started(kid), wishJSON{ID: wish1, Title: "Kite", URL: kiteLink})
	if !slices.Equal(f.links(), []string{kiteLink}) || !slices.Equal(pictures(l.Wishes), []string{kiteImage}) {
		t.Fatalf("asked %v, answered %+v", f.links(), l.Wishes)
	}
	for name, cookie := range map[string]*http.Cookie{"the kid": kid, "a sibling": sib} {
		if got := s.listNamed(cookie, "Kid"); !slices.Equal(pictures(got.Wishes), []string{kiteImage}) {
			t.Errorf("%s sees %+v", name, got.Wishes)
		}
	}
	token := requireShare(t, requireList(t, s.share(kid, l, "enable", false)))
	if shared := requireShared(t, s.shared(token, nil)); !slices.Equal(pictures(shared.Wishes), []string{kiteImage}) {
		t.Errorf("the shared list shows %+v", shared.Wishes)
	}
}

func TestAPictureLastsAsLongAsItsLink(t *testing.T) {
	s, f := newFindingSite(t)
	kid := s.signIn(kidEmail)
	l := s.saveWishes(kid, s.started(kid), wishJSON{ID: wish1, Title: "Kite", URL: kiteLink})
	l = s.saveWishes(kid, l, wishJSON{ID: wish2, Title: "Socks"}, wishJSON{ID: wish1, Title: "Red kite", URL: kiteLink})
	if !slices.Equal(f.links(), []string{kiteLink}) || !slices.Equal(pictures(l.Wishes), []string{"", kiteImage}) {
		t.Fatalf("a reorder and a new title: asked %v, answered %+v", f.links(), l.Wishes)
	}
	l = s.saveWishes(kid, l, wishJSON{ID: wish2, Title: "Socks"}, wishJSON{ID: wish1, Title: "Book", URL: bookLink})
	if !slices.Equal(f.links(), []string{kiteLink, bookLink}) || !slices.Equal(pictures(l.Wishes), []string{"", bookImage}) {
		t.Fatalf("a changed link: asked %v, answered %+v", f.links(), l.Wishes)
	}
	l = s.saveWishes(kid, l, wishJSON{ID: wish2, Title: "Socks"}, wishJSON{ID: wish1, Title: "Book", URL: lostLink})
	if !slices.Equal(f.links(), []string{kiteLink, bookLink, lostLink}) || !slices.Equal(pictures(l.Wishes), []string{"", ""}) || l.Wishes[1].URL != lostLink {
		t.Fatalf("a link with no picture: asked %v, answered %+v", f.links(), l.Wishes)
	}
	l = s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Kite", URL: kiteLink})
	l = s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Kite"})
	if !slices.Equal(f.links(), []string{kiteLink, bookLink, lostLink, kiteLink}) || !slices.Equal(pictures(l.Wishes), []string{""}) {
		t.Fatalf("a link taken away: asked %v, answered %+v", f.links(), l.Wishes)
	}
	if got := s.listNamed(kid, "Kid"); !slices.Equal(pictures(got.Wishes), []string{""}) {
		t.Errorf("read back %+v", got.Wishes)
	}
}

func TestTheEditorCanRemoveAPicture(t *testing.T) {
	s, f := newFindingSite(t)
	kid := s.signIn(kidEmail)
	l := s.saveWishes(kid, s.started(kid), wishJSON{ID: wish1, Title: "Kite", URL: kiteLink}, wishJSON{ID: wish2, Title: "Book", URL: bookLink})
	l = s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Kite", URL: kiteLink, RemoveImage: true}, wishJSON{ID: wish2, Title: "Book", URL: bookLink})
	if !slices.Equal(f.links(), []string{kiteLink}) || !slices.Equal(pictures(l.Wishes), []string{"", ""}) {
		t.Fatalf("removed: asked %v, answered %+v", f.links(), l.Wishes)
	}
	l = s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Kite again", URL: kiteLink})
	if !slices.Equal(f.links(), []string{kiteLink}) || !slices.Equal(pictures(l.Wishes), []string{""}) {
		t.Fatalf("a later save: asked %v, answered %+v", f.links(), l.Wishes)
	}
	l = s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Book", URL: bookLink})
	if !slices.Equal(f.links(), []string{kiteLink, bookLink}) || !slices.Equal(pictures(l.Wishes), []string{bookImage}) {
		t.Fatalf("a new link: asked %v, answered %+v", f.links(), l.Wishes)
	}
}

func TestRemovingAPictureLeavesANewLinkItsLookup(t *testing.T) {
	s, f := newFindingSite(t)
	kid := s.signIn(kidEmail)
	l := s.saveWishes(kid, s.started(kid), wishJSON{ID: wish1, Title: "Kite", URL: kiteLink})
	l = s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Book", URL: bookLink, RemoveImage: true})
	if !slices.Equal(f.links(), []string{kiteLink, bookLink}) || !slices.Equal(pictures(l.Wishes), []string{bookImage}) {
		t.Fatalf("removed with a changed link: asked %v, answered %+v", f.links(), l.Wishes)
	}
	l = s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Book", URL: lostLink, RemoveImage: true})
	if !slices.Equal(f.links(), []string{kiteLink, bookLink, lostLink}) || !slices.Equal(pictures(l.Wishes), []string{""}) {
		t.Fatalf("removed with a link that has no picture: asked %v, answered %+v", f.links(), l.Wishes)
	}
}

func TestThePageCannotSetAPicture(t *testing.T) {
	s, f := newFindingSite(t)
	kid := s.signIn(kidEmail)
	const planted = "https://planted.example/x.jpg"
	l := s.saveWishes(kid, s.started(kid), wishJSON{ID: wish1, Title: "Socks", Image: planted})
	l = s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Socks", Image: planted}, wishJSON{ID: wish2, Title: "Kite", URL: kiteLink, Image: planted})
	l = s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Socks", Image: planted}, wishJSON{ID: wish2, Title: "Kite", URL: kiteLink, Image: planted})
	if !slices.Equal(f.links(), []string{kiteLink}) || !slices.Equal(pictures(l.Wishes), []string{"", kiteImage}) {
		t.Fatalf("asked %v, answered %+v", f.links(), l.Wishes)
	}
	if got := s.listNamed(kid, "Kid"); !slices.Equal(pictures(got.Wishes), []string{"", kiteImage}) {
		t.Errorf("stored %+v", got.Wishes)
	}
}

func TestASaveMakesOneLookupAtMost(t *testing.T) {
	s, f := newFindingSite(t)
	kid := s.signIn(kidEmail)
	l := s.saveWishes(kid, s.started(kid), wishJSON{ID: wish1, Title: "Kite", URL: kiteLink}, wishJSON{ID: wish2, Title: "Book", URL: bookLink})
	if !slices.Equal(f.links(), []string{kiteLink}) || !slices.Equal(pictures(l.Wishes), []string{kiteImage, ""}) {
		t.Fatalf("asked %v, answered %+v", f.links(), l.Wishes)
	}
}

func TestAPictureSharesItsLinksRoom(t *testing.T) {
	s := newSite(t)
	s.tool.FindImage = func(context.Context, string) (string, error) { return kiteImage, nil }
	kid := s.signIn(kidEmail)
	fits := kiteLink + "?" + strings.Repeat("a", 2048-len(kiteLink+"?")-len(kiteImage))
	l := s.saveWishes(kid, s.started(kid), wishJSON{ID: wish1, Title: "Kite", URL: fits})
	if !slices.Equal(pictures(l.Wishes), []string{kiteImage}) || strings.Contains(s.log.String(), "no room") {
		t.Fatalf("a link and a picture of 2048 bytes together: %+v, logged %s", pictures(l.Wishes), s.log.String())
	}
	l = s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Kite", URL: fits + "a"})
	if l.Wishes[0].URL != fits+"a" || l.Wishes[0].Image != "" {
		t.Fatalf("a link and a picture of 2049 bytes together kept %q", l.Wishes[0].Image)
	}
	if want := `msg="wish lists: image lookup" found=false why="no room for the picture's address"`; !strings.Contains(s.log.String(), want) {
		t.Errorf("the log has no %s: %s", want, s.log.String())
	}
}

func TestAPictureGoesWithItsWishToReceivedAndBack(t *testing.T) {
	s, f := newFindingSite(t)
	kid := s.signIn(kidEmail)
	l := s.saveWishes(kid, s.started(kid), wishJSON{ID: wish1, Title: "Kite", URL: kiteLink})
	l = requireList(t, s.receive(kid, l, wish1, "receive"))
	if len(l.Wishes) != 0 || !slices.Equal(pictures(l.Received), []string{kiteImage}) {
		t.Fatalf("received: %+v", l)
	}
	l = requireList(t, s.receive(kid, l, wish1, "restore"))
	if len(l.Received) != 0 || !slices.Equal(pictures(l.Wishes), []string{kiteImage}) {
		t.Fatalf("put back: %+v", l)
	}
	l = s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Red kite", URL: kiteLink})
	if !slices.Equal(pictures(l.Wishes), []string{kiteImage}) || !slices.Equal(f.links(), []string{kiteLink}) {
		t.Fatalf("saved %+v, asked %v", l.Wishes, f.links())
	}
}

func TestASaveThatDoesNotMatchTheStoredListMakesNoLookup(t *testing.T) {
	s, f := newFindingSite(t)
	kid, owner := s.signIn(kidEmail), s.signIn(ownerEmail)
	l := s.started(kid)
	s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Socks"})
	book := []wishJSON{{ID: wish1, Title: "Book", URL: bookLink}}
	for name, c := range map[string]struct {
		cookie *http.Cookie
		l      input
	}{
		"a revision moved on":     {kid, input{ID: l.ID, Kind: store.WishPersonal, Name: "Kid", Revision: 1, Wishes: book}},
		"a revision not yet":      {kid, input{ID: l.ID, Kind: store.WishPersonal, Name: "Kid", Revision: 7, Wishes: book}},
		"a list that isn't there": {kid, input{ID: listB, Kind: store.WishPersonal, Name: "Kid", Revision: 2, Wishes: book}},
		"the other kind":          {owner, input{ID: l.ID, Kind: store.WishManaged, Name: "Kid", Revision: 2, Wishes: book}},
	} {
		if a := s.save(c.cookie, c.l); a.status != http.StatusConflict || a.code() != "conflict" {
			t.Errorf("%s: %d %s", name, a.status, a.body)
		}
	}
	if len(f.links()) != 0 {
		t.Errorf("asked %v", f.links())
	}
}

func TestAFailedLookupStillSaves(t *testing.T) {
	s, f := newFindingSite(t)
	kid := s.signIn(kidEmail)
	a := s.save(kid, input{ID: s.started(kid).ID, Kind: store.WishPersonal, Name: "Kid", Revision: 1, Wishes: []wishJSON{{ID: wish1, Title: "Kite", URL: lostLink}}})
	if l := listOf(a); a.status != http.StatusOK || l.Revision != 2 || len(l.Wishes) != 1 || l.Wishes[0].URL != lostLink || l.Wishes[0].Image != "" {
		t.Fatalf("%d %s", a.status, a.body)
	}
	if got := s.listNamed(kid, "Kid"); got.Revision != 2 || len(got.Wishes) != 1 || got.Wishes[0].Image != "" || !slices.Equal(f.links(), []string{lostLink}) {
		t.Errorf("stored %+v, asked %v", got, f.links())
	}
}

func TestASaveThatCannotReadTheListWritesNothing(t *testing.T) {
	s, f := newFindingSite(t)
	kid := s.signIn(kidEmail)
	l := s.started(kid)
	tool := &Tool{Store: failingList{s.store}, Log: slog.New(slog.NewTextHandler(io.Discard, nil)), FindImage: f.find,
		Check: func(http.ResponseWriter, *http.Request) (store.Member, bool, error) {
			return store.Member{Email: kidEmail, Tools: []string{Grant}, Generation: "kid-1"}, true, nil
		}}
	req := httptest.NewRequest(http.MethodPut, ListsPath, strings.NewReader(`{"id":"`+l.ID+`","kind":"personal","name":"Kid","revision":1,"wishes":[{"id":"`+wish1+`","title":"Kite","url":"`+kiteLink+`"}]}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	tool.save(rec, req)
	if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), `"unavailable"`) {
		t.Fatalf("%d %s", rec.Code, rec.Body.String())
	}
	if got := s.listNamed(kid, "Kid"); got.Revision != 1 || len(got.Wishes) != 0 || len(f.links()) != 0 {
		t.Errorf("stored %+v, asked %v", got, f.links())
	}
}

func TestWithoutALookupPicturesAreKept(t *testing.T) {
	s := newSite(t)
	owner := s.signIn(ownerEmail)
	if err := s.store.PutWishList(context.Background(), store.WishList{ID: listB, Kind: store.WishManaged, Name: "Grandpa", Revision: 1,
		Wishes: []store.Wish{{ID: wish1, Title: "Kite", URL: kiteLink, Image: kiteImage}}}); err != nil {
		t.Fatal(err)
	}
	l := s.listNamed(owner, "Grandpa")
	l = s.saveWishes(owner, l, wishJSON{ID: wish2, Title: "Book", URL: bookLink}, wishJSON{ID: wish1, Title: "Red kite", URL: kiteLink})
	if l.Revision != 2 || !slices.Equal(pictures(l.Wishes), []string{"", kiteImage}) {
		t.Fatalf("saved %+v", l)
	}
	if strings.Contains(s.log.String(), "image lookup") {
		t.Errorf("logged a lookup: %s", s.log.String())
	}
}

func TestTheLogKeepsLinksOutOfLookups(t *testing.T) {
	s, _ := newFindingSite(t)
	kid := s.signIn(kidEmail)
	l := s.saveWishes(kid, s.started(kid), wishJSON{ID: wish1, Title: "Kite", URL: kiteLink})
	s.saveWishes(kid, l, wishJSON{ID: wish1, Title: "Kite", URL: lostLink})
	logged := s.log.String()
	for _, want := range []string{`msg="wish lists: image lookup" found=true`, `msg="wish lists: image lookup" found=false why="no picture on the page"`} {
		if !strings.Contains(logged, want) {
			t.Errorf("the log has no %s: %s", want, logged)
		}
	}
	for _, private := range []string{"shop.example", "gone.example", "kite.jpg", "/kite"} {
		if strings.Contains(logged, private) {
			t.Errorf("the log carries %q: %s", private, logged)
		}
	}
}
