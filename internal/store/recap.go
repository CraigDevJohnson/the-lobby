package store

import (
	"context"
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"
)

// FoundryGrant is Foundry's player grant, which a group's recap needs its
// readers and its writer to hold.
const FoundryGrant = "foundry"

// RecapGroup is the one group that has a recap now (ADR 0023). Each group has
// a record of its own. ReplaceMember and DeleteMember change this group's
// alone, so a second group has to join them there before it gets a record.
const RecapGroup = "main"

const (
	maxRecapSession = 999
	maxRecapText    = 240
	maxRecapName    = 60
)

// ErrRecapIncomplete is a publish refused because the draft has an empty part.
var ErrRecapIncomplete = errors.New("the recap's draft has an empty part")

// ErrRecapNotPublished is a withdrawal refused because no card is published.
var ErrRecapNotPublished = errors.New("the recap has no published card")

// ErrInvalidWorld is a group change refused because the Foundry world ID is
// outside ^[a-z0-9][a-z0-9-]{0,63}$.
var ErrInvalidWorld = errors.New("invalid foundry world")

var recapWorldID = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}$`)

// errRecapMoved is a transaction refused because the recap is no longer what
// the write read: its revision, or who its writer is.
var errRecapMoved = errors.New("the recap changed while this ran")

// RecapCard is what a recap says: the Foundry session, the day it was played
// and three texts. Session is 0 and PlayedOn "" when none is set.
type RecapCard struct {
	Session      int    `dynamodbav:"session,omitempty"`
	PlayedOn     string `dynamodbav:"played_on,omitempty"`
	LastDecision string `dynamodbav:"last_decision,omitempty"`
	Objective    string `dynamodbav:"objective,omitempty"`
	OpenQuestion string `dynamodbav:"open_question,omitempty"`
}

// SentRecapCard is a card as a writer sent it, each part any JSON value.
type SentRecapCard struct {
	Session      any `json:"session"`
	PlayedOn     any `json:"played_on"`
	LastDecision any `json:"last_decision"`
	Objective    any `json:"objective"`
	OpenQuestion any `json:"open_question"`
}

// NewRecapCard reads what a writer sent into a card. A part that is missing or
// unreadable comes out empty, and a card with an empty part is not published.
func NewRecapCard(sent SentRecapCard) RecapCard {
	return RecapCard{
		Session:      recapSession(sent.Session),
		PlayedOn:     recapDay(sent.PlayedOn),
		LastDecision: recapText(sent.LastDecision),
		Objective:    recapText(sent.Objective),
		OpenQuestion: recapText(sent.OpenQuestion),
	}
}

func recapSession(sent any) int {
	n, ok := sent.(float64)
	if text, isText := sent.(string); isText {
		var err error
		n, err = strconv.ParseFloat(strings.TrimSpace(text), 64)
		ok = err == nil
	}
	if !ok || n != math.Trunc(n) || n < 1 || n > maxRecapSession {
		return 0
	}
	return int(n)
}

func recapDay(sent any) string {
	day, _ := sent.(string)
	if _, err := time.Parse(time.DateOnly, day); err != nil {
		return ""
	}
	return day
}

func recapText(sent any) string {
	text, _ := sent.(string)
	return tidied(text, maxRecapText)
}

// tidied is text with each run of whitespace as one space, none at either
// end, and at most this many characters. Tidying it again changes nothing, so
// a draft saved as it was read is the same draft.
func tidied(text string, most int) string {
	words := strings.FieldsFunc(text, func(r rune) bool { return unicode.IsSpace(r) || r == '\uFEFF' })
	kept := []rune(strings.Join(words, " "))
	return strings.TrimSpace(string(kept[:min(len(kept), most)]))
}

// Missing names the card's empty parts.
func (c RecapCard) Missing() []string {
	var missing []string
	for _, part := range []struct {
		name  string
		empty bool
	}{
		{"session", c.Session == 0},
		{"played_on", c.PlayedOn == ""},
		{"last_decision", c.LastDecision == ""},
		{"objective", c.Objective == ""},
		{"open_question", c.OpenQuestion == ""},
	} {
		if part.empty {
			missing = append(missing, part.name)
		}
	}
	return missing
}

// RecapMember is one membership of a recap's group. Generation ties it to one
// invitation of the address, so a Member removed and invited again has no
// place in the group and is not its writer. It is "" for a record made before
// generations.
type RecapMember struct {
	Email      string
	Generation string
}

func NewRecapMember(email, generation string) RecapMember {
	return RecapMember(NewWishCoEditor(email, generation))
}

func recapMemberOf(m Member) RecapMember { return NewRecapMember(m.Email, m.Generation) }

// member is how the table keeps m, as WishCoEditor.member gives it.
func (m RecapMember) member() string { return WishCoEditor(m).member() }

func recapMemberFrom(member string) RecapMember { return RecapMember(coEditorFrom(member)) }

// recapMemberSet is members once each and in one order, since the table's set
// has none.
func recapMemberSet(members []RecapMember) []RecapMember {
	var set []RecapMember
	for _, m := range members {
		set = append(set, NewRecapMember(m.Email, m.Generation))
	}
	slices.SortFunc(set, func(a, b RecapMember) int { return strings.Compare(a.member(), b.member()) })
	return slices.Compact(set)
}

// FoundryRecap is one group's record at recap#<group>. World is the Foundry
// world ID tied to the group, or "" for none. Writer is the zero value when
// the group has none, and need not be in Members. Draft is the writer's one
// working copy. Shown is what the group's players get, and nil unless a card
// is published. At is when it was published, or when the last card was
// withdrawn, and zero when no card ever was. Revision is zero for a group with
// no record, and every change to the record adds one.
type FoundryRecap struct {
	Group    string
	Name     string
	World    string
	Members  []RecapMember
	Writer   RecapMember
	Draft    RecapCard
	Shown    *RecapCard
	At       time.Time
	Revision int64
}

// RecapGroupSettings is what the Owner sets for a group.
type RecapGroupSettings struct {
	Name    string
	World   string
	Members []RecapMember
	Writer  RecapMember
}

// RecapStanding is where a group's card stands.
type RecapStanding string

const (
	// RecapDraft: no card was ever published.
	RecapDraft RecapStanding = "draft"
	// RecapPublished: the group's players get Shown.
	RecapPublished RecapStanding = "published"
	// RecapWithdrawn: a card was published, and the site no longer has it.
	RecapWithdrawn RecapStanding = "withdrawn"
)

func (r FoundryRecap) Standing() RecapStanding {
	switch {
	case r.Shown != nil:
		return RecapPublished
	case !r.At.IsZero():
		return RecapWithdrawn
	}
	return RecapDraft
}

// MayRead reports whether m, their Member record as read, gets what the
// group's players get: a place in the group and Foundry's player grant, both.
func (r FoundryRecap) MayRead(m Member) bool {
	return r.has(recapMemberOf(m)) && slices.Contains(m.Tools, FoundryGrant)
}

// MayWrite reports whether m is the group's writer and can still read. No
// other grant plays a part in it.
func (r FoundryRecap) MayWrite(m Member) bool {
	return r.Writer == recapMemberOf(m) && r.MayRead(m)
}

func (r FoundryRecap) has(m RecapMember) bool { return slices.Contains(r.Members, m) }

// recapTime is t to the second, as the table keeps it, or the clock's when a
// caller left it zero.
func recapTime(t time.Time) time.Time { return time.Unix(clock(t), 0).UTC() }

// dropShown withdraws the published card, if there is one. The site keeps no
// copy of it.
func (r FoundryRecap) dropShown(at time.Time) FoundryRecap {
	if r.Shown != nil {
		r.Shown, r.At = nil, recapTime(at)
	}
	return r
}

// dropWriterWork withdraws the published card and drops the draft, which can
// hold what the next writer must not read.
func (r FoundryRecap) dropWriterWork(at time.Time) FoundryRecap {
	r = r.dropShown(at)
	r.Draft = RecapCard{}
	return r
}

// guarded is r as a read answers it while writer is what the site has for the
// group's writer now, the zero Member for none. It has no published card once
// the writer can no longer write.
func (r FoundryRecap) guarded(writer Member, now time.Time) FoundryRecap {
	if r.MayWrite(writer) {
		return r
	}
	return r.dropShown(now)
}

func (r FoundryRecap) setGroup(to RecapGroupSettings, at time.Time) FoundryRecap {
	was := r.Writer
	r.Name, r.World, r.Members, r.Writer = tidied(to.Name, maxRecapName), to.World, recapMemberSet(to.Members), NewRecapMember(to.Writer.Email, to.Writer.Generation)
	switch {
	case r.Writer != was:
		r = r.dropWriterWork(at)
	case !r.has(r.Writer):
		r = r.dropShown(at)
	}
	r.Revision++
	return r
}

func (r FoundryRecap) saveDraft(c RecapCard) FoundryRecap {
	r.Draft = c
	r.Revision++
	return r
}

func (r FoundryRecap) publish(at time.Time) (FoundryRecap, error) {
	if len(r.Draft.Missing()) > 0 {
		return FoundryRecap{}, ErrRecapIncomplete
	}
	r.Shown, r.At = new(r.Draft), recapTime(at)
	r.Revision++
	return r, nil
}

func (r FoundryRecap) withdraw(at time.Time) (FoundryRecap, error) {
	if r.Shown == nil {
		return FoundryRecap{}, ErrRecapNotPublished
	}
	r = r.dropShown(at)
	r.Revision++
	return r, nil
}

// withoutFoundry is r once m has lost Foundry's player grant. Only the
// writer's loss changes it. The card goes, and the revision moves even with no
// card to drop, so that a save made from the record as it was is refused. The
// draft, the writer and the place in the group stay.
func (r FoundryRecap) withoutFoundry(m RecapMember, at time.Time) FoundryRecap {
	if r.Writer != m {
		return r
	}
	r = r.dropShown(at)
	r.Revision++
	return r
}

// withoutMember is r once m is no longer a Member.
func (r FoundryRecap) withoutMember(m RecapMember, at time.Time) FoundryRecap {
	if r.Writer != m && !r.has(m) {
		return r
	}
	r.Members = slices.DeleteFunc(slices.Clone(r.Members), func(each RecapMember) bool { return each == m })
	if r.Writer == m {
		r.Writer = RecapMember{}
		r = r.dropWriterWork(at)
	}
	r.Revision++
	return r
}

// recapWrite is a change to the recap as its caller read it: the Member it
// holds only for, the record it holds only over, and what it leaves. A change
// that the record itself refuses leaves the record as read and carries the
// refusal. A store answers it once the Member and the record have both held,
// so that it never judges a record that changed after it was read.
type recapWrite struct {
	by         WishEditor
	read, next FoundryRecap
	refused    error
}

// writerChange is a change by the group's writer. It names the grant itself,
// so no caller can leave it out.
func writerChange(by RecapMember, read FoundryRecap, change func(FoundryRecap) (FoundryRecap, error)) (recapWrite, error) {
	by = NewRecapMember(by.Email, by.Generation)
	if read.Writer != by || !read.has(by) {
		return recapWrite{}, ErrAccessChanged
	}
	w := recapWrite{by: WishEditor{Email: by.Email, Generation: by.Generation, Need: []string{FoundryGrant}}, read: read, next: read}
	if next, err := change(read); err != nil {
		w.refused = err
	} else {
		w.next = next
	}
	return w, nil
}

func setRecapGroup(by WishEditor, read FoundryRecap, to RecapGroupSettings, at time.Time) (recapWrite, error) {
	if to.World != "" && !recapWorldID.MatchString(to.World) {
		return recapWrite{}, ErrInvalidWorld
	}
	// The lists a Member co-edits are no part of this change, so neither
	// store holds it to them.
	by.CoEdits = nil
	return recapWrite{by: by, read: read, next: read.setGroup(to, at)}, nil
}

func saveRecapDraft(by RecapMember, read FoundryRecap, c RecapCard) (recapWrite, error) {
	return writerChange(by, read, func(r FoundryRecap) (FoundryRecap, error) { return r.saveDraft(c), nil })
}

func publishRecap(by RecapMember, read FoundryRecap, at time.Time) (recapWrite, error) {
	return writerChange(by, read, func(r FoundryRecap) (FoundryRecap, error) { return r.publish(at) })
}

func withdrawRecap(by RecapMember, read FoundryRecap, at time.Time) (recapWrite, error) {
	return writerChange(by, read, func(r FoundryRecap) (FoundryRecap, error) { return r.withdraw(at) })
}

// losesFoundry reports whether replacing read with m takes Foundry's player
// grant away.
func losesFoundry(read, m Member) bool {
	return slices.Contains(read.Tools, FoundryGrant) && !slices.Contains(m.Tools, FoundryGrant)
}

func recapKey(group string) string { return "recap#" + group }

type foundryRecapItem struct {
	ID       string     `dynamodbav:"id"`
	Kind     string     `dynamodbav:"kind"`
	Name     string     `dynamodbav:"name"`
	World    string     `dynamodbav:"world,omitempty"`
	Members  []string   `dynamodbav:"members,stringset,omitempty"`
	Writer   string     `dynamodbav:"writer,omitempty"`
	Draft    RecapCard  `dynamodbav:"draft"`
	Shown    *RecapCard `dynamodbav:"shown,omitempty"`
	At       string     `dynamodbav:"at,omitempty"`
	Revision int64      `dynamodbav:"revision"`
}

func newFoundryRecapItem(r FoundryRecap) foundryRecapItem {
	it := foundryRecapItem{ID: recapKey(r.Group), Kind: "recap", Name: r.Name, World: r.World, Draft: r.Draft, Shown: r.Shown, Revision: r.Revision}
	for _, m := range r.Members {
		it.Members = append(it.Members, m.member())
	}
	if r.Writer != (RecapMember{}) {
		it.Writer = r.Writer.member()
	}
	if !r.At.IsZero() {
		it.At = r.At.UTC().Format(time.RFC3339)
	}
	return it
}

func (it foundryRecapItem) recap(group string) (FoundryRecap, error) {
	if it.World != "" && !recapWorldID.MatchString(it.World) {
		return FoundryRecap{}, ErrInvalidWorld
	}
	r := FoundryRecap{Group: group, Name: it.Name, World: it.World, Draft: it.Draft, Shown: it.Shown, Revision: it.Revision}
	for _, member := range it.Members {
		r.Members = append(r.Members, recapMemberFrom(member))
	}
	r.Members = recapMemberSet(r.Members)
	if it.Writer != "" {
		r.Writer = recapMemberFrom(it.Writer)
	}
	if it.At != "" {
		at, err := time.Parse(time.RFC3339, it.At)
		if err != nil {
			return FoundryRecap{}, fmt.Errorf("foundry recap's time: %w", err)
		}
		r.At = at.UTC()
	}
	if r.Shown != nil && r.At.IsZero() {
		return FoundryRecap{}, errors.New("a foundry recap has a published card and no time")
	}
	return r, nil
}

func (d *Dynamo) now() time.Time { return nowBy(d.Now) }

func nowBy(clock func() time.Time) time.Time {
	if clock != nil {
		return clock()
	}
	return time.Now()
}

// storedRecap is the group's record as the table has it, before the guard that
// GetFoundryRecap applies.
func (d *Dynamo) storedRecap(ctx context.Context, group string) (FoundryRecap, error) {
	var it foundryRecapItem
	err := d.get(ctx, recapKey(group), &it)
	if errors.Is(err, ErrNotFound) {
		return FoundryRecap{Group: group}, nil
	}
	if err != nil {
		return FoundryRecap{}, err
	}
	return it.recap(group)
}

func (d *Dynamo) GetFoundryRecap(ctx context.Context, group string) (FoundryRecap, error) {
	r, err := d.storedRecap(ctx, group)
	if err != nil || r.Shown == nil {
		return r, err
	}
	// After the recap: a card is withdrawn in the write that takes the grant
	// away, so a writer who can write now could when the card was read.
	writer, err := d.GetMember(ctx, r.Writer.Email)
	if err != nil && !errors.Is(err, ErrNotFound) {
		return FoundryRecap{}, err
	}
	return r.guarded(writer, d.now()), nil
}

func (d *Dynamo) SetFoundryRecapGroup(ctx context.Context, by WishEditor, read FoundryRecap, to RecapGroupSettings, at time.Time) (FoundryRecap, error) {
	w, err := setRecapGroup(by, read, to, at)
	return d.writeRecap(ctx, "set recap group", w, err)
}

func (d *Dynamo) SaveFoundryRecapDraft(ctx context.Context, by RecapMember, read FoundryRecap, c RecapCard) (FoundryRecap, error) {
	w, err := saveRecapDraft(by, read, c)
	return d.writeRecap(ctx, "save recap draft", w, err)
}

func (d *Dynamo) PublishFoundryRecap(ctx context.Context, by RecapMember, read FoundryRecap, at time.Time) (FoundryRecap, error) {
	w, err := publishRecap(by, read, at)
	return d.writeRecap(ctx, "publish recap", w, err)
}

func (d *Dynamo) WithdrawFoundryRecap(ctx context.Context, by RecapMember, read FoundryRecap, at time.Time) (FoundryRecap, error) {
	w, err := withdrawRecap(by, read, at)
	return d.writeRecap(ctx, "withdraw recap", w, err)
}

func (d *Dynamo) writeRecap(ctx context.Context, operation string, w recapWrite, err error) (FoundryRecap, error) {
	if err != nil {
		return FoundryRecap{}, err
	}
	recap, err := d.recapAction(w.read, w.next)
	if err != nil {
		return FoundryRecap{}, err
	}
	if err := d.transact(ctx, operation, heldAction{d.fence(w.by), ErrAccessChanged}, heldAction{recap, ErrConflict}); err != nil {
		return FoundryRecap{}, err
	}
	if w.refused != nil {
		return FoundryRecap{}, w.refused
	}
	return w.next, nil
}

// heldAction is one action of a transaction and what the transaction answers
// when the action's condition refuses it.
type heldAction struct {
	action  types.TransactWriteItem
	refused error
}

func (d *Dynamo) transact(ctx context.Context, operation string, held ...heldAction) error {
	actions := make([]types.TransactWriteItem, len(held))
	for i, each := range held {
		actions[i] = each.action
	}
	_, err := d.client.TransactWriteItems(ctx, &dynamodb.TransactWriteItemsInput{TransactItems: actions})
	var canceled *types.TransactionCanceledException
	if errors.As(err, &canceled) {
		// DynamoDB lists CancellationReasons in TransactItems order.
		for i, reason := range canceled.CancellationReasons {
			if aws.ToString(reason.Code) == "ConditionalCheckFailed" && i < len(held) {
				return held[i].refused
			}
		}
	}
	if err != nil {
		return fmt.Errorf("%s: %w", operation, err)
	}
	return nil
}

// recapAction holds the group's record to read and leaves next there. The site
// role cannot perform a ConditionCheck (ADR 0011), so a record that stays as
// it was is held by a write that changes nothing: an update of its kind to
// what it is or, where there is no record, a delete.
func (d *Dynamo) recapAction(read, next FoundryRecap) (types.TransactWriteItem, error) {
	key := recapKey(read.Group)
	condition, names, values := "attribute_not_exists(#id)", map[string]string{"#id": "id"}, map[string]types.AttributeValue(nil)
	if read.Revision != 0 {
		condition = "#revision = :revision"
		names = map[string]string{"#revision": "revision"}
		values = map[string]types.AttributeValue{":revision": &types.AttributeValueMemberN{Value: strconv.FormatInt(read.Revision, 10)}}
	}
	switch {
	case next.Revision != read.Revision:
		item, err := attributevalue.MarshalMap(newFoundryRecapItem(next))
		if err != nil {
			return types.TransactWriteItem{}, err
		}
		return types.TransactWriteItem{Put: &types.Put{TableName: aws.String(d.table), Item: item,
			ConditionExpression: aws.String(condition), ExpressionAttributeNames: names, ExpressionAttributeValues: values}}, nil
	case read.Revision == 0:
		return types.TransactWriteItem{Delete: &types.Delete{TableName: aws.String(d.table), Key: itemKey(key),
			ConditionExpression: aws.String(condition), ExpressionAttributeNames: names, ExpressionAttributeValues: values}}, nil
	}
	names["#kind"], values[":kind"] = "kind", &types.AttributeValueMemberS{Value: "recap"}
	return types.TransactWriteItem{Update: &types.Update{TableName: aws.String(d.table), Key: itemKey(key), UpdateExpression: aws.String("SET #kind = :kind"),
		ConditionExpression: aws.String(condition), ExpressionAttributeNames: names, ExpressionAttributeValues: values}}, nil
}

// lostFoundry is the recap's part of a write that takes Foundry's player grant
// from m, for the record as read. It holds who the writer is, which only the
// Owner changes, and never the revision, which the writer moves with every
// save. So no save, publish or withdrawal of the writer's fails its condition.
// One that is under way at the same moment can still cancel the transaction,
// which is then tried again (recapWithMember). For the writer it is one update
// that takes the card away and moves the revision. So the draft stays as it
// was last saved, a card published after the read goes too, and a save made
// from an earlier copy is refused. When the read showed no card, the record
// keeps the time that card was published as the time it went. For anyone
// else it changes nothing, and holds that they are still not the writer.
func (d *Dynamo) lostFoundry(read FoundryRecap, m RecapMember) (types.TransactWriteItem, error) {
	if read.Revision == 0 {
		// No record names no writer. It is held to there being none still.
		return d.recapAction(read, read)
	}
	table, key := aws.String(d.table), itemKey(recapKey(read.Group))
	member := &types.AttributeValueMemberS{Value: m.member()}
	if read.Writer != m {
		return types.TransactWriteItem{Update: &types.Update{TableName: table, Key: key, UpdateExpression: aws.String("SET #kind = :kind"),
			ConditionExpression:       aws.String("attribute_exists(#id) AND (attribute_not_exists(#writer) OR NOT #writer = :member)"),
			ExpressionAttributeNames:  map[string]string{"#id": "id", "#kind": "kind", "#writer": "writer"},
			ExpressionAttributeValues: map[string]types.AttributeValue{":kind": &types.AttributeValueMemberS{Value: "recap"}, ":member": member}}}, nil
	}
	update := "REMOVE #shown ADD #revision :one"
	names := map[string]string{"#shown": "shown", "#revision": "revision", "#writer": "writer"}
	values := map[string]types.AttributeValue{":one": &types.AttributeValueMemberN{Value: "1"}, ":member": member}
	if read.Shown != nil {
		update = "SET #at = :at " + update
		names["#at"], values[":at"] = "at", &types.AttributeValueMemberS{Value: recapTime(d.now()).Format(time.RFC3339)}
	}
	return types.TransactWriteItem{Update: &types.Update{TableName: table, Key: key, UpdateExpression: aws.String(update),
		ConditionExpression: aws.String("#writer = :member"), ExpressionAttributeNames: names, ExpressionAttributeValues: values}}, nil
}

// recapAttempts is how many times a change to a Member is tried while its
// hold on the recap fails or another transaction is under way.
const recapAttempts = 5

// recapWithMember makes what a change to a Member means for the recap, in one
// transaction with beside. part gives the recap's action for the record as
// read, or none when the recap stays and nothing has to hold it. The recap is
// read again and the change tried again when that action's hold failed.
func (d *Dynamo) recapWithMember(ctx context.Context, operation string, part func(read FoundryRecap) (types.TransactWriteItem, bool, error), beside ...heldAction) error {
	for attempt := 1; ; attempt++ {
		read, err := d.storedRecap(ctx, RecapGroup)
		if err != nil {
			return err
		}
		recap, needed, err := part(read)
		if err != nil || !needed {
			return err
		}
		err = d.transact(ctx, operation, append(slices.Clone(beside), heldAction{recap, errRecapMoved})...)
		if err == nil || attempt == recapAttempts || !errors.Is(err, errRecapMoved) && !transactionConflict(err) {
			return err
		}
		time.Sleep(time.Duration(attempt) * 20 * time.Millisecond)
	}
}

func (m *Memory) now() time.Time { return nowBy(m.Now) }

// clone copies a recap, so a caller changing what it was given or got back
// cannot change what is stored, as with DynamoDB.
func (r FoundryRecap) clone() FoundryRecap {
	r.Members = slices.Clone(r.Members)
	if r.Shown != nil {
		r.Shown = new(*r.Shown)
	}
	return r
}

// storedRecap is the group's record before the guard that GetFoundryRecap
// applies. The caller holds the lock.
func (m *Memory) storedRecap(group string) FoundryRecap {
	if r, ok := m.recaps[group]; ok {
		return r.clone()
	}
	return FoundryRecap{Group: group}
}

func (m *Memory) GetFoundryRecap(_ context.Context, group string) (FoundryRecap, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	r := m.storedRecap(group)
	var writer Member
	if m.current(r.Writer.Email) {
		writer = m.members[r.Writer.Email]
	}
	return r.guarded(writer, m.now()), nil
}

func (m *Memory) SetFoundryRecapGroup(_ context.Context, by WishEditor, read FoundryRecap, to RecapGroupSettings, at time.Time) (FoundryRecap, error) {
	return m.writeRecap(setRecapGroup(by, read, to, at))
}

func (m *Memory) SaveFoundryRecapDraft(_ context.Context, by RecapMember, read FoundryRecap, c RecapCard) (FoundryRecap, error) {
	return m.writeRecap(saveRecapDraft(by, read, c))
}

func (m *Memory) PublishFoundryRecap(_ context.Context, by RecapMember, read FoundryRecap, at time.Time) (FoundryRecap, error) {
	return m.writeRecap(publishRecap(by, read, at))
}

func (m *Memory) WithdrawFoundryRecap(_ context.Context, by RecapMember, read FoundryRecap, at time.Time) (FoundryRecap, error) {
	return m.writeRecap(withdrawRecap(by, read, at))
}

func (m *Memory) writeRecap(w recapWrite, err error) (FoundryRecap, error) {
	if err != nil {
		return FoundryRecap{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.editing(w.by) {
		return FoundryRecap{}, ErrAccessChanged
	}
	if m.recaps[w.read.Group].Revision != w.read.Revision {
		return FoundryRecap{}, ErrConflict
	}
	if w.refused != nil {
		return FoundryRecap{}, w.refused
	}
	m.recaps[w.next.Group] = w.next.clone()
	return w.next, nil
}

// recapWithMember makes the change that a change to a Member makes to the
// recap. The caller holds the lock.
func (m *Memory) recapWithMember(change func(FoundryRecap) FoundryRecap) {
	read := m.storedRecap(RecapGroup)
	if next := change(read); next.Revision != read.Revision {
		m.recaps[RecapGroup] = next
	}
}

// StoredFoundryRecap is the group's record as it is kept, whoever can write
// now. It is not part of Store: tests check what a withdrawal left with it.
func (m *Memory) StoredFoundryRecap(group string) FoundryRecap {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.storedRecap(group)
}
