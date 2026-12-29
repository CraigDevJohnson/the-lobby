package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

var (
	recapStart = time.Date(2026, 12, 12, 21, 30, 0, 0, time.UTC)
	recapLater = recapStart.Add(26 * time.Hour)
	recapNow   = recapStart.Add(50 * time.Hour)

	juniper = RecapMember{Email: "juniper@example.test", Generation: "j1"}
	marlow  = RecapMember{Email: "marlow@example.test", Generation: "m1"}
	bexley  = RecapMember{Email: "bexley@example.test", Generation: "b1"}
	quill   = RecapMember{Email: "quill@example.test", Generation: "q1"}
	craig   = WishEditor{Email: "owner@example.test", Generation: "o1", Need: []string{"lobby-admin"}}
	road    = RecapGroupSettings{Name: "Lantern Road", Members: []RecapMember{marlow, juniper}, Writer: juniper}
)

func session11() RecapCard {
	return RecapCard{
		Session:      11,
		PlayedOn:     "2026-12-12",
		LastDecision: "You gave the brass key to the lamplighters instead of selling it to Master Vane.",
		Objective:    "Reach the Hollow Bell before the new moon and find out what the key opens.",
		OpenQuestion: "Who has been putting out the lanterns on the road north of Brindle?",
	}
}

func session12() RecapCard {
	return RecapCard{
		Session:      12,
		PlayedOn:     "2026-12-19",
		LastDecision: "You opened the Hollow Bell with the brass key and took the map from inside it.",
		Objective:    "Follow the map to the drowned chapel before the lamplighters get there.",
		OpenQuestion: "Who has been putting out the lanterns? Not for players yet: it is Sister Avel.",
	}
}

func recapPlayers() []Member {
	return []Member{
		{Email: "owner@example.test", Tools: []string{"lobby-admin"}, Generation: "o1"},
		{Email: "juniper@example.test", Tools: []string{"foundry", "minecraft"}, Generation: "j1"},
		{Email: "marlow@example.test", Tools: []string{"foundry"}, Generation: "m1"},
		{Email: "bexley@example.test", Tools: []string{"foundry"}, Generation: "b1"},
		{Email: "quill@example.test", Tools: []string{"foundry", "foundry-admin"}, Generation: "q1"},
	}
}

func recapMemory(t *testing.T) *Memory {
	t.Helper()
	m := NewMemory()
	m.Now = func() time.Time { return recapNow }
	for _, mem := range recapPlayers() {
		if err := m.PutMember(context.Background(), mem); err != nil {
			t.Fatal(err)
		}
	}
	return m
}

func must(t *testing.T) func(FoundryRecap, error) FoundryRecap {
	return func(r FoundryRecap, err error) FoundryRecap {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
}

// publishedRecap is a store whose group has session 11 published and session
// 12 in the draft.
func publishedRecap(t *testing.T) (*Memory, FoundryRecap) {
	t.Helper()
	ctx, m, ok := context.Background(), recapMemory(t), must(t)
	r := ok(m.SetFoundryRecapGroup(ctx, craig, ok(m.GetFoundryRecap(ctx, RecapGroup)), road, recapStart))
	r = ok(m.SaveFoundryRecapDraft(ctx, juniper, r, session11()))
	r = ok(m.PublishFoundryRecap(ctx, juniper, r, recapStart))
	return m, ok(m.SaveFoundryRecapDraft(ctx, juniper, r, session12()))
}

func TestNewRecapCardReadsWhatAWriterSent(t *testing.T) {
	for sent, want := range map[string]RecapCard{
		`{}`:                                   {},
		`{"session":0}`:                        {},
		`{"session":1}`:                        {Session: 1},
		`{"session":999}`:                      {Session: 999},
		`{"session":1000}`:                     {},
		`{"session":7.5}`:                      {},
		`{"session":-3}`:                       {},
		`{"session":"7"}`:                      {Session: 7},
		`{"session":"twelve"}`:                 {},
		`{"session":"NaN"}`:                    {},
		`{"session":""}`:                       {},
		`{"session":null}`:                     {},
		`{"session":[7]}`:                      {},
		`{"played_on":"2026-12-12"}`:           {PlayedOn: "2026-12-12"},
		`{"played_on":"2028-02-29"}`:           {PlayedOn: "2028-02-29"},
		`{"played_on":"2026-02-31"}`:           {},
		`{"played_on":"2026-02-29"}`:           {},
		`{"played_on":"12/19/2026"}`:           {},
		`{"played_on":"2026-12-12T00:00"}`:     {},
		`{"played_on":20261212}`:               {},
		`{"objective":"  a \n\t b  "}`:         {Objective: "a b"},
		`{"objective":"a\u00a0\u2003\ufeffb"}`: {Objective: "a b"},
		`{"objective":" \n "}`:                 {},
		`{"objective":["a"]}`:                  {},
		`{"last_decision":"` + strings.Repeat("x", 300) + `"}`:             {LastDecision: strings.Repeat("x", 240)},
		`{"open_question":"` + strings.Repeat("é", 241) + `"}`:             {OpenQuestion: strings.Repeat("é", 240)},
		`{"open_question":"` + strings.Repeat("🏮", 241) + `"}`:             {OpenQuestion: strings.Repeat("🏮", 240)},
		`{"open_question":"` + strings.Repeat("x", 239) + ` and more"}`:    {OpenQuestion: strings.Repeat("x", 239)},
		`{"session":11,"surprise":"ignored","objective":"Reach the Bell"}`: {Session: 11, Objective: "Reach the Bell"},
	} {
		var card SentRecapCard
		if err := json.Unmarshal([]byte(sent), &card); err != nil {
			t.Fatal(err)
		}
		if got := NewRecapCard(card); got != want {
			t.Errorf("%s: %+v, want %+v", sent, got, want)
		}
	}
}

func TestMissingNamesTheEmptyPartsInOrder(t *testing.T) {
	if got, want := (RecapCard{}).Missing(), []string{"session", "played_on", "last_decision", "objective", "open_question"}; !slices.Equal(got, want) {
		t.Errorf("an empty card is missing %v, want %v", got, want)
	}
	if got := session11().Missing(); len(got) != 0 {
		t.Errorf("a whole card is missing %v", got)
	}
	part := session11()
	part.PlayedOn, part.OpenQuestion = "", ""
	if got, want := part.Missing(), []string{"played_on", "open_question"}; !slices.Equal(got, want) {
		t.Errorf("missing %v, want %v", got, want)
	}
}

func TestWhatAMemberMayDoWithARecap(t *testing.T) {
	const reads, writes, manages = "reads", "reads writes", "reads writes manages"
	may := func(r FoundryRecap, m Member) string {
		var out []string
		for _, each := range []struct {
			name string
			may  bool
		}{{"reads", r.MayRead(m)}, {"writes", r.MayWrite(m)}, {"manages", r.MayManage(m)}} {
			if each.may {
				out = append(out, each.name)
			}
		}
		return strings.Join(out, " ")
	}
	holding := func(who RecapMember, tools ...string) Member {
		return Member{Email: who.Email, Generation: who.Generation, Tools: tools}
	}
	inGroup := FoundryRecap{Members: []RecapMember{juniper, marlow}, Writer: juniper}
	outside := FoundryRecap{Members: []RecapMember{marlow}, Writer: juniper}
	for name, c := range map[string]struct {
		r    FoundryRecap
		who  Member
		want string
	}{
		"the writer":                              {inGroup, holding(juniper, "foundry"), writes},
		"the writer without Foundry":              {inGroup, holding(juniper, "lobby-admin"), ""},
		"the writer with Foundry Admin":           {inGroup, holding(juniper, "foundry", "foundry-admin"), manages},
		"the writer's address, invited again":     {inGroup, holding(RecapMember{juniper.Email, "j2"}, "foundry"), ""},
		"the writer without a place":              {outside, holding(juniper, "foundry"), ""},
		"a player":                                {inGroup, holding(marlow, "foundry"), reads},
		"a player with Lobby Admin":               {inGroup, holding(marlow, "foundry", "lobby-admin"), reads},
		"a player with Foundry Admin":             {inGroup, holding(marlow, "foundry", "foundry-admin"), manages},
		"a player without Foundry":                {inGroup, holding(marlow, "minecraft"), ""},
		"a player's address, invited again":       {inGroup, holding(RecapMember{marlow.Email, "m2"}, "foundry"), ""},
		"someone outside the group":               {inGroup, holding(bexley, "foundry"), ""},
		"the Owner outside the group":             {inGroup, holding(bexley, "foundry", "lobby-admin"), ""},
		"an admin outside the group":              {inGroup, holding(quill, "foundry", "foundry-admin"), manages},
		"an admin, with nobody in the group":      {FoundryRecap{}, holding(quill, "foundry", "foundry-admin"), manages},
		"Foundry Admin without Foundry":           {inGroup, holding(quill, "foundry-admin"), ""},
		"the writer, Foundry Admin alone":         {inGroup, holding(juniper, "foundry-admin", "lobby-admin"), ""},
		"nobody":                                  {inGroup, Member{}, ""},
		"no address, in a group without a writer": {FoundryRecap{}, holding(RecapMember{}, "foundry"), ""},
		// A place given to the address's next invitation leaves the writer behind.
		"a player whose earlier invitation is the writer": {FoundryRecap{Members: []RecapMember{{juniper.Email, "j2"}}, Writer: juniper}, holding(RecapMember{juniper.Email, "j2"}, "foundry"), reads},
	} {
		if got := may(c.r, c.who); got != c.want {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
	}
}

func TestMemoryRecapFromTheFirstDraftToAWithdrawal(t *testing.T) {
	ctx, m, ok := context.Background(), recapMemory(t), must(t)
	none := ok(m.GetFoundryRecap(ctx, RecapGroup))
	if !reflect.DeepEqual(none, FoundryRecap{Group: RecapGroup}) || none.Standing() != RecapDraft {
		t.Fatalf("a group with no record: %+v", none)
	}
	r := ok(m.SetFoundryRecapGroup(ctx, craig, none, RecapGroupSettings{Name: "  Lantern\n Road ", Members: []RecapMember{marlow, juniper, marlow}, Writer: juniper}, recapStart))
	if r.Name != "Lantern Road" || !slices.Equal(r.Members, []RecapMember{juniper, marlow}) || r.Writer != juniper || r.Revision != 1 || r.Standing() != RecapDraft {
		t.Fatalf("the group: %+v", r)
	}
	if _, err := m.PublishFoundryRecap(ctx, juniper, r, recapStart); !errors.Is(err, ErrRecapIncomplete) {
		t.Errorf("publishing an empty draft: %v", err)
	}
	if _, err := m.WithdrawFoundryRecap(ctx, juniper, r, recapStart); !errors.Is(err, ErrRecapNotPublished) {
		t.Errorf("withdrawing with nothing published: %v", err)
	}
	r = ok(m.SaveFoundryRecapDraft(ctx, juniper, r, session11()))
	if r.Draft != session11() || r.Shown != nil || r.Revision != 2 || r.Standing() != RecapDraft {
		t.Fatalf("a saved draft: %+v", r)
	}
	r = ok(m.PublishFoundryRecap(ctx, juniper, r, recapStart))
	if r.Shown == nil || *r.Shown != session11() || r.Publisher != juniper || !r.At.Equal(recapStart) || r.Revision != 3 || r.Standing() != RecapPublished {
		t.Fatalf("published: %+v", r)
	}
	r = ok(m.SaveFoundryRecapDraft(ctx, juniper, r, session12()))
	if *r.Shown != session11() || r.Draft != session12() || !r.At.Equal(recapStart) || r.Revision != 4 {
		t.Fatalf("a draft saved over a published card: %+v", r)
	}
	if got := ok(m.GetFoundryRecap(ctx, RecapGroup)); !reflect.DeepEqual(got, r) {
		t.Fatalf("read back %+v, want %+v", got, r)
	}
	r = ok(m.WithdrawFoundryRecap(ctx, juniper, r, recapLater))
	if r.Shown != nil || r.Publisher != (RecapMember{}) || r.Draft != session12() || !r.At.Equal(recapLater) || r.Revision != 5 || r.Standing() != RecapWithdrawn {
		t.Fatalf("withdrawn: %+v", r)
	}
	if got := m.StoredFoundryRecap(RecapGroup); !reflect.DeepEqual(got, r) {
		t.Errorf("the store keeps %+v, want %+v", got, r)
	}
}

func TestMemoryOwnerChangesTheGroup(t *testing.T) {
	for name, c := range map[string]struct {
		to               RecapGroupSettings
		published, draft bool
	}{
		"another name and one more Member":        {RecapGroupSettings{Name: "The Bell", Members: []RecapMember{juniper, marlow, bexley}, Writer: juniper}, true, true},
		"a player leaves":                         {RecapGroupSettings{Name: "Lantern Road", Members: []RecapMember{juniper}, Writer: juniper}, true, true},
		"another world":                           {RecapGroupSettings{Name: "Lantern Road", World: "lantern-world", Members: []RecapMember{juniper, marlow}, Writer: juniper}, true, true},
		"another writer":                          {RecapGroupSettings{Name: "Lantern Road", Members: []RecapMember{juniper, marlow}, Writer: marlow}, false, false},
		"no writer":                               {RecapGroupSettings{Name: "Lantern Road", Members: []RecapMember{juniper, marlow}}, false, false},
		"the writer's address, invited again":     {RecapGroupSettings{Name: "Lantern Road", Members: []RecapMember{juniper, marlow}, Writer: RecapMember{juniper.Email, "j2"}}, false, false},
		"the writer leaves the group":             {RecapGroupSettings{Name: "Lantern Road", Members: []RecapMember{marlow}, Writer: juniper}, false, true},
		"another writer, who is not in the group": {RecapGroupSettings{Name: "Lantern Road", Members: []RecapMember{juniper, marlow}, Writer: bexley}, false, false},
	} {
		t.Run(name, func(t *testing.T) {
			ctx, ok := context.Background(), must(t)
			m, before := publishedRecap(t)
			after := ok(m.SetFoundryRecapGroup(ctx, craig, before, c.to, recapLater))
			want := before
			want.Name, want.World, want.Members, want.Writer, want.Revision = c.to.Name, c.to.World, recapMemberSet(c.to.Members), c.to.Writer, before.Revision+1
			if !c.published {
				want.Shown, want.Publisher, want.At = nil, RecapMember{}, recapLater
			}
			if !c.draft {
				want.Draft = RecapCard{}
			}
			if !reflect.DeepEqual(after, want) {
				t.Errorf("answered %+v, want %+v", after, want)
			}
			if stored := m.StoredFoundryRecap(RecapGroup); !reflect.DeepEqual(stored, want) {
				t.Errorf("the store keeps %+v, want %+v", stored, want)
			}
		})
	}
}

func TestMemoryTakingFoundryAwayWithdrawsTheWritersCard(t *testing.T) {
	ctx, ok := context.Background(), must(t)
	m, before := publishedRecap(t)
	replace := func(email string, tools ...string) {
		t.Helper()
		read, err := m.GetMember(ctx, email)
		if err != nil {
			t.Fatal(err)
		}
		next := read
		next.Tools = tools
		if err := m.ReplaceMember(ctx, read, next); err != nil {
			t.Fatal(err)
		}
	}
	// A player losing it, and the writer losing something else, change nothing.
	replace(marlow.Email)
	replace(juniper.Email, "foundry")
	if got := m.StoredFoundryRecap(RecapGroup); !reflect.DeepEqual(got, before) {
		t.Fatalf("the recap moved: %+v, want %+v", got, before)
	}

	replace(juniper.Email, "foundry-admin")
	want := before
	want.Shown, want.Publisher, want.At, want.Revision = nil, RecapMember{}, recapNow, before.Revision+1
	if got := m.StoredFoundryRecap(RecapGroup); !reflect.DeepEqual(got, want) {
		t.Fatalf("the store keeps %+v, want %+v", got, want)
	}
	if _, err := m.PublishFoundryRecap(ctx, juniper, want, recapLater); !errors.Is(err, ErrAccessChanged) {
		t.Errorf("a publish after the writer lost Foundry: %v", err)
	}

	// The draft waits for the writer to get Foundry back, and the card does not.
	replace(juniper.Email, "foundry")
	want.Revision++
	if got := ok(m.GetFoundryRecap(ctx, RecapGroup)); !reflect.DeepEqual(got, want) {
		t.Errorf("with Foundry back: %+v, want %+v", got, want)
	}
	// The other order: the publish lands first, and losing Foundry withdraws it.
	r := ok(m.PublishFoundryRecap(ctx, juniper, want, recapLater))
	replace(juniper.Email)
	if got := m.StoredFoundryRecap(RecapGroup); got.Shown != nil || got.Draft != session12() || got.Revision != r.Revision+1 {
		t.Errorf("a card published just before: %+v", got)
	}

	// With no card to drop, the revision still moves, so a save from the copy
	// a page had before is refused once Foundry is back.
	replace(juniper.Email, "foundry")
	before = m.StoredFoundryRecap(RecapGroup)
	replace(juniper.Email)
	want = before
	want.Revision++
	if got := m.StoredFoundryRecap(RecapGroup); !reflect.DeepEqual(got, want) {
		t.Fatalf("with no card, the store keeps %+v, want %+v", got, want)
	}
	replace(juniper.Email, "foundry")
	if _, err := m.SaveFoundryRecapDraft(ctx, juniper, before, session11()); !errors.Is(err, ErrConflict) {
		t.Errorf("a save from before Foundry was taken: %v, want %v", err, ErrConflict)
	}
}

// A card goes down with the Member who published it, at the change that leaves
// them unable to write, and with nobody else.
func TestMemoryACardGoesDownWithItsPublisher(t *testing.T) {
	ctx := context.Background()
	const player, admin = "foundry", "foundry foundry-admin"
	type site struct {
		tools   func(who RecapMember, tools string)
		remove  func(who RecapMember)
		publish func(by RecapMember)
		group   func(writer RecapMember, members ...RecapMember)
	}
	for name, c := range map[string]struct {
		before func(site) // what comes first, the card's publication included
		change func(site)
		card   bool // still up after the change
		draft  bool // still kept
		moves  int64
	}{
		"an admin loses Foundry Admin": {
			func(s site) { s.publish(quill) }, func(s site) { s.tools(quill, player) }, false, true, 1},
		"an admin loses all of Foundry": {
			func(s site) { s.publish(quill) }, func(s site) { s.tools(quill, "") }, false, true, 1},
		"an admin is removed": {
			func(s site) { s.publish(quill) }, func(s site) { s.remove(quill) }, false, true, 1},
		"an admin with a place loses the place": {
			func(s site) { s.group(juniper, juniper, marlow, quill); s.publish(quill) }, func(s site) { s.group(juniper, juniper, marlow) }, true, true, 1},
		"an admin with a place loses Foundry Admin": {
			func(s site) { s.group(juniper, juniper, marlow, quill); s.publish(quill) }, func(s site) { s.tools(quill, player) }, false, true, 1},
		"an admin's card, and the writer loses Foundry": {
			func(s site) { s.publish(quill) }, func(s site) { s.tools(juniper, "") }, true, true, 1},
		"an admin's card, and the writer leaves the group": {
			func(s site) { s.publish(quill) }, func(s site) { s.group(juniper, marlow) }, true, true, 1},
		"an admin's card, and the writer is removed": {
			func(s site) { s.publish(quill) }, func(s site) { s.remove(juniper) }, true, false, 1},
		"an admin's card, and another writer is named": {
			func(s site) { s.publish(quill) }, func(s site) { s.group(marlow, juniper, marlow) }, false, false, 1},
		"an admin's card, and no writer is named": {
			func(s site) { s.publish(quill) }, func(s site) { s.group(RecapMember{}, juniper, marlow) }, false, false, 1},
		"an admin's card, and the admin is named writer": {
			func(s site) { s.publish(quill) }, func(s site) { s.group(quill, juniper, marlow, quill) }, false, false, 1},
		"the writer's card, and an admin loses Foundry Admin": {
			func(site) {}, func(s site) { s.tools(quill, player) }, true, true, 0},
		"the writer's card, and an admin is removed": {
			func(site) {}, func(s site) { s.remove(quill) }, true, true, 0},
		"the writer published after the admin, who loses Foundry Admin": {
			func(s site) { s.publish(quill); s.publish(juniper) }, func(s site) { s.tools(quill, player) }, true, true, 0},
		"the writer published after the admin, and loses Foundry": {
			func(s site) { s.publish(quill); s.publish(juniper) }, func(s site) { s.tools(juniper, "") }, false, true, 1},
		"a writer who is an admin loses Foundry Admin": {
			func(s site) { s.tools(juniper, admin) }, func(s site) { s.tools(juniper, player) }, true, true, 0},
		"a writer who is an admin loses all of Foundry": {
			func(s site) { s.tools(juniper, admin) }, func(s site) { s.tools(juniper, "") }, false, true, 1},
		"a writer who is an admin leaves the group": {
			func(s site) { s.tools(juniper, admin) }, func(s site) { s.group(juniper, marlow) }, true, true, 1},
		"a writer who is an admin left the group, and it is saved again": {
			func(s site) { s.tools(juniper, admin); s.group(juniper, marlow) }, func(s site) { s.group(juniper, marlow, quill) }, true, true, 1},
		"a writer who is an admin left the group, and loses Foundry Admin": {
			func(s site) { s.tools(juniper, admin); s.group(juniper, marlow) }, func(s site) { s.tools(juniper, player) }, false, true, 1},
		"a writer who was an admin leaves the group": {
			func(s site) { s.tools(juniper, admin); s.tools(juniper, player) }, func(s site) { s.group(juniper, marlow) }, false, true, 1},
	} {
		t.Run(name, func(t *testing.T) {
			ok := must(t)
			m, _ := publishedRecap(t)
			tools := func(who RecapMember, tools string) {
				t.Helper()
				read, err := m.GetMember(ctx, who.Email)
				if err != nil {
					t.Fatal(err)
				}
				next := read
				next.Tools = strings.Fields(tools)
				if err := m.ReplaceMember(ctx, read, next); err != nil {
					t.Fatal(err)
				}
			}
			s := site{
				tools: tools,
				remove: func(who RecapMember) {
					if err := m.DeleteMember(ctx, who.Email); err != nil {
						t.Fatal(err)
					}
				},
				publish: func(by RecapMember) {
					r := ok(m.PublishFoundryRecap(ctx, by, ok(m.GetFoundryRecap(ctx, RecapGroup)), recapStart))
					if r.Publisher != by {
						t.Fatalf("%v published, and the record names %v", by, r.Publisher)
					}
				},
				group: func(writer RecapMember, members ...RecapMember) {
					ok(m.SetFoundryRecapGroup(ctx, craig, ok(m.GetFoundryRecap(ctx, RecapGroup)), RecapGroupSettings{Name: "Lantern Road", Members: members, Writer: writer}, recapNow))
				},
			}
			c.before(s)
			was := m.StoredFoundryRecap(RecapGroup)
			if was.Shown == nil || was.Draft != session12() {
				t.Fatalf("no card is up before the change: %+v", was)
			}
			c.change(s)

			got := m.StoredFoundryRecap(RecapGroup)
			want := was
			want.Members, want.Writer, want.Revision = got.Members, got.Writer, was.Revision+c.moves
			if !c.card {
				want.Shown, want.Publisher, want.At = nil, RecapMember{}, recapNow
			}
			if !c.draft {
				want.Draft = RecapCard{}
			}
			if !reflect.DeepEqual(got, want) {
				t.Errorf("the store keeps %+v, want %+v", got, want)
			}
			if read := ok(m.GetFoundryRecap(ctx, RecapGroup)); !reflect.DeepEqual(read, got) {
				t.Errorf("a read answers %+v, and the store keeps %+v", read, got)
			}
			// Giving the grants back brings no card back.
			for _, who := range []RecapMember{juniper, quill} {
				if _, err := m.GetMember(ctx, who.Email); err == nil {
					tools(who, admin)
				}
			}
			if read := ok(m.GetFoundryRecap(ctx, RecapGroup)); (read.Shown != nil) != c.card {
				t.Errorf("with every grant back: %+v", read)
			}
		})
	}
}

// An admin with no place in the group does all that the writer does, and the
// two share one draft.
func TestMemoryAnAdminOutsideTheGroupWritesTheRecap(t *testing.T) {
	ctx, ok := context.Background(), must(t)
	m, r := publishedRecap(t)
	read := r
	r = ok(m.SaveFoundryRecapDraft(ctx, quill, read, session11()))
	if r.Draft != session11() || r.Publisher != juniper || r.Revision != read.Revision+1 {
		t.Fatalf("an admin's draft: %+v", r)
	}
	if _, err := m.SaveFoundryRecapDraft(ctx, juniper, read, session12()); !errors.Is(err, ErrConflict) {
		t.Errorf("the writer saves over an admin's draft: %v, want %v", err, ErrConflict)
	}
	r = ok(m.SaveFoundryRecapDraft(ctx, juniper, r, session12()))
	r = ok(m.PublishFoundryRecap(ctx, quill, r, recapLater))
	if *r.Shown != session12() || r.Publisher != quill || !r.At.Equal(recapLater) {
		t.Fatalf("an admin's card: %+v", r)
	}
	// Each takes down what the other published.
	r = ok(m.WithdrawFoundryRecap(ctx, juniper, r, recapNow))
	r = ok(m.PublishFoundryRecap(ctx, juniper, r, recapNow))
	r = ok(m.WithdrawFoundryRecap(ctx, quill, r, recapNow))
	if r.Shown != nil || r.Publisher != (RecapMember{}) || r.Draft != session12() {
		t.Fatalf("withdrawn by an admin: %+v", r)
	}
	// An admin names the group, held to both of Foundry's grants.
	by := WishEditor{Email: quill.Email, Generation: quill.Generation, Need: []string{"foundry", "foundry-admin"}}
	r = ok(m.SetFoundryRecapGroup(ctx, by, r, RecapGroupSettings{Name: "The Bell", Members: []RecapMember{marlow, bexley}, Writer: marlow}, recapNow))
	if r.Name != "The Bell" || r.Writer != marlow || r.Draft != (RecapCard{}) {
		t.Errorf("a group an admin named: %+v", r)
	}

	// With no record at all, an admin starts one.
	empty := recapMemory(t)
	r = ok(empty.SaveFoundryRecapDraft(ctx, quill, ok(empty.GetFoundryRecap(ctx, RecapGroup)), session11()))
	if r = ok(empty.PublishFoundryRecap(ctx, quill, r, recapStart)); r.Shown == nil || r.Revision != 2 {
		t.Errorf("an admin's card in a group nobody named: %+v", r)
	}
}

// A writer who leaves the group keeps their card up by Foundry Admin alone. The
// write that takes the place is held to it, so losing it at the same moment
// leaves no card that its publisher can't take down.
func TestMemoryGroupChangeIsHeldToAPublishersFoundryAdmin(t *testing.T) {
	ctx, ok := context.Background(), must(t)
	m, r := publishedRecap(t)
	writer := Member{Email: juniper.Email, Generation: "j1", Tools: []string{"foundry", "foundry-admin"}}
	if err := m.PutMember(ctx, writer); err != nil {
		t.Fatal(err)
	}
	without := RecapGroupSettings{Name: "Lantern Road", Members: []RecapMember{marlow}, Writer: juniper}
	w, err := setRecapGroup(ctx, m.GetMember, craig, r, without, recapLater)
	if err != nil || w.next.Shown == nil {
		t.Fatalf("the change before Foundry Admin goes: %+v %v", w.next, err)
	}
	player := writer
	player.Tools = []string{"foundry"}
	if err := m.ReplaceMember(ctx, writer, player); err != nil {
		t.Fatal(err)
	}
	if _, err := m.writeRecap(w); !errors.Is(err, ErrConflict) {
		t.Errorf("the change after it: %v, want %v", err, ErrConflict)
	}
	if got := m.StoredFoundryRecap(RecapGroup); !reflect.DeepEqual(got, r) {
		t.Errorf("a refused write changed the record: %+v, want %+v", got, r)
	}
	w, err = setRecapGroup(ctx, m.GetMember, craig, r, without, recapLater)
	if err != nil || w.next.Shown != nil {
		t.Fatalf("the change before Foundry Admin returns: %v", err)
	}
	if err := m.ReplaceMember(ctx, player, writer); err != nil {
		t.Fatal(err)
	}
	if _, err := m.writeRecap(w); !errors.Is(err, ErrConflict) {
		t.Fatalf("the change after Foundry Admin returns: %v, want conflict", err)
	}
	if err := m.ReplaceMember(ctx, writer, player); err != nil {
		t.Fatal(err)
	}
	if got := ok(m.SetFoundryRecapGroup(ctx, craig, r, without, recapLater)); got.Shown != nil || got.Draft != session12() {
		t.Errorf("the change made again: %+v", got)
	}
}

func TestMemoryRemovingAMemberTakesThemOutOfTheRecap(t *testing.T) {
	ctx, ok := context.Background(), must(t)
	m, before := publishedRecap(t)
	if err := m.DeleteMember(ctx, "bexley@example.test"); err != nil {
		t.Fatal(err)
	}
	if got := m.StoredFoundryRecap(RecapGroup); !reflect.DeepEqual(got, before) {
		t.Fatalf("removing someone outside the group: %+v", got)
	}
	if err := m.DeleteMember(ctx, marlow.Email); err != nil {
		t.Fatal(err)
	}
	want := before
	want.Members, want.Revision = []RecapMember{juniper}, before.Revision+1
	if got := ok(m.GetFoundryRecap(ctx, RecapGroup)); !reflect.DeepEqual(got, want) {
		t.Fatalf("removing a player: %+v, want %+v", got, want)
	}

	// From the mark on, no read answers the card, though the store still has it.
	m.FailCleanup(errors.New("stopped"))
	if err := m.DeleteMember(ctx, juniper.Email); err == nil {
		t.Fatal("the removal finished")
	}
	marked := ok(m.GetFoundryRecap(ctx, RecapGroup))
	if marked.Shown != nil || !marked.At.Equal(recapNow) || marked.Standing() != RecapWithdrawn || marked.Revision != want.Revision {
		t.Fatalf("a read after the mark: %+v", marked)
	}
	if stored := m.StoredFoundryRecap(RecapGroup); !reflect.DeepEqual(stored, want) {
		t.Fatalf("a read changed the record: %+v", stored)
	}

	m.FailCleanup(nil)
	if err := m.DeleteMember(ctx, juniper.Email); err != nil {
		t.Fatal(err)
	}
	gone := FoundryRecap{Group: RecapGroup, Name: "Lantern Road", At: recapNow, Revision: want.Revision + 1}
	if stored := m.StoredFoundryRecap(RecapGroup); stored.Writer != gone.Writer || len(stored.Members) != 0 || stored.Draft != gone.Draft || stored.Shown != nil || !stored.At.Equal(gone.At) || stored.Revision != gone.Revision {
		t.Fatalf("after the removal the store keeps %+v, want %+v", stored, gone)
	}

	// The same address invited again has no place and is not the writer.
	again := Member{Email: juniper.Email, Tools: []string{"foundry"}, Generation: "j2"}
	if err := m.CreateMember(ctx, again); err != nil {
		t.Fatal(err)
	}
	r := ok(m.GetFoundryRecap(ctx, RecapGroup))
	if r.MayRead(again) || r.MayWrite(again) {
		t.Errorf("a new invitation has the old one's place: %+v", r)
	}
	if _, err := m.SaveFoundryRecapDraft(ctx, recapMemberOf(again), r, session11()); !errors.Is(err, ErrAccessChanged) {
		t.Errorf("a new invitation saves a draft: %v", err)
	}
}

func TestMemoryRecapWritesHoldToTheWriterAndTheRevision(t *testing.T) {
	ctx := context.Background()
	m, r := publishedRecap(t)
	outside, unwritten := r, r
	outside.Members = []RecapMember{marlow}
	unwritten.Writer = RecapMember{}
	stale := r
	stale.Revision--
	for name, c := range map[string]struct {
		by   RecapMember
		read FoundryRecap
		want error
	}{
		"a player":                     {marlow, r, ErrAccessChanged},
		"someone outside the group":    {bexley, r, ErrAccessChanged},
		"another invitation":           {RecapMember{juniper.Email, "j2"}, r, ErrAccessChanged},
		"an admin's other invitation":  {RecapMember{quill.Email, "q0"}, r, ErrAccessChanged},
		"an admin, an older revision":  {quill, stale, ErrConflict},
		"a writer without a place":     {juniper, outside, ErrAccessChanged},
		"nobody, in a group with none": {RecapMember{}, unwritten, ErrAccessChanged},
		"an older revision":            {juniper, stale, ErrConflict},
	} {
		if _, err := m.SaveFoundryRecapDraft(ctx, c.by, c.read, session11()); !errors.Is(err, c.want) {
			t.Errorf("save, %s: %v, want %v", name, err, c.want)
		}
		if _, err := m.PublishFoundryRecap(ctx, c.by, c.read, recapLater); !errors.Is(err, c.want) {
			t.Errorf("publish, %s: %v, want %v", name, err, c.want)
		}
		if _, err := m.WithdrawFoundryRecap(ctx, c.by, c.read, recapLater); !errors.Is(err, c.want) {
			t.Errorf("withdraw, %s: %v, want %v", name, err, c.want)
		}
	}
	if _, err := m.SetFoundryRecapGroup(ctx, craig, stale, road, recapLater); !errors.Is(err, ErrConflict) {
		t.Errorf("the Owner's change from an older revision: %v", err)
	}
	legacy := Member{Email: "older@example.test", Generation: "old", Tools: []string{FoundryAdminGrant}}
	if err := m.CreateMember(ctx, legacy); err != nil {
		t.Fatal(err)
	}
	for name, by := range map[string]WishEditor{
		"a player with no requirement":    {Email: marlow.Email, Generation: marlow.Generation},
		"a player requiring only Foundry": {Email: marlow.Email, Generation: marlow.Generation, Need: []string{FoundryGrant}},
		"an admin without Foundry":        {Email: legacy.Email, Generation: legacy.Generation, Need: []string{FoundryAdminGrant}},
		"a Member without Lobby Admin":    {Email: juniper.Email, Generation: "j1", Need: []string{"lobby-admin"}},
		"another invitation":              {Email: craig.Email, Generation: "o0", Need: []string{"lobby-admin"}},
		"the writer, as an admin":         {Email: juniper.Email, Generation: "j1", Need: []string{"foundry", "foundry-admin"}},
		"an admin, as the Owner":          {Email: quill.Email, Generation: "q1", Need: []string{"lobby-admin"}},
	} {
		if _, err := m.SetFoundryRecapGroup(ctx, by, r, road, recapLater); !errors.Is(err, ErrAccessChanged) {
			t.Errorf("the Owner's change by %s: %v", name, err)
		}
	}
	if got := m.StoredFoundryRecap(RecapGroup); !reflect.DeepEqual(got, r) {
		t.Errorf("a refused write changed the record: %+v, want %+v", got, r)
	}
}

// What a change itself refuses is answered last: a record that changed since
// it was read answers a conflict, and a writer who lost the grant is refused.
func TestMemoryRecapRefusesAChangeItselfLast(t *testing.T) {
	ctx, ok := context.Background(), must(t)
	m, r := publishedRecap(t)
	r = ok(m.WithdrawFoundryRecap(ctx, juniper, r, recapLater))
	r = ok(m.SaveFoundryRecapDraft(ctx, juniper, r, RecapCard{Session: 12}))
	stale := r
	stale.Revision--
	changes := map[string]struct {
		write func(read FoundryRecap) (FoundryRecap, error)
		want  error
	}{
		"publishing a draft with empty parts": {func(read FoundryRecap) (FoundryRecap, error) {
			return m.PublishFoundryRecap(ctx, juniper, read, recapLater)
		}, ErrRecapIncomplete},
		"withdrawing with nothing published": {func(read FoundryRecap) (FoundryRecap, error) {
			return m.WithdrawFoundryRecap(ctx, juniper, read, recapLater)
		}, ErrRecapNotPublished},
	}
	for name, c := range changes {
		if _, err := c.write(r); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", name, err, c.want)
		}
		if _, err := c.write(stale); !errors.Is(err, ErrConflict) {
			t.Errorf("%s, from an older revision: %v, want %v", name, err, ErrConflict)
		}
	}
	writer, err := m.GetMember(ctx, juniper.Email)
	if err != nil {
		t.Fatal(err)
	}
	without := writer
	without.Tools = []string{"minecraft"}
	if err := m.ReplaceMember(ctx, writer, without); err != nil {
		t.Fatal(err)
	}
	for name, c := range changes {
		if _, err := c.write(r); !errors.Is(err, ErrAccessChanged) {
			t.Errorf("%s, by a writer who lost the grant: %v, want %v", name, err, ErrAccessChanged)
		}
	}
	// Losing the grant moved the revision. The refused writes changed nothing.
	r.Revision++
	if got := m.StoredFoundryRecap(RecapGroup); !reflect.DeepEqual(got, r) {
		t.Errorf("a refused write changed the record: %+v, want %+v", got, r)
	}
}

// The lists a Member co-edits are no part of naming the group, in either
// store: the Owner's change holds to the Member and the grant alone.
func TestRecapGroupChangeIsNotHeldToWishLists(t *testing.T) {
	ctx := context.Background()
	by := craig
	by.CoEdits = []string{"0123456789abcdef0123456789abcdef"}

	m := recapMemory(t)
	if _, err := m.SetFoundryRecapGroup(ctx, by, FoundryRecap{Group: RecapGroup}, road, recapStart); err != nil {
		t.Errorf("the memory store: %v", err)
	}

	d, bodies := fakeTable(t, func(string) (int, string) { return http.StatusOK, `{}` })
	if _, err := d.SetFoundryRecapGroup(ctx, by, FoundryRecap{Group: RecapGroup}, road, recapStart); err != nil {
		t.Errorf("the DynamoDB code: %v", err)
	}
	if actions := sentTransaction(t, (*bodies)[0]); len(actions) != 2 || actions[0].Update == nil || actions[1].Put == nil {
		t.Errorf("the DynamoDB code sent more than the Member's hold and the record: %s", (*bodies)[0])
	}
}

func TestMemoryRecapSharesNothingWithItsCallers(t *testing.T) {
	ctx, ok := context.Background(), must(t)
	m, _ := publishedRecap(t)
	got := ok(m.GetFoundryRecap(ctx, RecapGroup))
	got.Members[0], got.Shown.Objective = RecapMember{}, "changed"
	if again := ok(m.GetFoundryRecap(ctx, RecapGroup)); again.Members[0] != juniper || again.Shown.Objective != session11().Objective {
		t.Errorf("a caller changed the stored record: %+v", again)
	}
}

type sentAction struct {
	Put *struct {
		Item                      map[string]any
		ConditionExpression       string
		ExpressionAttributeNames  map[string]string
		ExpressionAttributeValues map[string]map[string]any
	}
	Update, Delete *struct {
		Key                       map[string]map[string]string
		UpdateExpression          string
		ConditionExpression       string
		ExpressionAttributeNames  map[string]string
		ExpressionAttributeValues map[string]map[string]any
	}
}

func sentTransaction(t *testing.T, body string) []sentAction {
	t.Helper()
	var sent struct{ TransactItems []sentAction }
	if err := json.Unmarshal([]byte(body), &sent); err != nil {
		t.Fatal(err)
	}
	return sent.TransactItems
}

// tableItem is r's record as DynamoDB answers it.
func tableItem(t *testing.T, r FoundryRecap) string {
	t.Helper()
	d, bodies := fakeTable(t, func(string) (int, string) { return http.StatusOK, `{}` })
	action, err := d.recapAction(FoundryRecap{Group: r.Group, Revision: r.Revision - 1}, r)
	if err != nil {
		t.Fatal(err)
	}
	if err := d.transact(context.Background(), "put", heldAction{action, ErrConflict}); err != nil {
		t.Fatal(err)
	}
	item, err := json.Marshal(sentTransaction(t, (*bodies)[0])[0].Put.Item)
	if err != nil {
		t.Fatal(err)
	}
	return `{"Item":` + string(item) + `}`
}

func storedMember(m Member) string {
	tools, _ := json.Marshal(m.Tools)
	list := strings.NewReplacer(`["`, `[{"S":"`, `","`, `"},{"S":"`, `"]`, `"}]`).Replace(string(tools))
	return `{"Item":{"id":{"S":"member#` + m.Email + `"},"kind":{"S":"member"},"email":{"S":"` + m.Email + `"},"tools":{"L":` + list + `},"added_at":{"S":"2026-10-05T12:00:00Z"},"generation":{"S":"` + m.Generation + `"}}}`
}

func writtenRecap(shown bool) FoundryRecap {
	r := FoundryRecap{Group: RecapGroup, Name: "Lantern Road", Members: []RecapMember{juniper, marlow}, Writer: juniper, Draft: session12(), At: recapStart, Revision: 4}
	if shown {
		r.Shown, r.Publisher = new(session11()), juniper
	}
	return r
}

func TestDynamoRecapIsOneConditionalRecord(t *testing.T) {
	ctx, ok := context.Background(), must(t)
	d, bodies := fakeTable(t, func(string) (int, string) { return http.StatusOK, `{}` })
	sent := func() []sentAction {
		t.Helper()
		actions := sentTransaction(t, (*bodies)[len(*bodies)-1])
		if len(actions) != 2 || actions[0].Update == nil || actions[1].Put == nil {
			t.Fatalf("the write is not a Member's fence and a put: %s", (*bodies)[len(*bodies)-1])
		}
		return actions
	}
	fenced := func(a sentAction, email, generation, grant string) {
		t.Helper()
		if a.Update.Key["id"]["S"] != "member#"+email || a.Update.ExpressionAttributeValues[":generation"]["S"] != generation || a.Update.ExpressionAttributeValues[":grant0"]["S"] != grant ||
			a.Update.ConditionExpression != "#generation = :generation AND attribute_not_exists(#removing) AND contains(#tools, :grant0)" {
			t.Errorf("the fence %+v", a.Update)
		}
	}

	r := ok(d.SetFoundryRecapGroup(ctx, craig, FoundryRecap{Group: RecapGroup}, road, recapStart))
	actions := sent()
	fenced(actions[0], craig.Email, "o1", "lobby-admin")
	put := actions[1].Put
	want := map[string]any{
		"id": map[string]any{"S": "recap#main"}, "kind": map[string]any{"S": "recap"}, "name": map[string]any{"S": "Lantern Road"},
		"members": map[string]any{"SS": []any{"j1#juniper@example.test", "m1#marlow@example.test"}}, "writer": map[string]any{"S": "j1#juniper@example.test"},
		"draft": map[string]any{"M": map[string]any{}}, "revision": map[string]any{"N": "1"},
	}
	if !reflect.DeepEqual(put.Item, want) || put.ConditionExpression != "attribute_not_exists(#id)" || len(put.ExpressionAttributeValues) != 0 {
		t.Errorf("a new record sent %+v, want %v", put, want)
	}

	r = ok(d.SaveFoundryRecapDraft(ctx, juniper, r, session11()))
	actions = sent()
	fenced(actions[0], juniper.Email, "j1", FoundryGrant)
	if put = actions[1].Put; put.ConditionExpression != "#revision = :revision" || put.ExpressionAttributeValues[":revision"]["N"] != "1" || r.Revision != 2 {
		t.Errorf("a draft sent %+v", put)
	}
	r = ok(d.PublishFoundryRecap(ctx, juniper, r, recapStart))
	actions = sent()
	fenced(actions[0], juniper.Email, "j1", FoundryGrant)
	if put = actions[1].Put; !reflect.DeepEqual(put.Item["shown"], put.Item["draft"]) || put.Item["shown"] == nil || !reflect.DeepEqual(put.Item["at"], map[string]any{"S": "2026-12-12T21:30:00Z"}) {
		t.Errorf("a publish sent %+v", put)
	}
	r = ok(d.SaveFoundryRecapDraft(ctx, juniper, r, session12()))
	ok(d.WithdrawFoundryRecap(ctx, juniper, r, recapLater))
	actions = sent()
	fenced(actions[0], juniper.Email, "j1", FoundryGrant)
	if put = actions[1].Put; put.Item["shown"] != nil || strings.Contains((*bodies)[len(*bodies)-1], session11().LastDecision) || !reflect.DeepEqual(put.Item["at"], map[string]any{"S": "2026-12-13T23:30:00Z"}) {
		t.Errorf("a withdrawal sent %+v", put)
	}
	ok(d.SetFoundryRecapGroup(ctx, craig, r, RecapGroupSettings{Name: "Lantern Road"}, recapLater))
	put = sent()[1].Put
	for _, gone := range []string{"world", "members", "writer", "shown"} {
		if _, has := put.Item[gone]; has {
			t.Errorf("a group with nobody in it sent %s: %v", gone, put.Item)
		}
	}
}

func TestDynamoRecapWriteRefusals(t *testing.T) {
	ctx := context.Background()
	r := writtenRecap(true)
	for name, c := range map[string]struct {
		answer string
		want   error
	}{
		"the Member's condition":               {canceled("ConditionalCheckFailed", "None"), ErrAccessChanged},
		"the Member's and the recap's at once": {canceled("ConditionalCheckFailed", "ConditionalCheckFailed"), ErrAccessChanged},
		"the recap's condition":                {canceled("None", "ConditionalCheckFailed"), ErrConflict},
		"another write under way":              {canceled("None", "TransactionConflict"), nil},
	} {
		d, _ := fakeTable(t, func(string) (int, string) { return http.StatusBadRequest, c.answer })
		for change, write := range map[string]func() (FoundryRecap, error){
			"the group":  func() (FoundryRecap, error) { return d.SetFoundryRecapGroup(ctx, craig, r, road, recapLater) },
			"a draft":    func() (FoundryRecap, error) { return d.SaveFoundryRecapDraft(ctx, juniper, r, session11()) },
			"a publish":  func() (FoundryRecap, error) { return d.PublishFoundryRecap(ctx, juniper, r, recapLater) },
			"withdrawal": func() (FoundryRecap, error) { return d.WithdrawFoundryRecap(ctx, juniper, r, recapLater) },
		} {
			_, err := write()
			switch {
			case c.want != nil && !errors.Is(err, c.want):
				t.Errorf("%s, %s: %v, want %v", change, name, err, c.want)
			case c.want == nil && (err == nil || errors.Is(err, ErrConflict) || errors.Is(err, ErrAccessChanged)):
				t.Errorf("%s, %s: %v, want a failure that is no verdict", change, name, err)
			}
			if err != nil && (strings.Contains(err.Error(), "Bell") || strings.Contains(err.Error(), "@")) {
				t.Errorf("%s, %s: the error carries text or an address: %v", change, name, err)
			}
		}
	}

	// Anyone the record as read does not name as its writer writes only as an
	// admin, whatever the record would refuse them.
	empty := r
	empty.Draft, empty.Shown, empty.Publisher = RecapCard{}, nil, RecapMember{}
	outside := r
	outside.Members = []RecapMember{marlow}
	for name, c := range map[string]struct {
		by    RecapMember
		write func(d *Dynamo) (FoundryRecap, error)
	}{
		"a player saves":         {marlow, func(d *Dynamo) (FoundryRecap, error) { return d.SaveFoundryRecapDraft(ctx, marlow, r, session11()) }},
		"a player with no draft": {marlow, func(d *Dynamo) (FoundryRecap, error) { return d.PublishFoundryRecap(ctx, marlow, empty, recapLater) }},
		"an outsider withdraws":  {bexley, func(d *Dynamo) (FoundryRecap, error) { return d.WithdrawFoundryRecap(ctx, bexley, r, recapLater) }},
		"a writer without a place": {juniper, func(d *Dynamo) (FoundryRecap, error) {
			return d.SaveFoundryRecapDraft(ctx, juniper, outside, session11())
		}},
		"an admin outside it saves": {quill, func(d *Dynamo) (FoundryRecap, error) { return d.SaveFoundryRecapDraft(ctx, quill, r, session11()) }},
	} {
		d, bodies := fakeTable(t, func(string) (int, string) { return http.StatusBadRequest, canceled("ConditionalCheckFailed", "None") })
		if _, err := c.write(d); !errors.Is(err, ErrAccessChanged) {
			t.Errorf("%s: %v, want %v", name, err, ErrAccessChanged)
		}
		held := sentTransaction(t, (*bodies)[0])[0].Update
		if held == nil || held.Key["id"]["S"] != "member#"+c.by.Email || held.ExpressionAttributeValues[":generation"]["S"] != c.by.Generation ||
			held.ConditionExpression != "#generation = :generation AND attribute_not_exists(#removing) AND contains(#tools, :grant0) AND contains(#tools, :grant1)" ||
			held.ExpressionAttributeValues[":grant0"]["S"] != "foundry" || held.ExpressionAttributeValues[":grant1"]["S"] != "foundry-admin" {
			t.Errorf("%s: the Member's hold %+v", name, held)
		}
	}

	// What the change itself refuses is answered last. The Member and the
	// record are held first, by two writes that change nothing, so the
	// refusal never judges a record that changed after it was read.
	for name, c := range map[string]struct {
		write func(d *Dynamo) (FoundryRecap, error)
		want  error
	}{
		"an empty draft":      {func(d *Dynamo) (FoundryRecap, error) { return d.PublishFoundryRecap(ctx, juniper, empty, recapLater) }, ErrRecapIncomplete},
		"nothing to withdraw": {func(d *Dynamo) (FoundryRecap, error) { return d.WithdrawFoundryRecap(ctx, juniper, empty, recapLater) }, ErrRecapNotPublished},
	} {
		d, bodies := fakeTable(t, func(string) (int, string) { return http.StatusOK, `{}` })
		if _, err := c.write(d); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", name, err, c.want)
		}
		if len(*bodies) != 1 {
			t.Fatalf("%s sent %d requests, want one: %v", name, len(*bodies), *bodies)
		}
		actions := sentTransaction(t, (*bodies)[0])
		if len(actions) != 2 || actions[0].Update == nil || actions[1].Update == nil {
			t.Fatalf("%s is not held by two writes that change nothing: %s", name, (*bodies)[0])
		}
		if member := actions[0].Update; member.Key["id"]["S"] != "member#"+juniper.Email || member.ExpressionAttributeValues[":grant0"]["S"] != FoundryGrant {
			t.Errorf("%s: the Member's hold %+v", name, member)
		}
		if record := actions[1].Update; record.Key["id"]["S"] != "recap#main" || record.UpdateExpression != "SET #kind = :kind" ||
			record.ConditionExpression != "#revision = :revision" || record.ExpressionAttributeValues[":revision"]["N"] != "4" {
			t.Errorf("%s: the record's hold %+v", name, record)
		}
		for answer, want := range map[string]error{
			canceled("ConditionalCheckFailed", "None"): ErrAccessChanged,
			canceled("None", "ConditionalCheckFailed"): ErrConflict,
		} {
			d, _ := fakeTable(t, func(string) (int, string) { return http.StatusBadRequest, answer })
			if _, err := c.write(d); !errors.Is(err, want) {
				t.Errorf("%s, when a hold fails: %v, want %v", name, err, want)
			}
		}
	}
}

func TestDynamoRecapIsReadThroughTheGuard(t *testing.T) {
	ctx := context.Background()
	written := writtenRecap(true)
	byAdmin := written
	byAdmin.Publisher = quill
	outside := written
	outside.Members = []RecapMember{marlow}
	member := func(who RecapMember, tools ...string) string {
		return storedMember(Member{Email: who.Email, Tools: tools, Generation: who.Generation})
	}
	marked := func(member string) string {
		return strings.Replace(member, `"kind"`, `"removing":{"BOOL":true},"kind"`, 1)
	}
	for name, c := range map[string]struct {
		written   FoundryRecap
		publisher string
		up        bool
	}{
		"the writer can write":                       {written, member(juniper, "foundry"), true},
		"the writer is gone":                         {written, `{}`, false},
		"the writer is being removed":                {written, marked(member(juniper, "foundry")), false},
		"the address was invited again":              {written, member(RecapMember{juniper.Email, "j2"}, "foundry"), false},
		"the writer has another Tool":                {written, member(juniper, "foundry-admin"), false},
		"the writer has no place":                    {outside, member(juniper, "foundry"), false},
		"the writer has no place, and Foundry Admin": {outside, member(juniper, "foundry", "foundry-admin"), true},
		"an admin can write":                         {byAdmin, member(quill, "foundry", "foundry-admin"), true},
		"an admin lost Foundry Admin":                {byAdmin, member(quill, "foundry"), false},
		"an admin is gone":                           {byAdmin, `{}`, false},
		"an admin is being removed":                  {byAdmin, marked(member(quill, "foundry", "foundry-admin")), false},
		"an admin was invited again as one":          {byAdmin, member(RecapMember{quill.Email, "q2"}, "foundry", "foundry-admin"), false},
	} {
		want := c.written
		if !c.up {
			want.Shown, want.Publisher, want.At = nil, RecapMember{}, recapNow
		}
		answers := []string{tableItem(t, c.written), c.publisher}
		var ops []string
		d, bodies := fakeTable(t, func(operation string) (int, string) {
			ops = append(ops, operation)
			return http.StatusOK, answers[len(ops)-1]
		})
		d.Now = func() time.Time { return recapNow }
		got, err := d.GetFoundryRecap(ctx, RecapGroup)
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %+v %v, want %+v", name, got, err, want)
		}
		if sent := sentRequests(t, ops, *bodies); !slices.Equal(sent, []string{"GetItem recap#main", "GetItem member#" + c.written.Publisher.Email}) {
			t.Errorf("%s: requests %v", name, sent)
		}
		for _, body := range *bodies {
			if !strings.Contains(body, `"ConsistentRead":true`) {
				t.Errorf("%s: a read that may be late: %s", name, body)
			}
		}
	}
}

func TestDynamoRecapReadsThatNeedNoGuardOrFail(t *testing.T) {
	ctx := context.Background()
	status, body := http.StatusOK, `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
	if r, err := d.GetFoundryRecap(ctx, RecapGroup); err != nil || !reflect.DeepEqual(r, FoundryRecap{Group: RecapGroup}) {
		t.Errorf("no record: %+v %v", r, err)
	}
	draft := writtenRecap(false)
	body = tableItem(t, draft)
	if r, err := d.GetFoundryRecap(ctx, RecapGroup); err != nil || !reflect.DeepEqual(r, draft) {
		t.Errorf("no published card: %+v %v, want %+v", r, err, draft)
	}
	if len(*bodies) != 2 {
		t.Errorf("a recap with no published card took more than its own read: %v", *bodies)
	}

	whole := tableItem(t, writtenRecap(true))
	for name, bad := range map[string]string{
		"a published card without its time": strings.Replace(whole, `"at":{"S":"2026-12-12T21:30:00Z"},`, "", 1),
		"a time that is none":               strings.Replace(whole, "2026-12-12T21:30:00Z", "yesterday", 1),
	} {
		if bad == whole {
			t.Fatalf("%s: the record is whole", name)
		}
		body = bad
		if r, err := d.GetFoundryRecap(ctx, RecapGroup); err == nil || !reflect.DeepEqual(r, FoundryRecap{}) || strings.Contains(err.Error(), "Bell") || strings.Contains(err.Error(), "@") {
			t.Errorf("%s: %+v %v", name, r, err)
		}
	}

	status, body = http.StatusInternalServerError, serverError
	if r, err := d.GetFoundryRecap(ctx, RecapGroup); err == nil || !reflect.DeepEqual(r, FoundryRecap{}) {
		t.Errorf("a failed read: %+v %v", r, err)
	}
	// The card stays in when its publisher's record can't be read.
	reads := 0
	d, _ = fakeTable(t, func(string) (int, string) {
		if reads++; reads == 1 {
			return http.StatusOK, whole
		}
		return http.StatusInternalServerError, serverError
	})
	if r, err := d.GetFoundryRecap(ctx, RecapGroup); err == nil || !reflect.DeepEqual(r, FoundryRecap{}) || strings.Contains(err.Error(), "@") {
		t.Errorf("a failed read of the publisher: %+v %v", r, err)
	}
}

// A change that takes one of Foundry's grants away holds what the Member is to
// the recap: its writer, with a place or without, and the published card's
// publisher. It never holds the revision, which the writer and the admins move
// with every save. So no save between the read and the write refuses it, and a
// publish does only when it changes whose card is up. Taking the card away
// names no draft, so the draft stays as it was last saved. storecheck runs
// these against a table.
func TestDynamoTakingFoundryAwayHoldsWhatTheMemberIsToTheRecap(t *testing.T) {
	ctx := context.Background()
	const (
		player, admin = "foundry", "foundry foundry-admin"
		withPlace     = "#writer = :member AND contains(#members, :member)"
		noPlace       = "#writer = :member AND NOT contains(#members, :member)"
		notWriter     = "attribute_exists(#id) AND (attribute_not_exists(#writer) OR NOT #writer = :member)"
		writersCard   = "(attribute_not_exists(#publisher) OR #publisher = :member)"
		othersCard    = "(attribute_exists(#publisher) AND #publisher = :member)"
		nothing       = "SET #kind = :kind"
		moves         = "ADD #revision :one"
		withdraws     = "REMOVE #shown, #publisher ADD #revision :one"
	)
	published := writtenRecap(true)
	byAdmin := published
	byAdmin.Publisher = quill
	outside := published
	outside.Members = []RecapMember{marlow}
	legacy := strings.Replace(tableItem(t, published), `"publisher":{"S":"j1#juniper@example.test"},`, "", 1)
	if legacy == tableItem(t, published) {
		t.Fatal("the record from before publishers has one")
	}
	for name, c := range map[string]struct {
		who               RecapMember
		from, to          string
		recap             string
		update, condition string
	}{
		"the writer, with nothing published": {juniper, player, "", tableItem(t, writtenRecap(false)), withdraws, withPlace + " AND (attribute_not_exists(#shown) OR " + writersCard + ")"},
		"the writer's published card":        {juniper, player, "", tableItem(t, published), "SET #at = :at " + withdraws, withPlace + " AND (attribute_not_exists(#shown) OR " + writersCard + ")"},
		"a card from before publishers":      {juniper, player, "", legacy, "SET #at = :at " + withdraws, withPlace + " AND (attribute_not_exists(#shown) OR " + writersCard + ")"},
		"the writer, and an admin's card":    {juniper, player, "", tableItem(t, byAdmin), moves, withPlace + " AND attribute_exists(#shown) AND NOT " + writersCard},
		"the writer's Foundry Admin":         {juniper, admin, player, tableItem(t, published), nothing, withPlace},
		"the same, without a place":          {juniper, admin, player, tableItem(t, outside), "SET #at = :at " + withdraws, noPlace + " AND (attribute_not_exists(#shown) OR " + writersCard + ")"},
		"a player's grant":                   {marlow, player, "", tableItem(t, published), nothing, notWriter + " AND (attribute_not_exists(#shown) OR NOT " + othersCard + ")"},
		"an admin who did not publish":       {quill, admin, player, tableItem(t, published), nothing, notWriter + " AND (attribute_not_exists(#shown) OR NOT " + othersCard + ")"},
		"an admin's published card":          {quill, admin, player, tableItem(t, byAdmin), "SET #at = :at " + withdraws, notWriter + " AND (attribute_not_exists(#shown) OR " + othersCard + ")"},
		"no record":                          {quill, admin, player, `{}`, "", "attribute_not_exists(#id)"},
	} {
		var ops []string
		d, bodies := fakeTable(t, func(operation string) (int, string) {
			if ops = append(ops, operation); operation == "GetItem" {
				return http.StatusOK, c.recap
			}
			return http.StatusOK, `{}`
		})
		d.Now = func() time.Time { return recapNow }
		read := Member{Email: c.who.Email, Generation: c.who.Generation, Tools: strings.Fields(c.from), AddedAt: recapStart}
		next := read
		next.Tools = strings.Fields(c.to)
		if err := d.ReplaceMember(ctx, read, next); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if !slices.Equal(ops, []string{"GetItem", "TransactWriteItems"}) {
			t.Fatalf("%s: requests %v", name, ops)
		}
		actions := sentTransaction(t, (*bodies)[1])
		if len(actions) != 2 || actions[0].Put == nil || !reflect.DeepEqual(actions[0].Put.Item["id"], map[string]any{"S": "member#" + c.who.Email}) ||
			actions[0].Put.ConditionExpression != "#generation = :generation AND attribute_not_exists(#removing) AND #tools = :tools" {
			t.Fatalf("%s: the Member's write %s", name, (*bodies)[1])
		}
		sent := actions[1].Update
		if c.update == "" {
			sent = actions[1].Delete
		}
		if sent == nil || sent.Key["id"]["S"] != "recap#main" || sent.UpdateExpression != c.update || sent.ConditionExpression != c.condition {
			t.Fatalf("%s: the recap's action %s", name, (*bodies)[1])
		}
		if member, held := sent.ExpressionAttributeValues[":member"]; held && member["S"] != c.who.member() {
			t.Errorf("%s: held to %v", name, member)
		}
		if at, set := sent.ExpressionAttributeValues[":at"]; set && at["S"] != "2026-12-14T23:30:00Z" {
			t.Errorf("%s: withdrawn at %v", name, at)
		}
	}
}

func TestDynamoTakingFoundryAwayMeetsOtherWrites(t *testing.T) {
	ctx := context.Background()
	writer := Member{Email: juniper.Email, Tools: []string{"foundry"}, Generation: "j1", AddedAt: recapStart}
	without := writer
	without.Tools = nil
	asWriter, asPlayer := writtenRecap(true), writtenRecap(true)
	asPlayer.Writer, asPlayer.Publisher, asPlayer.Revision = marlow, marlow, asPlayer.Revision+1

	// The Owner names another writer between the read and the write, which is
	// refused. It then reads again and holds that the Member is still not the
	// writer.
	var ops []string
	reads := []string{tableItem(t, asWriter), tableItem(t, asPlayer)}
	refused := canceled("None", "ConditionalCheckFailed")
	d, bodies := fakeTable(t, func(operation string) (int, string) {
		ops = append(ops, operation)
		switch len(ops) {
		case 1, 3:
			return http.StatusOK, reads[len(ops)/2]
		case 2:
			return http.StatusBadRequest, refused
		}
		return http.StatusOK, `{}`
	})
	if err := d.ReplaceMember(ctx, writer, without); err != nil || !slices.Equal(ops, []string{"GetItem", "TransactWriteItems", "GetItem", "TransactWriteItems"}) {
		t.Fatalf("another writer named first: %v after %v", err, ops)
	}
	if first, last := sentTransaction(t, (*bodies)[1])[1].Update, sentTransaction(t, (*bodies)[3])[1].Update; first == nil || !strings.HasPrefix(first.ConditionExpression, "#writer = :member AND ") ||
		last == nil || last.UpdateExpression != "SET #kind = :kind" || last.ExpressionAttributeValues[":member"]["S"] != juniper.member() {
		t.Errorf("the write does not follow the writer named since: %s then %s", (*bodies)[1], (*bodies)[3])
	}

	for name, c := range map[string]struct {
		read, write int // the status of each
		answer      string
		sent        int
		conflict    bool
	}{
		"the Member changed":              {http.StatusOK, http.StatusBadRequest, canceled("ConditionalCheckFailed", "None"), 2, true},
		"the Member and the recap did":    {http.StatusOK, http.StatusBadRequest, canceled("ConditionalCheckFailed", "ConditionalCheckFailed"), 2, true},
		"the writer changes every time":   {http.StatusOK, http.StatusBadRequest, refused, 2 * recapAttempts, false},
		"other writes are always ongoing": {http.StatusOK, http.StatusBadRequest, canceled("TransactionConflict", "None"), 2 * recapAttempts, false},
		"the write fails":                 {http.StatusOK, http.StatusInternalServerError, serverError, 2, false},
		"the recap can't be read":         {http.StatusInternalServerError, http.StatusOK, `{}`, 1, false},
	} {
		sent := 0
		d, _ := fakeTable(t, func(operation string) (int, string) {
			if sent++; operation != "GetItem" {
				return c.write, c.answer
			}
			if c.read != http.StatusOK {
				return c.read, serverError
			}
			return c.read, reads[0]
		})
		err := d.ReplaceMember(ctx, writer, without)
		if err == nil || errors.Is(err, ErrConflict) != c.conflict || strings.Contains(err.Error(), "@") || strings.Contains(err.Error(), "Bell") {
			t.Errorf("%s: %v, ErrConflict %t wanted", name, err, c.conflict)
		}
		if sent != c.sent {
			t.Errorf("%s: %d requests, want %d", name, sent, c.sent)
		}
	}
}

// The transaction holds whether the Member has a part in the group while
// leaving the draft free to move.
func TestDynamoGivingFoundryHoldsTheMembersPlace(t *testing.T) {
	const (
		inGroup = "#writer = :member OR contains(#members, :member)"
		outside = "attribute_exists(#id) AND (attribute_not_exists(#writer) OR NOT #writer = :member) AND NOT contains(#members, :member)"
	)
	member := func(m RecapMember) Member {
		return Member{Email: m.Email, Tools: []string{"minecraft"}, Generation: m.Generation, AddedAt: recapStart}
	}
	noPlace, named := writtenRecap(true), writtenRecap(true)
	noPlace.Members = []RecapMember{marlow}
	bexley := RecapMember{"bexley@example.test", "b1"}
	named.Members, named.Revision = []RecapMember{bexley, juniper, marlow}, 5
	for name, c := range map[string]struct {
		who    RecapMember
		reads  []FoundryRecap // the recap at each read, the last one's write being taken
		update string
		holds  string
	}{
		"the writer":                       {juniper, []FoundryRecap{writtenRecap(true)}, "ADD #revision :one", inGroup},
		"the writer, who has no place":     {juniper, []FoundryRecap{noPlace}, "ADD #revision :one", inGroup},
		"a player":                         {marlow, []FoundryRecap{writtenRecap(true)}, "ADD #revision :one", inGroup},
		"a Member outside the group":       {bexley, []FoundryRecap{writtenRecap(true)}, "SET #kind = :kind", outside},
		"a later invitation of the writer": {RecapMember{juniper.Email, "j2"}, []FoundryRecap{writtenRecap(true)}, "SET #kind = :kind", outside},
		"a Member given a place meanwhile": {bexley, []FoundryRecap{writtenRecap(true), named}, "ADD #revision :one", inGroup},
		"a Member who leaves meanwhile":    {bexley, []FoundryRecap{named, writtenRecap(true)}, "SET #kind = :kind", outside},
		"a group made meanwhile":           {marlow, []FoundryRecap{{}, writtenRecap(true)}, "ADD #revision :one", inGroup},
		"no group":                         {marlow, []FoundryRecap{{}}, "", "attribute_not_exists(#id)"},
	} {
		reads, writes := 0, 0
		d, bodies := fakeTable(t, func(operation string) (int, string) {
			if operation == "GetItem" {
				if reads++; c.reads[reads-1].Revision == 0 {
					return http.StatusOK, `{}`
				}
				return http.StatusOK, tableItem(t, c.reads[reads-1])
			}
			if writes++; writes < len(c.reads) {
				return http.StatusBadRequest, canceled("None", "ConditionalCheckFailed")
			}
			return http.StatusOK, `{}`
		})
		read := member(c.who)
		next := read
		next.Tools = []string{"minecraft", "foundry"}
		if err := d.ReplaceMember(context.Background(), read, next); err != nil || reads != len(c.reads) || writes != len(c.reads) {
			t.Errorf("%s: %v after %d reads and %d writes", name, err, reads, writes)
			continue
		}
		body := (*bodies)[len(*bodies)-1]
		actions := sentTransaction(t, body)
		if len(actions) != 2 || actions[0].Put == nil || !reflect.DeepEqual(actions[0].Put.Item["id"], map[string]any{"S": "member#" + c.who.Email}) ||
			actions[0].Put.ConditionExpression != "#generation = :generation AND attribute_not_exists(#removing) AND #tools = :tools" {
			t.Errorf("%s: the Member's write %s", name, body)
			continue
		}
		if c.update == "" {
			if gone := actions[1].Delete; gone == nil || gone.Key["id"]["S"] != "recap#main" || gone.ConditionExpression != c.holds {
				t.Errorf("%s: the recap's action %s", name, body)
			}
			continue
		}
		if sent := actions[1].Update; sent == nil || sent.Key["id"]["S"] != "recap#main" || sent.UpdateExpression != c.update || sent.ConditionExpression != c.holds ||
			sent.ExpressionAttributeValues[":member"]["S"] != c.who.member() {
			t.Errorf("%s: the recap's action %s", name, body)
		}
	}
}

func TestDynamoRemovalTakesTheMemberOutOfTheRecap(t *testing.T) {
	const removed = "player@example.com"
	place := RecapMember{Email: removed, Generation: "first"}
	asWriter, asPlayer, invitedAgain := writtenRecap(true), writtenRecap(true), writtenRecap(true)
	asWriter.Members, asWriter.Writer, asWriter.Publisher = []RecapMember{marlow, place}, place, place
	asPlayer.Members = []RecapMember{juniper, marlow, place}
	invitedAgain.Members, invitedAgain.Writer, invitedAgain.Publisher = []RecapMember{marlow, {removed, "second"}}, RecapMember{removed, "second"}, RecapMember{removed, "second"}
	run := func(recaps []FoundryRecap, answer func(write int) (int, string)) (error, []string, []string) {
		var ops []string
		reads, writes := 0, 0
		d, bodies := fakeTable(t, func(operation string) (int, string) {
			ops = append(ops, operation)
			switch operation {
			case "UpdateItem":
				return http.StatusOK, markedMember
			case "TransactWriteItems":
				writes++
				return answer(writes)
			case "GetItem":
				// The soccer calendar and the wish list are read first.
				if reads++; reads > 2 {
					return http.StatusOK, tableItem(t, recaps[reads-3])
				}
			}
			return http.StatusOK, `{}`
		})
		d.Now = func() time.Time { return recapNow }
		err := d.DeleteMember(context.Background(), removed)
		return err, ops, *bodies
	}
	done := func(int) (int, string) { return http.StatusOK, `{}` }

	err, ops, bodies := run([]FoundryRecap{asWriter}, done)
	if err != nil || len(ops) != 10 || ops[8] != "TransactWriteItems" || ops[9] != "DeleteItem" {
		t.Fatalf("the writer: %v after %v", err, ops)
	}
	put := sentTransaction(t, bodies[8])[0].Put
	if put == nil || put.Item["writer"] != nil || put.Item["shown"] != nil || !reflect.DeepEqual(put.Item["draft"], map[string]any{"M": map[string]any{}}) ||
		!reflect.DeepEqual(put.Item["members"], map[string]any{"SS": []any{"m1#marlow@example.test"}}) || !reflect.DeepEqual(put.Item["at"], map[string]any{"S": "2026-12-14T23:30:00Z"}) ||
		put.ConditionExpression != "#revision = :revision" || put.ExpressionAttributeValues[":revision"]["N"] != "4" {
		t.Errorf("removing the writer sent %s", bodies[8])
	}

	err, _, bodies = run([]FoundryRecap{asPlayer}, done)
	if put := sentTransaction(t, bodies[8])[0].Put; err != nil || put == nil || put.Item["shown"] == nil || put.Item["writer"] == nil || !reflect.DeepEqual(put.Item["members"], map[string]any{"SS": []any{"j1#juniper@example.test", "m1#marlow@example.test"}}) {
		t.Errorf("removing a player: %v, sent %s", err, bodies[8])
	}

	// An admin with no place in the group: the card they published goes, and
	// one they did not is no reason to write.
	asAdmin := writtenRecap(true)
	asAdmin.Publisher = place
	err, _, bodies = run([]FoundryRecap{asAdmin}, done)
	if put := sentTransaction(t, bodies[8])[0].Put; err != nil || put == nil || put.Item["shown"] != nil || put.Item["publisher"] != nil || put.Item["writer"] == nil || !reflect.DeepEqual(put.Item["members"], map[string]any{"SS": []any{"j1#juniper@example.test", "m1#marlow@example.test"}}) ||
		reflect.DeepEqual(put.Item["draft"], map[string]any{"M": map[string]any{}}) {
		t.Errorf("removing the admin who published: %v, sent %s", err, bodies[8])
	}
	if err, ops, _ := run([]FoundryRecap{writtenRecap(true)}, done); err != nil || slices.Contains(ops, "TransactWriteItems") {
		t.Errorf("removing an admin who did not publish: %v after %v", err, ops)
	}
	// The writer goes with the draft, and an admin's card stays.
	adminsCard := asWriter
	adminsCard.Publisher = quill
	err, _, bodies = run([]FoundryRecap{adminsCard}, done)
	if put := sentTransaction(t, bodies[8])[0].Put; err != nil || put == nil || put.Item["shown"] == nil || !reflect.DeepEqual(put.Item["publisher"], map[string]any{"S": quill.member()}) || put.Item["writer"] != nil ||
		!reflect.DeepEqual(put.Item["draft"], map[string]any{"M": map[string]any{}}) {
		t.Errorf("removing the writer under an admin's card: %v, sent %s", err, bodies[8])
	}

	// A removal running late finds the next invitation's place, and leaves it.
	if err, ops, _ := run([]FoundryRecap{invitedAgain}, done); err != nil || slices.Contains(ops, "TransactWriteItems") {
		t.Errorf("a place of the address's next invitation: %v after %v", err, ops)
	}

	// The recap changed after it was read: the removal reads it again.
	moved := asWriter
	moved.Revision, moved.Draft = 5, session11()
	err, ops, bodies = run([]FoundryRecap{asWriter, moved}, func(write int) (int, string) {
		if write == 1 {
			return http.StatusBadRequest, canceled("ConditionalCheckFailed")
		}
		return http.StatusOK, `{}`
	})
	if err != nil || len(ops) != 12 || sentTransaction(t, bodies[10])[0].Put.ExpressionAttributeValues[":revision"]["N"] != "5" {
		t.Errorf("a recap that changed meanwhile: %v after %v", err, ops)
	}

	// A failure leaves the marked Member, so the removal can be tried again.
	err, ops, _ = run([]FoundryRecap{asWriter}, func(int) (int, string) { return http.StatusInternalServerError, serverError })
	if err == nil || errors.Is(err, ErrMarkUnconfirmed) || ops[len(ops)-1] != "TransactWriteItems" || strings.Contains(err.Error(), "@") {
		t.Errorf("a failed cleanup: %v after %v", err, ops)
	}
}

// Taking the writer out of the group asks whether they keep their card up by
// Foundry Admin, and holds the write to the answer.
func TestDynamoGroupChangeIsHeldToAPublishersFoundryAdmin(t *testing.T) {
	ctx := context.Background()
	read := writtenRecap(true)
	without := RecapGroupSettings{Name: "Lantern Road", Members: []RecapMember{marlow}, Writer: juniper}
	admin := storedMember(Member{Email: juniper.Email, Tools: []string{"foundry", "foundry-admin"}, Generation: "j1"})
	owner := []string{"lobby-admin"}
	both := []string{"foundry", "foundry-admin"}
	for name, c := range map[string]struct {
		by     WishEditor
		member string
		write  string
		holds  map[string][]string // the grants held, by Member
		card   bool
		want   error
	}{
		"the publisher is an admin":                  {craig, admin, `{}`, map[string][]string{craig.Email: owner, juniper.Email: both}, true, nil},
		"the publisher is no admin":                  {craig, storedMember(Member{Email: juniper.Email, Tools: []string{"foundry"}, Generation: "j1"}), `{}`, map[string][]string{craig.Email: owner, juniper.Email: nil}, false, nil},
		"the publisher was invited again":            {craig, storedMember(Member{Email: juniper.Email, Tools: both, Generation: "j2"}), `{}`, map[string][]string{craig.Email: owner}, false, nil},
		"the publisher is gone":                      {craig, `{}`, `{}`, map[string][]string{craig.Email: owner}, false, nil},
		"the publisher makes the change":             {WishEditor{Email: juniper.Email, Generation: "j1", Need: both}, admin, `{}`, map[string][]string{juniper.Email: both}, true, nil},
		"the Owner loses Foundry Admin as publisher": {WishEditor{Email: juniper.Email, Generation: juniper.Generation, Need: owner}, admin, canceled("ConditionalCheckFailed", "None"), map[string][]string{juniper.Email: slices.Concat(owner, both)}, true, ErrConflict},
		"the publisher loses it meanwhile":           {craig, admin, canceled("None", "ConditionalCheckFailed", "None"), map[string][]string{craig.Email: owner, juniper.Email: both}, true, ErrConflict},
		"the Owner loses Lobby Admin meantime":       {craig, admin, canceled("ConditionalCheckFailed", "ConditionalCheckFailed", "None"), map[string][]string{craig.Email: owner, juniper.Email: both}, true, ErrAccessChanged},
	} {
		var ops []string
		d, bodies := fakeTable(t, func(operation string) (int, string) {
			ops = append(ops, operation)
			switch {
			case operation == "GetItem":
				return http.StatusOK, c.member
			case c.want != nil:
				return http.StatusBadRequest, c.write
			}
			return http.StatusOK, c.write
		})
		got, err := d.SetFoundryRecapGroup(ctx, c.by, read, without, recapLater)
		if !errors.Is(err, c.want) || err == nil && (got.Shown != nil) != c.card {
			t.Errorf("%s: %+v %v, want the card %t and %v", name, got, err, c.card, c.want)
		}
		if !slices.Equal(ops, []string{"GetItem", "TransactWriteItems"}) {
			t.Fatalf("%s: requests %v", name, ops)
		}
		holds := map[string][]string{}
		var put map[string]any
		for _, a := range sentTransaction(t, (*bodies)[1]) {
			if a.Put != nil {
				put = a.Put.Item
				continue
			}
			var grants []string
			for i := range len(a.Update.ExpressionAttributeValues) {
				if grant, held := a.Update.ExpressionAttributeValues[fmt.Sprintf(":grant%d", i)]; held {
					grants = append(grants, grant["S"].(string))
				}
			}
			holds[strings.TrimPrefix(a.Update.Key["id"]["S"], "member#")] = grants
		}
		if !reflect.DeepEqual(holds, c.holds) || put == nil || (put["shown"] != nil) != c.card || (put["publisher"] != nil) != c.card || put["draft"] == nil {
			t.Errorf("%s: holds %v and puts %v", name, holds, put)
		}
	}

	d, bodies := fakeTable(t, func(string) (int, string) { return http.StatusInternalServerError, serverError })
	if _, err := d.SetFoundryRecapGroup(ctx, craig, read, without, recapLater); err == nil || errors.Is(err, ErrConflict) || len(*bodies) != 1 {
		t.Errorf("a publisher who can't be read: %v after %d requests", err, len(*bodies))
	}
}

// A card published before the record kept its publisher is the writer's.
func TestDynamoRecapFromBeforeItKeptItsPublisher(t *testing.T) {
	ctx, ok := context.Background(), must(t)
	want := writtenRecap(true)
	whole := tableItem(t, want)
	legacy := strings.Replace(whole, `"publisher":{"S":"j1#juniper@example.test"},`, "", 1)
	if legacy == whole {
		t.Fatal("the record has a publisher")
	}
	writer := `{}`
	reads := 0
	d, bodies := fakeTable(t, func(operation string) (int, string) {
		if operation != "GetItem" {
			return http.StatusOK, `{}`
		}
		if reads++; reads%2 == 1 {
			return http.StatusOK, legacy
		}
		return http.StatusOK, writer
	})
	d.Now = func() time.Time { return recapNow }
	if got := ok(d.GetFoundryRecap(ctx, RecapGroup)); got.Shown != nil || got.Publisher != (RecapMember{}) {
		t.Errorf("without its writer: %+v", got)
	}
	writer = storedMember(Member{Email: juniper.Email, Tools: []string{"foundry"}, Generation: "j1"})
	got := ok(d.GetFoundryRecap(ctx, RecapGroup))
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("with its writer: %+v, want %+v", got, want)
	}
	// An admin's save does not make the card theirs.
	ok(d.SaveFoundryRecapDraft(ctx, quill, got, session11()))
	if put := sentTransaction(t, (*bodies)[len(*bodies)-1])[1].Put; put == nil || !reflect.DeepEqual(put.Item["publisher"], map[string]any{"S": juniper.member()}) {
		t.Errorf("an admin's save sent %s", (*bodies)[len(*bodies)-1])
	}
}

func TestRecapWorldInBothStores(t *testing.T) {
	ctx, ok := context.Background(), must(t)
	valid64 := strings.Repeat("a", 64)
	for _, world := range []string{"", "0", "a", "lantern-world-1", valid64} {
		m, before := publishedRecap(t)
		to := road
		to.World = world
		after := ok(m.SetFoundryRecapGroup(ctx, craig, before, to, recapLater))
		if after.World != world || after.Shown == nil || *after.Shown != session11() || after.Draft != session12() || after.Writer != juniper || !slices.Equal(after.Members, []RecapMember{juniper, marlow}) {
			t.Errorf("memory world %q: got %+v", world, after)
		}
		if got := ok(m.GetFoundryRecap(ctx, RecapGroup)); !reflect.DeepEqual(got, after) {
			t.Errorf("memory read back %q: got %+v, want %+v", world, got, after)
		}

		d, bodies := fakeTable(t, func(string) (int, string) { return http.StatusOK, `{}` })
		gotDynamo := ok(d.SetFoundryRecapGroup(ctx, craig, before, to, recapLater))
		if !reflect.DeepEqual(gotDynamo, after) {
			t.Errorf("dynamo world %q: got %+v, want %+v", world, gotDynamo, after)
		}
		put := sentTransaction(t, (*bodies)[0])[1].Put
		if world == "" {
			if _, has := put.Item["world"]; has {
				t.Errorf("empty world wrote world attribute: %v", put.Item)
			}
		} else if !reflect.DeepEqual(put.Item["world"], map[string]any{"S": world}) {
			t.Errorf("world %q wrote %v", world, put.Item["world"])
		}

		// Round-trip through DynamoDB read preserves World.
		itemJSON := tableItem(t, gotDynamo)
		reads := 0
		dRead, _ := fakeTable(t, func(string) (int, string) {
			if reads++; reads == 1 {
				return http.StatusOK, itemJSON
			}
			return http.StatusOK, storedMember(Member{Email: juniper.Email, Tools: []string{"foundry"}, Generation: "j1"})
		})
		readBack := ok(dRead.GetFoundryRecap(ctx, RecapGroup))
		if !reflect.DeepEqual(readBack, after) {
			t.Errorf("dynamo round-trip %q: got %+v, want %+v", world, readBack, after)
		}
	}

	// Clearing World leaves cards, writer and members alone.
	m, before := publishedRecap(t)
	set := road
	set.World = "lantern-world"
	withWorld := ok(m.SetFoundryRecapGroup(ctx, craig, before, set, recapLater))
	cleared := ok(m.SetFoundryRecapGroup(ctx, craig, withWorld, road, recapLater))
	if cleared.World != "" || cleared.Shown == nil || *cleared.Shown != session11() || cleared.Draft != session12() || cleared.Writer != juniper {
		t.Errorf("clearing world altered recap: %+v", cleared)
	}

	// Draft, publish, withdraw and Member changes preserve World.
	r := ok(m.SetFoundryRecapGroup(ctx, craig, cleared, set, recapLater))
	r = ok(m.SaveFoundryRecapDraft(ctx, juniper, r, session11()))
	r = ok(m.PublishFoundryRecap(ctx, juniper, r, recapLater))
	r = ok(m.WithdrawFoundryRecap(ctx, juniper, r, recapLater))
	if r.World != "lantern-world" {
		t.Errorf("card writes dropped world: %+v", r)
	}
	writer, err := m.GetMember(ctx, juniper.Email)
	if err != nil {
		t.Fatal(err)
	}
	withoutFoundry := writer
	withoutFoundry.Tools = []string{"minecraft"}
	if err := m.ReplaceMember(ctx, writer, withoutFoundry); err != nil {
		t.Fatal(err)
	}
	if got := m.StoredFoundryRecap(RecapGroup); got.World != "lantern-world" {
		t.Errorf("ReplaceMember dropped world: %+v", got)
	}
	if err := m.DeleteMember(ctx, marlow.Email); err != nil {
		t.Fatal(err)
	}
	if got := m.StoredFoundryRecap(RecapGroup); got.World != "lantern-world" {
		t.Errorf("DeleteMember dropped world: %+v", got)
	}

	// Invalid world IDs are refused by both stores without writing or echoing the ID.
	for _, bad := range []string{
		" ", " lantern-world", "lantern-world ", "-leading", "Upper", "under_score",
		"has space", "a/b", "a..b", "é", strings.Repeat("a", 65), "bad\nworld",
	} {
		to := road
		to.World = bad
		if _, err := m.SetFoundryRecapGroup(ctx, craig, r, to, recapLater); !errors.Is(err, ErrInvalidWorld) || err.Error() != ErrInvalidWorld.Error() {
			t.Errorf("memory accepted or leaked %q: %v", bad, err)
		}
		d, bodies := fakeTable(t, func(string) (int, string) { return http.StatusOK, `{}` })
		if _, err := d.SetFoundryRecapGroup(ctx, craig, r, to, recapLater); !errors.Is(err, ErrInvalidWorld) || err.Error() != ErrInvalidWorld.Error() || len(*bodies) != 0 {
			t.Errorf("dynamo accepted, sent, or leaked %q: %v (%d requests)", bad, err, len(*bodies))
		}
	}

	// A corrupted DynamoDB item with an invalid world fails on read without echoing it.
	corrupt := strings.Replace(tableItem(t, withWorld), "lantern-world", "Bad_World", 1)
	dBad, _ := fakeTable(t, func(string) (int, string) { return http.StatusOK, corrupt })
	if _, err := dBad.GetFoundryRecap(ctx, RecapGroup); !errors.Is(err, ErrInvalidWorld) || strings.Contains(err.Error(), "Bad_World") {
		t.Errorf("corrupted item read: %v", err)
	}
}
