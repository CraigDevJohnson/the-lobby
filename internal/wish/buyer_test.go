package wish

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

func testSecret(b byte) Secret {
	var s Secret
	for i := range s {
		s[i] = b + byte(i)
	}
	return s
}

func fixedKey(s Secret) func(context.Context) (Secret, error) {
	return func(context.Context) (Secret, error) { return s, nil }
}

func TestParseSecretAndMemberBuyerDerivation(t *testing.T) {
	s1, s2 := testSecret(1), testSecret(99)
	enc := base64.StdEncoding.EncodeToString(s1[:])
	got, err := ParseSecret("  " + enc + "\n")
	if err != nil || got != s1 {
		t.Fatalf("valid secret: %v, %v", got, err)
	}
	for name, bad := range map[string]string{
		"empty":        "",
		"not base64":   "not-base64-secret!!!",
		"31 bytes":     base64.StdEncoding.EncodeToString(s1[:31]),
		"33 bytes":     base64.StdEncoding.EncodeToString(append(s1[:], 7)),
		"raw unpadded": base64.RawStdEncoding.EncodeToString(s1[:]),
	} {
		if _, err := ParseSecret(bad); err == nil {
			t.Errorf("%s: accepted malformed key", name)
		} else if bad != "" && strings.Contains(err.Error(), bad) {
			t.Errorf("%s: error quoted the value: %v", name, err)
		}
	}

	ctx := context.Background()
	hex64 := regexp.MustCompile(`^[0-9a-f]{64}$`)
	m := store.Member{Email: "sib@example.com", Generation: "sib-1"}
	mixed := store.Member{Email: "  SIB@Example.COM ", Generation: "sib-1"}
	legacy := store.Member{Email: "sib@example.com", Generation: ""}

	unkeyed, err := MemberBuyer(ctx, nil, m)
	if err != nil || unkeyed.Key != memberBuyer(m) || unkeyed.Old != "" {
		t.Fatalf("unkeyed: %+v, %v", unkeyed, err)
	}
	b1, err := MemberBuyer(ctx, fixedKey(s1), m)
	if err != nil || !hex64.MatchString(b1.Key) || b1.Key == unkeyed.Key || b1.Old != unkeyed.Key {
		t.Fatalf("keyed s1: %+v, %v", b1, err)
	}
	b1Again, err := MemberBuyer(ctx, fixedKey(s1), m)
	if err != nil || b1Again != b1 {
		t.Fatalf("same key must be deterministic: %+v vs %+v", b1Again, b1)
	}
	b2, err := MemberBuyer(ctx, fixedKey(s2), m)
	if err != nil || b2.Key == b1.Key || b2.Old != b1.Old {
		t.Fatalf("different keys must produce different buyer keys: %+v vs %+v", b2, b1)
	}
	bMixed, err := MemberBuyer(ctx, fixedKey(s1), mixed)
	if err != nil || bMixed != b1 {
		t.Fatalf("mixed-case email must normalize identically: %+v vs %+v", bMixed, b1)
	}
	bLegacy, err := MemberBuyer(ctx, fixedKey(s1), legacy)
	if err != nil || bLegacy.Key == b1.Key || bLegacy.Old != memberBuyer(legacy) || bLegacy.Key == bLegacy.Old {
		t.Fatalf("empty generation: %+v, %v", bLegacy, err)
	}

	failed := errors.New("ssm down")
	bErr, err := MemberBuyer(ctx, func(context.Context) (Secret, error) { return Secret{}, failed }, m)
	if !errors.Is(err, failed) || bErr != (Buyer{}) {
		t.Fatalf("failed key read: %+v, %v", bErr, err)
	}
}

func TestKeyedBuyerKeysProtectRecordsKeepOldOwnershipAndHideFromRecipient(t *testing.T) {
	ctx := context.Background()
	s := newSite(t)
	key := testSecret(42)
	s.tool.BuyerKey = fixedKey(key)

	kid, sib, owner := s.signIn(kidEmail), s.signIn(sibEmail), s.signIn(ownerEmail)
	l, token := kitesAndABook(t, s)
	s.at(shoppingBegins)

	sibMem := store.Member{Email: sibEmail, Generation: "sib-1"}
	ownerMem := store.Member{Email: ownerEmail, Generation: "owner-1"}
	sibOld := memberBuyer(sibMem)
	ownerOld := memberBuyer(ownerMem)
	sibKeyed, err := MemberBuyer(ctx, fixedKey(key), sibMem)
	if err != nil {
		t.Fatal(err)
	}

	recipientBeforeFamily := s.do(http.MethodGet, FamilyPath, kid, "").body
	recipientBeforeShared := s.shared(token, kid).body

	requireList(t, s.claim(PurchasePath, "id", l.ID, wish1, sib, 1))
	requireList(t, s.hold(sib, l, wish2, "reserve"))

	stored, err := s.store.GetSharedWishList(ctx, token)
	if err != nil {
		t.Fatal(err)
	}
	if stored.Purchases[wish1][sibKeyed.Key] != 1 || stored.Holds[wish2][sibKeyed.Key] == 0 {
		t.Fatalf("expected keyed entries, got purchases=%v holds=%v", stored.Purchases, stored.Holds)
	}
	for _, forbidden := range []string{sibOld, ownerOld} {
		if stored.Purchases[wish1][forbidden] != 0 || stored.Holds[wish2][forbidden] != 0 {
			t.Fatalf("store kept unkeyed buyer key %s: purchases=%v holds=%v", forbidden, stored.Purchases, stored.Holds)
		}
	}
	if s.do(http.MethodGet, FamilyPath, kid, "").body != recipientBeforeFamily || s.shared(token, kid).body != recipientBeforeShared {
		t.Fatal("recipient response bytes changed after keyed mark and hold")
	}

	holdEnd := s.tool.now().Add(store.WishHoldFor).Unix()
	stored.Purchases = map[string]map[string]int{wish1: {sibOld: 1}}
	stored.Holds = map[string]map[string]int64{wish2: {sibOld: holdEnd}}
	if err := s.store.PutWishList(ctx, stored); err != nil {
		t.Fatal(err)
	}

	if got := s.seen(sib, "Kid", wish1); got != want(false, 1, 1) {
		t.Fatalf("old mark not recognized on /api/wish: %+v", got)
	}
	if got := s.seenShared(token, sib, wish1); got != want(false, 1, 1) {
		t.Fatalf("old mark not recognized on /api/wish/shared: %+v", got)
	}
	if got := s.seen(sib, "Kid", wish2); got != (purchaseJSON{Held: 1, HoldEnds: hours(24)}) {
		t.Fatalf("old hold not recognized: %+v", got)
	}
	if s.do(http.MethodGet, FamilyPath, kid, "").body != recipientBeforeFamily {
		t.Fatal("recipient response bytes changed with old keys")
	}

	requireList(t, s.claim(PurchasePath, "id", l.ID, wish1, sib, 1))
	afterSameCount, _ := s.store.GetSharedWishList(ctx, token)
	if afterSameCount.Purchases[wish1][sibOld] != 0 || afterSameCount.Purchases[wish1][sibKeyed.Key] != 1 {
		t.Fatalf("same-count mark did not move off old key: %v", afterSameCount.Purchases)
	}

	s.at("2026-12-10T10:00:00Z")
	gotHold := counted(t, requireList(t, s.hold(sib, l, wish2, "reserve")).Wishes[1])
	if gotHold != (purchaseJSON{Held: 1, HoldEnds: hours(24)}) {
		t.Fatalf("re-holding old hold: %+v", gotHold)
	}
	afterRehold, _ := s.store.GetSharedWishList(ctx, token)
	if len(afterRehold.Holds[wish2]) != 1 || afterRehold.Holds[wish2][sibOld] != 0 || afterRehold.Holds[wish2][sibKeyed.Key] != holdEnd {
		t.Fatalf("re-holding old hold left wrong holds: %v", afterRehold.Holds)
	}

	stored, _ = s.store.GetSharedWishList(ctx, token)
	stored.Purchases = nil
	stored.Holds = map[string]map[string]int64{wish1: {sibOld: holdEnd + 60, sibKeyed.Key: holdEnd}}
	if err := s.store.PutWishList(ctx, stored); err != nil {
		t.Fatal(err)
	}
	if got := s.seen(sib, "Kid", wish1); got.Held != 1 || got.HoldEnds != "2026-12-11T09:01:00Z" {
		t.Fatalf("duplicate holds should show as one with later end: %+v", got)
	}
	if got := counted(t, requireList(t, s.claim(PurchasePath, "id", l.ID, wish1, sib, 3)).Wishes[0]); got != want(true, 3, 3) {
		t.Fatalf("buying all 3 with duplicate holds: %+v", got)
	}
	afterDup, _ := s.store.GetSharedWishList(ctx, token)
	if len(afterDup.Holds[wish1]) != 0 || afterDup.Purchases[wish1][sibOld] != 0 || afterDup.Purchases[wish1][sibKeyed.Key] != 3 {
		t.Fatalf("after buying with duplicate holds: purchases=%v holds=%v", afterDup.Purchases, afterDup.Holds)
	}

	stored, _ = s.store.GetSharedWishList(ctx, token)
	stored.Purchases = map[string]map[string]int{wish1: {sibOld: 1}}
	stored.Holds = nil
	if err := s.store.PutWishList(ctx, stored); err != nil {
		t.Fatal(err)
	}
	requireList(t, s.hold(sib, l, wish1, "reserve"))
	afterHoldOnOld, _ := s.store.GetSharedWishList(ctx, token)
	if afterHoldOnOld.Purchases[wish1][sibOld] != 0 || afterHoldOnOld.Purchases[wish1][sibKeyed.Key] != 1 || afterHoldOnOld.Holds[wish1][sibKeyed.Key] == 0 {
		t.Fatalf("hold on old purchase: purchases=%v holds=%v", afterHoldOnOld.Purchases, afterHoldOnOld.Holds)
	}

	stored, _ = s.store.GetSharedWishList(ctx, token)
	stored.Purchases = nil
	stored.Holds = map[string]map[string]int64{wish2: {sibOld: holdEnd}}
	if err := s.store.PutWishList(ctx, stored); err != nil {
		t.Fatal(err)
	}
	requireList(t, s.hold(sib, l, wish2, "release"))
	if afterRel, _ := s.store.GetSharedWishList(ctx, token); len(afterRel.Holds[wish2]) != 0 {
		t.Fatalf("release left hold: %v", afterRel.Holds)
	}
	stored, _ = s.store.GetSharedWishList(ctx, token)
	stored.Holds = map[string]map[string]int64{wish2: {sibOld: holdEnd}}
	if err := s.store.PutWishList(ctx, stored); err != nil {
		t.Fatal(err)
	}
	requireList(t, s.purchase(PurchasePath, "id", l.ID, wish2, sib, true))
	if afterBuy, _ := s.store.GetSharedWishList(ctx, token); len(afterBuy.Holds[wish2]) != 0 || afterBuy.Purchases[wish2][sibKeyed.Key] != 1 {
		t.Fatalf("buying with old hold: purchases=%v holds=%v", afterBuy.Purchases, afterBuy.Holds)
	}

	ownerKeyed, _ := MemberBuyer(ctx, fixedKey(key), ownerMem)
	stored, _ = s.store.GetSharedWishList(ctx, token)
	stored.Purchases = map[string]map[string]int{wish1: {ownerOld: 1}}
	if err := s.store.PutWishList(ctx, stored); err != nil {
		t.Fatal(err)
	}
	if _, err := s.store.RekeyWishLists(ctx, map[string]string{sibOld: sibKeyed.Key, ownerOld: ownerKeyed.Key}, true); err != nil {
		t.Fatal(err)
	}
	if s.do(http.MethodGet, FamilyPath, kid, "").body != recipientBeforeFamily || s.shared(token, kid).body != recipientBeforeShared {
		t.Fatal("recipient response bytes changed after rekey")
	}
	if got := s.seen(owner, "Kid", wish1); got != want(false, 1, 1) {
		t.Fatalf("owner lost mark after rekey: %+v", got)
	}
	for _, leaked := range []string{sibEmail, ownerEmail, kidEmail, sibOld, sibKeyed.Key, ownerOld, ownerKeyed.Key, base64.StdEncoding.EncodeToString(key[:])} {
		if strings.Contains(s.log.String(), leaked) {
			t.Errorf("log leaked %q: %s", leaked, s.log.String())
		}
	}
}

func TestKeyedBuyerPreservesGuestContinuityAndGuestOnlyOwnership(t *testing.T) {
	ctx := context.Background()
	s := newSite(t)
	s.tool.BuyerKey = fixedKey(testSecret(7))
	sib := s.signIn(sibEmail)
	l, token := kitesAndABook(t, s)

	guest := requireGuest(t, s.shared(token, nil))
	guestKey := buyerKey("guest\x00" + guest.Value)
	requireShared(t, s.claim(SharedPurchasePath, "token", token, wish1, guest, 1))
	if got := s.seenShared(token, guest, wish1); got != want(false, 1, 1) {
		t.Fatalf("guest mark: %+v", got)
	}

	cookies := sib.Name + "=" + sib.Value + "; " + guest.Name + "=" + guest.Value
	raise := s.do(http.MethodPost, SharedPurchasePath, nil, `{"token":"`+token+`","wish_id":"`+wish1+`","quantity":2}`, "Cookie", cookies)
	if got := counted(t, requireShared(t, raise).Wishes[0]); got != want(false, 2, 2) {
		t.Fatalf("signed-in shared raise: %+v", got)
	}
	stored, _ := s.store.GetSharedWishList(ctx, token)
	if stored.Purchases[wish1][guestKey] != 2 || len(stored.Purchases[wish1]) != 1 {
		t.Fatalf("guest-only ownership was not preserved: %v", stored.Purchases[wish1])
	}
	if got := s.seen(sib, "Kid", wish1); got != want(false, 2, 0) {
		t.Fatalf("family view should keep guest units separate: %+v", got)
	}
	if got := counted(t, requireShared(t, s.claim(SharedPurchasePath, "token", token, wish1, guest, 0)).Wishes[0]); got != want(false, 0, 0) {
		t.Fatalf("guest undo: %+v", got)
	}

	requireList(t, s.claim(PurchasePath, "id", l.ID, wish1, sib, 1))
	requireShared(t, s.purchase(SharedPurchasePath, "token", token, wish2, guest, true))
	if got := s.seenShared(token, guest, wish2); got != want(true, 1, 1) {
		t.Fatalf("guest mark on book: %+v", got)
	}
}

func TestUnreadableBuyerKeyFailsClosedBeforeWriting(t *testing.T) {
	ctx := context.Background()
	s := newSite(t)
	kid, sib, owner := s.signIn(kidEmail), s.signIn(sibEmail), s.signIn(ownerEmail)
	personal := requireList(t, s.save(kid, input{ID: listA, Kind: store.WishPersonal, Name: "Kid", Wishes: []wishJSON{
		{ID: wish1, Title: "Kite", Quantity: 2}, {ID: wish2, Title: "Book"},
	}}))
	personal = requireList(t, s.share(kid, personal, "enable", false))
	token := requireShare(t, personal)
	managed := requireList(t, s.save(owner, input{ID: listB, Kind: store.WishManaged, Name: "Baby", Wishes: []wishJSON{
		{ID: wish2, Title: "Rattle"},
	}}))

	s.tool.BuyerKey = func(context.Context) (Secret, error) {
		return Secret{}, errors.New("ssm unavailable")
	}

	beforeLists, _ := s.store.ListWishLists(ctx)
	checkUnavailable := func(name string, a answer) {
		t.Helper()
		if a.status != http.StatusServiceUnavailable || a.code() != "unavailable" {
			t.Errorf("%s: got %d %s, want 503 unavailable", name, a.status, a.body)
		}
	}

	checkUnavailable("GET /api/wish", s.do(http.MethodGet, FamilyPath, sib, ""))
	checkUnavailable("POST /api/wish/purchase", s.purchase(PurchasePath, "id", personal.ID, wish1, sib, true))
	checkUnavailable("POST /api/wish/hold reserve", s.hold(sib, personal, wish1, "reserve"))
	checkUnavailable("POST /api/wish/hold release", s.hold(sib, personal, wish1, "release"))
	sharedMember := s.shared(token, sib)
	checkUnavailable("POST /api/wish/shared as Member", sharedMember)
	if len((&http.Response{Header: sharedMember.header}).Cookies()) != 0 {
		t.Errorf("failed /api/wish/shared set a cookie: %v", sharedMember.header["Set-Cookie"])
	}
	checkUnavailable("POST /api/wish/shared/purchase as Member", s.purchase(SharedPurchasePath, "token", token, wish1, sib, true))
	checkUnavailable("PUT /api/wish/lists", s.save(owner, input{ID: managed.ID, Kind: store.WishManaged, Name: "Changed", Revision: managed.Revision, Wishes: managed.Wishes}))
	checkUnavailable("POST /api/wish/received", s.post(ReceivedPath, owner, map[string]any{"id": managed.ID, "kind": store.WishManaged, "revision": managed.Revision, "wish_id": wish2, "action": "receive"}))
	checkUnavailable("POST /api/wish/move", s.post(MovePath, owner, map[string]any{
		"source":      map[string]any{"id": managed.ID, "kind": store.WishManaged, "revision": managed.Revision},
		"destination": map[string]any{"id": listC, "kind": store.WishManaged, "revision": 1},
		"wish_id":     wish2,
	}))
	s.tool.BuyerKey = fixedKey(testSecret(1))
	managed2 := requireList(t, s.save(owner, input{ID: listC, Kind: store.WishManaged, Name: "Cousin", Wishes: []wishJSON{}}))
	s.tool.BuyerKey = func(context.Context) (Secret, error) {
		return Secret{}, errors.New("ssm unavailable")
	}
	beforeLists, _ = s.store.ListWishLists(ctx)
	checkUnavailable("POST /api/wish/move valid destination", s.post(MovePath, owner, map[string]any{
		"source":      map[string]any{"id": managed.ID, "kind": store.WishManaged, "revision": managed.Revision},
		"destination": map[string]any{"id": managed2.ID, "kind": store.WishManaged, "revision": managed2.Revision},
		"wish_id":     wish2,
	}))
	checkUnavailable("POST /api/wish/share", s.share(kid, personal, "update", true))
	checkUnavailable("POST /api/wish/editors", s.post(EditorsPath, owner, map[string]any{"id": managed.ID, "revision": managed.Revision, "emails": []string{sibEmail}}))

	afterLists, _ := s.store.ListWishLists(ctx)
	if !bytes.Equal(mustJSON(t, beforeLists), mustJSON(t, afterLists)) {
		t.Fatalf("failed requests modified store:\nbefore: %+v\nafter:  %+v", beforeLists, afterLists)
	}

	if a := s.shared(token, kid); a.status != http.StatusOK {
		t.Errorf("recipient shared read failed: %d %s", a.status, a.body)
	}
	guestAns := s.shared(token, nil)
	if guestAns.status != http.StatusOK {
		t.Fatalf("guest shared read failed: %d %s", guestAns.status, guestAns.body)
	}
	guest := requireGuest(t, guestAns)
	if a := s.purchase(SharedPurchasePath, "token", token, wish1, guest, true); a.status != http.StatusOK {
		t.Errorf("guest shared purchase failed: %d %s", a.status, a.body)
	}
	if !strings.Contains(s.log.String(), "wish lists: buyer key") {
		t.Errorf("expected buyer key error log, got: %s", s.log.String())
	}
	for _, private := range []string{sibEmail, ownerEmail, kidEmail, strconv.Quote(token)} {
		if strings.Contains(s.log.String(), private) {
			t.Errorf("log leaked %q: %s", private, s.log.String())
		}
	}
}

func mustJSON(t *testing.T, v any) []byte {
	t.Helper()
	var buf bytes.Buffer
	for _, l := range v.([]store.WishList) {
		buf.WriteString(l.ID)
		buf.WriteByte(':')
		buf.WriteString(strconv.FormatInt(l.Revision, 10))
		buf.WriteByte(':')
		buf.WriteString(strconv.FormatInt(l.PurchaseRevision, 10))
		buf.WriteByte(':')
		buf.WriteString(l.Name)
		buf.WriteByte(':')
		buf.WriteString(strconv.Itoa(len(l.Wishes)))
		buf.WriteByte(':')
		buf.WriteString(strconv.Itoa(len(l.Received)))
		buf.WriteByte(':')
		buf.WriteString(strconv.Itoa(len(l.Editors)))
		buf.WriteByte(':')
		buf.WriteString(strconv.FormatBool(l.Share.ShowNotes))
		buf.WriteByte(';')
	}
	return buf.Bytes()
}
