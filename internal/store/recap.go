package store

import (
	"context"
	"errors"
	"fmt"
	"maps"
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

// FoundryGrant is Foundry's player grant, which everyone who reads or writes a
// group's recap has to hold.
const FoundryGrant = "foundry"

// FoundryAdminGrant is Foundry Admin's grant. A Member who holds it beside
// FoundryGrant reads, writes and manages a group's recap, with or without a
// place in the group (#465).
const FoundryAdminGrant = "foundry-admin"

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
// the write read: its revision, or what a Member is to it.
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
// the group has none, and need not be in Members. Draft is the one working
// copy, which the writer and every admin share. Shown is what the group's
// players get, and nil unless a card is published. Publisher is who published
// it, and the zero value when Shown is nil. At is when it was published, or
// when the last card was withdrawn, and zero when no card ever was. Revision
// is zero for a group with no record, and every change to the record adds one.
type FoundryRecap struct {
	Group     string
	Name      string
	World     string
	Members   []RecapMember
	Writer    RecapMember
	Draft     RecapCard
	Shown     *RecapCard
	Publisher RecapMember
	At        time.Time
	Revision  int64
}

// RecapGroupSettings is what the Owner or an admin sets for a group.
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

// memberStanding is what a Member is to a recap. Each may do all that the one
// before it may.
type memberStanding int

const (
	// recapOutsider gets what a player gets when nothing is published.
	recapOutsider memberStanding = iota
	// recapPlayer has a place in the group, and reads the published card.
	recapPlayer
	// recapWriter is the player who reads and saves the draft, publishes and
	// withdraws.
	recapWriter
	// recapAdmin holds Foundry Admin, and changes the group too.
	recapAdmin
)

// standingOf is what m, their Member record as read, is to r. Everything that
// decides who may do what with a recap asks it.
func (r FoundryRecap) standingOf(m Member) memberStanding {
	who := recapMemberOf(m)
	switch {
	case who.Email == "" || !slices.Contains(m.Tools, FoundryGrant):
		return recapOutsider
	case slices.Contains(m.Tools, FoundryAdminGrant):
		return recapAdmin
	case !r.has(who):
		return recapOutsider
	case r.Writer == who:
		return recapWriter
	}
	return recapPlayer
}

// MayRead reports whether m gets what the group's players get.
func (r FoundryRecap) MayRead(m Member) bool { return r.standingOf(m) >= recapPlayer }

// MayWrite reports whether m reads and saves the draft, publishes and
// withdraws.
func (r FoundryRecap) MayWrite(m Member) bool { return r.standingOf(m) >= recapWriter }

// MayManage reports whether m changes the group from the Foundry page. The
// Owner changes it on Lobby Admin, which asks for that page's own grant and
// not for this.
func (r FoundryRecap) MayManage(m Member) bool { return r.standingOf(m) == recapAdmin }

// writeNeed is the grants m has to hold to write r: the player grant alone for
// the writer with a place in the group, and Foundry Admin's too for anyone
// else.
func (r FoundryRecap) writeNeed(m RecapMember) []string {
	if r.MayWrite(Member{Email: m.Email, Generation: m.Generation, Tools: []string{FoundryGrant}}) {
		return []string{FoundryGrant}
	}
	return []string{FoundryGrant, FoundryAdminGrant}
}

func (r FoundryRecap) has(m RecapMember) bool { return slices.Contains(r.Members, m) }

// recapTime is t to the second, as the table keeps it, or the clock's when a
// caller left it zero.
func recapTime(t time.Time) time.Time { return time.Unix(clock(t), 0).UTC() }

// dropShown withdraws the published card, if there is one. The site keeps no
// copy of it.
func (r FoundryRecap) dropShown(at time.Time) FoundryRecap {
	if r.Shown != nil {
		r.Shown, r.Publisher, r.At = nil, RecapMember{}, recapTime(at)
	}
	return r
}

// guarded is r as a read answers it while publisher is what the site has now
// for the Member who published the card, the zero Member for none. It has no
// published card once that membership can no longer write.
func (r FoundryRecap) guarded(publisher Member, now time.Time) FoundryRecap {
	if r.Publisher == recapMemberOf(publisher) && r.MayWrite(publisher) {
		return r
	}
	return r.dropShown(now)
}

// setGroup is r with these settings. Another writer, or none, takes the card
// and the draft away, whoever they are from: the draft can hold what the next
// writer must not read.
func (r FoundryRecap) setGroup(to RecapGroupSettings, at time.Time) FoundryRecap {
	was := r.Writer
	r.Name, r.World, r.Members, r.Writer = tidied(to.Name, maxRecapName), to.World, recapMemberSet(to.Members), NewRecapMember(to.Writer.Email, to.Writer.Generation)
	if r.Writer != was {
		r = r.dropShown(at)
		r.Draft = RecapCard{}
	}
	r.Revision++
	return r
}

func (r FoundryRecap) saveDraft(c RecapCard) FoundryRecap {
	r.Draft = c
	r.Revision++
	return r
}

func (r FoundryRecap) publish(by RecapMember, at time.Time) (FoundryRecap, error) {
	if len(r.Draft.Missing()) > 0 {
		return FoundryRecap{}, ErrRecapIncomplete
	}
	r.Shown, r.Publisher, r.At = new(r.Draft), by, recapTime(at)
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

// withoutGrant is r once a Member has lost one of Foundry's grants and is left
// as now. It changes for the writer and the card's publisher alone, and only
// once they can no longer write. The card goes if they published it. The
// revision moves even when it stays or there is none, so that a save made from
// the record as it was is refused. The draft, the writer and the places in the
// group stay.
func (r FoundryRecap) withoutGrant(now Member, at time.Time) FoundryRecap {
	who := recapMemberOf(now)
	if r.MayWrite(now) || r.Writer != who && r.Publisher != who {
		return r
	}
	if r.Publisher == who {
		r = r.dropShown(at)
	}
	r.Revision++
	return r
}

// A Foundry Admin's settings leave out whoever has no Foundry. The revision
// moves when m, who has a place or is the writer, gains it, so a save made
// from settings that left m out can't drop them.
func (r FoundryRecap) withFoundry(m RecapMember) FoundryRecap {
	if r.Writer == m || r.has(m) {
		r.Revision++
	}
	return r
}

// withoutMember is r once m is no longer a Member. The card goes if m
// published it, and the draft if m was the writer, since the next writer may
// be a player.
func (r FoundryRecap) withoutMember(m RecapMember, at time.Time) FoundryRecap {
	if r.Writer != m && r.Publisher != m && !r.has(m) {
		return r
	}
	r.Members = slices.DeleteFunc(slices.Clone(r.Members), func(each RecapMember) bool { return each == m })
	if r.Publisher == m {
		r = r.dropShown(at)
	}
	if r.Writer == m {
		r.Writer, r.Draft = RecapMember{}, RecapCard{}
	}
	r.Revision++
	return r
}

type recapFence struct {
	member       WishEditor
	refused      error
	withoutAdmin bool
}

// recapWrite is a change to the recap as its caller read it: the Members it
// holds only for, the record it holds only over, and what it leaves. A change
// that the record itself refuses leaves the record as read and carries the
// refusal. A store answers it once the Members and the record have all held,
// so that it never judges a record that changed after it was read.
type recapWrite struct {
	fences     []recapFence
	read, next FoundryRecap
	refused    error
}

// cardChange is a change to the draft or the card. It names the grants itself,
// so no caller can leave one out.
func cardChange(by RecapMember, read FoundryRecap, change func(FoundryRecap) (FoundryRecap, error)) recapWrite {
	editor := WishEditor{Email: by.Email, Generation: by.Generation, Need: read.writeNeed(by)}
	w := recapWrite{fences: []recapFence{{member: editor, refused: ErrAccessChanged}}, read: read, next: read}
	if next, err := change(read); err != nil {
		w.refused = err
	} else {
		w.next = next
	}
	return w
}

// If a group edit takes the publisher out of the group, the card stays
// only while they can still write as an admin. A change of writer has
// already removed the card.
func setRecapGroup(ctx context.Context, member func(context.Context, string) (Member, error), by WishEditor, read FoundryRecap, to RecapGroupSettings, at time.Time) (recapWrite, error) {
	if to.World != "" && !recapWorldID.MatchString(to.World) {
		return recapWrite{}, ErrInvalidWorld
	}
	if !slices.Contains(by.Need, "lobby-admin") {
		if !slices.Contains(by.Need, FoundryAdminGrant) {
			return recapWrite{}, ErrAccessChanged
		}
		if !slices.Contains(by.Need, FoundryGrant) {
			by.Need = append(slices.Clone(by.Need), FoundryGrant)
		}
	}
	by.CoEdits = nil
	w := recapWrite{fences: []recapFence{{member: by, refused: ErrAccessChanged}}, read: read, next: read.setGroup(to, at)}
	keeper := w.next.Publisher
	if w.next.Shown == nil || keeper != read.Writer || !read.has(keeper) || w.next.has(keeper) {
		return w, nil
	}

	publisher, err := member(ctx, keeper.Email)
	if err != nil && !errors.Is(err, ErrNotFound) {
		return recapWrite{}, err
	}
	w.next = w.next.guarded(publisher, at)
	if recapMemberOf(publisher) != keeper {
		return w, nil
	}

	// DynamoDB accepts only one action per item. An Owner editing their
	// own place needs the grant check and the publisher check together.
	if NormalizeEmail(by.Email) != keeper.Email {
		w.fences = append(w.fences, recapFence{member: WishEditor{Email: keeper.Email, Generation: keeper.Generation}})
	}
	f := &w.fences[len(w.fences)-1]
	if !slices.Contains(f.member.Need, FoundryAdminGrant) {
		f.refused = ErrConflict
		if w.next.Shown == nil {
			f.withoutAdmin = true
		} else {
			f.member.Need = slices.Concat(f.member.Need, w.next.writeNeed(keeper))
		}
	}
	return w, nil
}

func saveRecapDraft(by RecapMember, read FoundryRecap, c RecapCard) recapWrite {
	return cardChange(by, read, func(r FoundryRecap) (FoundryRecap, error) { return r.saveDraft(c), nil })
}

func publishRecap(by RecapMember, read FoundryRecap, at time.Time) recapWrite {
	by = NewRecapMember(by.Email, by.Generation)
	return cardChange(by, read, func(r FoundryRecap) (FoundryRecap, error) { return r.publish(by, at) })
}

func withdrawRecap(by RecapMember, read FoundryRecap, at time.Time) recapWrite {
	return cardChange(by, read, func(r FoundryRecap) (FoundryRecap, error) { return r.withdraw(at) })
}

// losesFoundry reports whether replacing read with m takes one of Foundry's
// grants away.
func losesFoundry(read, m Member) bool {
	return slices.ContainsFunc([]string{FoundryGrant, FoundryAdminGrant}, func(g string) bool {
		return slices.Contains(read.Tools, g) && !slices.Contains(m.Tools, g)
	})
}

// The stores ask this before losesFoundry. A Member who had no Foundry had no
// card up, so losing Foundry Admin in the same change takes nothing down.
func gainsFoundry(read, m Member) bool {
	return !slices.Contains(read.Tools, FoundryGrant) && slices.Contains(m.Tools, FoundryGrant)
}

func recapKey(group string) string { return "recap#" + group }

type foundryRecapItem struct {
	ID      string     `dynamodbav:"id"`
	Kind    string     `dynamodbav:"kind"`
	Name    string     `dynamodbav:"name"`
	World   string     `dynamodbav:"world,omitempty"`
	Members []string   `dynamodbav:"members,stringset,omitempty"`
	Writer  string     `dynamodbav:"writer,omitempty"`
	Draft   RecapCard  `dynamodbav:"draft"`
	Shown   *RecapCard `dynamodbav:"shown,omitempty"`
	// Publisher is missing beside a card published before #465, which only the
	// writer could publish.
	Publisher string `dynamodbav:"publisher,omitempty"`
	At        string `dynamodbav:"at,omitempty"`
	Revision  int64  `dynamodbav:"revision"`
}

func newFoundryRecapItem(r FoundryRecap) foundryRecapItem {
	it := foundryRecapItem{ID: recapKey(r.Group), Kind: "recap", Name: r.Name, World: r.World, Draft: r.Draft, Shown: r.Shown, Revision: r.Revision}
	for _, m := range r.Members {
		it.Members = append(it.Members, m.member())
	}
	if r.Writer != (RecapMember{}) {
		it.Writer = r.Writer.member()
	}
	if r.Publisher != (RecapMember{}) {
		it.Publisher = r.Publisher.member()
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
	switch {
	case it.Shown == nil:
	case it.Publisher == "":
		r.Publisher = r.Writer
	default:
		r.Publisher = recapMemberFrom(it.Publisher)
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
	// away, so a publisher who can write now could when the card was read.
	publisher, err := d.GetMember(ctx, r.Publisher.Email)
	if err != nil && !errors.Is(err, ErrNotFound) {
		return FoundryRecap{}, err
	}
	return r.guarded(publisher, d.now()), nil
}

func (d *Dynamo) SetFoundryRecapGroup(ctx context.Context, by WishEditor, read FoundryRecap, to RecapGroupSettings, at time.Time) (FoundryRecap, error) {
	w, err := setRecapGroup(ctx, d.GetMember, by, read, to, at)
	if err != nil {
		return FoundryRecap{}, err
	}
	return d.writeRecap(ctx, "set recap group", w)
}

func (d *Dynamo) SaveFoundryRecapDraft(ctx context.Context, by RecapMember, read FoundryRecap, c RecapCard) (FoundryRecap, error) {
	return d.writeRecap(ctx, "save recap draft", saveRecapDraft(by, read, c))
}

func (d *Dynamo) PublishFoundryRecap(ctx context.Context, by RecapMember, read FoundryRecap, at time.Time) (FoundryRecap, error) {
	return d.writeRecap(ctx, "publish recap", publishRecap(by, read, at))
}

func (d *Dynamo) WithdrawFoundryRecap(ctx context.Context, by RecapMember, read FoundryRecap, at time.Time) (FoundryRecap, error) {
	return d.writeRecap(ctx, "withdraw recap", withdrawRecap(by, read, at))
}

func (d *Dynamo) writeRecap(ctx context.Context, operation string, w recapWrite) (FoundryRecap, error) {
	var held []heldAction
	for _, f := range w.fences {
		action := d.fence(f.member)
		if f.withoutAdmin {
			update := action.Update
			update.ExpressionAttributeNames["#tools"] = "tools"
			update.ExpressionAttributeValues[":admin"] = &types.AttributeValueMemberS{Value: FoundryAdminGrant}
			update.ConditionExpression = aws.String(*update.ConditionExpression + " AND NOT contains(#tools, :admin)")
		}
		held = append(held, heldAction{action, f.refused})
	}
	recap, err := d.recapAction(w.read, w.next)
	if err != nil {
		return FoundryRecap{}, err
	}
	if err := d.transact(ctx, operation, append(held, heldAction{recap, ErrConflict})...); err != nil {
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

// lostFoundry is the recap's part of a write that takes one of Foundry's
// grants from a Member and leaves them as now, for the record as read. It
// makes the change withoutGrant makes, and holds only what that change rests
// on: whether they are the writer, with a place in the group or without, and
// whether the published card is theirs. It never holds the revision, which the
// writer and the admins move with every save. So no save fails its condition,
// and a publish does only when it changes whose card is up. The change is then
// tried again (recapWithMember), as it is when a write under way at the same
// moment cancels the transaction. Taking the card away is one update that
// names no draft, so the draft stays as it was last saved, and a card the
// writer published after a read that showed none goes too. The record then
// keeps the time that card was published as the time it went.
func (d *Dynamo) lostFoundry(read FoundryRecap, now Member) (types.TransactWriteItem, error) {
	if read.Revision == 0 {
		// No record names nobody. It is held to there being none still.
		return d.recapAction(read, read)
	}
	who, next := recapMemberOf(now), read.withoutGrant(now, d.now())
	condition := "attribute_exists(#id) AND (attribute_not_exists(#writer) OR NOT #writer = :member)"
	theirs := "(attribute_exists(#publisher) AND #publisher = :member)"
	if read.Writer == who {
		condition = "#writer = :member AND contains(#members, :member)"
		if !read.has(who) {
			condition = "#writer = :member AND NOT contains(#members, :member)"
		}
		// A card with no publisher recorded is the writer's.
		theirs = "(attribute_not_exists(#publisher) OR #publisher = :member)"
	}
	update := "SET #kind = :kind"
	switch {
	case read.MayWrite(now):
		// The writer, who needs no Foundry Admin. Whoever's card is up stays.
	case next.Revision == read.Revision:
		condition += " AND (attribute_not_exists(#shown) OR NOT " + theirs + ")"
	case next.Shown != nil:
		update = "ADD #revision :one"
		condition += " AND attribute_exists(#shown) AND NOT " + theirs
	default:
		update = "REMOVE #shown, #publisher ADD #revision :one"
		if read.Shown != nil {
			update = "SET #at = :at " + update
		}
		condition += " AND (attribute_not_exists(#shown) OR " + theirs + ")"
	}
	names := map[string]string{"#at": "at", "#id": "id", "#kind": "kind", "#members": "members", "#publisher": "publisher", "#revision": "revision", "#shown": "shown", "#writer": "writer"}
	values := map[string]types.AttributeValue{
		":at":     &types.AttributeValueMemberS{Value: next.At.Format(time.RFC3339)},
		":kind":   &types.AttributeValueMemberS{Value: "recap"},
		":member": &types.AttributeValueMemberS{Value: who.member()},
		":one":    &types.AttributeValueMemberN{Value: "1"},
	}
	// DynamoDB refuses a placeholder that neither expression uses.
	unused := func(placeholder string) bool { return !strings.Contains(update+condition, placeholder) }
	maps.DeleteFunc(names, func(name, _ string) bool { return unused(name) })
	maps.DeleteFunc(values, func(value string, _ types.AttributeValue) bool { return unused(value) })
	return types.TransactWriteItem{Update: &types.Update{TableName: aws.String(d.table), Key: itemKey(recapKey(read.Group)), UpdateExpression: aws.String(update),
		ConditionExpression: aws.String(condition), ExpressionAttributeNames: names, ExpressionAttributeValues: values}}, nil
}

// Hold whether m has a place or is the writer, never the revision, so a draft
// save cannot hold up the grant. The Owner naming m or taking them out
// meanwhile makes the change retry against the new record.
func (d *Dynamo) gainedFoundry(read FoundryRecap, m RecapMember) (types.TransactWriteItem, error) {
	after := read.withFoundry(m)
	if read.Revision == 0 {
		return d.recapAction(read, after)
	}
	names := map[string]string{"#writer": "writer", "#members": "members"}
	values := map[string]types.AttributeValue{":member": &types.AttributeValueMemberS{Value: m.member()}}
	var update, condition string
	if after.Revision != read.Revision {
		update, condition = "ADD #revision :one", "#writer = :member OR contains(#members, :member)"
		names["#revision"], values[":one"] = "revision", &types.AttributeValueMemberN{Value: "1"}
	} else {
		update = "SET #kind = :kind"
		condition = "attribute_exists(#id) AND (attribute_not_exists(#writer) OR NOT #writer = :member) AND NOT contains(#members, :member)"
		names["#id"], names["#kind"], values[":kind"] = "id", "kind", &types.AttributeValueMemberS{Value: "recap"}
	}
	return types.TransactWriteItem{Update: &types.Update{TableName: aws.String(d.table), Key: itemKey(recapKey(read.Group)), UpdateExpression: aws.String(update),
		ConditionExpression: aws.String(condition), ExpressionAttributeNames: names, ExpressionAttributeValues: values}}, nil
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
	var publisher Member
	if m.current(r.Publisher.Email) {
		publisher = m.members[r.Publisher.Email]
	}
	return r.guarded(publisher, m.now()), nil
}

func (m *Memory) SetFoundryRecapGroup(ctx context.Context, by WishEditor, read FoundryRecap, to RecapGroupSettings, at time.Time) (FoundryRecap, error) {
	w, err := setRecapGroup(ctx, m.GetMember, by, read, to, at)
	if err != nil {
		return FoundryRecap{}, err
	}
	return m.writeRecap(w)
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

func (m *Memory) writeRecap(w recapWrite) (FoundryRecap, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, f := range w.fences {
		if !m.editing(f.member) || f.withoutAdmin && slices.Contains(m.members[NormalizeEmail(f.member.Email)].Tools, FoundryAdminGrant) {
			return FoundryRecap{}, f.refused
		}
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
