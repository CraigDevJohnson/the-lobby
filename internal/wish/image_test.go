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

// Invented shops: the finder knows a picture for each link here, and fails
// for any other.
const (
	kiteLink  = "https://shop.example/kite"
	kiteImage = "https://images.shop.example/kite.jpg"
	bookLink  = "https://shop.example/book"
	bookImage = "https://images.shop.example/book.jpg"
	lostLink  = "https://gone.example/kite"
)

var errNoPicture = errors.New("no picture on the page")

// finder stands in for the lookup of a product page's picture, and keeps
// each link it is asked about.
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

// started is the kid's personal list as the page makes it: created empty.
func (s *site) started(kid *http.Cookie) listJSON {
	s.t.Helper()
	return requireList(s.t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{}}))
}

// saveWishes saves l's wishes as these, at the revision l was read.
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

func listNamed(t *testing.T, f family, name string) listJSON {
	t.Helper()
	for _, l := range f.Lists {
		if l.Name == name {
			return l
		}
	}
	t.Fatalf("no list named %q", name)
	return listJSON{}
}

// A wish saved with a new link is looked up once, and its picture is in the
// answer, the family's view, another Member's and the shared one.
func TestANewLinkGetsAPictureEveryoneSees(t *testing.T) {
	s, f := newFindingSite(t)
	kid, sib := s.signIn(kidEmail), s.signIn(sibEmail)
	l := s.saveWishes(kid, s.started(kid), wishJSON{ID: wish1, Title: "Kite", URL: kiteLink})
	if !slices.Equal(f.links(), []string{kiteLink}) || !slices.Equal(pictures(l.Wishes), []string{kiteImage}) {
		t.Fatalf("asked %v, answered %+v", f.links(), l.Wishes)
	}
	for name, cookie := range map[string]*http.Cookie{"the kid": kid, "a sibling": sib} {
		if got := listNamed(t, s.family(cookie), "Kid"); !slices.Equal(pictures(got.Wishes), []string{kiteImage}) {
			t.Errorf("%s sees %+v", name, got.Wishes)
		}
	}
	token := requireShare(t, requireList(t, s.share(kid, l, "enable", false)))
	if shared := requireShared(t, s.shared(token, nil)); !slices.Equal(pictures(shared.Wishes), []string{kiteImage}) {
		t.Errorf("the shared list shows %+v", shared.Wishes)
	}
}

// A picture stays while its wish's link does, through a reorder and a new
// title. A changed link is looked up again, and a link that finds nothing,
// or no link, leaves the wish with none.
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
	if got := listNamed(t, s.family(kid), "Kid"); !slices.Equal(pictures(got.Wishes), []string{""}) {
		t.Errorf("read back %+v", got.Wishes)
	}
}

// remove_image drops the picture with no lookup, and the wish stays without
// one over later saves until its link changes.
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

// Only the site sets a picture: an image the page sends is ignored, whether
// the wish has a link or not.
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
	if got := listNamed(t, s.family(kid), "Kid"); !slices.Equal(pictures(got.Wishes), []string{"", kiteImage}) {
		t.Errorf("stored %+v", got.Wishes)
	}
}

// Two new links in one save are one lookup, for the first. The other wish
// has no picture.
func TestASaveMakesOneLookupAtMost(t *testing.T) {
	s, f := newFindingSite(t)
	kid := s.signIn(kidEmail)
	l := s.saveWishes(kid, s.started(kid), wishJSON{ID: wish1, Title: "Kite", URL: kiteLink}, wishJSON{ID: wish2, Title: "Book", URL: bookLink})
	if !slices.Equal(f.links(), []string{kiteLink}) || !slices.Equal(pictures(l.Wishes), []string{kiteImage, ""}) {
		t.Fatalf("asked %v, answered %+v", f.links(), l.Wishes)
	}
}

// A save the store will refuse makes no lookup: one at a revision since
// moved on or never seen, of a list that isn't there, or of another kind.
func TestARefusedSaveMakesNoLookup(t *testing.T) {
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

// A lookup that finds nothing is no reason to refuse a save: the wish is
// saved with no picture.
func TestAFailedLookupStillSaves(t *testing.T) {
	s, f := newFindingSite(t)
	kid := s.signIn(kidEmail)
	a := s.save(kid, input{ID: s.started(kid).ID, Kind: store.WishPersonal, Name: "Kid", Revision: 1, Wishes: []wishJSON{{ID: wish1, Title: "Kite", URL: lostLink}}})
	if l := listOf(a); a.status != http.StatusOK || l.Revision != 2 || len(l.Wishes) != 1 || l.Wishes[0].URL != lostLink || l.Wishes[0].Image != "" {
		t.Fatalf("%d %s", a.status, a.body)
	}
	if got := listNamed(t, s.family(kid), "Kid"); got.Revision != 2 || len(got.Wishes) != 1 || got.Wishes[0].Image != "" || !slices.Equal(f.links(), []string{lostLink}) {
		t.Errorf("stored %+v, asked %v", got, f.links())
	}
}

// A save whose stored list can't be read says so, and writes nothing.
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
	if got := listNamed(t, s.family(kid), "Kid"); got.Revision != 1 || len(got.Wishes) != 0 || len(f.links()) != 0 {
		t.Errorf("stored %+v, asked %v", got, f.links())
	}
}

// With no way to look up pictures, saves still work and keep the pictures
// already stored.
func TestWithoutALookupPicturesAreKept(t *testing.T) {
	s := newSite(t)
	owner := s.signIn(ownerEmail)
	if err := s.store.PutWishList(context.Background(), store.WishList{ID: listB, Kind: store.WishManaged, Name: "Grandpa", Revision: 1,
		Wishes: []store.Wish{{ID: wish1, Title: "Kite", URL: kiteLink, Image: kiteImage}}}); err != nil {
		t.Fatal(err)
	}
	l := listNamed(t, s.family(owner), "Grandpa")
	l = s.saveWishes(owner, l, wishJSON{ID: wish2, Title: "Book", URL: bookLink}, wishJSON{ID: wish1, Title: "Red kite", URL: kiteLink})
	if l.Revision != 2 || !slices.Equal(pictures(l.Wishes), []string{"", kiteImage}) {
		t.Fatalf("saved %+v", l)
	}
	if strings.Contains(s.log.String(), "image lookup") {
		t.Errorf("logged a lookup: %s", s.log.String())
	}
}

// Each lookup logs whether it found a picture, and why not, and never the
// link, its site or the picture's address.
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
