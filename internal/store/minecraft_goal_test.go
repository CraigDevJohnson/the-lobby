package store

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"
)

func goalEditor() GoalEditor {
	return GoalEditor{Email: "admin@example.test", Generation: "g1", Need: []string{"minecraft-admin"}}
}

func goalMemory(t *testing.T) *Memory {
	t.Helper()
	m := NewMemory()
	if err := m.PutMember(context.Background(), Member{Email: "admin@example.test", Tools: []string{"minecraft-admin"}, Generation: "g1"}); err != nil {
		t.Fatal(err)
	}
	return m
}

var goalStart = time.Date(2026, 12, 20, 3, 10, 0, 0, time.UTC)

func someGoal() MinecraftGoal {
	return MinecraftGoal{World: "survival", Counter: "diamond_ore", Target: 200, EndDate: "2027-01-02", StartedAt: goalStart, Leaderboard: true}
}

// A goal is held to the revision its writer read, and a clear moves the
// revision on, so a writer from before a clear and a new goal is refused.
func TestMemoryGoalsAreHeldToRevisions(t *testing.T) {
	ctx, m := context.Background(), goalMemory(t)
	if g, err := m.GetMinecraftGoal(ctx, "survival"); err != nil || g.Set || g.Revision != 0 || g.World != "survival" {
		t.Fatalf("a World with no goal: %+v %v", g, err)
	}
	saved, err := m.SaveMinecraftGoal(ctx, goalEditor(), someGoal())
	if err != nil || !saved.Set || saved.Revision != 1 {
		t.Fatalf("create: %+v %v", saved, err)
	}
	if _, err := m.SaveMinecraftGoal(ctx, goalEditor(), someGoal()); !errors.Is(err, ErrConflict) {
		t.Errorf("a second create at revision 0: %v", err)
	}
	edited := saved
	edited.Target = 300
	if got, err := m.SaveMinecraftGoal(ctx, goalEditor(), edited); err != nil || got.Revision != 2 || got.Target != 300 || !got.StartedAt.Equal(goalStart) {
		t.Fatalf("edit: %+v %v", got, err)
	}
	if _, err := m.ClearMinecraftGoal(ctx, goalEditor(), "survival", 1); !errors.Is(err, ErrConflict) {
		t.Errorf("a clear of an older revision: %v", err)
	}
	cleared, err := m.ClearMinecraftGoal(ctx, goalEditor(), "survival", 2)
	if err != nil || cleared.Set || cleared.Revision != 3 || cleared.Counter != "" || cleared.Target != 0 {
		t.Fatalf("clear: %+v %v", cleared, err)
	}
	if g, _ := m.GetMinecraftGoal(ctx, "survival"); g.Set || g.Revision != 3 {
		t.Errorf("after the clear: %+v", g)
	}
	// Neither the first writer's edit nor another create at the old revision lands.
	for _, revision := range []int64{0, 1, 2} {
		again := someGoal()
		again.Revision = revision
		if _, err := m.SaveMinecraftGoal(ctx, goalEditor(), again); !errors.Is(err, ErrConflict) {
			t.Errorf("a save from revision %d after the clear: %v", revision, err)
		}
	}
	again := someGoal()
	again.Revision = 3
	if got, err := m.SaveMinecraftGoal(ctx, goalEditor(), again); err != nil || got.Revision != 4 {
		t.Errorf("a new goal at the revision the clear left: %+v %v", got, err)
	}
	// Another World has a goal of its own.
	if g, _ := m.GetMinecraftGoal(ctx, "creative"); g.Set || g.Revision != 0 {
		t.Errorf("another World: %+v", g)
	}
}

func TestMemoryGoalWritesHoldToTheMembership(t *testing.T) {
	ctx, m := context.Background(), goalMemory(t)
	for name, by := range map[string]GoalEditor{
		"another generation": {Email: "admin@example.test", Generation: "g0", Need: []string{"minecraft-admin"}},
		"a grant not held":   {Email: "admin@example.test", Generation: "g1", Need: []string{"minecraft"}},
		"no such Member":     {Email: "nobody@example.test", Generation: "g1", Need: []string{"minecraft-admin"}},
	} {
		if _, err := m.SaveMinecraftGoal(ctx, by, someGoal()); !errors.Is(err, ErrAccessChanged) {
			t.Errorf("save, %s: %v", name, err)
		}
		if _, err := m.ClearMinecraftGoal(ctx, by, "survival", 0); !errors.Is(err, ErrAccessChanged) {
			t.Errorf("clear, %s: %v", name, err)
		}
	}
	if g, _ := m.GetMinecraftGoal(ctx, "survival"); g.Revision != 0 {
		t.Errorf("a refused write moved the revision: %+v", g)
	}
	// A Member whose removal began can't write either.
	m.FailCleanup(errors.New("stopped"))
	_ = m.DeleteMember(ctx, "admin@example.test")
	if _, err := m.SaveMinecraftGoal(ctx, goalEditor(), someGoal()); !errors.Is(err, ErrAccessChanged) {
		t.Errorf("a Member being removed: %v", err)
	}
}

// The record is mcgoal#<world>, holds the settings and the starting stop and
// nothing a player did, and its write rides on the Member's own condition.
func TestDynamoGoalIsOneConditionalRecord(t *testing.T) {
	status, body := http.StatusOK, `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
	ctx := context.Background()

	saved, err := d.SaveMinecraftGoal(ctx, goalEditor(), someGoal())
	if err != nil || saved.Revision != 1 || !saved.Set {
		t.Fatalf("create: %+v %v", saved, err)
	}
	type action struct {
		Update *struct {
			Key                       map[string]map[string]string
			ConditionExpression       string
			ExpressionAttributeValues map[string]map[string]string
		}
		Put *struct {
			Item                      map[string]map[string]any
			ConditionExpression       string
			ExpressionAttributeNames  map[string]string
			ExpressionAttributeValues map[string]map[string]string
		}
	}
	var sent struct{ TransactItems []action }
	read := func(i int) action {
		t.Helper()
		sent.TransactItems = nil
		if err := json.Unmarshal([]byte((*bodies)[i]), &sent); err != nil || len(sent.TransactItems) != 2 {
			t.Fatalf("sent %s: %v", (*bodies)[i], err)
		}
		member, put := sent.TransactItems[0], sent.TransactItems[1]
		if member.Update == nil || member.Update.Key["id"]["S"] != "member#admin@example.test" || put.Put == nil {
			t.Fatalf("the transaction is a fence and a put: %s", (*bodies)[i])
		}
		return put
	}
	put := read(0).Put
	item := put.Item
	if item["id"]["S"] != "mcgoal#survival" || item["kind"]["S"] != "mcgoal" || item["world"]["S"] != "survival" || item["counter"]["S"] != "diamond_ore" ||
		item["target"]["N"] != "200" || item["end_date"]["S"] != "2027-01-02" || item["started_at"]["S"] != "2026-12-20T03:10:00Z" ||
		item["leaderboard"]["BOOL"] != true || item["revision"]["N"] != "1" || item["set"]["BOOL"] != true || len(item) != 10 {
		t.Errorf("the record %v", item)
	}
	if put.ConditionExpression != "attribute_not_exists(#id)" || put.ExpressionAttributeNames["#id"] != "id" || len(put.ExpressionAttributeValues) != 0 {
		t.Errorf("a create is held to there being no record: %+v", put)
	}
	// A change names the revision read, and a clear leaves a record with no settings.
	saved.Target = 300
	if _, err := d.SaveMinecraftGoal(ctx, goalEditor(), saved); err != nil {
		t.Fatal(err)
	}
	put = read(1).Put
	if put.ConditionExpression != "#revision = :revision" || put.ExpressionAttributeValues[":revision"]["N"] != "1" || put.Item["revision"]["N"] != "2" {
		t.Errorf("an edit: %+v", put)
	}
	if _, err := d.ClearMinecraftGoal(ctx, goalEditor(), "survival", 2); err != nil {
		t.Fatal(err)
	}
	put = read(2).Put
	if put.Item["set"]["BOOL"] != false || put.Item["revision"]["N"] != "3" || put.Item["id"]["S"] != "mcgoal#survival" || put.ExpressionAttributeValues[":revision"]["N"] != "2" {
		t.Errorf("a clear: %+v", put)
	}
	for _, gone := range []string{"counter", "target", "end_date", "started_at", "leaderboard"} {
		if _, ok := put.Item[gone]; ok {
			t.Errorf("a clear keeps %s", gone)
		}
	}

	// DynamoDB cancels the whole transaction and says why for each action in order.
	canceled := func(member, goal string) string {
		return `{"__type":"com.amazonaws.dynamodb.v20120810#TransactionCanceledException","Message":"Transaction cancelled","CancellationReasons":[{"Code":"` + member + `"},{"Code":"` + goal + `"}]}`
	}
	status, body = http.StatusBadRequest, canceled("ConditionalCheckFailed", "None")
	if _, err := d.SaveMinecraftGoal(ctx, goalEditor(), someGoal()); !errors.Is(err, ErrAccessChanged) {
		t.Errorf("the Member's condition refused: %v", err)
	}
	status, body = http.StatusBadRequest, canceled("None", "ConditionalCheckFailed")
	if _, err := d.SaveMinecraftGoal(ctx, goalEditor(), someGoal()); !errors.Is(err, ErrConflict) {
		t.Errorf("the goal's condition refused: %v", err)
	}
	if _, err := d.ClearMinecraftGoal(ctx, goalEditor(), "survival", 4); !errors.Is(err, ErrConflict) {
		t.Errorf("a clear of another revision: %v", err)
	}
	status, body = http.StatusBadRequest, canceled("TransactionConflict", "None")
	if _, err := d.SaveMinecraftGoal(ctx, goalEditor(), someGoal()); err == nil || errors.Is(err, ErrConflict) || errors.Is(err, ErrAccessChanged) {
		t.Errorf("a conflicting write at the same moment is a failure to try again, not a verdict: %v", err)
	}
}

func TestDynamoGoalIsReadWithAConsistentReadOfItsOwnKey(t *testing.T) {
	status, body := http.StatusOK, `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
	ctx := context.Background()
	if g, err := d.GetMinecraftGoal(ctx, "survival"); err != nil || g.Set || g.Revision != 0 || g.World != "survival" {
		t.Fatalf("no record: %+v %v", g, err)
	}
	var sent struct {
		Key            map[string]map[string]string
		ConsistentRead bool
	}
	if err := json.Unmarshal([]byte((*bodies)[0]), &sent); err != nil || sent.Key["id"]["S"] != "mcgoal#survival" || !sent.ConsistentRead {
		t.Errorf("read %s", (*bodies)[0])
	}
	body = `{"Item":{"id":{"S":"mcgoal#survival"},"kind":{"S":"mcgoal"},"world":{"S":"survival"},"set":{"BOOL":true},"counter":{"S":"logs"},"target":{"N":"50"},"end_date":{"S":"2027-01-02"},"started_at":{"S":"2026-12-20T03:10:00Z"},"leaderboard":{"BOOL":false},"revision":{"N":"7"}}}`
	g, err := d.GetMinecraftGoal(ctx, "survival")
	want := MinecraftGoal{World: "survival", Set: true, Counter: "logs", Target: 50, EndDate: "2027-01-02", StartedAt: goalStart, Revision: 7}
	if err != nil || g != want {
		t.Errorf("read %+v %v, want %+v", g, err, want)
	}
	body = `{"Item":{"id":{"S":"mcgoal#survival"},"world":{"S":"survival"},"set":{"BOOL":true},"started_at":{"S":"not a time"},"revision":{"N":"7"}}}`
	if _, err := d.GetMinecraftGoal(ctx, "survival"); err == nil {
		t.Error("a start that is no time was read as a goal")
	}
	status, body = http.StatusInternalServerError, serverError
	if _, err := d.GetMinecraftGoal(ctx, "survival"); err == nil || errors.Is(err, ErrNotFound) {
		t.Errorf("a failed read is a failure, not a World without a goal: %v", err)
	}
}
