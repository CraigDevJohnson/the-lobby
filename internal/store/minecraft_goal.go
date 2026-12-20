package store

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"
)

// MinecraftGoal is one Minecraft World's family goal (ADR 0001, the Launcher's
// goals in docs/minecraft-backend.md), kept as one record by World,
// mcgoal#<world>. It holds the goal's settings and nothing the game reports:
// no player's name, identifier, score or starting count. The backend answers
// the family's progress each time from the stop StartedAt names.
//
// Revision advances with every save and every clear, and a clear leaves the
// record in place as a World with no goal, so a write made from a read that
// came before a clear and a new goal is refused like any other stale one.
// A World that never had a goal reads as revision 0.
type MinecraftGoal struct {
	World   string
	Set     bool
	Counter string
	Target  int64
	// EndDate is the goal's last day in Boise, YYYY-MM-DD.
	EndDate string
	// StartedAt is when the confirmed stop that began the goal was taken.
	StartedAt   time.Time
	Leaderboard bool
	Revision    int64
}

// GoalEditor is the Member changing a goal, as WishEditor is for a wish list:
// the write holds only while their record is still that membership and holds
// every grant in Need.
type GoalEditor = WishEditor

func minecraftGoalKey(world string) string { return "mcgoal#" + world }

type minecraftGoalItem struct {
	ID          string `dynamodbav:"id"`
	Kind        string `dynamodbav:"kind"`
	World       string `dynamodbav:"world"`
	Set         bool   `dynamodbav:"set"`
	Counter     string `dynamodbav:"counter,omitempty"`
	Target      int64  `dynamodbav:"target,omitempty"`
	EndDate     string `dynamodbav:"end_date,omitempty"`
	StartedAt   string `dynamodbav:"started_at,omitempty"`
	Leaderboard bool   `dynamodbav:"leaderboard,omitempty"`
	Revision    int64  `dynamodbav:"revision"`
}

func (it minecraftGoalItem) goal() (MinecraftGoal, error) {
	g := MinecraftGoal{World: it.World, Set: it.Set, Counter: it.Counter, Target: it.Target, EndDate: it.EndDate,
		Leaderboard: it.Leaderboard, Revision: it.Revision}
	if it.StartedAt != "" {
		at, err := time.Parse(time.RFC3339, it.StartedAt)
		if err != nil {
			return MinecraftGoal{}, fmt.Errorf("minecraft goal's start: %w", err)
		}
		g.StartedAt = at.UTC()
	}
	return g, nil
}

func newMinecraftGoalItem(g MinecraftGoal) minecraftGoalItem {
	it := minecraftGoalItem{ID: minecraftGoalKey(g.World), Kind: "mcgoal", World: g.World, Set: g.Set, Revision: g.Revision}
	if g.Set {
		it.Counter, it.Target, it.EndDate, it.Leaderboard = g.Counter, g.Target, g.EndDate, g.Leaderboard
		it.StartedAt = g.StartedAt.UTC().Format(time.RFC3339)
	}
	return it
}

// GetMinecraftGoal reads one World's goal with a consistent read of its own
// record, never a scan. A World with no goal, or one cleared, has Set false.
func (d *Dynamo) GetMinecraftGoal(ctx context.Context, world string) (MinecraftGoal, error) {
	var it minecraftGoalItem
	err := d.get(ctx, minecraftGoalKey(world), &it)
	if errors.Is(err, ErrNotFound) {
		return MinecraftGoal{World: world}, nil
	}
	if err != nil {
		return MinecraftGoal{}, err
	}
	return it.goal()
}

// SaveMinecraftGoal writes g over the revision g.Revision, which the editor
// read, and answers it as saved, one revision on. It holds only while the
// editor is still the Member checked (else ErrAccessChanged) and the World's
// record is still at that revision, none for revision 0 (else ErrConflict).
func (d *Dynamo) SaveMinecraftGoal(ctx context.Context, by GoalEditor, g MinecraftGoal) (MinecraftGoal, error) {
	g.Set = true
	return d.writeMinecraftGoal(ctx, by, g)
}

// ClearMinecraftGoal removes the World's goal at the revision the editor read.
// The record stays as a goal-less World one revision on, so an older read can
// never write over what comes after.
func (d *Dynamo) ClearMinecraftGoal(ctx context.Context, by GoalEditor, world string, revision int64) (MinecraftGoal, error) {
	return d.writeMinecraftGoal(ctx, by, MinecraftGoal{World: world, Revision: revision})
}

func (d *Dynamo) writeMinecraftGoal(ctx context.Context, by GoalEditor, g MinecraftGoal) (MinecraftGoal, error) {
	read := g.Revision
	g.Revision++
	item, err := attributevalue.MarshalMap(newMinecraftGoalItem(g))
	if err != nil {
		return MinecraftGoal{}, err
	}
	condition, names, values := "attribute_not_exists(#id)", map[string]string{"#id": "id"}, map[string]types.AttributeValue(nil)
	if read > 0 {
		condition = "#revision = :revision"
		names = map[string]string{"#revision": "revision"}
		values = map[string]types.AttributeValue{":revision": &types.AttributeValueMemberN{Value: strconv.FormatInt(read, 10)}}
	}
	_, err = d.client.TransactWriteItems(ctx, &dynamodb.TransactWriteItemsInput{TransactItems: []types.TransactWriteItem{
		d.fence(by),
		{Put: &types.Put{TableName: aws.String(d.table), Item: item, ConditionExpression: aws.String(condition),
			ExpressionAttributeNames: names, ExpressionAttributeValues: values}},
	}})
	var canceled *types.TransactionCanceledException
	if errors.As(err, &canceled) {
		// DynamoDB lists CancellationReasons in TransactItems order: the
		// Member's fence, then the goal.
		for i, reason := range canceled.CancellationReasons {
			if aws.ToString(reason.Code) == "ConditionalCheckFailed" {
				if i == 0 {
					return MinecraftGoal{}, ErrAccessChanged
				}
				return MinecraftGoal{}, ErrConflict
			}
		}
	}
	if err != nil {
		return MinecraftGoal{}, fmt.Errorf("write minecraft goal: %w", err)
	}
	return g, nil
}

func (m *Memory) GetMinecraftGoal(_ context.Context, world string) (MinecraftGoal, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if g, ok := m.goals[world]; ok {
		return g, nil
	}
	return MinecraftGoal{World: world}, nil
}

func (m *Memory) SaveMinecraftGoal(_ context.Context, by GoalEditor, g MinecraftGoal) (MinecraftGoal, error) {
	g.Set = true
	return m.writeMinecraftGoal(by, g)
}

func (m *Memory) ClearMinecraftGoal(_ context.Context, by GoalEditor, world string, revision int64) (MinecraftGoal, error) {
	return m.writeMinecraftGoal(by, MinecraftGoal{World: world, Revision: revision})
}

func (m *Memory) writeMinecraftGoal(by GoalEditor, g MinecraftGoal) (MinecraftGoal, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.editing(by) {
		return MinecraftGoal{}, ErrAccessChanged
	}
	if m.goals[g.World].Revision != g.Revision {
		return MinecraftGoal{}, ErrConflict
	}
	g.Revision++
	g.StartedAt = g.StartedAt.UTC()
	m.goals[g.World] = g
	return g, nil
}

// PutMinecraftGoal seeds a goal in tests, whatever is there. It is not part of
// Store.
func (m *Memory) PutMinecraftGoal(_ context.Context, g MinecraftGoal) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	g.StartedAt = g.StartedAt.UTC()
	m.goals[g.World] = g
	return nil
}
