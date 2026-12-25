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

// MinecraftGoal holds one World's settings at mcgoal#<world>. Player names,
// scores and baseline counts stay in Minecraft. Revision starts at zero and
// advances even on clear, which keeps stale edits from reviving a goal.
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

// GoalEditor carries the membership the store checks in the same transaction.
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

func (d *Dynamo) SaveMinecraftGoal(ctx context.Context, by GoalEditor, g MinecraftGoal) (MinecraftGoal, error) {
	g.Set = true
	return d.writeMinecraftGoal(ctx, by, g)
}

func (d *Dynamo) ClearMinecraftGoal(ctx context.Context, by GoalEditor, world string, revision int64) (MinecraftGoal, error) {
	return d.writeMinecraftGoal(ctx, by, MinecraftGoal{World: world, Revision: revision})
}

func (d *Dynamo) writeMinecraftGoal(ctx context.Context, by GoalEditor, g MinecraftGoal) (MinecraftGoal, error) {
	read := g.Revision
	g.Revision++
	if err := d.writeOverRevision(ctx, by, newMinecraftGoalItem(g), read); err != nil {
		return MinecraftGoal{}, fmt.Errorf("write minecraft goal: %w", err)
	}
	return g, nil
}

// writeOverRevision puts a World's record in place of the revision its writer
// read, none for 0, while the writer is still the Member the request checked.
func (d *Dynamo) writeOverRevision(ctx context.Context, by WishEditor, record any, read int64) error {
	item, err := attributevalue.MarshalMap(record)
	if err != nil {
		return err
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
		// Member's fence, then the record.
		for i, reason := range canceled.CancellationReasons {
			if aws.ToString(reason.Code) == "ConditionalCheckFailed" {
				if i == 0 {
					return ErrAccessChanged
				}
				return ErrConflict
			}
		}
	}
	return err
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
