package store

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/dynamodb/attributevalue"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"

	"github.com/CraigDevJohnson/the-lobby/internal/useragent"
)

// Dynamo keeps Members, Sign-in sessions, Members' Let's Plan Soccer
// calendars and the family's wish lists in one DynamoDB table, told apart by
// a prefix on the key. Sessions and the holds on a wish list carry expires_at,
// which the table's TTL setting uses to remove them, and nothing else
// expires. A Member's calendar is items of its own, soccer#<email>,
// soccerlink#<secret>, google#<email> and icloud#<email>, separate from
// member#<email>, which `site member add` writes whole. DeleteMember also
// removes the reverse lookup of any legacy Member link. Each wish list is one
// item, wish#managed#<id> or wish#personal#<generation>#<email> (wishKey). A
// list with a public link also has wishlink#<digest of the link's token>, its
// lookup, a list with holds has wishholds#<digest of the list's key>, which
// holds them, and a managed list with co-editors has
// wisheditors#<digest of the list's key>, which names them. A Foundry group's
// recap is one item, recap#<group>.
type Dynamo struct {
	client *dynamodb.Client
	table  string
	// Now is the clock the site's own withdrawals of a recap card take their
	// time from. Nil means time.Now.
	Now func() time.Time
}

func NewDynamo(client *dynamodb.Client, table string) *Dynamo {
	return &Dynamo{client: client, table: table}
}

type memberItem struct {
	ID         string   `dynamodbav:"id"`
	Kind       string   `dynamodbav:"kind"`
	Email      string   `dynamodbav:"email"`
	Tools      []string `dynamodbav:"tools"`
	AddedAt    string   `dynamodbav:"added_at"`
	Generation string   `dynamodbav:"generation,omitempty"`
	// Removing is the mark DeleteMember sets before it deletes anything. Only
	// DeleteMember writes it, and no item made before it has it.
	Removing bool `dynamodbav:"removing,omitempty"`
}

type sessionItem struct {
	ID               string `dynamodbav:"id"`
	Kind             string `dynamodbav:"kind"`
	Email            string `dynamodbav:"email"`
	MemberGeneration string `dynamodbav:"member_generation,omitempty"`
	CreatedAt        string `dynamodbav:"created_at"`
	ExpiresAt        int64  `dynamodbav:"expires_at"`
	// An item from before the site kept a Sign-in session's device has
	// neither of these until its session renews.
	System  string `dynamodbav:"system,omitempty"`
	Browser string `dynamodbav:"browser,omitempty"`
}

func (it sessionItem) session() Session {
	created, _ := time.Parse(time.RFC3339, it.CreatedAt)
	return Session{
		ID:               strings.TrimPrefix(it.ID, "session#"),
		Email:            it.Email,
		MemberGeneration: it.MemberGeneration,
		CreatedAt:        created,
		ExpiresAt:        time.Unix(it.ExpiresAt, 0),
		Device:           useragent.Device{System: useragent.System(it.System), Browser: useragent.Browser(it.Browser)},
	}
}

type soccerItem struct {
	Email  string           `dynamodbav:"email"`
	Teams  []RememberedTeam `dynamodbav:"teams"`
	Secret string           `dynamodbav:"secret"`
}

type soccerLinkItem struct {
	Email string `dynamodbav:"email"`
}

type googleItem struct {
	ID            string              `dynamodbav:"id"`
	Kind          string              `dynamodbav:"kind"`
	Email         string              `dynamodbav:"email"`
	Account       string              `dynamodbav:"account"`
	Token         string              `dynamodbav:"token"`
	CalendarID    string              `dynamodbav:"calendar_id"`
	ConnectionID  string              `dynamodbav:"connection_id,omitempty"`
	Daily         bool                `dynamodbav:"daily,omitempty"`
	Written       []string            `dynamodbav:"written,omitempty"`
	Times         map[string]GameTime `dynamodbav:"times,omitempty"`
	DailyRevision int64               `dynamodbav:"daily_revision,omitempty"`
	DailyStopped  bool                `dynamodbav:"daily_stopped,omitempty"`
}

func (it googleItem) connection() Google {
	return Google{Email: it.Email, Account: it.Account, Token: it.Token, CalendarID: it.CalendarID, ConnectionID: it.ConnectionID,
		Daily: it.Daily, Written: it.Written, Times: it.Times, DailyRevision: it.DailyRevision, DailyStopped: it.DailyStopped}
}

func googleKey(email string) string { return "google#" + NormalizeEmail(email) }

type icloudItem struct {
	ID           string `dynamodbav:"id"`
	Kind         string `dynamodbav:"kind"`
	Email        string `dynamodbav:"email"`
	Account      string `dynamodbav:"account"`
	Password     string `dynamodbav:"password"`
	Home         string `dynamodbav:"home"`
	CalendarID   string `dynamodbav:"calendar_id"`
	ConnectionID string `dynamodbav:"connection_id,omitempty"`
	// The daily update's switch and the UIDs it has written (ADR 0015).
	// Connections made before it have neither, which reads as off and none.
	Daily   bool     `dynamodbav:"daily"`
	Written []string `dynamodbav:"written"`
	// Each written game's start and field, by UID (ADR 0017). An item
	// written before these were kept has no times, which reads as a nil map
	// beside its list.
	Times         map[string]GameTime `dynamodbav:"times"`
	DailyRevision int64               `dynamodbav:"daily_revision,omitempty"`
	DailyStopped  bool                `dynamodbav:"daily_stopped,omitempty"`
}

func (it icloudItem) connection() ICloud {
	return ICloud{Email: it.Email, Account: it.Account, Password: it.Password, Home: it.Home, CalendarID: it.CalendarID, ConnectionID: it.ConnectionID,
		Daily: it.Daily, Written: it.Written, Times: it.Times, DailyRevision: it.DailyRevision, DailyStopped: it.DailyStopped}
}

func icloudKey(email string) string { return "icloud#" + NormalizeEmail(email) }

func memberKey(email string) string      { return "member#" + NormalizeEmail(email) }
func sessionKey(id string) string        { return "session#" + id }
func soccerKey(email string) string      { return "soccer#" + NormalizeEmail(email) }
func soccerLinkKey(secret string) string { return "soccerlink#" + secret }

func (d *Dynamo) get(ctx context.Context, key string, out any) error {
	res, err := d.client.GetItem(ctx, &dynamodb.GetItemInput{
		TableName:      aws.String(d.table),
		Key:            map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: key}},
		ConsistentRead: aws.Bool(true),
	})
	if err != nil {
		// The error is logged, so it names only the kind of record: a
		// session's key is the sign-in cookie's value and a Member's is their
		// address.
		kind, _, _ := strings.Cut(key, "#")
		return fmt.Errorf("get %s: %w", kind, err)
	}
	if res.Item == nil {
		return ErrNotFound
	}
	return attributevalue.UnmarshalMap(res.Item, out)
}

func (d *Dynamo) put(ctx context.Context, item any) error {
	av, err := attributevalue.MarshalMap(item)
	if err != nil {
		return err
	}
	_, err = d.client.PutItem(ctx, &dynamodb.PutItemInput{TableName: aws.String(d.table), Item: av})
	return err
}

func (d *Dynamo) putForMember(ctx context.Context, email, kind string, item any) error {
	av, err := attributevalue.MarshalMap(item)
	if err != nil {
		return err
	}
	return d.writeForMember(ctx, email, "put "+kind, types.TransactWriteItem{Put: &types.Put{TableName: aws.String(d.table), Item: av}})
}

// The site role can Update the Member but cannot perform a ConditionCheck.
// Setting its existing kind lets the transaction require an active Member (ADR 0011).
func (d *Dynamo) writeForMember(ctx context.Context, email, operation string, actions ...types.TransactWriteItem) error {
	member := types.TransactWriteItem{Update: &types.Update{
		TableName:                 aws.String(d.table),
		Key:                       map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: memberKey(email)}},
		UpdateExpression:          aws.String("SET #kind = :member"),
		ConditionExpression:       aws.String("attribute_exists(#id) AND attribute_not_exists(#removing)"),
		ExpressionAttributeNames:  map[string]string{"#id": "id", "#kind": "kind", "#removing": "removing"},
		ExpressionAttributeValues: map[string]types.AttributeValue{":member": &types.AttributeValueMemberS{Value: "member"}},
	}}
	_, err := d.client.TransactWriteItems(ctx, &dynamodb.TransactWriteItemsInput{TransactItems: append([]types.TransactWriteItem{member}, actions...)})
	var canceled *types.TransactionCanceledException
	if errors.As(err, &canceled) {
		for _, reason := range canceled.CancellationReasons {
			if aws.ToString(reason.Code) == "ConditionalCheckFailed" {
				return ErrNotFound
			}
		}
	}
	if err != nil {
		return fmt.Errorf("%s: %w", operation, err)
	}
	return nil
}

func (d *Dynamo) del(ctx context.Context, key string) error {
	_, err := d.client.DeleteItem(ctx, &dynamodb.DeleteItemInput{
		TableName: aws.String(d.table),
		Key:       map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: key}},
	})
	return err
}

// connectionCondition identifies the exact credential record a caller
// read. Records created before connection IDs were added remain usable, but
// only while the stored credential still has no ID and is still the same.
func connectionCondition(connectionID, credentialName, credential string) (string, map[string]string, map[string]types.AttributeValue) {
	names := map[string]string{"#connection": "connection_id", "#credential": credentialName}
	values := map[string]types.AttributeValue{":credential": &types.AttributeValueMemberS{Value: credential}}
	if connectionID == "" {
		return "attribute_not_exists(#connection) AND #credential = :credential", names, values
	}
	values[":connection"] = &types.AttributeValueMemberS{Value: connectionID}
	return "#connection = :connection AND #credential = :credential", names, values
}

func conditionalResult(err error, operation string) error {
	var changed *types.ConditionalCheckFailedException
	switch {
	case errors.As(err, &changed):
		return ErrNotFound
	case err != nil:
		return fmt.Errorf("%s: %w", operation, err)
	default:
		return nil
	}
}

func (d *Dynamo) GetMember(ctx context.Context, email string) (Member, error) {
	var it memberItem
	if err := d.get(ctx, memberKey(email), &it); err != nil {
		return Member{}, err
	}
	if it.Removing {
		return Member{}, ErrRemoving
	}
	added, _ := time.Parse(time.RFC3339, it.AddedAt)
	return Member{Email: it.Email, Tools: it.Tools, AddedAt: added, Generation: it.Generation}, nil
}

// CreateMember puts the item only where the table has none for the address,
// so never over one being removed.
func (d *Dynamo) CreateMember(ctx context.Context, m Member) error {
	return d.putMember(ctx, m, "attribute_not_exists(#id)", map[string]string{"#id": "id"}, nil)
}

// ReplaceMember puts the item only over one that still has read's
// generation and Tools and is not being removed: the put writes the item
// whole, without the mark, so over a marked item it would undo the removal,
// and over Tools changed since the read it would put back what the other
// writer changed. An item written before generations has no such attribute,
// and read from it has "", so there the condition is an item without one.
// The Tools compare as a list, in order, as they were read. No Tools read
// from an item that holds them as an empty list, as null, as one written
// before #206 with none does, or not at all: each is what was read.
// Losing either Foundry grant may withdraw a card, and gaining Foundry may
// move the recap's revision. Hold what decides that in the same transaction
// as the Member's new grants.
func (d *Dynamo) ReplaceMember(ctx context.Context, read, m Member) error {
	tools, err := attributevalue.Marshal(nonNil(read.Tools))
	if err != nil {
		return err
	}
	names := map[string]string{"#generation": "generation", "#removing": "removing", "#tools": "tools"}
	values := map[string]types.AttributeValue{":tools": tools}
	same := "#tools = :tools"
	if len(read.Tools) == 0 {
		same = "(attribute_not_exists(#tools) OR attribute_type(#tools, :null) OR #tools = :tools)"
		values[":null"] = &types.AttributeValueMemberS{Value: "NULL"}
	}
	condition := "#generation = :generation AND attribute_not_exists(#removing) AND " + same
	if read.Generation == "" {
		names["#id"] = "id"
		condition = "attribute_exists(#id) AND attribute_not_exists(#generation) AND attribute_not_exists(#removing) AND " + same
	} else {
		values[":generation"] = &types.AttributeValueMemberS{Value: read.Generation}
	}
	gains := gainsFoundry(read, m)
	if !gains && !losesFoundry(read, m) {
		return d.putMember(ctx, m, condition, names, values)
	}
	put, err := d.memberPut(m, condition, names, values)
	if err != nil {
		return err
	}
	left := Member{Email: m.Email, Generation: read.Generation, Tools: m.Tools}
	return d.recapWithMember(ctx, "put member", func(recap FoundryRecap) (types.TransactWriteItem, bool, error) {
		if gains {
			action, err := d.gainedFoundry(recap, recapMemberOf(left))
			return action, true, err
		}
		action, err := d.lostFoundry(recap, left)
		return action, true, err
	}, heldAction{types.TransactWriteItem{Put: put}, ErrConflict})
}

// nonNil is tools as a list, never null: the store writes a Member's Tools
// as a list, so ReplaceMember's condition can compare them.
func nonNil(tools []string) []string {
	if tools == nil {
		return []string{}
	}
	return tools
}

// putMember writes a Member's item whole, and only while the item in the
// table meets the condition: DynamoDB refusing it is ErrConflict. Like get,
// any other failure names only the kind of record.
func (d *Dynamo) putMember(ctx context.Context, m Member, condition string, names map[string]string, values map[string]types.AttributeValue) error {
	put, err := d.memberPut(m, condition, names, values)
	if err != nil {
		return err
	}
	_, err = d.client.PutItem(ctx, &dynamodb.PutItemInput{
		TableName:                 put.TableName,
		Item:                      put.Item,
		ConditionExpression:       put.ConditionExpression,
		ExpressionAttributeNames:  put.ExpressionAttributeNames,
		ExpressionAttributeValues: put.ExpressionAttributeValues,
	})
	var changed *types.ConditionalCheckFailedException
	switch {
	case errors.As(err, &changed):
		return ErrConflict
	case err != nil:
		return fmt.Errorf("put member: %w", err)
	}
	return nil
}

// memberPut is the write of a Member's whole item, for putMember and for a
// transaction.
func (d *Dynamo) memberPut(m Member, condition string, names map[string]string, values map[string]types.AttributeValue) (*types.Put, error) {
	m.Email = NormalizeEmail(m.Email)
	if m.AddedAt.IsZero() {
		m.AddedAt = time.Now().UTC()
	}
	item, err := attributevalue.MarshalMap(memberItem{ID: memberKey(m.Email), Kind: "member", Email: m.Email, Tools: nonNil(m.Tools), AddedAt: m.AddedAt.Format(time.RFC3339), Generation: m.Generation})
	if err != nil {
		return nil, err
	}
	return &types.Put{
		TableName:                 aws.String(d.table),
		Item:                      item,
		ConditionExpression:       aws.String(condition),
		ExpressionAttributeNames:  names,
		ExpressionAttributeValues: values,
	}, nil
}

func (d *Dynamo) DeleteMember(ctx context.Context, email string, unless ...string) error {
	// The mark first: from here GetMember answers ErrRemoving, so the Member
	// has no access, and no calendar item of theirs can be written
	// (putForMember), whatever happens to the deletes below. An address with
	// no Member item has nothing to mark, and what is left of its calendar is
	// still deleted.
	// The mark answers the item as marked, so the rest of the removal knows
	// which membership it is removing even if the address is invited again
	// while it runs.
	condition := "attribute_exists(#id)"
	names := map[string]string{"#id": "id", "#removing": "removing"}
	values := map[string]types.AttributeValue{":removing": &types.AttributeValueMemberBOOL{Value: true}}
	// A grant in unless refuses the mark while the item holds it. When the
	// condition fails DynamoDB then answers the item, if there is one, which
	// tells an item that holds the grant from no item.
	var failed types.ReturnValuesOnConditionCheckFailure
	for i, g := range unless {
		v := fmt.Sprintf(":unless%d", i)
		condition += " AND NOT contains(#tools, " + v + ")"
		names["#tools"] = "tools"
		values[v] = &types.AttributeValueMemberS{Value: g}
		failed = types.ReturnValuesOnConditionCheckFailureAllOld
	}
	out, err := d.client.UpdateItem(ctx, &dynamodb.UpdateItemInput{
		TableName:                           aws.String(d.table),
		Key:                                 map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: memberKey(email)}},
		UpdateExpression:                    aws.String("SET #removing = :removing"),
		ConditionExpression:                 aws.String(condition),
		ExpressionAttributeNames:            names,
		ExpressionAttributeValues:           values,
		ReturnValues:                        types.ReturnValueAllNew,
		ReturnValuesOnConditionCheckFailure: failed,
	})
	var missing *types.ConditionalCheckFailedException
	marked := err == nil
	var was memberItem
	switch {
	case errors.As(err, &missing) && missing.Item != nil:
		return ErrConflict
	case errors.As(err, &missing):
	case err != nil:
		return fmt.Errorf("mark member: %w: %w", ErrMarkUnconfirmed, err)
	default:
		if err := attributevalue.UnmarshalMap(out.Attributes, &was); err != nil {
			return fmt.Errorf("mark member: %w", err)
		}
	}
	// Read the calendar before deleting anything because its secret is the
	// Member link's key. The Member itself goes last, so any cleanup failure
	// leaves removal retryable and prevents the same address being added while
	// data from this membership remains.
	s, err := d.GetSoccer(ctx, email)
	switch {
	case errors.Is(err, ErrNotFound):
	case err != nil:
		return err
	default:
		// The link first, so it stops even if the rest fails.
		if s.Secret != "" {
			if err := d.del(ctx, soccerLinkKey(s.Secret)); err != nil {
				return err
			}
		}
		if err := d.del(ctx, soccerKey(email)); err != nil {
			return err
		}
	}
	if err := d.del(ctx, googleKey(email)); err != nil {
		return err
	}
	if err := d.del(ctx, icloudKey(email)); err != nil {
		return err
	}
	// The personal wish list is keyed by the membership marked, so a removal
	// running late never reaches one made after the address was invited
	// again. With no Member item there was no membership to mark, and so no
	// list a removal had not already deleted.
	if !marked {
		return nil
	}
	// The mark refuses every change to the list, so the token read here is
	// its last. The link's lookup goes before the list that names it, so a
	// removal tried again still finds both.
	key := personalWishKey(email, was.Generation)
	l, err := d.getWishList(ctx, key)
	if err != nil {
		return err
	}
	if l.Share.Token != "" {
		if err := d.del(ctx, wishLinkKey(l.Share.Token)); err != nil {
			return fmt.Errorf("delete wishlink: %w", err)
		}
	}
	if err := d.del(ctx, key); err != nil {
		return fmt.Errorf("delete wish: %w", err)
	}
	// After the list, which no hold can be made on once it is gone.
	if err := d.del(ctx, wishHoldsKey(key)); err != nil {
		return fmt.Errorf("delete wishholds: %w", err)
	}
	removed := NewRecapMember(email, was.Generation)
	if err := d.recapWithMember(ctx, "remove member from recap", func(recap FoundryRecap) (types.TransactWriteItem, bool, error) {
		next := recap.withoutMember(removed, d.now())
		if next.Revision == recap.Revision {
			return types.TransactWriteItem{}, false, nil
		}
		action, err := d.recapAction(recap, next)
		return action, true, err
	}); err != nil {
		return err
	}
	return d.deleteMarkedMember(ctx, email, was.Generation)
}

func (d *Dynamo) deleteMarkedMember(ctx context.Context, email, generation string) error {
	condition := "attribute_exists(#removing) AND attribute_not_exists(#generation)"
	names := map[string]string{"#removing": "removing", "#generation": "generation"}
	var values map[string]types.AttributeValue
	if generation != "" {
		condition = "attribute_exists(#removing) AND #generation = :generation"
		values = map[string]types.AttributeValue{":generation": &types.AttributeValueMemberS{Value: generation}}
	}
	_, err := d.client.DeleteItem(ctx, &dynamodb.DeleteItemInput{
		TableName:                 aws.String(d.table),
		Key:                       map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: memberKey(email)}},
		ConditionExpression:       aws.String(condition),
		ExpressionAttributeNames:  names,
		ExpressionAttributeValues: values,
	})
	if err := conditionalResult(err, "delete member"); err != nil && !errors.Is(err, ErrNotFound) {
		return err
	}
	return nil
}

func (d *Dynamo) ListMembers(ctx context.Context) ([]Member, error) {
	var out []Member
	// Strongly consistent, like get, so Lobby Admin's answer to a change
	// shows that change.
	p := dynamodb.NewScanPaginator(d.client, &dynamodb.ScanInput{
		TableName:                 aws.String(d.table),
		ConsistentRead:            aws.Bool(true),
		FilterExpression:          aws.String("kind = :k"),
		ExpressionAttributeValues: map[string]types.AttributeValue{":k": &types.AttributeValueMemberS{Value: "member"}},
	})
	for p.HasMorePages() {
		page, err := p.NextPage(ctx)
		if err != nil {
			return nil, err
		}
		var items []memberItem
		if err := attributevalue.UnmarshalListOfMaps(page.Items, &items); err != nil {
			return nil, err
		}
		for _, it := range items {
			added, _ := time.Parse(time.RFC3339, it.AddedAt)
			out = append(out, Member{Email: it.Email, Tools: it.Tools, AddedAt: added, Generation: it.Generation})
		}
	}
	return out, nil
}

func (d *Dynamo) GetSession(ctx context.Context, id string) (Session, error) {
	var it sessionItem
	if err := d.get(ctx, sessionKey(id), &it); err != nil {
		return Session{}, err
	}
	s := it.session()
	if !s.ExpiresAt.After(time.Now()) {
		// TTL deletion lags; treat an expired item as gone.
		return Session{}, ErrNotFound
	}
	return s, nil
}

func (d *Dynamo) PutSession(ctx context.Context, s Session) error {
	return d.put(ctx, sessionItem{
		ID:               sessionKey(s.ID),
		Kind:             "session",
		Email:            s.Email,
		MemberGeneration: s.MemberGeneration,
		CreatedAt:        s.CreatedAt.UTC().Format(time.RFC3339),
		ExpiresAt:        s.ExpiresAt.Unix(),
		System:           string(s.Device.System),
		Browser:          string(s.Device.Browser),
	})
}

// RenewSession changes only the expiry and the device, and only if the item
// still has the expiry read by the request. A deletion makes the condition
// fail, so an in-flight request cannot recreate a deleted session. A later
// expiry means another request already renewed the same live session and is
// also success.
func (d *Dynamo) RenewSession(ctx context.Context, id string, currentExpiresAt, expiresAt time.Time, device useragent.Device) error {
	_, err := d.client.UpdateItem(ctx, &dynamodb.UpdateItemInput{
		TableName:           aws.String(d.table),
		Key:                 map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: sessionKey(id)}},
		UpdateExpression:    aws.String("SET #expires = :expires, #system = :system, #browser = :browser"),
		ConditionExpression: aws.String("#expires = :current"),
		ExpressionAttributeNames: map[string]string{
			"#expires": "expires_at",
			"#system":  "system",
			"#browser": "browser",
		},
		ExpressionAttributeValues: map[string]types.AttributeValue{
			":current": &types.AttributeValueMemberN{Value: strconv.FormatInt(currentExpiresAt.Unix(), 10)},
			":expires": &types.AttributeValueMemberN{Value: strconv.FormatInt(expiresAt.Unix(), 10)},
			":system":  &types.AttributeValueMemberS{Value: string(device.System)},
			":browser": &types.AttributeValueMemberS{Value: string(device.Browser)},
		},
	})
	var changed *types.ConditionalCheckFailedException
	switch {
	case errors.As(err, &changed):
		current, getErr := d.GetSession(ctx, id)
		switch {
		case getErr != nil:
			return getErr
		case current.ExpiresAt.After(currentExpiresAt):
			return nil
		default:
			return ErrNotFound
		}
	case err != nil:
		return fmt.Errorf("renew session: %w", err)
	}
	return nil
}

func (d *Dynamo) DeleteSession(ctx context.Context, id string) error {
	return d.del(ctx, sessionKey(id))
}

// ListSessions reads the whole table, as ListMembers does, keeping the
// sessions that haven't expired: TTL deletion lags, as GetSession allows.
func (d *Dynamo) ListSessions(ctx context.Context) ([]Session, error) {
	var out []Session
	now := time.Now()
	// Strongly consistent, so Sign out everywhere also finds a session started
	// a moment before.
	p := dynamodb.NewScanPaginator(d.client, &dynamodb.ScanInput{
		TableName:                 aws.String(d.table),
		ConsistentRead:            aws.Bool(true),
		FilterExpression:          aws.String("kind = :k"),
		ExpressionAttributeValues: map[string]types.AttributeValue{":k": &types.AttributeValueMemberS{Value: "session"}},
	})
	for p.HasMorePages() {
		page, err := p.NextPage(ctx)
		if err != nil {
			// Like get, the error names only the kind of record.
			return nil, fmt.Errorf("list sessions: %w", err)
		}
		var items []sessionItem
		if err := attributevalue.UnmarshalListOfMaps(page.Items, &items); err != nil {
			return nil, fmt.Errorf("list sessions: %w", err)
		}
		for _, it := range items {
			if s := it.session(); s.ExpiresAt.After(now) {
				out = append(out, s)
			}
		}
	}
	return out, nil
}

func (d *Dynamo) GetSoccer(ctx context.Context, email string) (Soccer, error) {
	var it soccerItem
	if err := d.get(ctx, soccerKey(email), &it); err != nil {
		return Soccer{}, err
	}
	return Soccer{Email: it.Email, Teams: it.Teams, Secret: it.Secret}, nil
}

func (d *Dynamo) UpdateSoccerTeams(ctx context.Context, was Soccer, teams []RememberedTeam) error {
	if was.Teams == nil {
		was.Teams = []RememberedTeam{}
	}
	if teams == nil {
		teams = []RememberedTeam{}
	}
	previous, err := attributevalue.Marshal(was.Teams)
	if err != nil {
		return err
	}
	next, err := attributevalue.Marshal(teams)
	if err != nil {
		return err
	}
	names := map[string]string{"#teams": "teams", "#secret": "secret"}
	values := map[string]types.AttributeValue{
		":next": next, ":previous": previous, ":secret": &types.AttributeValueMemberS{Value: was.Secret},
	}
	condition := "#teams = :previous AND #secret = :secret"
	update := "SET #teams = :next"
	if was.Secret == "" {
		condition = "#teams = :previous AND (attribute_not_exists(#secret) OR #secret = :secret)"
		if len(was.Teams) == 0 {
			condition = "attribute_not_exists(#id) OR (" + condition + ")"
			update += ", #kind = :kind, #email = :email"
			names["#id"], names["#kind"], names["#email"] = "id", "kind", "email"
			values[":kind"] = &types.AttributeValueMemberS{Value: "soccer"}
			values[":email"] = &types.AttributeValueMemberS{Value: NormalizeEmail(was.Email)}
		}
	}
	return d.writeForMember(ctx, was.Email, "update soccer teams", types.TransactWriteItem{Update: &types.Update{
		TableName:                 aws.String(d.table),
		Key:                       map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: soccerKey(was.Email)}},
		UpdateExpression:          aws.String(update),
		ConditionExpression:       aws.String(condition),
		ExpressionAttributeNames:  names,
		ExpressionAttributeValues: values,
	}})
}

func (d *Dynamo) RevokeSoccerLink(ctx context.Context, was Soccer) error {
	if was.Secret == "" {
		return nil
	}
	return d.writeForMember(ctx, was.Email, "revoke soccer link",
		types.TransactWriteItem{Update: &types.Update{
			TableName:                 aws.String(d.table),
			Key:                       map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: soccerKey(was.Email)}},
			UpdateExpression:          aws.String("REMOVE #secret"),
			ConditionExpression:       aws.String("#secret = :secret"),
			ExpressionAttributeNames:  map[string]string{"#secret": "secret"},
			ExpressionAttributeValues: map[string]types.AttributeValue{":secret": &types.AttributeValueMemberS{Value: was.Secret}},
		}},
		types.TransactWriteItem{Delete: &types.Delete{
			TableName: aws.String(d.table),
			Key:       map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: soccerLinkKey(was.Secret)}},
		}},
	)
}

func (d *Dynamo) SoccerLink(ctx context.Context, secret string) (string, error) {
	var it soccerLinkItem
	if err := d.get(ctx, soccerLinkKey(secret), &it); err != nil {
		return "", err
	}
	return it.Email, nil
}

func (d *Dynamo) GetGoogle(ctx context.Context, email string) (Google, error) {
	var it googleItem
	if err := d.get(ctx, googleKey(email), &it); err != nil {
		return Google{}, err
	}
	return it.connection(), nil
}

func (d *Dynamo) PutGoogle(ctx context.Context, g Google) error {
	g.Email = NormalizeEmail(g.Email)
	return d.putForMember(ctx, g.Email, "google", googleItem{ID: googleKey(g.Email), Kind: "google", Email: g.Email, Account: g.Account, Token: g.Token, CalendarID: g.CalendarID, ConnectionID: g.ConnectionID,
		Daily: g.Daily, Written: g.Written, Times: g.Times, DailyRevision: g.DailyRevision, DailyStopped: g.DailyStopped})
}

func (d *Dynamo) UpdateGoogleCalendar(ctx context.Context, current Google, calendarID string) error {
	return d.updateCalendar(ctx, current.record(), calendarID, nil)
}

func (d *Dynamo) UpdateGoogleDailySwitch(ctx context.Context, current Google, on bool, calendarID string) error {
	return d.updateCalendar(ctx, current.record(), calendarID, &on)
}

func (d *Dynamo) DeleteGoogleConnection(ctx context.Context, current Google) error {
	condition, names, values := connectionCondition(current.ConnectionID, "token", current.Token)
	_, err := d.client.DeleteItem(ctx, &dynamodb.DeleteItemInput{
		TableName:                 aws.String(d.table),
		Key:                       map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: googleKey(current.Email)}},
		ConditionExpression:       aws.String(condition),
		ExpressionAttributeNames:  names,
		ExpressionAttributeValues: values,
	})
	return conditionalResult(err, "delete google")
}

func (d *Dynamo) GetICloud(ctx context.Context, email string) (ICloud, error) {
	var it icloudItem
	if err := d.get(ctx, icloudKey(email), &it); err != nil {
		return ICloud{}, err
	}
	return it.connection(), nil
}

func (d *Dynamo) PutICloud(ctx context.Context, c ICloud) error {
	c.Email = NormalizeEmail(c.Email)
	return d.putForMember(ctx, c.Email, "icloud", icloudItem{ID: icloudKey(c.Email), Kind: "icloud", Email: c.Email, Account: c.Account, Password: c.Password, Home: c.Home, CalendarID: c.CalendarID, ConnectionID: c.ConnectionID,
		Daily: c.Daily, Written: c.Written, Times: c.Times, DailyRevision: c.DailyRevision, DailyStopped: c.DailyStopped})
}

func (d *Dynamo) UpdateICloudCalendar(ctx context.Context, current ICloud, calendarID string) error {
	return d.updateCalendar(ctx, current.record(), calendarID, nil)
}

func (d *Dynamo) UpdateICloudDailySwitch(ctx context.Context, current ICloud, on bool, calendarID string) error {
	return d.updateCalendar(ctx, current.record(), calendarID, &on)
}

func (d *Dynamo) updateCalendar(ctx context.Context, r calendarRecord, calendarID string, daily *bool) error {
	next := r.nextSettings(calendarID, daily)
	condition, names, values := connectionCondition(r.connectionID, r.credentialName, r.credential)
	condition += " AND #calendar = :current_calendar"
	names["#calendar"] = "calendar_id"
	values[":current_calendar"] = &types.AttributeValueMemberS{Value: r.calendarID}
	if r.daily {
		condition += " AND #daily = :current_daily"
	} else {
		condition += " AND (attribute_not_exists(#daily) OR #daily = :current_daily)"
	}
	names["#daily"] = "daily"
	values[":current_daily"] = &types.AttributeValueMemberBOOL{Value: r.daily}
	var set []string
	if daily != nil {
		values[":daily"] = &types.AttributeValueMemberBOOL{Value: next.daily}
		set = append(set, "#daily = :daily")
	}
	if daily == nil || r.calendarID != next.calendarID {
		set = append(set, "#calendar = :calendar")
		values[":calendar"] = &types.AttributeValueMemberS{Value: next.calendarID}
	}
	if r.calendarID != next.calendarID {
		set = append(set, "#written = :written", "#times = :times")
		names["#written"], names["#times"] = "written", "times"
		values[":written"] = &types.AttributeValueMemberNULL{Value: true}
		values[":times"] = &types.AttributeValueMemberNULL{Value: true}
	}
	update := "SET " + strings.Join(set, ", ")
	if daily != nil {
		update += " REMOVE #stopped"
		names["#stopped"] = "daily_stopped"
	}
	if next.dailyRevision != r.dailyRevision {
		update += " ADD #revision :one"
		names["#revision"] = "daily_revision"
		values[":one"] = &types.AttributeValueMemberN{Value: "1"}
	}
	return d.updateConnection(ctx, r.key, update, condition, names, values)
}

func (d *Dynamo) updateConnection(ctx context.Context, key, update, condition string, names map[string]string, values map[string]types.AttributeValue) error {
	_, err := d.client.UpdateItem(ctx, &dynamodb.UpdateItemInput{
		TableName:                 aws.String(d.table),
		Key:                       map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: key}},
		UpdateExpression:          aws.String(update),
		ConditionExpression:       aws.String(condition),
		ExpressionAttributeNames:  names,
		ExpressionAttributeValues: values,
	})
	kind, _, _ := strings.Cut(key, "#")
	return conditionalResult(err, "update "+kind)
}

func (d *Dynamo) DeleteICloudConnection(ctx context.Context, current ICloud) error {
	condition, names, values := connectionCondition(current.ConnectionID, "password", current.Password)
	_, err := d.client.DeleteItem(ctx, &dynamodb.DeleteItemInput{
		TableName:                 aws.String(d.table),
		Key:                       map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: icloudKey(current.Email)}},
		ConditionExpression:       aws.String(condition),
		ExpressionAttributeNames:  names,
		ExpressionAttributeValues: values,
	})
	return conditionalResult(err, "delete icloud")
}

func (d *Dynamo) DeleteICloud(ctx context.Context, email string) error {
	return d.del(ctx, icloudKey(email))
}

func (d *Dynamo) ListGoogle(ctx context.Context) ([]Google, error) {
	return listConnections[googleItem, Google](ctx, d, "google")
}

func (d *Dynamo) ListICloud(ctx context.Context) ([]ICloud, error) {
	return listConnections[icloudItem, ICloud](ctx, d, "icloud")
}

// Scheduled workers check each connection again before writing to its calendar.
func listConnections[T interface{ connection() C }, C any](ctx context.Context, d *Dynamo, kind string) ([]C, error) {
	var out []C
	p := dynamodb.NewScanPaginator(d.client, &dynamodb.ScanInput{
		TableName:                 aws.String(d.table),
		FilterExpression:          aws.String("kind = :k"),
		ExpressionAttributeValues: map[string]types.AttributeValue{":k": &types.AttributeValueMemberS{Value: kind}},
	})
	for p.HasMorePages() {
		page, err := p.NextPage(ctx)
		if err != nil {
			return nil, fmt.Errorf("list %s: %w", kind, err)
		}
		var items []T
		if err := attributevalue.UnmarshalListOfMaps(page.Items, &items); err != nil {
			return nil, fmt.Errorf("list %s: %w", kind, err)
		}
		for _, it := range items {
			out = append(out, it.connection())
		}
	}
	return out, nil
}

func (d *Dynamo) UpdateGoogleDaily(ctx context.Context, g Google) error {
	return d.updateDaily(ctx, g.record(), g.Written, g.Times)
}

func (d *Dynamo) UpdateICloudDaily(ctx context.Context, c ICloud) error {
	return d.updateDaily(ctx, c.record(), c.Written, c.Times)
}

func (d *Dynamo) updateDaily(ctx context.Context, r calendarRecord, ids []string, gameTimes map[string]GameTime) error {
	written, err := attributevalue.Marshal(ids)
	if err != nil {
		return err
	}
	times, err := attributevalue.Marshal(gameTimes)
	if err != nil {
		return err
	}
	condition, names, values := connectionCondition(r.connectionID, r.credentialName, r.credential)
	condition += " AND #calendar = :calendar AND #daily = :on"
	names["#daily"], names["#written"], names["#times"], names["#calendar"] = "daily", "written", "times", "calendar_id"
	values[":daily"] = &types.AttributeValueMemberBOOL{Value: r.daily}
	values[":on"] = &types.AttributeValueMemberBOOL{Value: true}
	values[":written"], values[":times"] = written, times
	values[":calendar"] = &types.AttributeValueMemberS{Value: r.calendarID}
	names["#revision"] = "daily_revision"
	values[":revision"] = &types.AttributeValueMemberN{Value: strconv.FormatInt(r.dailyRevision, 10)}
	if r.dailyRevision == 0 {
		condition += " AND (attribute_not_exists(#revision) OR #revision = :revision)"
	} else {
		condition += " AND #revision = :revision"
	}
	update := "SET #daily = :daily, #written = :written, #times = :times"
	names["#stopped"] = "daily_stopped"
	if r.dailyStopped {
		update += ", #stopped = :stopped"
		values[":stopped"] = &types.AttributeValueMemberBOOL{Value: true}
	} else {
		update += " REMOVE #stopped"
	}
	update += " ADD #revision :one"
	values[":one"] = &types.AttributeValueMemberN{Value: "1"}
	return d.updateConnection(ctx, r.key, update, condition, names, values)
}

func (d *Dynamo) ClearGoogleDailyStopped(ctx context.Context, current Google) error {
	return d.clearDailyStopped(ctx, current.record())
}

func (d *Dynamo) ClearICloudDailyStopped(ctx context.Context, current ICloud) error {
	return d.clearDailyStopped(ctx, current.record())
}

func (d *Dynamo) clearDailyStopped(ctx context.Context, r calendarRecord) error {
	condition, names, values := connectionCondition(r.connectionID, r.credentialName, r.credential)
	names["#stopped"] = "daily_stopped"
	values[":stopped"] = &types.AttributeValueMemberBOOL{Value: true}
	return d.updateConnection(ctx, r.key, "REMOVE #stopped", condition+" AND #stopped = :stopped", names, values)
}

// IsNotFound reports whether err means the item does not exist.
func IsNotFound(err error) bool { return errors.Is(err, ErrNotFound) }

// wishItem is one wish list's item. Owner and OwnerGeneration are a
// personal list's membership; a legacy membership's generation is "", and
// is left out. A list with no public link has no share_token, and one never
// marked has no purchase_revision. Purchases holds each purchased wish's
// purchases as one string (purchasesItem).
type wishItem struct {
	ID              string   `dynamodbav:"id"`
	Kind            string   `dynamodbav:"kind"`
	ListID          string   `dynamodbav:"list_id"`
	ListKind        string   `dynamodbav:"list_kind"`
	Name            string   `dynamodbav:"name"`
	Notes           *string  `dynamodbav:"notes,omitempty"`
	Links           []string `dynamodbav:"links,omitempty"`
	Revision        int64    `dynamodbav:"revision"`
	Wishes          []Wish   `dynamodbav:"wishes"`
	Received        []Wish   `dynamodbav:"received,omitempty"`
	Owner           string   `dynamodbav:"owner,omitempty"`
	OwnerGeneration string   `dynamodbav:"owner_generation,omitempty"`

	ShareToken       string            `dynamodbav:"share_token,omitempty"`
	ShareNotes       bool              `dynamodbav:"share_notes,omitempty"`
	ShareListNotes   bool              `dynamodbav:"share_list_notes,omitempty"`
	Purchases        map[string]string `dynamodbav:"purchases,omitempty"`
	PurchaseRevision int64             `dynamodbav:"purchase_revision,omitempty"`
}

func (it wishItem) list() (WishList, error) {
	purchases, err := purchasesFrom(it.Purchases)
	var links *[]string
	if len(it.Links) > 0 {
		links = new(slices.Clone(it.Links))
	}
	return WishList{ID: it.ListID, Kind: it.ListKind, Name: it.Name, Notes: it.Notes, Links: links, Revision: it.Revision, Wishes: it.Wishes, Received: it.Received, Owner: it.Owner, OwnerGeneration: it.OwnerGeneration,
		Share: WishShare{Token: it.ShareToken, ShowNotes: it.ShareNotes, ShowListNotes: it.ShareListNotes}, Purchases: purchases, PurchaseRevision: it.PurchaseRevision}, err
}

// purchasesPrefix begins a wish's purchases in the table, unless they are
// one unit held by one buyer: then they are that buyer's key alone, as every
// purchase was before quantities. Otherwise the prefix is followed by the
// units as JSON, by buyer. So the table still holds a string for each wish,
// which the site from before quantities reads, and keeps, as a mark by
// someone else. Buyer keys are hex digests, which never begin with it.
const purchasesPrefix = "v2:"

func purchasesItem(purchases map[string]map[string]int) map[string]string {
	if purchases == nil {
		return nil
	}
	out := make(map[string]string, len(purchases))
	for id, marks := range purchases {
		if buyer, ok := oneMark(marks); ok {
			out[id] = buyer
			continue
		}
		raw, _ := json.Marshal(marks) // a map of strings to numbers always encodes
		out[id] = purchasesPrefix + string(raw)
	}
	return out
}

func oneMark(marks map[string]int) (string, bool) {
	for buyer, n := range marks {
		return buyer, len(marks) == 1 && n == 1 && !strings.HasPrefix(buyer, purchasesPrefix)
	}
	return "", false
}

func purchasesFrom(item map[string]string) (map[string]map[string]int, error) {
	if len(item) == 0 {
		return nil, nil
	}
	out := make(map[string]map[string]int, len(item))
	for id, value := range item {
		raw, counted := strings.CutPrefix(value, purchasesPrefix)
		if !counted {
			out[id] = map[string]int{value: 1}
			continue
		}
		var marks map[string]int
		if err := json.Unmarshal([]byte(raw), &marks); err != nil {
			return nil, errors.New("a wish's purchases are unreadable")
		}
		for _, n := range marks {
			if n < 1 {
				return nil, errors.New("a wish's purchases are unreadable")
			}
		}
		out[id] = marks
	}
	return out, nil
}

// wishHoldsItem is the holds on one wish list's wishes, by wish ID and then
// by the shopper's opaque key, each the time the hold ends in Unix seconds.
// It is an item of its own, so the list's item stays at its size (ADR 0019),
// and it is written in the same transaction as the list's whenever the holds
// change. A list has at most MaxWishes wishes with at most MaxWishQuantity
// holds each. ExpiresAt, the latest of those times, is the table's TTL
// attribute: it removes the item some time after every hold on it has ended,
// and only to clean up, since nothing reads the time it removes it.
type wishHoldsItem struct {
	ID        string                      `dynamodbav:"id"`
	Kind      string                      `dynamodbav:"kind"`
	Holds     map[string]map[string]int64 `dynamodbav:"holds"`
	ExpiresAt int64                       `dynamodbav:"expires_at"`
}

// wishHoldsKey is where the holds on the list kept at listKey are. It holds
// the digest of the list's key, which names a personal list's Member.
func wishHoldsKey(listKey string) string {
	digest := sha256.Sum256([]byte(listKey))
	return "wishholds#" + hex.EncodeToString(digest[:])
}

// wishEditorsItem is a managed list's co-editors, each as
// WishCoEditor.member gives them. Like the holds, it is an item of its own so
// the list's item stays at its size, written in the same transaction as the
// list's (ADR 0019). A set cannot be empty, so a list without co-editors has
// no item.
type wishEditorsItem struct {
	ID      string   `dynamodbav:"id"`
	Kind    string   `dynamodbav:"kind"`
	Members []string `dynamodbav:"members,stringset"`
}

func wishEditorsKey(listKey string) string {
	digest := sha256.Sum256([]byte(listKey))
	return "wisheditors#" + hex.EncodeToString(digest[:])
}

func newWishEditorsItem(listKey string, editors []WishCoEditor) wishEditorsItem {
	it := wishEditorsItem{ID: wishEditorsKey(listKey), Kind: "wisheditors"}
	for _, e := range editors {
		it.Members = append(it.Members, e.member())
	}
	return it
}

func (it wishEditorsItem) editors() []WishCoEditor {
	var editors []WishCoEditor
	for _, member := range it.Members {
		editors = append(editors, coEditorFrom(member))
	}
	return coEditorSet(editors)
}

func newWishHoldsItem(listKey string, holds map[string]map[string]int64) wishHoldsItem {
	last := int64(0)
	for _, each := range holds {
		for _, until := range each {
			last = max(last, until)
		}
	}
	return wishHoldsItem{ID: wishHoldsKey(listKey), Kind: "wishholds", Holds: holds, ExpiresAt: last}
}

// ListWishLists reads the Members with the lists in one strongly consistent
// scan, so a personal list shows only beside the live membership it was made
// under: never one whose Member is being removed, or one left from an
// earlier invitation of the address.
func (d *Dynamo) ListWishLists(ctx context.Context) ([]WishList, error) {
	type membership struct{ generation string }
	live := map[string]membership{}
	var lists []WishList
	p := dynamodb.NewScanPaginator(d.client, &dynamodb.ScanInput{
		TableName:                 aws.String(d.table),
		ConsistentRead:            aws.Bool(true),
		FilterExpression:          aws.String("#kind = :member OR #kind = :wish OR #kind = :holds OR #kind = :editors"),
		ExpressionAttributeNames:  map[string]string{"#kind": "kind"},
		ExpressionAttributeValues: map[string]types.AttributeValue{":member": &types.AttributeValueMemberS{Value: "member"}, ":wish": &types.AttributeValueMemberS{Value: "wish"}, ":holds": &types.AttributeValueMemberS{Value: "wishholds"}, ":editors": &types.AttributeValueMemberS{Value: "wisheditors"}},
	})
	holds := map[string]map[string]map[string]int64{}
	editors := map[string][]WishCoEditor{}
	for p.HasMorePages() {
		page, err := p.NextPage(ctx)
		if err != nil {
			return nil, fmt.Errorf("list wish: %w", err)
		}
		for _, raw := range page.Items {
			kind, _ := raw["kind"].(*types.AttributeValueMemberS)
			switch {
			case kind == nil:
			case kind.Value == "member":
				var it memberItem
				if err := attributevalue.UnmarshalMap(raw, &it); err != nil {
					return nil, fmt.Errorf("list wish: %w", err)
				}
				if !it.Removing {
					live[NormalizeEmail(it.Email)] = membership{it.Generation}
				}
			case kind.Value == "wish":
				var it wishItem
				if err := attributevalue.UnmarshalMap(raw, &it); err != nil {
					return nil, fmt.Errorf("list wish: %w", err)
				}
				l, err := it.list()
				if err != nil {
					return nil, fmt.Errorf("list wish: %w", err)
				}
				lists = append(lists, l)
			case kind.Value == "wishholds":
				var it wishHoldsItem
				if err := attributevalue.UnmarshalMap(raw, &it); err != nil {
					return nil, fmt.Errorf("list wish: %w", err)
				}
				holds[it.ID] = it.Holds
			case kind.Value == "wisheditors":
				var it wishEditorsItem
				if err := attributevalue.UnmarshalMap(raw, &it); err != nil {
					return nil, fmt.Errorf("list wish: %w", err)
				}
				editors[it.ID] = it.editors()
			}
		}
	}
	out := make([]WishList, 0, len(lists))
	for _, l := range lists {
		if l.Kind == WishPersonal {
			m, ok := live[NormalizeEmail(l.Owner)]
			if !ok || m.generation != l.OwnerGeneration {
				continue
			}
		}
		if key, err := wishKey(l.Kind, l.ID, l.Owner, l.OwnerGeneration); err == nil {
			l.Holds, l.Editors = holds[wishHoldsKey(key)], editors[wishEditorsKey(key)]
		}
		out = append(out, l)
	}
	return out, nil
}

// wishLinkItem finds the list a public link's token was made for. The
// list's own token says whether the link is still active.
type wishLinkItem struct {
	ID      string `dynamodbav:"id"`
	Kind    string `dynamodbav:"kind"`
	ListKey string `dynamodbav:"list_key"`
	ListID  string `dynamodbav:"list_id"`
}

// getWishList is the list kept at key without its holds or co-editors, or the
// zero WishList for none.
func (d *Dynamo) getWishList(ctx context.Context, key string) (WishList, error) {
	var it wishItem
	if err := d.get(ctx, key, &it); err != nil && !errors.Is(err, ErrNotFound) {
		return WishList{}, err
	}
	return it.list()
}

// getWish is the list kept at key with its holds and co-editors, or the zero
// WishList for none. Those are read after it, and only for a list that is
// there.
func (d *Dynamo) getWish(ctx context.Context, key string) (WishList, error) {
	l, err := d.getWishList(ctx, key)
	if err != nil || l.ID == "" {
		return l, err
	}
	var held wishHoldsItem
	switch err := d.get(ctx, wishHoldsKey(key), &held); {
	case errors.Is(err, ErrNotFound):
	case err != nil:
		return WishList{}, err
	default:
		l.Holds = held.Holds
	}
	if l.Kind == WishManaged {
		if l.Editors, err = d.WishCoEditors(ctx, l.ID); err != nil {
			return WishList{}, err
		}
	}
	return l, nil
}

func (d *Dynamo) WishCoEditors(ctx context.Context, listID string) ([]WishCoEditor, error) {
	var it wishEditorsItem
	if err := d.get(ctx, wishEditorsKey(managedWishKey(listID)), &it); err != nil && !errors.Is(err, ErrNotFound) {
		return nil, err
	}
	return it.editors(), nil
}

// allowed reads each fence's Member and the co-editors of each list the fence
// names, for an answer no transaction checked.
func (d *Dynamo) allowed(ctx context.Context, fences []wishFence) error {
	for _, f := range fences {
		m, err := d.GetMember(ctx, f.member.Email)
		switch {
		case errors.Is(err, ErrNotFound):
			return f.refused
		case err != nil:
			return err
		case m.Generation != f.member.Generation || !holds(m.Tools, f.member.Need):
			return f.refused
		}
		for _, id := range f.member.CoEdits {
			editors, err := d.WishCoEditors(ctx, id)
			switch {
			case err != nil:
				return err
			case !slices.Contains(editors, f.member.coEditor()):
				return f.refused
			}
		}
	}
	return nil
}

func (d *Dynamo) SaveWishList(ctx context.Context, by WishEditor, l WishList) (WishList, error) {
	c, err := saveWish(by, l)
	return d.changeWish(ctx, "save wish", c, err)
}

func (d *Dynamo) DeleteWishList(ctx context.Context, by WishEditor, l WishList) error {
	c, err := deleteWish(by, l)
	_, err = d.changeWish(ctx, "delete wish", c, err)
	return err
}

func (d *Dynamo) ChangeReceivedWish(ctx context.Context, by WishEditor, target WishList, wishID string, action ReceivedAction) (WishList, error) {
	c, err := receiveWish(by, target, wishID, action)
	return d.changeWish(ctx, "receive wish", c, err)
}

func (d *Dynamo) MoveWish(ctx context.Context, by WishEditor, source, destination WishList, wishID string) (WishList, WishList, error) {
	c, err := moveWish(by, source, destination, wishID)
	lists, err := d.changeWishes(ctx, "move wish", c, err)
	if err != nil {
		return WishList{}, WishList{}, err
	}
	return lists[0], lists[1], nil
}

func (d *Dynamo) SetWishShare(ctx context.Context, by WishEditor, target WishList, share WishShare) (WishList, error) {
	c, err := shareWish(by, target, share)
	return d.changeWish(ctx, "share wish", c, err)
}

func (d *Dynamo) SetWishCoEditors(ctx context.Context, by WishEditor, target WishList, editors []WishCoEditor) (WishList, error) {
	c, err := setCoEditors(by, target, editors)
	return d.changeWish(ctx, "set wish co-editors", c, err)
}

func (d *Dynamo) SetWishPurchase(ctx context.Context, target WishList, token string, shopper *WishEditor, p WishPurchase) (WishList, error) {
	c, err := purchaseWish(target, token, shopper, p)
	return d.changeWish(ctx, "purchase wish", c, err)
}

func (d *Dynamo) HoldWish(ctx context.Context, target WishList, shopper WishEditor, h WishHold) (WishList, error) {
	c, err := holdChange(target, shopper, h, WishList.held)
	return d.changeWish(ctx, "hold wish", c, err)
}

func (d *Dynamo) ReleaseWishHold(ctx context.Context, target WishList, shopper WishEditor, h WishHold) (WishList, error) {
	c, err := holdChange(target, shopper, h, WishList.released)
	return d.changeWish(ctx, "release wish hold", c, err)
}

func (d *Dynamo) RekeyWishLists(ctx context.Context, keys map[string]string, write bool) (WishRekey, error) {
	clean, known := cleanRekeyKeys(keys)
	type scanned struct {
		key  string
		list WishList
	}
	var lists []scanned
	holds := map[string]map[string]map[string]int64{}
	p := dynamodb.NewScanPaginator(d.client, &dynamodb.ScanInput{
		TableName:                 aws.String(d.table),
		ConsistentRead:            aws.Bool(true),
		FilterExpression:          aws.String("#kind = :wish OR #kind = :holds"),
		ExpressionAttributeNames:  map[string]string{"#kind": "kind"},
		ExpressionAttributeValues: map[string]types.AttributeValue{":wish": &types.AttributeValueMemberS{Value: "wish"}, ":holds": &types.AttributeValueMemberS{Value: "wishholds"}},
	})
	for p.HasMorePages() {
		page, err := p.NextPage(ctx)
		if err != nil {
			return WishRekey{}, fmt.Errorf("rekey wish: %w", err)
		}
		for _, raw := range page.Items {
			kind, _ := raw["kind"].(*types.AttributeValueMemberS)
			switch {
			case kind == nil:
			case kind.Value == "wish":
				var it wishItem
				if err := attributevalue.UnmarshalMap(raw, &it); err != nil {
					return WishRekey{}, fmt.Errorf("rekey wish: %w", err)
				}
				l, err := it.list()
				if err != nil {
					return WishRekey{}, fmt.Errorf("rekey wish: %w", err)
				}
				lists = append(lists, scanned{key: it.ID, list: l})
			case kind.Value == "wishholds":
				var it wishHoldsItem
				if err := attributevalue.UnmarshalMap(raw, &it); err != nil {
					return WishRekey{}, fmt.Errorf("rekey wish: %w", err)
				}
				holds[it.ID] = it.Holds
			}
		}
	}
	var out WishRekey
	for _, entry := range lists {
		l := entry.list
		l.Holds = holds[wishHoldsKey(entry.key)]
		next, moved := l.adoptAll(clean)
		if !write || moved == (Moved{}) {
			out.ListsRead++
			if moved != (Moved{}) {
				out.ListsChanged++
				out.UnitsMoved += moved.Units
				out.HoldsMoved += moved.Holds
			}
			unknown := next.unknownKeys(known)
			out.UnknownUnits += unknown.Units
			out.UnknownHolds += unknown.Holds
			continue
		}
		var (
			present        bool
			listMoved, unk Moved
		)
		c := wishChange{
			keys: []string{entry.key},
			apply: changeOneList(func(stored WishList) (WishList, error) {
				if stored.ID == "" {
					present, listMoved, unk = false, Moved{}, Moved{}
					return stored, nil
				}
				updated, m := stored.adoptAll(clean)
				present, listMoved, unk = true, m, updated.unknownKeys(known)
				return updated, nil
			}),
		}
		if _, err := d.changeWish(ctx, "rekey wish", c, nil); err != nil {
			return WishRekey{}, err
		}
		if present {
			out.ListsRead++
			if listMoved != (Moved{}) {
				out.ListsChanged++
				out.UnitsMoved += listMoved.Units
				out.HoldsMoved += listMoved.Holds
			}
			out.UnknownUnits += unk.Units
			out.UnknownHolds += unk.Holds
		}
	}
	return out, nil
}

func (d *Dynamo) GetSharedWishList(ctx context.Context, token string) (WishList, error) {
	if token == "" {
		return WishList{}, ErrNotFound
	}
	var link wishLinkItem
	if err := d.get(ctx, wishLinkKey(token), &link); err != nil {
		return WishList{}, err
	}
	l, err := d.getWish(ctx, link.ListKey)
	switch {
	case err != nil:
		return WishList{}, err
	case l.ID != link.ListID || l.Share.Token != token:
		return WishList{}, ErrNotFound
	}
	// After the list: a membership live now was live when the list was read,
	// since a generation that ended never comes back.
	if err := d.allowed(ctx, l.recipient(true)); err != nil {
		return WishList{}, err
	}
	return l, nil
}

// wishAttempts is how many times a change is tried while other writes to
// the same list or Members get in first.
const wishAttempts = 5

func (d *Dynamo) changeWish(ctx context.Context, operation string, c wishChange, err error) (WishList, error) {
	return singleListResult(d.changeWishes(ctx, operation, c, err))
}

func (d *Dynamo) changeWishes(ctx context.Context, operation string, c wishChange, err error) ([]WishList, error) {
	if err != nil {
		return nil, err
	}
	for attempt := 1; ; attempt++ {
		stored := make([]WishList, len(c.keys))
		for i, key := range c.keys {
			if stored[i], err = d.getWish(ctx, key); err != nil {
				return nil, err
			}
		}
		// A change edits the copies it is given, so what was read stays what
		// the write is held to.
		next, err := c.apply(cloneLists(stored))
		if err != nil || !anyChanged(stored, next) {
			if denied := d.allowed(ctx, c.fences); denied != nil {
				return nil, denied
			}
			return next, err
		}
		err = d.writeWish(ctx, operation, c, stored, next)
		if err == nil {
			return next, nil
		}
		if attempt == wishAttempts || !retryableWishWrite(err) {
			return nil, err
		}
		time.Sleep(time.Duration(attempt) * 20 * time.Millisecond)
	}
}

func retryableWishWrite(err error) bool {
	return errors.Is(err, ErrConflict) || transactionConflict(err)
}

// transactionConflict reports whether DynamoDB canceled a transaction because
// another write to one of its items was under way.
func transactionConflict(err error) bool {
	var canceled *types.TransactionCanceledException
	return errors.As(err, &canceled) && slices.ContainsFunc(canceled.CancellationReasons, func(r types.CancellationReason) bool {
		return aws.ToString(r.Code) == "TransactionConflict"
	})
}

func (d *Dynamo) writeWish(ctx context.Context, operation string, c wishChange, stored, next []WishList) error {
	var actions []types.TransactWriteItem
	var refused []error
	add := func(action types.TransactWriteItem, why error) {
		actions, refused = append(actions, action), append(refused, why)
	}
	for _, f := range c.fences {
		add(d.fence(f.member), f.refused)
		for _, id := range f.member.CoEdits {
			add(d.coEditFence(id, f.member.coEditor()), f.refused)
		}
	}
	for i, key := range c.keys {
		if err := d.writeList(add, key, stored[i], next[i]); err != nil {
			return err
		}
	}

	_, err := d.client.TransactWriteItems(ctx, &dynamodb.TransactWriteItemsInput{TransactItems: actions})
	var canceled *types.TransactionCanceledException
	if errors.As(err, &canceled) {
		// DynamoDB lists CancellationReasons in TransactItems order.
		for i, reason := range canceled.CancellationReasons {
			if aws.ToString(reason.Code) == "ConditionalCheckFailed" && i < len(refused) && refused[i] != nil {
				return refused[i]
			}
		}
	}
	if err != nil {
		return fmt.Errorf("%s: %w", operation, err)
	}
	return nil
}

func (d *Dynamo) writeList(add func(action types.TransactWriteItem, why error), key string, stored, next WishList) error {
	condition, names, values := wishCondition(stored)
	holdsKey := wishHoldsKey(key)
	if next.ID == "" {
		add(types.TransactWriteItem{Delete: &types.Delete{TableName: aws.String(d.table), Key: itemKey(key),
			ConditionExpression: aws.String(condition), ExpressionAttributeNames: names, ExpressionAttributeValues: values}}, ErrConflict)
		// Always, since a hold made after the list was read does not stop the
		// delete, and the holds must not outlive their list.
		add(types.TransactWriteItem{Delete: &types.Delete{TableName: aws.String(d.table), Key: itemKey(holdsKey)}}, nil)
		if stored.Kind == WishManaged {
			add(types.TransactWriteItem{Delete: &types.Delete{TableName: aws.String(d.table), Key: itemKey(wishEditorsKey(key))}}, nil)
		}
	} else {
		var links []string
		if next.Links != nil && len(*next.Links) > 0 {
			links = slices.Clone(*next.Links)
		}
		item, err := attributevalue.MarshalMap(wishItem{ID: key, Kind: "wish", ListID: next.ID, ListKind: next.Kind, Name: next.Name, Notes: next.Notes, Links: links, Revision: next.Revision,
			Wishes: next.Wishes, Received: next.Received, Owner: next.Owner, OwnerGeneration: next.OwnerGeneration,
			ShareToken: next.Share.Token, ShareNotes: next.Share.ShowNotes, ShareListNotes: next.Share.ShowListNotes, Purchases: purchasesItem(next.Purchases), PurchaseRevision: next.PurchaseRevision})
		if err != nil {
			return err
		}
		condition += purchaseCondition(stored, names, values)
		add(types.TransactWriteItem{Put: &types.Put{TableName: aws.String(d.table), Item: item,
			ConditionExpression: aws.String(condition), ExpressionAttributeNames: names, ExpressionAttributeValues: values}}, ErrConflict)
		// The holds ride on the list's conditions: a change to them also
		// advances one of the list's two revisions, so a write made from an
		// older read of either item fails on the list's.
		if !maps.EqualFunc(stored.Holds, next.Holds, maps.Equal) {
			if len(next.Holds) == 0 {
				add(types.TransactWriteItem{Delete: &types.Delete{TableName: aws.String(d.table), Key: itemKey(holdsKey)}}, nil)
			} else {
				held, err := attributevalue.MarshalMap(newWishHoldsItem(key, next.Holds))
				if err != nil {
					return err
				}
				add(types.TransactWriteItem{Put: &types.Put{TableName: aws.String(d.table), Item: held}}, nil)
			}
		}
		// The co-editors ride on them too: a change to them advances the
		// list's revision. A new managed list deletes any left under its key,
		// which the site from before co-editors leaves when it deletes a list.
		if stored.ID == "" && next.Kind == WishManaged || !slices.Equal(stored.Editors, next.Editors) {
			if len(next.Editors) == 0 {
				add(types.TransactWriteItem{Delete: &types.Delete{TableName: aws.String(d.table), Key: itemKey(wishEditorsKey(key))}}, nil)
			} else {
				editors, err := attributevalue.MarshalMap(newWishEditorsItem(key, next.Editors))
				if err != nil {
					return err
				}
				add(types.TransactWriteItem{Put: &types.Put{TableName: aws.String(d.table), Item: editors}}, nil)
			}
		}
	}

	if stored.Share.Token != next.Share.Token {
		if stored.Share.Token != "" {
			add(types.TransactWriteItem{Delete: &types.Delete{TableName: aws.String(d.table), Key: itemKey(wishLinkKey(stored.Share.Token))}}, nil)
		}
		if next.Share.Token != "" {
			item, err := attributevalue.MarshalMap(wishLinkItem{ID: wishLinkKey(next.Share.Token), Kind: "wishlink", ListKey: key, ListID: next.ID})
			if err != nil {
				return err
			}
			add(types.TransactWriteItem{Put: &types.Put{TableName: aws.String(d.table), Item: item,
				ConditionExpression: aws.String("attribute_not_exists(#id)"), ExpressionAttributeNames: map[string]string{"#id": "id"}}}, ErrConflict)
		}
	}
	return nil
}

// wishCondition holds a write to the list it was made from: none at all for
// a create, otherwise the same list at the same revision and, when shared,
// with the same link.
func wishCondition(stored WishList) (string, map[string]string, map[string]types.AttributeValue) {
	if stored.ID == "" {
		return "attribute_not_exists(#id)", map[string]string{"#id": "id"}, nil
	}
	condition := "#list = :list AND #revision = :revision"
	names := map[string]string{"#list": "list_id", "#revision": "revision"}
	values := map[string]types.AttributeValue{
		":list":     &types.AttributeValueMemberS{Value: stored.ID},
		":revision": &types.AttributeValueMemberN{Value: strconv.FormatInt(stored.Revision, 10)},
	}
	if stored.Share.Token != "" {
		condition += " AND #share = :share"
		names["#share"] = "share_token"
		values[":share"] = &types.AttributeValueMemberS{Value: stored.Share.Token}
	}
	return condition, names, values
}

// purchaseCondition holds a write of the list to the marks it was made from.
// A delete needs no such hold, since it takes every mark with it.
func purchaseCondition(stored WishList, names map[string]string, values map[string]types.AttributeValue) string {
	if stored.ID == "" {
		return ""
	}
	names["#purchases"] = "purchase_revision"
	if stored.PurchaseRevision == 0 {
		return " AND attribute_not_exists(#purchases)"
	}
	values[":purchases"] = &types.AttributeValueMemberN{Value: strconv.FormatInt(stored.PurchaseRevision, 10)}
	return " AND #purchases = :purchases"
}

func itemKey(key string) map[string]types.AttributeValue {
	return map[string]types.AttributeValue{"id": &types.AttributeValueMemberS{Value: key}}
}

// fence holds a wish list's transaction to a Member: still the membership
// the request checked, not being removed, and holding every grant the change
// needs. As in writeForMember, the condition rides on an Update that sets
// the item's kind to what it is, since the site role cannot perform a
// ConditionCheck.
func (d *Dynamo) fence(by WishEditor) types.TransactWriteItem {
	names := map[string]string{"#kind": "kind", "#generation": "generation", "#removing": "removing"}
	values := map[string]types.AttributeValue{":member": &types.AttributeValueMemberS{Value: "member"}}
	condition := "#generation = :generation AND attribute_not_exists(#removing)"
	if by.Generation == "" {
		names["#id"] = "id"
		condition = "attribute_exists(#id) AND attribute_not_exists(#generation) AND attribute_not_exists(#removing)"
	} else {
		values[":generation"] = &types.AttributeValueMemberS{Value: by.Generation}
	}
	if len(by.Need) > 0 {
		names["#tools"] = "tools"
	}
	for i, g := range by.Need {
		v := ":grant" + strconv.Itoa(i)
		condition += " AND contains(#tools, " + v + ")"
		values[v] = &types.AttributeValueMemberS{Value: g}
	}
	return types.TransactWriteItem{Update: &types.Update{
		TableName:                 aws.String(d.table),
		Key:                       itemKey(memberKey(by.Email)),
		UpdateExpression:          aws.String("SET #kind = :member"),
		ConditionExpression:       aws.String(condition),
		ExpressionAttributeNames:  names,
		ExpressionAttributeValues: values,
	}}
}

// coEditFence holds a wish list's transaction to a co-editor: still named by
// the managed list's editors item, and so to a list that still has one. The
// condition rides on an Update that changes nothing, as fence's does.
func (d *Dynamo) coEditFence(listID string, editor WishCoEditor) types.TransactWriteItem {
	return types.TransactWriteItem{Update: &types.Update{
		TableName:                aws.String(d.table),
		Key:                      itemKey(wishEditorsKey(managedWishKey(listID))),
		UpdateExpression:         aws.String("SET #kind = :kind"),
		ConditionExpression:      aws.String("contains(#members, :member)"),
		ExpressionAttributeNames: map[string]string{"#kind": "kind", "#members": "members"},
		ExpressionAttributeValues: map[string]types.AttributeValue{
			":kind":   &types.AttributeValueMemberS{Value: "wisheditors"},
			":member": &types.AttributeValueMemberS{Value: editor.member()},
		},
	}}
}
