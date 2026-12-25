package store

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"
)

// Every address and note here is invented.
func noteEditor() NoteEditor {
	return NoteEditor{Email: "ann@example.test", Generation: "g1", Need: []string{"minecraft"}}
}

func noteMemory(t *testing.T) *Memory {
	t.Helper()
	m := NewMemory()
	if err := m.PutMember(context.Background(), Member{Email: "ann@example.test", Tools: []string{"minecraft"}, Generation: "g1"}); err != nil {
		t.Fatal(err)
	}
	return m
}

var noteTime = time.Date(2026, 12, 20, 3, 10, 0, 0, time.UTC)

func someNote() MinecraftNote {
	return MinecraftNote{World: "survival", Changed: "The bridge has two pillars.", Next: "Build the third.", By: "ann@example.test", WrittenAt: noteTime}
}

// A note is held to the revision its writer read, and a withdrawal moves the
// revision on, so a writer from before it can't put a note back.
func TestMemoryNotesAreHeldToRevisions(t *testing.T) {
	ctx, m := context.Background(), noteMemory(t)
	if n, err := m.GetMinecraftNote(ctx, "survival"); err != nil || n != (MinecraftNote{World: "survival"}) {
		t.Fatalf("a World with no note: %+v %v", n, err)
	}
	want := someNote()
	want.Set, want.Revision = true, 1
	if got, err := m.SaveMinecraftNote(ctx, noteEditor(), someNote()); err != nil || got != want {
		t.Fatalf("the first note: %+v %v", got, err)
	}
	if _, err := m.SaveMinecraftNote(ctx, noteEditor(), someNote()); !errors.Is(err, ErrConflict) {
		t.Errorf("a second first note: %v", err)
	}
	next := someNote()
	next.Changed, next.Next, next.Revision = "The bridge is finished.", "", 1
	if got, err := m.SaveMinecraftNote(ctx, noteEditor(), next); err != nil || got.Revision != 2 || got.Changed != next.Changed || got.Next != "" {
		t.Fatalf("the next note: %+v %v", got, err)
	}
	if _, err := m.WithdrawMinecraftNote(ctx, noteEditor(), "survival", 1); !errors.Is(err, ErrConflict) {
		t.Errorf("a withdrawal of an older note: %v", err)
	}
	if n, _ := m.GetMinecraftNote(ctx, "survival"); n.Changed != next.Changed {
		t.Errorf("a refused write changed the note: %+v", n)
	}
	gone := MinecraftNote{World: "survival", Revision: 3}
	if got, err := m.WithdrawMinecraftNote(ctx, noteEditor(), "survival", 2); err != nil || got != gone {
		t.Fatalf("the withdrawal keeps the note: %+v %v", got, err)
	}
	for _, revision := range []int64{0, 1, 2} {
		stale := someNote()
		stale.Revision = revision
		if _, err := m.SaveMinecraftNote(ctx, noteEditor(), stale); !errors.Is(err, ErrConflict) {
			t.Errorf("a save from revision %d after the withdrawal: %v", revision, err)
		}
	}
	if n, _ := m.GetMinecraftNote(ctx, "survival"); n != gone {
		t.Errorf("after the stale saves: %+v", n)
	}
	again := someNote()
	again.Revision = 3
	if got, err := m.SaveMinecraftNote(ctx, noteEditor(), again); err != nil || got.Revision != 4 {
		t.Errorf("a note at the revision the withdrawal left: %+v %v", got, err)
	}
	if n, _ := m.GetMinecraftNote(ctx, "creative"); n != (MinecraftNote{World: "creative"}) {
		t.Errorf("another World: %+v", n)
	}
}

func TestMemoryNoteWritesHoldToTheMembership(t *testing.T) {
	ctx, m := context.Background(), noteMemory(t)
	for name, by := range map[string]NoteEditor{
		"another generation": {Email: "ann@example.test", Generation: "g0", Need: []string{"minecraft"}},
		"a grant not held":   {Email: "ann@example.test", Generation: "g1", Need: []string{"minecraft-admin"}},
		"no such Member":     {Email: "nobody@example.test", Generation: "g1", Need: []string{"minecraft"}},
	} {
		if _, err := m.SaveMinecraftNote(ctx, by, someNote()); !errors.Is(err, ErrAccessChanged) {
			t.Errorf("save, %s: %v", name, err)
		}
		if _, err := m.WithdrawMinecraftNote(ctx, by, "survival", 0); !errors.Is(err, ErrAccessChanged) {
			t.Errorf("withdraw, %s: %v", name, err)
		}
	}
	if n, _ := m.GetMinecraftNote(ctx, "survival"); n != (MinecraftNote{World: "survival"}) {
		t.Errorf("a refused write left something: %+v", n)
	}
}

// The record is mcnote#<world>, its write rides on the Member's own condition,
// and a withdrawal leaves nothing of the note or its writer in it.
func TestDynamoNoteIsOneConditionalRecord(t *testing.T) {
	status, body := http.StatusOK, `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
	ctx := context.Background()
	type put struct {
		Item                      map[string]map[string]any
		ConditionExpression       string
		ExpressionAttributeValues map[string]map[string]string
	}
	sent := func(i int) put {
		t.Helper()
		var all struct {
			TransactItems []struct {
				Update *struct {
					Key                       map[string]map[string]string
					ExpressionAttributeValues map[string]map[string]string
				}
				Put *put
			}
		}
		if err := json.Unmarshal([]byte((*bodies)[i]), &all); err != nil || len(all.TransactItems) != 2 {
			t.Fatalf("sent %s: %v", (*bodies)[i], err)
		}
		fence, record := all.TransactItems[0].Update, all.TransactItems[1].Put
		if fence == nil || record == nil || fence.Key["id"]["S"] != "member#ann@example.test" ||
			fence.ExpressionAttributeValues[":generation"]["S"] != "g1" || fence.ExpressionAttributeValues[":grant0"]["S"] != "minecraft" {
			t.Fatalf("the transaction is the Member's fence and the note: %s", (*bodies)[i])
		}
		return *record
	}

	saved, err := d.SaveMinecraftNote(ctx, noteEditor(), someNote())
	if err != nil || saved.Revision != 1 || !saved.Set {
		t.Fatalf("the first note: %+v %v", saved, err)
	}
	first := sent(0)
	if it := first.Item; it["id"]["S"] != "mcnote#survival" || it["kind"]["S"] != "mcnote" || it["world"]["S"] != "survival" ||
		it["changed"]["S"] != "The bridge has two pillars." || it["next"]["S"] != "Build the third." || it["by"]["S"] != "ann@example.test" ||
		it["written_at"]["S"] != "2026-12-20T03:10:00Z" || it["set"]["BOOL"] != true || it["revision"]["N"] != "1" || len(it) != 9 {
		t.Errorf("the record %v", it)
	}
	if first.ConditionExpression != "attribute_not_exists(#id)" {
		t.Errorf("a first note is held to there being no record: %+v", first)
	}
	if _, err := d.SaveMinecraftNote(ctx, noteEditor(), saved); err != nil {
		t.Fatal(err)
	}
	if next := sent(1); next.ConditionExpression != "#revision = :revision" || next.ExpressionAttributeValues[":revision"]["N"] != "1" || next.Item["revision"]["N"] != "2" {
		t.Errorf("the next note names the revision read: %+v", next)
	}
	if _, err := d.WithdrawMinecraftNote(ctx, noteEditor(), "survival", 2); err != nil {
		t.Fatal(err)
	}
	gone := sent(2)
	if gone.ExpressionAttributeValues[":revision"]["N"] != "2" || gone.Item["revision"]["N"] != "3" || gone.Item["set"]["BOOL"] != false || len(gone.Item) != 5 {
		t.Errorf("a withdrawal leaves the revision and nothing of the note: %+v", gone)
	}

	canceled := func(member, note string) string {
		return `{"__type":"com.amazonaws.dynamodb.v20120810#TransactionCanceledException","Message":"Transaction cancelled","CancellationReasons":[{"Code":"` + member + `"},{"Code":"` + note + `"}]}`
	}
	status = http.StatusBadRequest
	for _, c := range []struct {
		member, note string
		want         error
	}{
		{"ConditionalCheckFailed", "None", ErrAccessChanged},
		{"None", "ConditionalCheckFailed", ErrConflict},
	} {
		body = canceled(c.member, c.note)
		if _, err := d.SaveMinecraftNote(ctx, noteEditor(), someNote()); !errors.Is(err, c.want) {
			t.Errorf("a save refused with %s, %s: %v", c.member, c.note, err)
		}
		if _, err := d.WithdrawMinecraftNote(ctx, noteEditor(), "survival", 4); !errors.Is(err, c.want) {
			t.Errorf("a withdrawal refused with %s, %s: %v", c.member, c.note, err)
		}
	}
	body = canceled("TransactionConflict", "None")
	if _, err := d.SaveMinecraftNote(ctx, noteEditor(), someNote()); err == nil || errors.Is(err, ErrConflict) || errors.Is(err, ErrAccessChanged) {
		t.Errorf("another write at the same moment is a failure, not a verdict: %v", err)
	}
}

func TestDynamoNoteIsReadWithAConsistentReadOfItsOwnKey(t *testing.T) {
	status, body := http.StatusOK, `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
	ctx := context.Background()
	if n, err := d.GetMinecraftNote(ctx, "survival"); err != nil || n != (MinecraftNote{World: "survival"}) {
		t.Fatalf("no record: %+v %v", n, err)
	}
	var sent struct {
		Key            map[string]map[string]string
		ConsistentRead bool
	}
	if err := json.Unmarshal([]byte((*bodies)[0]), &sent); err != nil || sent.Key["id"]["S"] != "mcnote#survival" || !sent.ConsistentRead {
		t.Errorf("read %s", (*bodies)[0])
	}
	body = `{"Item":{"id":{"S":"mcnote#survival"},"kind":{"S":"mcnote"},"world":{"S":"survival"},"set":{"BOOL":true},"changed":{"S":"The bridge has two pillars."},"next":{"S":"Build the third."},"by":{"S":"ann@example.test"},"written_at":{"S":"2026-12-20T03:10:00Z"},"revision":{"N":"7"}}}`
	want := someNote()
	want.Set, want.Revision = true, 7
	if n, err := d.GetMinecraftNote(ctx, "survival"); err != nil || n != want {
		t.Errorf("read %+v %v, want %+v", n, err, want)
	}
	body = `{"Item":{"id":{"S":"mcnote#survival"},"world":{"S":"survival"},"set":{"BOOL":true},"written_at":{"S":"not a time"},"revision":{"N":"7"}}}`
	if _, err := d.GetMinecraftNote(ctx, "survival"); err == nil {
		t.Error("a time that is no time was read as a note's")
	}
	status, body = http.StatusInternalServerError, serverError
	if _, err := d.GetMinecraftNote(ctx, "survival"); err == nil || errors.Is(err, ErrNotFound) {
		t.Errorf("a failed read is a failure, not a World without a note: %v", err)
	}
}
