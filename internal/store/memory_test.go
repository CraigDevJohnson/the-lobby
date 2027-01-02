package store

import (
	"context"
	"errors"
	"slices"
	"testing"
)

// A Member's Let's Plan Soccer calendar is its own record: writing the
// Member again, as `site member add` does, keeps it, and removing the
// Member deletes it, stops the link and forgets their Google access.
func TestMemberRecordAndSoccerCalendar(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	_ = m.PutMember(ctx, Member{Email: "Player@Example.com", Tools: []string{"soccer"}})
	teams := []RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"311111", "111111"}}}
	if err := m.PutSoccer(ctx, Soccer{Email: "player@example.com", Teams: teams, Secret: "s1"}); err != nil {
		t.Fatal(err)
	}
	_ = m.PutSoccerLink(ctx, "s1", "player@example.com")
	teams[0].TeamIDs[0] = "changed"

	_ = m.PutMember(ctx, Member{Email: "player@example.com", Tools: []string{"soccer", "minecraft"}})
	s, err := m.GetSoccer(ctx, "PLAYER@example.com")
	if err != nil || s.Secret != "s1" || len(s.Teams) != 1 || s.Teams[0].TeamIDs[0] != "311111" {
		t.Fatalf("after member add: %+v, %v", s, err)
	}
	if email, err := m.SoccerLink(ctx, "s1"); err != nil || email != "player@example.com" {
		t.Fatalf("link: %q, %v", email, err)
	}

	_ = m.PutGoogle(ctx, Google{Email: "player@example.com", Account: "player@gmail.example", Token: "sealed", CalendarID: "primary"})
	if g, err := m.GetGoogle(ctx, "Player@example.com"); err != nil || g.Token != "sealed" {
		t.Fatalf("google: %+v, %v", g, err)
	}

	if err := m.DeleteMember(ctx, "player@example.com"); err != nil {
		t.Fatal(err)
	}
	if _, err := m.GetSoccer(ctx, "player@example.com"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("calendar left: %v", err)
	}
	if _, err := m.SoccerLink(ctx, "s1"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("link left: %v", err)
	}
	if _, err := m.GetGoogle(ctx, "player@example.com"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("google access left: %v", err)
	}
}

// The memory store refuses the Member writes DynamoDB's conditions refuse: a
// new Member where the address has a record, and a change to a record that
// was changed, removed or invited again since it was read.
func TestMemberWritesOnlyOverWhatWasRead(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	const email = "player@example.com"
	if err := m.CreateMember(ctx, Member{Email: "Player@Example.com", Tools: []string{"soccer"}, Generation: "first"}); err != nil {
		t.Fatal(err)
	}
	if err := m.CreateMember(ctx, Member{Email: email, Tools: []string{"minecraft"}, Generation: "second"}); !errors.Is(err, ErrConflict) {
		t.Fatalf("a new Member over a record: %v, want ErrConflict", err)
	}
	read, err := m.GetMember(ctx, email)
	if err != nil || read.Generation != "first" || len(read.Tools) != 1 || read.Tools[0] != "soccer" {
		t.Fatalf("after the refused add: %+v, %v", read, err)
	}
	changed := read
	changed.Tools = []string{"soccer", "foundry"}
	if err := m.ReplaceMember(ctx, read, changed); err != nil {
		t.Fatal(err)
	}
	if got, _ := m.GetMember(ctx, email); len(got.Tools) != 2 || got.Generation != "first" {
		t.Fatalf("after a change: %+v", got)
	}
	// The same change again was read before the first: the Tools it read
	// are gone, so it would put back what the first took away.
	stale := changed
	stale.Tools = []string{"soccer", "lobby-admin"}
	if err := m.ReplaceMember(ctx, read, stale); !errors.Is(err, ErrConflict) {
		t.Fatalf("a change over Tools changed since the read: %v, want ErrConflict", err)
	}
	if got, _ := m.GetMember(ctx, email); len(got.Tools) != 2 || got.Tools[1] != "foundry" {
		t.Fatalf("the refused change wrote: %+v", got)
	}
	read, changed = changed, read

	_ = m.DeleteMember(ctx, email)
	if err := m.ReplaceMember(ctx, read, changed); !errors.Is(err, ErrConflict) {
		t.Fatalf("a change to a removed Member: %v, want ErrConflict", err)
	}
	if _, err := m.GetMember(ctx, email); !errors.Is(err, ErrNotFound) {
		t.Fatalf("the change brought the Member back: %v", err)
	}
	_ = m.CreateMember(ctx, Member{Email: email, Tools: []string{"minecraft"}, Generation: "second"})
	if err := m.ReplaceMember(ctx, read, changed); !errors.Is(err, ErrConflict) {
		t.Fatalf("a change to a Member invited again: %v, want ErrConflict", err)
	}
	if got, _ := m.GetMember(ctx, email); got.Generation != "second" || len(got.Tools) != 1 || got.Tools[0] != "minecraft" {
		t.Fatalf("the change wrote over the new invitation: %+v", got)
	}

	// A record made before generations has none: it is changed as it is, and
	// not once the address has been invited again.
	const old = "old@example.com"
	_ = m.PutMember(ctx, Member{Email: old, Tools: []string{"soccer"}})
	before, _ := m.GetMember(ctx, old)
	after := before
	after.Tools = []string{"soccer", "foundry"}
	if err := m.ReplaceMember(ctx, before, after); err != nil {
		t.Fatal(err)
	}
	if got, _ := m.GetMember(ctx, old); len(got.Tools) != 2 || got.Generation != "" {
		t.Fatalf("after a change to a Member from before generations: %+v", got)
	}
	_ = m.PutMember(ctx, Member{Email: old, Tools: after.Tools, Generation: "second"})
	if err := m.ReplaceMember(ctx, after, after); !errors.Is(err, ErrConflict) {
		t.Fatalf("a change to a Member from before generations, invited again: %v, want ErrConflict", err)
	}

	// No Tools is what was read, whether they were read as nil or as empty,
	// as DynamoDB's item may hold none in either way.
	const bare = "bare@example.com"
	_ = m.PutMember(ctx, Member{Email: bare, Generation: "first"})
	none := Member{Email: bare, Tools: []string{}, Generation: "first"}
	given := Member{Email: bare, Tools: []string{"wish"}, Generation: "first"}
	if err := m.ReplaceMember(ctx, none, given); err != nil {
		t.Fatalf("a change to a Member with no Tools: %v", err)
	}
	if got, _ := m.GetMember(ctx, bare); !slices.Equal(got.Tools, []string{"wish"}) {
		t.Fatalf("after a change to a Member with no Tools: %+v", got)
	}
}

// Calendar settings and provider-driven deletes are compare-and-set
// operations on the connection that was read. A deleted item stays absent,
// and reconnecting with the same sealed credential still has a new identity
// that an older request cannot update or delete.
func TestConnectionMutationsOnlyChangeTheConnectionTheyRead(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	_ = m.PutMember(ctx, Member{Email: "player@example.com", Tools: []string{"soccer"}})

	g := Google{Email: "player@example.com", Account: "player@gmail.example", Token: "sealed", CalendarID: "primary", ConnectionID: "google-1"}
	_ = m.PutGoogle(ctx, g)
	if err := m.UpdateGoogleCalendar(ctx, g, "family"); err != nil {
		t.Fatal(err)
	}
	liveGoogle, _ := m.GetGoogle(ctx, g.Email)
	if liveGoogle.CalendarID != "family" || liveGoogle.Token != g.Token || liveGoogle.ConnectionID != g.ConnectionID {
		t.Fatalf("updated Google connection: %+v", liveGoogle)
	}
	if err := m.DeleteGoogleConnection(ctx, g); err != nil {
		t.Fatalf("Google delete of the connection read: %v", err)
	}
	if err := m.UpdateGoogleCalendar(ctx, g, "old"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Google update after disconnect: %v, want ErrNotFound", err)
	}
	if _, err := m.GetGoogle(ctx, g.Email); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Google update recreated the connection: %v", err)
	}
	newGoogle := g
	newGoogle.ConnectionID, newGoogle.CalendarID = "google-2", "new"
	_ = m.PutGoogle(ctx, newGoogle)
	if err := m.UpdateGoogleCalendar(ctx, g, "old"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Google update after reconnect: %v, want ErrNotFound", err)
	}
	if err := m.DeleteGoogleConnection(ctx, g); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Google delete after reconnect: %v, want ErrNotFound", err)
	}
	if liveGoogle, _ = m.GetGoogle(ctx, g.Email); liveGoogle.ConnectionID != "google-2" || liveGoogle.CalendarID != "new" {
		t.Fatalf("older Google request changed the new connection: %+v", liveGoogle)
	}

	c := ICloud{Email: "player@example.com", Account: "player@icloud.example", Password: "sealed", Home: "home", CalendarID: "family", ConnectionID: "icloud-1", Daily: true,
		Written: []string{"game-101@soccer.example"}, Times: map[string]GameTime{"game-101@soccer.example": {Start: "20261121T191500", Field: "Field 3"}}}
	_ = m.PutICloud(ctx, c)
	if err := m.UpdateICloudCalendar(ctx, c, "home"); err != nil {
		t.Fatal(err)
	}
	liveICloud, _ := m.GetICloud(ctx, c.Email)
	if liveICloud.CalendarID != "family" || !liveICloud.Daily || len(liveICloud.Written) != 1 || len(liveICloud.Times) != 1 || liveICloud.Password != c.Password || liveICloud.ConnectionID != c.ConnectionID {
		t.Fatalf("updated iCloud connection: %+v", liveICloud)
	}
	if err := m.UpdateICloudDailySwitch(ctx, liveICloud, false, liveICloud.CalendarID); err != nil {
		t.Fatal(err)
	}
	if liveICloud, _ = m.GetICloud(ctx, c.Email); liveICloud.Daily {
		t.Fatalf("daily switch stayed on: %+v", liveICloud)
	}
	_ = m.DeleteICloud(ctx, c.Email)
	if err := m.UpdateICloudCalendar(ctx, c, "old"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("iCloud update after disconnect: %v, want ErrNotFound", err)
	}
	if err := m.UpdateICloudDailySwitch(ctx, c, true, "old"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("iCloud switch after disconnect: %v, want ErrNotFound", err)
	}
	if _, err := m.GetICloud(ctx, c.Email); !errors.Is(err, ErrNotFound) {
		t.Fatalf("iCloud update recreated the connection: %v", err)
	}
	newICloud := c
	newICloud.ConnectionID, newICloud.CalendarID, newICloud.Daily, newICloud.Written, newICloud.Times = "icloud-2", "new", false, nil, nil
	_ = m.PutICloud(ctx, newICloud)
	if err := m.UpdateICloudCalendar(ctx, c, "old"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("iCloud update after reconnect: %v, want ErrNotFound", err)
	}
	if err := m.UpdateICloudDailySwitch(ctx, c, true, "old"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("iCloud switch after reconnect: %v, want ErrNotFound", err)
	}
	if err := m.DeleteICloudConnection(ctx, c); !errors.Is(err, ErrNotFound) {
		t.Fatalf("iCloud delete after reconnect: %v, want ErrNotFound", err)
	}
	if liveICloud, _ = m.GetICloud(ctx, c.Email); liveICloud.ConnectionID != "icloud-2" || liveICloud.CalendarID != "new" || liveICloud.Daily {
		t.Fatalf("older iCloud request changed the new connection: %+v", liveICloud)
	}
}

// The daily iCloud update saves its switch, its list and each game's time
// and field only onto the connection it read: once the Member has turned the
// switch off, connected again, picked another calendar or disconnected,
// nothing is changed.
func TestUpdateICloudDailyOnlyOnTheSameConnection(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	const one, two = "game-101@soccer.example", "game-102@soccer.example"
	first := GameTime{Start: "20261121T191500", Field: "Field 3"}
	written, times := []string{one}, map[string]GameTime{one: first}
	read := ICloud{Email: "player@example.com", Account: "player@icloud.example", Password: "sealed", Home: "home", CalendarID: "family", Daily: true, Written: written, Times: times}
	for _, email := range []string{"player@example.com", "other@example.com"} {
		_ = m.PutMember(ctx, Member{Email: email, Tools: []string{"soccer"}})
	}
	_ = m.PutICloud(ctx, read)
	_ = m.PutICloud(ctx, ICloud{Email: "other@example.com", Password: "sealed-2"})
	// What was given to the store is its own copy, as with DynamoDB.
	written[0], times[one] = "changed", GameTime{Start: "changed"}

	all, err := m.ListICloud(ctx)
	if err != nil || len(all) != 2 || all[0].Email != "other@example.com" || all[0].Times != nil || !all[1].Daily || len(all[1].Written) != 1 || all[1].Written[0] != one ||
		len(all[1].Times) != 1 || all[1].Times[one] != first {
		t.Fatalf("list: %+v, %v", all, err)
	}

	second := GameTime{Start: "20261128T181500", Field: "Field 1"}
	update := all[1]
	update.Written = append(update.Written, two)
	update.Times[two] = second
	update.Account, update.Home = "never saved", "never saved"
	// What a list answered is a copy too: changing it changed nothing kept.
	if got, _ := m.GetICloud(ctx, "player@example.com"); len(got.Written) != 1 || len(got.Times) != 1 {
		t.Fatalf("changing what the list answered changed what is kept: %+v", got)
	}
	if err := m.UpdateICloudDaily(ctx, update); err != nil {
		t.Fatal(err)
	}
	// Nor does the update keep the caller's own map.
	update.Times[two] = GameTime{Start: "changed"}
	got, _ := m.GetICloud(ctx, "player@example.com")
	if len(got.Written) != 2 || !got.Daily || got.Account != "player@icloud.example" || got.Home != "home" || len(got.Times) != 2 || got.Times[one] != first || got.Times[two] != second {
		t.Fatalf("after the update: %+v", got)
	}
	// And what a read answered can be changed without changing what is kept.
	got.Times[one] = GameTime{Start: "changed"}
	if again, _ := m.GetICloud(ctx, "player@example.com"); again.Times[one] != first {
		t.Fatalf("changing what a read answered changed what is kept: %+v", again)
	}
	got.Times[one] = first

	// Turned off while the run was on them: the update doesn't turn it back
	// on, and the list stays as it was.
	off := got
	off.Daily = false
	_ = m.PutICloud(ctx, off)
	update.Written = append(update.Written, "game-103@soccer.example")
	if err := m.UpdateICloudDaily(ctx, update); !errors.Is(err, ErrNotFound) {
		t.Fatalf("turned off: %v, want ErrNotFound", err)
	}
	if got, _ := m.GetICloud(ctx, "player@example.com"); got.Daily || len(got.Written) != 2 || got.Times[two] != second {
		t.Fatalf("turned off: the update still wrote: %+v", got)
	}

	// Connected again, so a new sealed password; then another calendar.
	for _, now := range []ICloud{
		{Email: "player@example.com", Password: "sealed again", CalendarID: "family"},
		{Email: "player@example.com", Password: "sealed", CalendarID: "family", ConnectionID: "another connection"},
		{Email: "player@example.com", Password: "sealed", CalendarID: "home"},
	} {
		_ = m.PutICloud(ctx, now)
		if err := m.UpdateICloudDaily(ctx, update); !errors.Is(err, ErrNotFound) {
			t.Fatalf("onto %+v: %v, want ErrNotFound", now, err)
		}
		if got, _ := m.GetICloud(ctx, "player@example.com"); got.Daily || got.Written != nil || got.Times != nil || got.Password != now.Password || got.CalendarID != now.CalendarID {
			t.Fatalf("onto %+v: the update still wrote: %+v", now, got)
		}
	}
	// Disconnected: the update doesn't bring the connection back.
	_ = m.DeleteICloud(ctx, "player@example.com")
	if err := m.UpdateICloudDaily(ctx, update); !errors.Is(err, ErrNotFound) {
		t.Fatalf("disconnected: %v, want ErrNotFound", err)
	}
	if _, err := m.GetICloud(ctx, "player@example.com"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("disconnected: the update brought the connection back: %v", err)
	}
}

// A removal that names a grant leaves a Member who holds it alone, marked
// for removal already or not: nothing is marked or deleted, and the answer is
// ErrConflict. One who doesn't hold it is removed as by any removal.
func TestDeleteMemberLeavesAMemberWhoHoldsTheGrantItNames(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	const deputy, kid = "deputy@example.com", "kid@example.com"
	_ = m.PutMember(ctx, Member{Email: deputy, Tools: []string{"soccer", "lobby-admin"}, Generation: "first"})
	_ = m.PutSoccer(ctx, Soccer{Email: deputy, Secret: "s1"})
	_ = m.PutSoccerLink(ctx, "s1", deputy)
	if err := m.DeleteMember(ctx, deputy, "lobby-admin"); !errors.Is(err, ErrConflict) {
		t.Fatalf("removing a Member who holds the grant: %v, want ErrConflict", err)
	}
	if got, err := m.GetMember(ctx, deputy); err != nil || !slices.Equal(got.Tools, []string{"soccer", "lobby-admin"}) {
		t.Fatalf("their record after the refusal: %+v, %v", got, err)
	}
	if email, err := m.SoccerLink(ctx, "s1"); err != nil || email != deputy {
		t.Fatalf("their Member link after the refusal: %q, %v", email, err)
	}

	m.FailCleanup(errors.New("stopped"))
	_ = m.DeleteMember(ctx, deputy)
	m.FailCleanup(nil)
	if err := m.DeleteMember(ctx, deputy, "lobby-admin"); !errors.Is(err, ErrConflict) {
		t.Fatalf("finishing the removal of a Member who holds the grant: %v, want ErrConflict", err)
	}
	if _, err := m.GetMember(ctx, deputy); !errors.Is(err, ErrRemoving) {
		t.Fatalf("after the refusal: %v, want still being removed", err)
	}
	if err := m.DeleteMember(ctx, deputy); err != nil {
		t.Fatal(err)
	}
	if _, err := m.GetMember(ctx, deputy); !errors.Is(err, ErrNotFound) || errors.Is(err, ErrRemoving) {
		t.Fatalf("after a removal that names no grant: %v, want gone", err)
	}

	_ = m.PutMember(ctx, Member{Email: kid, Tools: []string{"wish"}, Generation: "first"})
	if err := m.DeleteMember(ctx, kid, "lobby-admin"); err != nil {
		t.Fatalf("removing a Member who doesn't hold the grant: %v", err)
	}
	if _, err := m.GetMember(ctx, kid); !errors.Is(err, ErrNotFound) {
		t.Fatalf("after their removal: %v, want gone", err)
	}
	if err := m.DeleteMember(ctx, "nobody@example.com", "lobby-admin"); err != nil {
		t.Fatalf("removing an address with no record: %v", err)
	}
}

// The memory store keeps a removal's mark as DynamoDB does. A removal that
// fails once the Member is marked leaves them listed and without access: the
// list says they are being removed, and that nobody else is, GetMember
// answers ErrRemoving, which is an ErrNotFound, the address can't be added, a
// change to the record can't take the mark off, and none of the records the
// removal deletes can be written. Removing again finishes, and the address
// added after that starts with nothing of the old Member's.
func TestARemovalThatFailsPartWayIsFinishedByRemovingAgain(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	const email = "player@example.com"
	// A Member from before generations, with every record a removal deletes.
	_ = m.PutMember(ctx, Member{Email: email, Tools: []string{"soccer"}})
	soccer := Soccer{Email: email, Secret: "s1", Teams: []RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"111111"}}}}
	google := Google{Email: email, Token: "sealed-token", CalendarID: "primary", ConnectionID: "google-1"}
	icloud := ICloud{Email: email, Password: "sealed-password", ConnectionID: "icloud-1"}
	for name, err := range map[string]error{
		"soccer": m.PutSoccer(ctx, soccer), "link": m.PutSoccerLink(ctx, "s1", email), "google": m.PutGoogle(ctx, google), "icloud": m.PutICloud(ctx, icloud),
	} {
		if err != nil {
			t.Fatalf("%s for a Member from before generations: %v", name, err)
		}
	}
	read, _ := m.GetMember(ctx, email)
	_ = m.PutMember(ctx, Member{Email: "stays@example.com", Generation: "first"})

	failed := errors.New("the table stopped answering")
	m.FailCleanup(failed)
	if err := m.DeleteMember(ctx, "Player@Example.com"); !errors.Is(err, failed) {
		t.Fatalf("the removal: %v, want its cleanup's failure", err)
	}
	if _, err := m.GetMember(ctx, email); !errors.Is(err, ErrRemoving) || !errors.Is(err, ErrNotFound) {
		t.Fatalf("the Member being removed: %v, want ErrRemoving, an ErrNotFound", err)
	}
	marked, _ := m.ListMembers(ctx)
	if len(marked) != 2 || marked[0].Email != email || !marked[0].Removing || marked[1].Removing {
		t.Fatalf("the Owner's list: %+v, want only %s being removed", marked, email)
	}
	if err := m.CreateMember(ctx, Member{Email: email, Tools: []string{"minecraft"}, Generation: "second"}); !errors.Is(err, ErrConflict) {
		t.Fatalf("adding the address meanwhile: %v, want ErrConflict", err)
	}
	changed := read
	changed.Tools = []string{"soccer", "foundry"}
	if err := m.ReplaceMember(ctx, read, changed); !errors.Is(err, ErrConflict) {
		t.Fatalf("a change to the Member meanwhile: %v, want ErrConflict", err)
	}
	if _, err := m.GetMember(ctx, email); !errors.Is(err, ErrRemoving) {
		t.Fatalf("the change took the mark off: %v", err)
	}
	// What a request already on its way would write now.
	late := Soccer{Email: email, Secret: "s2"}
	for name, err := range map[string]error{
		"soccer": m.PutSoccer(ctx, late), "link": m.PutSoccerLink(ctx, "s2", email),
		"google": m.PutGoogle(ctx, Google{Email: email, Token: "late", ConnectionID: "google-2"}),
		"icloud": m.PutICloud(ctx, ICloud{Email: email, Password: "late", ConnectionID: "icloud-2"}),
	} {
		if !errors.Is(err, ErrNotFound) {
			t.Errorf("a late %s write: %v, want ErrNotFound", name, err)
		}
	}
	if s, _ := m.GetSoccer(ctx, email); s.Secret != "s1" {
		t.Errorf("the late write changed the calendar: %+v", s)
	}
	if _, err := m.SoccerLink(ctx, "s2"); !errors.Is(err, ErrNotFound) {
		t.Errorf("the late write made a Member link: %v", err)
	}
	if g, _ := m.GetGoogle(ctx, email); g.ConnectionID != "google-1" {
		t.Errorf("the late write changed the Google connection: %+v", g)
	}
	if c, _ := m.GetICloud(ctx, email); c.ConnectionID != "icloud-1" {
		t.Errorf("the late write changed the iCloud connection: %+v", c)
	}

	m.FailCleanup(nil)
	if err := m.DeleteMember(ctx, email); err != nil {
		t.Fatalf("removing again: %v", err)
	}
	if all, _ := m.ListMembers(ctx); len(all) != 1 || all[0].Email != "stays@example.com" {
		t.Fatalf("the Owner's list after removing again: %+v", all)
	}
	// Written from what the list said during the removal, the new record is
	// still not one being removed.
	again := marked[0]
	again.Generation = "second"
	if err := m.CreateMember(ctx, again); err != nil {
		t.Fatalf("adding the address once the removal finished: %v", err)
	}
	if all, _ := m.ListMembers(ctx); len(all) != 2 || all[0].Email != email || all[0].Removing {
		t.Errorf("the address added again: %+v, want nobody being removed", all)
	}
	if got, err := m.GetMember(ctx, email); err != nil || got.Generation != "second" || got.Removing {
		t.Errorf("the address added again: %+v, %v", got, err)
	}
	_, soccerErr := m.GetSoccer(ctx, email)
	_, linkErr := m.SoccerLink(ctx, "s1")
	_, googleErr := m.GetGoogle(ctx, email)
	_, icloudErr := m.GetICloud(ctx, email)
	for name, err := range map[string]error{"soccer": soccerErr, "link": linkErr, "google": googleErr, "icloud": icloudErr} {
		if !errors.Is(err, ErrNotFound) {
			t.Errorf("the new Member has the old one's %s record: %v", name, err)
		}
	}

	// And none of them is written for an address that was never a Member's.
	if err := m.PutGoogle(ctx, Google{Email: "nobody@example.com", Token: "sealed"}); !errors.Is(err, ErrNotFound) {
		t.Errorf("a Google connection for no Member: %v, want ErrNotFound", err)
	}
}

func TestGoogleDailyProgressIsBoundToItsSettingsAndRevision(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	g := Google{Email: "player@example.com", Account: "player@google.example", Token: "sealed", CalendarID: "primary"}
	_ = m.PutMember(ctx, Member{Email: g.Email})
	_ = m.PutGoogle(ctx, g)
	if err := m.UpdateGoogleDailySwitch(ctx, g, true, "games"); err != nil {
		t.Fatal(err)
	}
	all, err := m.ListGoogle(ctx)
	if err != nil || len(all) != 1 || !all[0].Daily || all[0].CalendarID != "games" || all[0].DailyRevision != 1 {
		t.Fatalf("after opt-in: %+v, %v", all, err)
	}
	add := all[0]
	add.Written = []string{"abc123"}
	add.Times = map[string]GameTime{"abc123": {Start: "20261121T191500", Field: "Field 3"}}
	if err := m.UpdateGoogleDaily(ctx, add); err != nil {
		t.Fatal(err)
	}
	add.Written[0] = "changed"
	add.Times["abc123"] = GameTime{}
	if err := m.UpdateGoogleDaily(ctx, all[0]); !errors.Is(err, ErrNotFound) {
		t.Fatalf("stale run: %v", err)
	}
	saved, _ := m.GetGoogle(ctx, g.Email)
	if saved.DailyRevision != 2 || len(saved.Written) != 1 || saved.Written[0] != "abc123" || saved.Times["abc123"].Field != "Field 3" {
		t.Fatalf("saved: %+v", saved)
	}
	if err := m.UpdateGoogleDailySwitch(ctx, saved, false, ""); err != nil {
		t.Fatal(err)
	}
	off, _ := m.GetGoogle(ctx, g.Email)
	if off.Daily || off.Times["abc123"].Field != "Field 3" || off.CalendarID != "games" {
		t.Fatalf("turning off discarded the selected calendar or progress: %+v", off)
	}
	if err := m.UpdateGoogleDailySwitch(ctx, off, true, "games"); err != nil {
		t.Fatal(err)
	}
	if err := m.UpdateGoogleDaily(ctx, saved); !errors.Is(err, ErrNotFound) {
		t.Fatalf("stale run after off and on: %v", err)
	}
	current, _ := m.GetGoogle(ctx, g.Email)
	if err := m.UpdateGoogleDailySwitch(ctx, current, true, "family"); err != nil {
		t.Fatal(err)
	}
	newCalendar, _ := m.GetGoogle(ctx, g.Email)
	if !newCalendar.Daily || newCalendar.CalendarID != "family" || len(newCalendar.Written) != 0 || len(newCalendar.Times) != 0 {
		t.Fatalf("after changing destination: %+v", newCalendar)
	}
	if err := m.UpdateGoogleDaily(ctx, current); !errors.Is(err, ErrNotFound) {
		t.Fatalf("stale destination: %v", err)
	}
	_ = m.DeleteGoogleConnection(ctx, newCalendar)
	if err := m.UpdateGoogleDaily(ctx, newCalendar); !errors.Is(err, ErrNotFound) {
		t.Fatalf("disconnected: %v", err)
	}
	reconnected := newCalendar
	reconnected.ConnectionID = "second"
	_ = m.PutGoogle(ctx, reconnected)
	if err := m.UpdateGoogleDaily(ctx, newCalendar); !errors.Is(err, ErrNotFound) {
		t.Fatalf("reconnected: %v", err)
	}
}

func TestFollowsRequireTheSameSoccerSnapshot(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	was := Soccer{Email: "player@example.com", Teams: []RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"111111"}}}, Secret: "first"}
	next := []RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"222222", "111111"}}}
	_ = m.PutMember(ctx, Member{Email: was.Email})
	_ = m.PutSoccer(ctx, was)
	if err := m.UpdateSoccerTeams(ctx, was, next); err != nil {
		t.Fatal(err)
	}
	got, _ := m.GetSoccer(ctx, was.Email)
	if got.Secret != "first" || len(got.Teams) != 1 || len(got.Teams[0].TeamIDs) != 2 || got.Teams[0].TeamIDs[0] != "222222" {
		t.Fatalf("updated: %+v", got)
	}
	for _, changed := range []Soccer{
		got,
		{Email: was.Email, Teams: nil, Secret: was.Secret},
		{Email: was.Email, Teams: was.Teams, Secret: "second"},
	} {
		_ = m.PutSoccer(ctx, changed)
		if err := m.UpdateSoccerTeams(ctx, was, next); !errors.Is(err, ErrNotFound) {
			t.Errorf("overwrote a changed calendar: %v", err)
		}
	}
	_ = m.PutSoccer(ctx, was)
	m.FailCleanup(errors.New("cleanup interrupted"))
	_ = m.DeleteMember(ctx, was.Email)
	if err := m.UpdateSoccerTeams(ctx, was, next); !errors.Is(err, ErrNotFound) {
		t.Fatalf("during member removal: %v", err)
	}
}

func TestNewTeamsAndLegacyLinkRevocation(t *testing.T) {
	ctx := context.Background()
	m := NewMemory()
	empty := Soccer{Email: "player@example.com"}
	teams := []RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"111111"}}}
	if err := m.UpdateSoccerTeams(ctx, empty, teams); !errors.Is(err, ErrNotFound) {
		t.Fatalf("first teams without a member: %v", err)
	}
	_ = m.PutMember(ctx, Member{Email: empty.Email})
	if err := m.UpdateSoccerTeams(ctx, empty, teams); err != nil {
		t.Fatal(err)
	}
	if err := m.UpdateSoccerTeams(ctx, empty, nil); !errors.Is(err, ErrNotFound) {
		t.Fatalf("stale empty snapshot: %v", err)
	}
	current, err := m.GetSoccer(ctx, empty.Email)
	if err != nil || current.Email != empty.Email || current.Secret != "" || len(current.Teams) != 1 {
		t.Fatalf("new calendar: %+v, %v", current, err)
	}
	current.Secret = "legacy"
	_ = m.PutSoccer(ctx, current)
	_ = m.PutSoccerLink(ctx, current.Secret, current.Email)
	latest := []RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"222222", "111111"}}}
	if err := m.UpdateSoccerTeams(ctx, current, latest); err != nil {
		t.Fatal(err)
	}
	if err := m.RevokeSoccerLink(ctx, current); err != nil {
		t.Fatal(err)
	}
	got, _ := m.GetSoccer(ctx, current.Email)
	if got.Secret != "" || len(got.Teams) != 1 || got.Teams[0].TeamIDs[0] != "222222" {
		t.Fatalf("revoking overwrote saved teams: %+v", got)
	}
	if _, err := m.SoccerLink(ctx, current.Secret); !errors.Is(err, ErrNotFound) {
		t.Fatalf("revoked lookup: %v", err)
	}
	if err := m.UpdateSoccerTeams(ctx, current, latest); !errors.Is(err, ErrNotFound) {
		t.Fatalf("stale edit restored a revoked link: %v", err)
	}
	if err := m.UpdateSoccerTeams(ctx, got, nil); err != nil {
		t.Fatalf("edit after revocation: %v", err)
	}
}
