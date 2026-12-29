// Command storecheck makes the same calls on the site's two stores and
// compares every answer: the memory store, which the Go tests hold to the
// Store interface, and the DynamoDB store, talking to the verify-lobby
// skill's table stand-in. A difference means that the stand-in does not do
// what a table does, or that the DynamoDB store does not do what the memory
// store does.
//
// `lobby-verify guards` and `task store:check` (check.sh) build and run it. It
// is no part of the site: its folder begins with a dot, so `go build ./...`
// and `go test ./...` pass over it. It makes those calls one at a time, so they
// show nothing about two calls racing. What a write does that lands between
// the DynamoDB store's read of the recap and its own write is shown after
// them (gaps).
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"os"
	"reflect"
	"slices"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
	"github.com/CraigDevJohnson/the-lobby/internal/useragent"
)

var (
	emails    = []string{"ada@example.test", "bea@example.test", "cal@example.test"}
	grants    = []string{"wish", "soccer", "lobby-admin", store.FoundryGrant, store.FoundryAdminGrant}
	listIDs   = []string{"11111111111111111111111111111111", "22222222222222222222222222222222"}
	wishIDs   = []string{"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "cccccccccccccccccccccccccccccccc"}
	addedAts  = []int64{0, 1764590400, 1765139898}
	tokens    = []string{"", "token-one", "token-two", "token-three"}
	buyers    = []string{"", "buyer-one", "buyer-two", "old-buyer-one", "old-buyer-two"}
	oldBuyers = []string{"", "old-buyer-one", "old-buyer-two"}
	sessions  = []string{"session-one", "session-two", "session-three"}
	// The empty one is a session from before the site kept its device.
	devices = []useragent.Device{{}, {System: useragent.IPhone, Browser: useragent.HomeScreenApp}, {System: useragent.Mac}, {Browser: useragent.Firefox}}
	secrets = []string{"secret-one", "secret-two"}
	worlds  = []string{"survival", "creative"}
	// Foundry's worlds: none, two that a group may have, and one no store takes.
	campaigns = []string{"", "test-world", "other-test-world", "Not A World"}
	groups    = []string{store.RecapGroup, store.RecapGroup, store.RecapGroup, "another-group"}
	counters  = []string{"diamond_ore", "logs", "mob_kills"}
	creds     = []string{"credential-one", "credential-two"}
	connIDs   = []string{"", "connection-one", "connection-two", "connection-three"}
	calIDs    = []string{"primary", "calendar-two", "calendar-three"}
	teamIDs   = []string{"910101", "910102", "910201"}
	base      = time.Now().UTC().Truncate(time.Second)
	// instants are when calls on holds say they are made: a day apart at most,
	// so that holds come to their ends between calls, and never in the past,
	// so that the table has no reason to remove a hold's item by its time.
	instants = []time.Time{base, base.Add(time.Hour), base.Add(24 * time.Hour), base.Add(24*time.Hour + time.Second), base.Add(49 * time.Hour)}
	added    = time.Date(2026, 10, 1, 12, 0, 0, 0, time.UTC)
)

// pair is the two stores and the source of every choice. Choices are made from
// the memory store's state, so that calls are mostly ones that can succeed.
type pair struct {
	ctx         context.Context
	r           *rand.Rand
	memory      *store.Memory
	dynamo      *store.Dynamo
	client      *dynamodb.Client
	table       string
	step, limit int
	found       int
	last        []store.WishList
	marked      map[string]bool
}

func main() {
	endpoint := flag.String("endpoint", "", "the table stand-in's address")
	table := flag.String("table", "", "the table's name")
	seed := flag.Int64("seed", 1, "where the choices start")
	steps := flag.Int("steps", 2000, "how many calls to make")
	limit := flag.Int("limit", 3, "how many differences to report before stopping")
	flag.Parse()

	options := dynamodb.Options{
		Region:           "us-west-2",
		BaseEndpoint:     aws.String(*endpoint),
		RetryMaxAttempts: 1,
		Credentials: aws.CredentialsProviderFunc(func(context.Context) (aws.Credentials, error) {
			return aws.Credentials{AccessKeyID: "AKIDEXAMPLE", SecretAccessKey: "stand-in"}, nil
		}),
	}
	client := dynamodb.New(options)
	p := &pair{
		ctx: context.Background(), r: rand.New(rand.NewSource(*seed)), limit: *limit,
		memory: store.NewMemory(), dynamo: store.NewDynamo(client, *table), client: client, table: *table,
		marked: map[string]bool{},
	}
	// One clock for both stores, which stands still within a call.
	now := func() time.Time { return base.Add(time.Duration(p.step) * time.Minute) }
	p.memory.Now, p.dynamo.Now = now, now
	for p.step = 1; p.step <= *steps && p.found < p.limit; p.step++ {
		p.one()
		if p.step%20 == 0 || p.step == *steps {
			p.everything()
		}
	}
	if p.found > 0 {
		fmt.Printf("seed %d: the stores differ\n", *seed)
		os.Exit(1)
	}
	fmt.Printf("seed %d: %d calls, and the stores answered every one alike\n", *seed, *steps)
	if got := p.gaps(options); got != "" {
		fmt.Printf("seed %d: a write that got between a read of the recap and the write after it: %s\n", *seed, got)
		os.Exit(1)
	}
	fmt.Printf("seed %d: nothing the recap's writer or an admin saved or published between a read of the recap and the write after it held up taking Foundry from a Member\n", *seed)
}

func pick[T any](p *pair, from []T) T { return from[p.r.Intn(len(from))] }

// often is true most of the time.
func (p *pair) often() bool { return p.r.Intn(4) > 0 }

// answer is what one store did: the error's kind, and the value when there is none.
func answer(v any, err error) string {
	if err != nil {
		return class(err)
	}
	raw, _ := json.Marshal(v)
	var out any
	_ = json.Unmarshal(raw, &out)
	raw, _ = json.Marshal(plain(out))
	return "ok " + string(raw)
}

func class(err error) string {
	for _, each := range []struct {
		err  error
		name string
	}{
		{store.ErrRemoving, "removing"}, {store.ErrNotFound, "not found"}, {store.ErrConflict, "conflict"},
		{store.ErrAccessChanged, "access changed"}, {store.ErrWishPurchased, "purchased"}, {store.ErrWishHeld, "held"}, {store.ErrWishNotBuyer, "not buyer"},
		{store.ErrRecapIncomplete, "incomplete"}, {store.ErrRecapNotPublished, "not published"}, {store.ErrInvalidWorld, "invalid world"},
	} {
		if errors.Is(err, each.err) {
			return each.name
		}
	}
	return "error: " + err.Error()
}

// plain leaves out what one store writes as nothing and the other as empty.
func plain(v any) any {
	switch v := v.(type) {
	case map[string]any:
		out := map[string]any{}
		for k, each := range v {
			if each = plain(each); each != nil {
				out[k] = each
			}
		}
		if len(out) == 0 {
			return nil
		}
		return out
	case []any:
		if len(v) == 0 {
			return nil
		}
		out := make([]any, len(v))
		for i, each := range v {
			out[i] = plain(each)
		}
		return out
	case string:
		if t, err := time.Parse(time.RFC3339, v); err == nil {
			return t.UTC().Format(time.RFC3339)
		}
		if v == "" {
			return nil
		}
		return v
	}
	return v
}

// same makes one call on both stores and compares the answers.
func (p *pair) same(what string, call func(store.Store) (any, error)) {
	m, d := answer(call(p.memory)), answer(call(p.dynamo))
	if m != d {
		p.differ(what, m, d)
	}
}

func (p *pair) differ(what, m, d string) {
	p.found++
	fmt.Printf("call %d, %s:\n  memory  %s\n  dynamo  %s\n", p.step, what, m, d)
}

func done(err error) (any, error) { return nil, err }

// member is the record kept for this address, one being removed too, or one
// that was never there.
func (p *pair) member(email string) store.Member {
	all, _ := p.memory.ListMembers(p.ctx)
	for _, m := range all {
		if m.Email == email {
			return m
		}
	}
	return store.Member{Email: email, Generation: "no-such-generation", AddedAt: added}
}

func (p *pair) tools() []string {
	out := []string{}
	for _, g := range grants {
		// Half the Members are no Foundry Admin, so the recap has players too.
		if p.r.Intn(8) > 0 && (g != store.FoundryAdminGrant || p.r.Intn(2) == 0) {
			out = append(out, g)
		}
	}
	return out
}

func (p *pair) editor(email string, need ...string) store.WishEditor {
	by := store.WishEditor{Email: email, Generation: p.member(email).Generation, Need: need}
	if !p.often() {
		by.Generation = "stale"
	}
	return by
}

// list is one of the lists there are, shown or not, or one that is not there.
func (p *pair) list() store.WishList {
	lists, _ := p.memory.ListWishLists(p.ctx)
	if len(lists) > 0 || !p.often() {
		p.last = append(p.last, lists...)
		p.last = p.last[max(0, len(p.last)-6):]
	}
	if len(lists) > 0 && !p.often() {
		// One the family saw a moment ago: it may be gone or hidden since.
		lists = p.last
	}
	if len(lists) == 0 || !p.often() && !p.often() {
		email := pick(p, emails)
		return store.WishList{ID: pick(p, listIDs), Kind: pick(p, []string{store.WishPersonal, store.WishManaged}), Name: "A list", Revision: int64(p.r.Intn(2)),
			Owner: email, OwnerGeneration: p.member(email).Generation}
	}
	l := pick(p, lists)
	if !p.often() {
		l.Revision += int64(p.r.Intn(3) - 1)
	}
	return l
}

func (p *pair) wishes() []store.Wish {
	out := []store.Wish{}
	for i, id := range wishIDs {
		if p.often() {
			w := store.Wish{ID: id, Title: fmt.Sprintf("Wish %d", i), Quantity: p.r.Intn(4), AddedAt: pick(p, addedAts)}
			if p.r.Intn(2) == 0 {
				w.Notes, w.Budget = "a note", "25"
			}
			if p.r.Intn(2) == 0 {
				w.URL, w.Image = "https://shop.example/"+id, "https://images.shop.example/"+id+".jpg"
			}
			out = append(out, w)
		}
	}
	return out
}

func (p *pair) teams() []store.RememberedTeam {
	out := []store.RememberedTeam{}
	for _, id := range teamIDs {
		if p.r.Intn(2) == 0 {
			out = append(out, store.RememberedTeam{Name: "Team " + id, TeamIDs: []string{id, "900101"}[:1+p.r.Intn(2)]})
		}
	}
	return out
}

func (p *pair) times() map[string]store.GameTime {
	if p.r.Intn(2) == 0 {
		return nil
	}
	return map[string]store.GameTime{"game-one": {Start: "20261121T191500", Field: "Field 3"}}
}

// google is the connection kept for this address, with one thing of it changed
// as often as not, so that each condition is met alone; or one that was never there.
func (p *pair) google(email string) store.Google {
	g, err := p.memory.GetGoogle(p.ctx, email)
	if err != nil {
		return store.Google{Email: email, Account: "someone", Token: pick(p, creds), CalendarID: pick(p, calIDs), ConnectionID: pick(p, connIDs), Daily: p.r.Intn(2) == 0, Written: teamIDs[:p.r.Intn(3)], Times: p.times(), DailyStopped: p.r.Intn(2) == 0}
	}
	switch p.r.Intn(10) {
	case 0:
		g.Token = pick(p, creds)
	case 1:
		g.CalendarID = pick(p, calIDs)
	case 2, 6:
		g.ConnectionID = pick(p, connIDs)
	case 3:
		g.Daily = !g.Daily
	case 4:
		g.DailyRevision += int64(p.r.Intn(3) - 1)
	case 5:
		g.DailyRevision = 0
	case 7:
		g.DailyStopped = !g.DailyStopped
	}
	return g
}

func (p *pair) icloud(email string) store.ICloud {
	c, err := p.memory.GetICloud(p.ctx, email)
	if err != nil {
		return store.ICloud{Email: email, Account: "someone", Password: pick(p, creds), Home: "home", CalendarID: pick(p, calIDs), ConnectionID: pick(p, connIDs), Daily: p.r.Intn(2) == 0, Written: teamIDs[:p.r.Intn(3)], Times: p.times(), DailyStopped: p.r.Intn(2) == 0}
	}
	switch p.r.Intn(10) {
	case 0:
		c.Password = pick(p, creds)
	case 1:
		c.CalendarID = pick(p, calIDs)
	case 2, 4:
		c.ConnectionID = pick(p, connIDs)
	case 3:
		c.Daily = !c.Daily
	case 5:
		c.DailyStopped = !c.DailyStopped
	}
	return c
}

// soccer is the calendar kept for this address, with one thing of it changed
// as often as not.
func (p *pair) soccer(email string) store.Soccer {
	s, _ := p.memory.GetSoccer(p.ctx, email)
	s.Email = email
	switch p.r.Intn(6) {
	case 0:
		s.Teams = p.teams()
	case 1:
		s.Secret = ""
	case 2:
		s.Secret = pick(p, append([]string{"", email[:3] + "-" + secrets[0]}, secrets...))
	}
	return s
}

// put writes an item straight into the table, for a state the store itself
// cannot make.
func (p *pair) put(item map[string]any) {
	av, err := attributevalue.MarshalMap(item)
	if err == nil {
		_, err = p.client.PutItem(p.ctx, &dynamodb.PutItemInput{TableName: aws.String(p.table), Item: av})
	}
	if err != nil {
		p.differ("seeding", "ok", "error: "+err.Error())
	}
}

// one makes one call, chosen at random, on both stores.
func (p *pair) one() {
	email := pick(p, emails)
	// The wish lists' rules are most of the store's, and the connections' come
	// next, so most calls go there. A Member who is not there, or is marked,
	// can have none of it, so most calls are on one who is.
	what := p.r.Intn(30)
	switch p.r.Intn(6) {
	case 0, 1:
		what = 22 + p.r.Intn(8)
	case 2:
		what = 14 + p.r.Intn(8)
	case 3:
		what = 2 + p.r.Intn(12)
	}
	if who := p.member(email); (who.Generation == "no-such-generation" || p.marked[email]) && p.r.Intn(5) == 0 {
		what = 0
		if p.marked[email] {
			what = 5
		}
	}
	// A World's goal is one record by its own key: reading, saving and
	// clearing it hold to a revision and, for a change, to the Member.
	if p.r.Intn(10) == 0 {
		what = 30 + p.r.Intn(3)
	}
	// A recap is one record too, which changes to its writer change as well.
	if p.r.Intn(8) == 0 {
		what = 33
	}
	if p.r.Intn(14) == 0 {
		what = 34
	}
	switch what {
	case 34:
		keys := map[string]string{}
		if p.r.Intn(3) > 0 {
			keys["old-buyer-one"] = "buyer-one"
		}
		if p.r.Intn(3) > 0 {
			keys["old-buyer-two"] = "buyer-two"
		}
		write := p.r.Intn(2) == 0
		p.same("RekeyWishLists", func(s store.Store) (any, error) { return s.RekeyWishLists(p.ctx, keys, write) })
	case 33:
		p.recap(email)
	case 30, 31, 32:
		p.goal(what, email)
	case 0, 1:
		if what == 1 && p.r.Intn(3) == 0 {
			p.seedNoTools(email)
			break
		}
		m, _ := store.NewMember(email, p.tools(), added)
		p.same("CreateMember", func(s store.Store) (any, error) { return done(s.CreateMember(p.ctx, m)) })
	case 2, 3, 4:
		read := p.member(email)
		switch p.r.Intn(8) {
		case 0:
			read.Generation = "stale"
		case 1:
			read.Tools = p.tools()
		}
		m := read
		m.Tools = p.tools()
		p.same("ReplaceMember", func(s store.Store) (any, error) { return done(s.ReplaceMember(p.ctx, read, m)) })
	case 5:
		if p.r.Intn(3) == 0 || p.marked[email] {
			// Lobby Admin's page removes nobody who holds lobby-admin.
			var unless []string
			if p.r.Intn(2) == 0 {
				unless = []string{"lobby-admin"}
			}
			if m := p.member(email); !slices.Contains(m.Tools, "lobby-admin") || unless == nil {
				delete(p.marked, email)
			}
			p.same("DeleteMember", func(s store.Store) (any, error) { return done(s.DeleteMember(p.ctx, email, unless...)) })
		}
	case 6:
		p.mark(email)
		p.marked[email] = true
	case 7:
		s := store.Session{ID: pick(p, sessions), Email: email, MemberGeneration: p.member(email).Generation, CreatedAt: base, ExpiresAt: base.Add(time.Duration(24+p.r.Intn(3)) * time.Hour), Device: pick(p, devices)}
		p.same("PutSession", func(st store.Store) (any, error) { return done(st.PutSession(p.ctx, s)) })
	case 8:
		id, from, to := pick(p, sessions), base.Add(time.Duration(24+p.r.Intn(3))*time.Hour), base.Add(time.Duration(27+p.r.Intn(3))*time.Hour)
		device := pick(p, devices)
		p.same("RenewSession", func(s store.Store) (any, error) { return done(s.RenewSession(p.ctx, id, from, to, device)) })
	case 9:
		id := pick(p, sessions)
		p.same("DeleteSession", func(s store.Store) (any, error) { return done(s.DeleteSession(p.ctx, id)) })
	case 10, 11:
		was, next := p.soccer(email), p.teams()
		p.same("UpdateSoccerTeams", func(s store.Store) (any, error) { return done(s.UpdateSoccerTeams(p.ctx, was, next)) })
	case 12:
		p.seedLink(email)
	case 13:
		was := p.soccer(email)
		p.same("RevokeSoccerLink", func(s store.Store) (any, error) { return done(s.RevokeSoccerLink(p.ctx, was)) })
	case 14:
		g := p.google(email)
		if !p.often() {
			g.ConnectionID, g.Token, g.Daily, g.DailyRevision = pick(p, connIDs), pick(p, creds), p.often(), int64(p.r.Intn(2))
		}
		p.same("PutGoogle", func(s store.Store) (any, error) { return done(s.PutGoogle(p.ctx, g)) })
	case 15:
		g, calendar, on := p.google(email), pick(p, calIDs), p.r.Intn(2) == 0
		if p.r.Intn(2) == 0 {
			p.same("UpdateGoogleCalendar", func(s store.Store) (any, error) { return done(s.UpdateGoogleCalendar(p.ctx, g, calendar)) })
		} else {
			p.same("UpdateGoogleDailySwitch", func(s store.Store) (any, error) { return done(s.UpdateGoogleDailySwitch(p.ctx, g, on, calendar)) })
		}
	case 16:
		g := p.google(email)
		// The connection as it is, but for its revision: one condition alone.
		if kept, err := p.memory.GetGoogle(p.ctx, email); err == nil && p.r.Intn(3) == 0 {
			g = kept
			g.DailyRevision += int64(1 - 2*p.r.Intn(2))
		}
		g.Written, g.Times, g.Daily, g.DailyStopped = teamIDs[:p.r.Intn(3)], p.times(), p.often(), p.r.Intn(2) == 0
		p.same("UpdateGoogleDaily", func(s store.Store) (any, error) { return done(s.UpdateGoogleDaily(p.ctx, g)) })
	case 17:
		g := p.google(email)
		if p.r.Intn(2) == 0 {
			p.same("ClearGoogleDailyStopped", func(s store.Store) (any, error) { return done(s.ClearGoogleDailyStopped(p.ctx, g)) })
			return
		}
		p.same("DeleteGoogleConnection", func(s store.Store) (any, error) { return done(s.DeleteGoogleConnection(p.ctx, g)) })
	case 18:
		c := p.icloud(email)
		if p.r.Intn(2) == 0 {
			c.ConnectionID, c.Password, c.Daily = pick(p, connIDs), pick(p, creds), p.often()
		}
		p.same("PutICloud", func(s store.Store) (any, error) { return done(s.PutICloud(p.ctx, c)) })
	case 19:
		c, calendar, on := p.icloud(email), pick(p, calIDs), p.r.Intn(2) == 0
		if p.r.Intn(2) == 0 {
			p.same("UpdateICloudCalendar", func(s store.Store) (any, error) { return done(s.UpdateICloudCalendar(p.ctx, c, calendar)) })
		} else {
			p.same("UpdateICloudDailySwitch", func(s store.Store) (any, error) { return done(s.UpdateICloudDailySwitch(p.ctx, c, on, calendar)) })
		}
	case 20:
		c := p.icloud(email)
		c.Written, c.Times, c.Daily, c.DailyStopped = teamIDs[:p.r.Intn(3)], p.times(), p.often(), p.r.Intn(2) == 0
		p.same("UpdateICloudDaily", func(s store.Store) (any, error) { return done(s.UpdateICloudDaily(p.ctx, c)) })
	case 21:
		c := p.icloud(email)
		if p.r.Intn(2) == 0 {
			p.same("ClearICloudDailyStopped", func(s store.Store) (any, error) { return done(s.ClearICloudDailyStopped(p.ctx, c)) })
			return
		}
		if p.often() {
			p.same("DeleteICloudConnection", func(s store.Store) (any, error) { return done(s.DeleteICloudConnection(p.ctx, c)) })
		} else {
			p.same("DeleteICloud", func(s store.Store) (any, error) { return done(s.DeleteICloud(p.ctx, email)) })
		}
	case 22:
		if p.r.Intn(4) == 0 {
			p.setCoEditors(email)
			break
		}
		if p.r.Intn(12) == 0 {
			p.seedOldList(email)
		}
		l := p.list()
		if p.r.Intn(12) == 0 {
			p.seedStaleLink(l)
		}
		l.Wishes = p.wishes()
		switch p.r.Intn(3) {
		case 0:
			l.Links = nil
		case 1:
			l.Links = &[]string{}
		default:
			l.Links = new([]string{"https://www.amazon.com/hz/wishlist/ls/one", "https://lists.shop.example/two"}[:1+p.r.Intn(2)])
		}
		by := p.editorOf(email, l)
		p.same("SaveWishList", func(s store.Store) (any, error) { return s.SaveWishList(p.ctx, by, l) })
	case 23:
		l, share := p.list(), store.WishShare{Token: pick(p, tokens), ShowNotes: p.r.Intn(2) == 0}
		by := p.editorOf(p.ownerOf(l, email), l)
		p.same("SetWishShare", func(s store.Store) (any, error) { return s.SetWishShare(p.ctx, by, l, share) })
	case 24:
		l, token := p.list(), pick(p, tokens)
		purchase := store.WishPurchase{WishID: pick(p, wishIDs), Buyers: []string{pick(p, buyers)}, Old: pick(p, oldBuyers), Units: p.r.Intn(4), AtLeast: p.r.Intn(3) == 0, Now: pick(p, instants)}
		if p.r.Intn(3) == 0 {
			purchase.Buyers = append(purchase.Buyers, pick(p, buyers))
		}
		if p.often() {
			token = l.Share.Token
		}
		var shopper *store.WishEditor
		if token == "" || !p.often() {
			by := p.editor(email, store.WishGrant)
			shopper = &by
		}
		p.same("SetWishPurchase", func(s store.Store) (any, error) {
			return s.SetWishPurchase(p.ctx, l, token, shopper, purchase)
		})
	case 25:
		if l := p.list(); p.r.Intn(3) == 0 {
			by := p.editorOf(p.ownerOf(l, email), l)
			p.same("DeleteWishList", func(s store.Store) (any, error) { return done(s.DeleteWishList(p.ctx, by, l)) })
		}
	case 26:
		l, id := p.list(), pick(p, wishIDs)
		by := p.editorOf(p.ownerOf(l, email), l)
		action := pick(p, []store.ReceivedAction{store.WishReceive, store.WishRestore, store.WishRemove})
		p.same("ChangeReceivedWish", func(s store.Store) (any, error) {
			return s.ChangeReceivedWish(p.ctx, by, l, id, action)
		})
	case 27:
		from := p.list()
		to := p.findOrCreateDestination(from, email)
		id := pick(p, wishIDs)
		if len(from.Wishes) > 0 && p.often() {
			id = pick(p, from.Wishes).ID
		}
		by := p.editorOf(p.ownerOf(from, p.ownerOf(to, email)), from, to)
		p.same("MoveWish", func(s store.Store) (any, error) {
			source, destination, err := s.MoveWish(p.ctx, by, from, to, id)
			return []store.WishList{source, destination}, err
		})
	case 28, 29:
		l := p.list()
		h := store.WishHold{WishID: pick(p, wishIDs), Buyer: pick(p, buyers), Old: pick(p, oldBuyers), Now: pick(p, instants)}
		if len(l.Wishes) > 0 && p.often() {
			h.WishID = pick(p, l.Wishes).ID
		}
		by := p.editor(email, store.WishGrant)
		if p.r.Intn(4) == 0 {
			by = p.editor(p.ownerOf(l, email), store.WishGrant)
		}
		if what == 28 {
			p.same("HoldWish", func(s store.Store) (any, error) { return s.HoldWish(p.ctx, l, by, h) })
		} else {
			p.same("ReleaseWishHold", func(s store.Store) (any, error) { return s.ReleaseWishHold(p.ctx, l, by, h) })
		}
	}
}

// goal reads, saves or clears one World's goal. The revision is the one the
// memory store holds most of the time and an older or newer one otherwise.
func (p *pair) goal(what int, email string) {
	world := pick(p, worlds)
	held, _ := p.memory.GetMinecraftGoal(p.ctx, world)
	revision := held.Revision
	if !p.often() {
		revision = int64(p.r.Intn(4))
	}
	by := p.editor(email, "soccer")
	switch what {
	case 30:
		p.same("GetMinecraftGoal", func(s store.Store) (any, error) { return s.GetMinecraftGoal(p.ctx, world) })
	case 31:
		g := store.MinecraftGoal{World: world, Counter: pick(p, counters), Target: int64(1 + p.r.Intn(1000)), EndDate: "2027-01-02",
			StartedAt: pick(p, instants), Leaderboard: p.r.Intn(2) == 0, Revision: revision}
		p.same("SaveMinecraftGoal", func(s store.Store) (any, error) { return s.SaveMinecraftGoal(p.ctx, by, g) })
	default:
		p.same("ClearMinecraftGoal", func(s store.Store) (any, error) { return s.ClearMinecraftGoal(p.ctx, by, world, revision) })
	}
}

// recap changes a Foundry group's recap, or the Member who writes it or
// published its card. The record as read is the memory store's most of the
// time, and one revision off otherwise. A group whose writer can't write is
// mostly given one who can, so that cards are published for the other changes
// to withdraw.
func (p *pair) recap(email string) {
	read, _ := p.memory.GetFoundryRecap(p.ctx, pick(p, groups))
	publisher, _ := p.memory.GetMember(p.ctx, read.Publisher.Email)
	if read.Shown != nil && read.Publisher == read.Writer && p.r.Intn(3) == 0 {
		p.forgetPublisher(read.Group)
	}
	if p.r.Intn(8) == 0 {
		read.Revision += int64(1 - 2*p.r.Intn(2))
	}
	by, at := read.Writer, pick(p, instants)
	writer, _ := p.memory.GetMember(p.ctx, by.Email)
	if by.Email == "" || p.r.Intn(8) == 0 {
		by = p.membership(email)
	}
	if p.r.Intn(3) == 0 {
		by = p.membership(p.holder(store.FoundryAdminGrant, email))
	}
	what := p.r.Intn(12)
	if !read.MayWrite(writer) && p.often() {
		what = 0
	}
	switch what {
	case 0, 1:
		to := store.RecapGroupSettings{Name: pick(p, []string{"", "Lantern Road", " The  Hollow Bell "}), World: pick(p, campaigns), Writer: read.Writer}
		if !read.MayWrite(writer) || p.r.Intn(4) == 0 {
			to.Writer = p.membership(p.holder(store.FoundryGrant, email))
		}
		for _, each := range emails {
			if p.often() || each == to.Writer.Email && p.often() {
				to.Members = append(to.Members, p.membership(each))
			}
		}
		if p.r.Intn(8) == 0 {
			to.Writer = store.RecapMember{}
		}
		manager := p.editor(p.holder("lobby-admin", email), "lobby-admin")
		switch p.r.Intn(6) {
		case 0:
			manager = p.editor(p.holder(store.FoundryAdminGrant, email), store.FoundryGrant, store.FoundryAdminGrant)
		case 1:
			manager = p.editor(p.holder(store.FoundryAdminGrant, email), store.FoundryAdminGrant)
		case 2:
			manager = p.editor(email, store.FoundryGrant)
		}
		p.same("SetFoundryRecapGroup", func(s store.Store) (any, error) { return s.SetFoundryRecapGroup(p.ctx, manager, read, to, at) })
	case 2, 3:
		p.saveDraft(by, read)
	case 4, 5, 6, 7:
		if len(read.Draft.Missing()) > 0 && p.often() {
			p.saveDraft(by, read)
			read, _ = p.memory.GetFoundryRecap(p.ctx, read.Group)
		}
		p.same("PublishFoundryRecap", func(s store.Store) (any, error) { return s.PublishFoundryRecap(p.ctx, by, read, at) })
	case 8:
		p.same("WithdrawFoundryRecap", func(s store.Store) (any, error) { return s.WithdrawFoundryRecap(p.ctx, by, read, at) })
	case 9, 10:
		who := pick(p, []store.Member{writer, publisher})
		taken := pick(p, [][]string{{store.FoundryGrant}, {store.FoundryAdminGrant}, {store.FoundryGrant, store.FoundryAdminGrant}})
		without := who
		without.Tools = slices.DeleteFunc(slices.Clone(who.Tools), func(g string) bool { return slices.Contains(taken, g) })
		p.same("ReplaceMember", func(s store.Store) (any, error) { return done(s.ReplaceMember(p.ctx, who, without)) })
	case 11:
		who := pick(p, []store.Member{writer, publisher})
		if who.Email == "" {
			return
		}
		if p.r.Intn(2) == 0 {
			p.mark(who.Email)
			p.same("GetFoundryRecap", func(s store.Store) (any, error) { return s.GetFoundryRecap(p.ctx, read.Group) })
		}
		delete(p.marked, who.Email)
		p.same("DeleteMember", func(s store.Store) (any, error) { return done(s.DeleteMember(p.ctx, who.Email)) })
	}
}

// forgetPublisher leaves the table's record as one from before it kept who
// published the card, who was then always the writer.
func (p *pair) forgetPublisher(group string) {
	_, err := p.client.UpdateItem(p.ctx, &dynamodb.UpdateItemInput{TableName: aws.String(p.table), Key: map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: "recap#" + group}},
		UpdateExpression: aws.String("REMOVE #publisher"), ExpressionAttributeNames: map[string]string{"#publisher": "publisher"}})
	if err != nil {
		p.differ("forgetting a recap's publisher", "ok", "error: "+err.Error())
	}
}

func (p *pair) saveDraft(by store.RecapMember, read store.FoundryRecap) {
	card := store.RecapCard{Session: 1 + p.r.Intn(999), PlayedOn: "2026-12-12", LastDecision: "You kept the brass key.", Objective: "Reach the Hollow Bell.", OpenQuestion: "Who puts out the lanterns?"}
	if p.r.Intn(8) == 0 {
		card.Session, card.Objective = 0, ""
	}
	p.same("SaveFoundryRecapDraft", func(s store.Store) (any, error) { return s.SaveFoundryRecapDraft(p.ctx, by, read, card) })
}

// holder is an address whose Member holds this grant now, or other when there
// is none and now and then.
func (p *pair) holder(grant, other string) string {
	for _, email := range emails {
		if m, err := p.memory.GetMember(p.ctx, email); err == nil && slices.Contains(m.Tools, grant) && p.often() {
			return email
		}
	}
	return other
}

// membership is this address's membership now or, now and then, an earlier one.
func (p *pair) membership(email string) store.RecapMember {
	if p.r.Intn(10) == 0 {
		return store.NewRecapMember(email, "earlier")
	}
	return store.NewRecapMember(email, p.member(email).Generation)
}

// keptRecap compares the groups' records as they are kept. A read alone would
// not show a card that a withdrawal left behind, since the guard hides it.
func (p *pair) keptRecap(group string) {
	kept := p.memory.StoredFoundryRecap(group)
	publisher := ""
	if kept.Shown != nil {
		publisher = memberOf(kept.Publisher)
	}
	item, err := p.record(group)
	if item.Shown != nil && item.Publisher == "" {
		item.Publisher = item.Writer
	}
	if m, d := answer([]any{kept.World, kept.Draft, kept.Shown, publisher, kept.Revision}, nil), answer([]any{item.World, item.Draft, item.Shown, item.Publisher, item.Revision}, err); m != d {
		p.differ("a recap's record", m, d)
	}
}

// keptRecord is what the table keeps of a group's recap.
type keptRecord struct {
	World     string           `dynamodbav:"world"`
	Writer    string           `dynamodbav:"writer"`
	Draft     store.RecapCard  `dynamodbav:"draft"`
	Shown     *store.RecapCard `dynamodbav:"shown"`
	Publisher string           `dynamodbav:"publisher"`
	At        string           `dynamodbav:"at"`
	Revision  int64            `dynamodbav:"revision"`
}

// memberOf is how the table keeps a membership.
func memberOf(m store.RecapMember) string { return m.Generation + "#" + m.Email }

func (k keptRecord) String() string {
	card := "no card"
	if k.Shown != nil {
		card = fmt.Sprintf("the card of session %d from %s", k.Shown.Session, k.Publisher)
	}
	return fmt.Sprintf("the draft of session %d and %s, at %q and revision %d", k.Draft.Session, card, k.At, k.Revision)
}

func (p *pair) record(group string) (keptRecord, error) {
	var item keptRecord
	out, err := p.client.GetItem(p.ctx, &dynamodb.GetItemInput{TableName: aws.String(p.table), Key: map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: "recap#" + group}}, ConsistentRead: aws.Bool(true)})
	if err == nil {
		err = attributevalue.UnmarshalMap(out.Item, &item)
	}
	return item, err
}

// between is the HTTP client of a store that another write gets in front of.
// After each read of a record of this kind that the store makes, and so before
// the write that follows it, it runs then. It counts the transactions the
// store sends.
type between struct {
	kind string
	then func()
	sent int
}

func (b *between) Do(req *http.Request) (*http.Response, error) {
	var body []byte
	if req.Body != nil {
		body, _ = io.ReadAll(req.Body)
		req.Body = io.NopCloser(bytes.NewReader(body))
	}
	res, err := http.DefaultClient.Do(req)
	switch target := req.Header.Get("X-Amz-Target"); {
	case strings.HasSuffix(target, ".TransactWriteItems"):
		b.sent++
	case strings.HasSuffix(target, ".GetItem") && bytes.Contains(body, []byte(`"`+b.kind+`#`)) && err == nil && b.then != nil:
		b.then()
	}
	return res, err
}

func placeOf(m store.Member) store.RecapMember { return store.NewRecapMember(m.Email, m.Generation) }

func gapCard(session int) store.RecapCard {
	return store.RecapCard{Session: session, PlayedOn: "2026-12-12", LastDecision: "You kept the brass key.", Objective: "Reach the Hollow Bell.", OpenQuestion: "Who puts out the lanterns?"}
}

// gaps runs a competing write after the table read and before the
// transaction that changes a grant or the group.
func (p *pair) gaps(options dynamodb.Options) string {
	gap := &between{kind: "recap"}
	options.HTTPClient = gap
	late := store.NewDynamo(dynamodb.New(options), p.table)
	late.Now = p.dynamo.Now
	at := p.dynamo.Now()
	var wrong []string
	fail := func(scene, format string, a ...any) { wrong = append(wrong, scene+": "+fmt.Sprintf(format, a...)) }

	owner := store.Member{Email: "gap-owner@example.test", Tools: []string{"lobby-admin"}, Generation: "gap", AddedAt: added}
	if err := p.dynamo.CreateMember(p.ctx, owner); err != nil {
		return "the Owner could not be added: " + err.Error()
	}
	by := store.WishEditor{Email: owner.Email, Generation: owner.Generation, Need: []string{"lobby-admin"}}
	without := func(m store.Member) store.Member {
		m.Tools = nil
		return m
	}
	// stage makes a writer and a player the group, both with the grant, and
	// leaves the writer's first card as a draft or published.
	stage := func(scene string, publish bool) (writer, player store.Member, read store.FoundryRecap, ok bool) {
		writer = store.Member{Email: scene + "-writer@example.test", Tools: []string{store.FoundryGrant}, Generation: "gap", AddedAt: added}
		player = store.Member{Email: scene + "-player@example.test", Tools: []string{store.FoundryGrant}, Generation: "gap", AddedAt: added}
		group := store.RecapGroupSettings{Name: "Lantern Road", Members: []store.RecapMember{placeOf(writer), placeOf(player)}, Writer: placeOf(writer)}
		err := errors.Join(p.dynamo.CreateMember(p.ctx, writer), p.dynamo.CreateMember(p.ctx, player))
		if err == nil {
			read, err = p.dynamo.GetFoundryRecap(p.ctx, store.RecapGroup)
		}
		if err == nil {
			read, err = p.dynamo.SetFoundryRecapGroup(p.ctx, by, read, group, at)
		}
		if err == nil {
			read, err = p.dynamo.SaveFoundryRecapDraft(p.ctx, placeOf(writer), read, gapCard(1))
		}
		if err == nil && publish {
			read, err = p.dynamo.PublishFoundryRecap(p.ctx, placeOf(writer), read, at)
		}
		if err != nil {
			fail(scene, "the group could not be set up: %v", err)
		}
		gap.sent = 0
		return writer, player, read, err == nil
	}
	// The write, with whatever then does landing after its reads of the recap.
	// It answers an error too when the table still keeps the grant after it.
	leave := func(from, to store.Member, then func()) error {
		gap.then = then
		defer func() { gap.then = nil }()
		if err := late.ReplaceMember(p.ctx, from, to); err != nil {
			return err
		}
		now, err := p.dynamo.GetMember(p.ctx, from.Email)
		if err != nil {
			return fmt.Errorf("the Member could not be read after it: %w", err)
		}
		if !slices.Equal(now.Tools, to.Tools) {
			return fmt.Errorf("the table still keeps the grant: %v", now.Tools)
		}
		return nil
	}
	take := func(from store.Member, then func()) error { return leave(from, without(from), then) }
	once := func(then func()) func() {
		return func() {
			gap.then = nil
			then()
		}
	}

	// The writer saves after every read, so the recap never holds still.
	if writer, _, read, ok := stage("saves", true); ok {
		saves := 0
		err := take(writer, func() {
			saves++
			if next, err := p.dynamo.SaveFoundryRecapDraft(p.ctx, placeOf(writer), read, gapCard(1+saves)); err == nil {
				read = next
			}
		})
		kept, _ := p.record(store.RecapGroup)
		if err != nil || gap.sent != 1 || kept.Shown != nil || kept.Draft != gapCard(2) || kept.Revision != read.Revision+1 {
			fail("the writer saves after every read", "%v after %d transactions and %d saves, and the table keeps %v, from revision %d", err, gap.sent, saves, kept, read.Revision)
		}
		// With the grant back, the copy the writer's page has saves nothing.
		back := p.dynamo.ReplaceMember(p.ctx, without(writer), writer)
		_, stale := p.dynamo.SaveFoundryRecapDraft(p.ctx, placeOf(writer), read, gapCard(9))
		kept, _ = p.record(store.RecapGroup)
		if back != nil || !errors.Is(stale, store.ErrConflict) || kept.Shown != nil || kept.Draft != gapCard(2) {
			fail("a save from before, with the grant back", "%v, then %v, and the table keeps %v", back, stale, kept)
		}
	}
	// The writer publishes between the read and the write.
	if writer, _, read, ok := stage("publishes", false); ok {
		err := take(writer, once(func() {
			if next, err := p.dynamo.PublishFoundryRecap(p.ctx, placeOf(writer), read, at); err == nil {
				read = next
			}
		}))
		kept, _ := p.record(store.RecapGroup)
		if err != nil || gap.sent != 1 || read.Shown == nil || kept.Shown != nil || kept.At == "" || kept.Revision != read.Revision+1 {
			fail("the writer publishes after the read", "%v after %d transactions, and the table keeps %v, from revision %d", err, gap.sent, kept, read.Revision)
		}
	}
	// The writer saves while a player loses the grant. The card stays.
	if writer, player, read, ok := stage("others", true); ok {
		err := take(player, once(func() {
			if next, err := p.dynamo.SaveFoundryRecapDraft(p.ctx, placeOf(writer), read, gapCard(2)); err == nil {
				read = next
			}
		}))
		kept, _ := p.record(store.RecapGroup)
		if err != nil || gap.sent != 1 || kept.Shown == nil || *kept.Shown != gapCard(1) || kept.Draft != gapCard(2) || kept.Revision != read.Revision {
			fail("the writer saves while a player loses the grant", "%v after %d transactions, and the table keeps %v, from revision %d", err, gap.sent, kept, read.Revision)
		}
	}
	// The Owner names the player as writer, who publishes, after the read. The
	// write then finds a writer where it read a player, and reads again.
	if writer, player, read, ok := stage("named", true); ok {
		err := take(player, once(func() {
			group := store.RecapGroupSettings{Name: "Lantern Road", Members: []store.RecapMember{placeOf(writer), placeOf(player)}, Writer: placeOf(player)}
			next, err := p.dynamo.SetFoundryRecapGroup(p.ctx, by, read, group, at)
			if err == nil {
				next, err = p.dynamo.SaveFoundryRecapDraft(p.ctx, placeOf(player), next, gapCard(2))
			}
			if err == nil {
				next, err = p.dynamo.PublishFoundryRecap(p.ctx, placeOf(player), next, at)
			}
			if err == nil {
				read = next
			}
		}))
		kept, _ := p.record(store.RecapGroup)
		if err != nil || gap.sent != 2 || read.Writer != placeOf(player) || read.Shown == nil || kept.Shown != nil || kept.Revision != read.Revision+1 {
			fail("a player named as writer after the read", "%v after %d transactions, and the table keeps %v, from revision %d", err, gap.sent, kept, read.Revision)
		}
	}

	player := func(m store.Member) store.Member {
		m.Tools = []string{store.FoundryGrant}
		return m
	}
	admin := func(m store.Member) store.Member {
		m.Tools = []string{store.FoundryGrant, store.FoundryAdminGrant}
		return m
	}
	// publish publishes the draft again, over any card, and follows the record.
	publish := func(by store.Member, read *store.FoundryRecap) error {
		next, err := p.dynamo.PublishFoundryRecap(p.ctx, placeOf(by), *read, at)
		if err == nil {
			*read = next
		}
		return err
	}
	// The writer or an admin with no place in the group publishes after the
	// read, while one of them loses the grant they write by. The write finds
	// another publisher than it read, and reads again. The card goes with its
	// own publisher alone.
	for i, c := range []struct {
		card, by, loses string // whose card is up, who publishes, who loses the grant
		stays           bool
		moves           int64
	}{
		{"", "admin", "admin", false, 1},
		{"admin", "writer", "admin", true, 0},
		{"admin", "writer", "writer", false, 1},
		{"writer", "admin", "writer", true, 1},
	} {
		scene, group := fmt.Sprintf("the %s publishes over the card of %q while the %s loses the grant", c.by, c.card, c.loses), fmt.Sprintf("publishes-%d", i)
		writer, _, read, ok := stage(group, c.card != "")
		if !ok {
			continue
		}
		who := map[string]store.Member{"writer": writer, "admin": admin(store.Member{Email: group + "-admin@example.test", Generation: "gap", AddedAt: added})}
		left := map[string]store.Member{"writer": without(writer), "admin": player(who["admin"])}
		err := p.dynamo.CreateMember(p.ctx, who["admin"])
		if err == nil && c.card == "admin" {
			err = publish(who["admin"], &read)
		}
		if err != nil {
			fail(scene, "it could not be set up: %v", err)
			continue
		}
		var published error
		err = leave(who[c.loses], left[c.loses], once(func() { published = publish(who[c.by], &read) }))
		kept, _ := p.record(store.RecapGroup)
		want := ""
		if c.stays {
			want = memberOf(placeOf(who[c.by]))
		}
		if err != nil || published != nil || gap.sent != 2 || (kept.Shown != nil) != c.stays || kept.Publisher != want || kept.Revision != read.Revision+c.moves {
			fail(scene, "%v and %v after %d transactions, and the table keeps %v, from revision %d", published, err, gap.sent, kept, read.Revision)
		}
	}
	// The admin who published saves after every read.
	if _, _, read, ok := stage("admin-saves", true); ok {
		who, saves := admin(store.Member{Email: "admin-saves-admin@example.test", Generation: "gap", AddedAt: added}), 0
		err := errors.Join(p.dynamo.CreateMember(p.ctx, who), publish(who, &read))
		if err == nil {
			err = leave(who, player(who), func() {
				saves++
				if next, err := p.dynamo.SaveFoundryRecapDraft(p.ctx, placeOf(who), read, gapCard(1+saves)); err == nil {
					read = next
				}
			})
		}
		kept, _ := p.record(store.RecapGroup)
		if err != nil || gap.sent != 1 || kept.Shown != nil || kept.Publisher != "" || kept.Draft != gapCard(2) || kept.Revision != read.Revision+1 {
			fail("the admin who published saves after every read", "%v after %d transactions and %d saves, and the table keeps %v, from revision %d", err, gap.sent, saves, kept, read.Revision)
		}
	}
	// The publisher may write as the named writer in the group, as an admin,
	// or both. Make a change to one right while the other is being taken.
	for _, c := range []struct {
		scene                 string
		groupFirst, keepsCard bool
	}{
		{"place-lost-before-revocation", true, false},
		{"place-gained-before-revocation", true, true},
		{"admin-lost-before-leaving", false, false},
		{"admin-gained-before-leaving", false, true},
	} {
		writer, other, read, ok := stage(c.scene, true)
		if !ok {
			continue
		}
		boss := admin(writer)
		out := store.RecapGroupSettings{Members: []store.RecapMember{placeOf(other)}, Writer: placeOf(writer)}
		in := out
		in.Members = append(in.Members, placeOf(writer))
		var err, first error
		if c.groupFirst || !c.keepsCard {
			err = p.dynamo.ReplaceMember(p.ctx, writer, boss)
		}
		if err == nil && c.groupFirst && c.keepsCard {
			read, err = p.dynamo.SetFoundryRecapGroup(p.ctx, by, read, out, at)
		}
		if err != nil || read.Shown == nil {
			fail(c.scene, "could not set up the publisher: %v", err)
			continue
		}
		if c.groupFirst {
			group := out
			if c.keepsCard {
				group = in
			}
			gap.then = once(func() { _, first = p.dynamo.SetFoundryRecapGroup(p.ctx, by, read, group, at) })
			err = late.ReplaceMember(p.ctx, boss, writer)
		} else {
			from, to := boss, writer
			if c.keepsCard {
				from, to = writer, boss
			}
			gap.kind = "member"
			gap.then = once(func() { first = p.dynamo.ReplaceMember(p.ctx, from, to) })
			_, err = late.SetFoundryRecapGroup(p.ctx, by, read, out, at)
			if errors.Is(err, store.ErrConflict) {
				_, err = late.SetFoundryRecapGroup(p.ctx, by, read, out, at)
			}
			gap.kind = "recap"
		}
		kept, check := p.record(store.RecapGroup)
		if err != nil || first != nil || check != nil || gap.then != nil || gap.sent != 2 || (kept.Shown != nil) != c.keepsCard || kept.Draft != gapCard(1) {
			fail(c.scene, "intervening write %v, change %v, read %v, kept %v", first, err, check, kept)
		}
		gap.then = nil
	}
	// Foundry comes back to someone while an admin saves after every read, and
	// while the Owner gives them a place or takes it. The settings read while
	// they had no Foundry are then behind, if they have a part in the group.
	for _, scene := range []string{"writer-returns", "player-returns", "given-a-place", "loses-the-place"} {
		writer, player, read, ok := stage(scene, false)
		if !ok {
			continue
		}
		admin := store.Member{Email: scene + "-admin@example.test", Tools: []string{store.FoundryGrant, store.FoundryAdminGrant}, Generation: "gap", AddedAt: added}
		who := player
		if scene == "writer-returns" {
			who = writer
		}
		apart := store.RecapGroupSettings{Name: "Lantern Road", Members: []store.RecapMember{placeOf(writer)}, Writer: placeOf(writer)}
		together := apart
		together.Members = []store.RecapMember{placeOf(writer), placeOf(player)}
		err := errors.Join(p.dynamo.CreateMember(p.ctx, admin), p.dynamo.ReplaceMember(p.ctx, who, without(who)))
		if err == nil && scene == "given-a-place" {
			_, err = p.dynamo.SetFoundryRecapGroup(p.ctx, by, read, apart, at)
		}
		if err == nil {
			read, err = p.dynamo.GetFoundryRecap(p.ctx, store.RecapGroup)
		}
		if err != nil {
			fail(scene, "Foundry could not be taken first: %v", err)
			continue
		}

		gap.sent = 0
		wantTransactions, moves := 1, int64(1)
		var meanwhile error
		switch scene {
		case "given-a-place":
			wantTransactions = 2
			gap.then = once(func() { read, meanwhile = p.dynamo.SetFoundryRecapGroup(p.ctx, by, read, together, at) })
		case "loses-the-place":
			wantTransactions, moves = 2, 0
			gap.then = once(func() { read, meanwhile = p.dynamo.SetFoundryRecapGroup(p.ctx, by, read, apart, at) })
		default:
			gap.then = func() {
				read, meanwhile = p.dynamo.SaveFoundryRecapDraft(p.ctx, placeOf(admin), read, gapCard(2))
			}
		}
		gave := late.ReplaceMember(p.ctx, without(who), who)
		gap.then = nil
		now, memberErr := p.dynamo.GetMember(p.ctx, who.Email)
		kept, recordErr := p.record(store.RecapGroup)
		if err := errors.Join(meanwhile, gave, memberErr, recordErr); err != nil || gap.sent != wantTransactions || !slices.Contains(now.Tools, store.FoundryGrant) || kept.Draft != read.Draft || kept.Revision != read.Revision+moves {
			fail(scene, "%v after %d transactions, the Member has %v and the table keeps %v, from revision %d", err, gap.sent, now.Tools, kept, read.Revision)
		}
		manager := store.WishEditor{Email: admin.Email, Generation: admin.Generation, Need: []string{store.FoundryAdminGrant}}
		_, stale := p.dynamo.SetFoundryRecapGroup(p.ctx, manager, read, store.RecapGroupSettings{Name: "Bell Road"}, at)
		if after, err := p.record(store.RecapGroup); moves == 1 && (err != nil || !errors.Is(stale, store.ErrConflict) || !reflect.DeepEqual(after, kept)) || moves == 0 && stale != nil {
			fail(scene, "settings from before: %v, %v, and the table keeps %v", stale, err, after)
		}
	}
	return strings.Join(wrong, "; ")
}

func (p *pair) findOrCreateDestination(from store.WishList, email string) store.WishList {
	to := p.list()
	if to.ID != from.ID || !p.often() {
		return to
	}
	lists, _ := p.memory.ListWishLists(p.ctx)
	if others := slices.DeleteFunc(lists, func(l store.WishList) bool { return l.ID == from.ID }); len(others) > 0 {
		return pick(p, others)
	}
	made := store.WishList{ID: listIDs[0], Kind: store.WishManaged, Name: "A list", Wishes: []store.Wish{}}
	if made.ID == from.ID {
		made.ID = listIDs[1]
	}
	by := p.editor(email, store.WishGrant, "lobby-admin")
	p.same("SaveWishList", func(s store.Store) (any, error) {
		saved, err := s.SaveWishList(p.ctx, by, made)
		if err == nil {
			to = saved
		}
		return saved, err
	})
	return to
}

// editorOf is what a change to these lists asks of a Member. For a managed
// list that is Lobby Admin's grant, or, half the time, a place among its
// co-editors, whether or not they have one.
func (p *pair) editorOf(email string, lists ...store.WishList) store.WishEditor {
	need, coEdits := []string{store.WishGrant}, []string(nil)
	for _, l := range lists {
		if l.Kind == store.WishManaged && !slices.Contains(coEdits, l.ID) {
			coEdits = append(coEdits, l.ID)
		}
	}
	if len(coEdits) > 0 && p.r.Intn(2) == 0 {
		need, coEdits = append(need, "lobby-admin"), nil
	}
	by := p.editor(email, need...)
	by.CoEdits = coEdits
	return by
}

// setCoEditors names a managed list's co-editors: some of the Members there
// are, one of an earlier invitation, or more than a list may have.
func (p *pair) setCoEditors(email string) {
	l := p.list()
	var editors []store.WishCoEditor
	for _, each := range emails {
		if p.often() {
			editors = append(editors, store.NewWishCoEditor(each, p.member(each).Generation))
		}
	}
	if p.r.Intn(6) == 0 {
		editors = append(editors, store.NewWishCoEditor(email, "earlier"))
	}
	if p.r.Intn(12) == 0 {
		for i := range store.MaxWishCoEditors {
			editors = append(editors, store.NewWishCoEditor(fmt.Sprintf("editor-%d@example.test", i), "first"))
		}
	}
	by := p.editor(email, store.WishGrant, "lobby-admin")
	if p.r.Intn(8) == 0 {
		by = p.editorOf(email, l)
	}
	p.same("SetWishCoEditors", func(s store.Store) (any, error) { return s.SetWishCoEditors(p.ctx, by, l, editors) })
}

func (p *pair) ownerOf(l store.WishList, other string) string {
	if l.Owner != "" && p.often() {
		return l.Owner
	}
	return other
}

// mark leaves a Member as a removal that stopped part-way does: marked, and
// with everything still there.
func (p *pair) mark(email string) {
	p.memory.FailCleanup(errors.New("stopped"))
	_ = p.memory.DeleteMember(p.ctx, email)
	p.memory.FailCleanup(nil)
	_, err := p.client.UpdateItem(p.ctx, &dynamodb.UpdateItemInput{
		TableName:                 aws.String(p.table),
		Key:                       map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: "member#" + email}},
		UpdateExpression:          aws.String("SET #removing = :yes"),
		ConditionExpression:       aws.String("attribute_exists(#id)"),
		ExpressionAttributeNames:  map[string]string{"#id": "id", "#removing": "removing"},
		ExpressionAttributeValues: map[string]types.AttributeValue{":yes": &types.AttributeValueMemberBOOL{Value: true}},
	})
	var missing *types.ConditionalCheckFailedException
	if err != nil && !errors.As(err, &missing) {
		p.differ("marking a Member", "ok", "error: "+err.Error())
	}
}

// seedNoTools makes a Member with no Tools the way an item written before #206
// may hold them: as an empty list, as null, or not at all. The store writes
// only the first.
func (p *pair) seedNoTools(email string) {
	if p.member(email).Generation != "no-such-generation" {
		return
	}
	_ = p.memory.PutMember(p.ctx, store.Member{Email: email, AddedAt: added, Generation: "no-tools"})
	item := map[string]any{"id": "member#" + email, "kind": "member", "email": email, "added_at": added.Format(time.RFC3339), "generation": "no-tools"}
	switch p.r.Intn(3) {
	case 0:
		item["tools"] = []string{}
	case 1:
		item["tools"] = nil
	}
	p.put(item)
}

// seedLink gives a Member an old Member link, which the store no longer makes.
func (p *pair) seedLink(email string) {
	if _, err := p.memory.GetMember(p.ctx, email); err != nil {
		return
	}
	s, _ := p.memory.GetSoccer(p.ctx, email)
	if len(s.Teams) == 0 && p.often() {
		return
	}
	// One link, one Member, as when the site made them.
	secret := email[:3] + "-" + pick(p, secrets)
	if s.Secret != "" {
		return
	}
	s.Email, s.Secret = email, secret
	_ = p.memory.PutSoccer(p.ctx, s)
	_ = p.memory.PutSoccerLink(p.ctx, secret, email)
	teams := s.Teams
	if teams == nil {
		teams = []store.RememberedTeam{}
	}
	p.put(map[string]any{"id": "soccer#" + email, "kind": "soccer", "email": email, "teams": teams, "secret": secret})
	p.put(map[string]any{"id": "soccerlink#" + secret, "kind": "soccerlink", "email": email})
}

// seedOldList leaves a wish list of an earlier invitation of the address,
// which nobody may be shown. It is only written straight into both stores,
// with an old purchase mark and hold so RekeyWishLists exercises hidden lists.
func (p *pair) seedOldList(email string) {
	end := base.Add(24 * time.Hour).Unix()
	l := store.WishList{
		ID: "33333333333333333333333333333333", Kind: store.WishPersonal, Name: "An old list", Revision: 1,
		Wishes: []store.Wish{{ID: wishIDs[0], Title: "Old wish"}}, Owner: email, OwnerGeneration: "earlier",
		Purchases: map[string]map[string]int{wishIDs[0]: {"old-buyer-one": 1}},
		Holds:     map[string]map[string]int64{wishIDs[0]: {"old-buyer-one": end}},
	}
	_ = p.memory.PutWishList(p.ctx, l)
	key := "wish#personal#earlier#" + email
	p.put(map[string]any{"id": key, "kind": "wish", "list_id": l.ID, "list_kind": l.Kind, "name": l.Name,
		"revision": l.Revision, "wishes": l.Wishes, "owner": email, "owner_generation": l.OwnerGeneration,
		"purchases": map[string]string{wishIDs[0]: "old-buyer-one"}})
	digest := sha256.Sum256([]byte(key))
	p.put(map[string]any{"id": "wishholds#" + hex.EncodeToString(digest[:]), "kind": "wishholds",
		"holds": map[string]map[string]int64{wishIDs[0]: {"old-buyer-one": end}}, "expires_at": end})
}

// staleToken is a Share link's that no list has.
const staleToken = "token-stale"

// seedStaleLink leaves the look-up of a Share link at a list whose link is
// another, or that is not there. It is only written straight into the table:
// the memory store keeps no look-ups. It must open nothing.
func (p *pair) seedStaleLink(l store.WishList) {
	key := "wish#managed#" + l.ID
	if l.Kind == store.WishPersonal {
		key = "wish#personal#" + l.OwnerGeneration + "#" + l.Owner
	}
	digest := sha256.Sum256([]byte(staleToken))
	p.put(map[string]any{"id": "wishlink#" + hex.EncodeToString(digest[:]), "kind": "wishlink", "list_key": key, "list_id": l.ID})
}

// sorted is a list in an order of its own: the two stores answer in any.
func sorted[T any](list []T, key func(T) string) []T {
	list = slices.Clone(list)
	slices.SortFunc(list, func(a, b T) int { return strings.Compare(key(a), key(b)) })
	return list
}

// everything compares all that both stores hold. The lists of connections are
// not read strongly, so a first read, which may be a moment behind, comes
// before the one that counts.
func (p *pair) everything() {
	p.same("ListMembers", func(s store.Store) (any, error) {
		all, err := s.ListMembers(p.ctx)
		return sorted(all, func(m store.Member) string { return m.Email }), err
	})
	p.same("ListSessions", func(s store.Store) (any, error) {
		all, err := s.ListSessions(p.ctx)
		return sorted(all, func(x store.Session) string { return x.ID }), err
	})
	p.same("ListWishLists", func(s store.Store) (any, error) {
		all, err := s.ListWishLists(p.ctx)
		return sorted(all, func(l store.WishList) string { return l.Kind + l.ID + l.Owner }), err
	})
	p.same("ListGoogle", func(s store.Store) (any, error) {
		_, _ = s.ListGoogle(p.ctx)
		all, err := s.ListGoogle(p.ctx)
		return sorted(all, func(g store.Google) string { return g.Email }), err
	})
	p.same("ListICloud", func(s store.Store) (any, error) {
		_, _ = s.ListICloud(p.ctx)
		all, err := s.ListICloud(p.ctx)
		return sorted(all, func(c store.ICloud) string { return c.Email }), err
	})
	for _, email := range emails {
		p.same("GetMember", func(s store.Store) (any, error) { return s.GetMember(p.ctx, email) })
		p.same("GetSoccer", func(s store.Store) (any, error) { return s.GetSoccer(p.ctx, email) })
		p.same("GetGoogle", func(s store.Store) (any, error) { return s.GetGoogle(p.ctx, email) })
		p.same("GetICloud", func(s store.Store) (any, error) { return s.GetICloud(p.ctx, email) })
		for _, secret := range secrets {
			p.same("SoccerLink", func(s store.Store) (any, error) { return s.SoccerLink(p.ctx, email[:3]+"-"+secret) })
		}
	}
	for _, id := range listIDs {
		p.same("WishCoEditors", func(s store.Store) (any, error) { return s.WishCoEditors(p.ctx, id) })
	}
	for _, group := range slices.Compact(slices.Clone(groups)) {
		p.same("GetFoundryRecap", func(s store.Store) (any, error) { return s.GetFoundryRecap(p.ctx, group) })
		p.keptRecap(group)
	}
	for _, id := range sessions {
		p.same("GetSession", func(s store.Store) (any, error) { return s.GetSession(p.ctx, id) })
	}
	for _, token := range append(slices.Clone(tokens), staleToken) {
		p.same("GetSharedWishList", func(s store.Store) (any, error) { return s.GetSharedWishList(p.ctx, token) })
	}
	p.same("RekeyWishLists check", func(s store.Store) (any, error) {
		return s.RekeyWishLists(p.ctx, map[string]string{"old-buyer-one": "buyer-one", "old-buyer-two": "buyer-two"}, false)
	})
	if kind := reflect.TypeFor[store.Store]().NumMethod(); kind != storeMethods {
		p.differ("the Store interface", fmt.Sprintf("%d methods", storeMethods), fmt.Sprintf("%d methods now: add the new ones to storecheck", kind))
	}
}

// storeMethods is how many methods store.Store has that storecheck knows of.
const storeMethods = 52
