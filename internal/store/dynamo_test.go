package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"

	"github.com/CraigDevJohnson/the-lobby/internal/useragent"
)

// A failed read is reported without its key: a session's key is the sign-in
// cookie's value and a Member's is their address, and the error goes to the
// log.
func TestAFailedReadKeepsItsKeyOutOfTheError(t *testing.T) {
	failing := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/x-amz-json-1.0")
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"__type":"com.amazonaws.dynamodb.v20120810#ResourceNotFoundException","message":"Requested resource not found"}`))
	}))
	t.Cleanup(failing.Close)
	client := dynamodb.New(dynamodb.Options{
		Region:           "us-west-2",
		BaseEndpoint:     aws.String(failing.URL),
		Credentials:      credentials.NewStaticCredentialsProvider("AKIDEXAMPLE", "secret", ""),
		RetryMaxAttempts: 1,
	})
	d := NewDynamo(client, "site-test-sessions")

	const cookie = "c2Vzc2lvbi1jb29raWUtdmFsdWU"
	_, err := d.GetSession(context.Background(), cookie)
	if err == nil || errors.Is(err, ErrNotFound) {
		t.Fatalf("GetSession: %v, want the read's own failure", err)
	}
	if strings.Contains(err.Error(), cookie) {
		t.Errorf("the error carries the cookie's value: %v", err)
	}
	if !strings.Contains(err.Error(), "session") {
		t.Errorf("the error doesn't say what was being read: %v", err)
	}

	const address = "player@example.com"
	_, err = d.GetMember(context.Background(), address)
	if err == nil || errors.Is(err, ErrNotFound) {
		t.Fatalf("GetMember: %v, want the read's own failure", err)
	}
	if strings.Contains(err.Error(), address) {
		t.Errorf("the error carries the Member's address: %v", err)
	}
	if !strings.Contains(err.Error(), "member") {
		t.Errorf("the error doesn't say what was being read: %v", err)
	}

	const secret = "bWVtYmVyLWxpbmstc2VjcmV0LW1lbWJlci1saW5rLXM"
	_, err = d.SoccerLink(context.Background(), secret)
	if err == nil || errors.Is(err, ErrNotFound) {
		t.Fatalf("SoccerLink: %v, want the read's own failure", err)
	}
	if strings.Contains(err.Error(), secret) {
		t.Errorf("the error carries the Member link's secret: %v", err)
	}
	if !strings.Contains(err.Error(), "soccerlink") {
		t.Errorf("the error doesn't say what was being read: %v", err)
	}
}

// fakeTable answers each DynamoDB call with what answer gives for its
// operation, and keeps the calls' bodies.
func fakeTable(t *testing.T, answer func(operation string) (int, string)) (*Dynamo, *[]string) {
	t.Helper()
	var bodies []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		bodies = append(bodies, string(b))
		status, body := answer(strings.TrimPrefix(r.Header.Get("X-Amz-Target"), "DynamoDB_20120810."))
		w.Header().Set("Content-Type", "application/x-amz-json-1.0")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	client := dynamodb.New(dynamodb.Options{
		Region:           "us-west-2",
		BaseEndpoint:     aws.String(srv.URL),
		Credentials:      credentials.NewStaticCredentialsProvider("AKIDEXAMPLE", "secret", ""),
		RetryMaxAttempts: 1,
	})
	return NewDynamo(client, "site-test-sessions"), &bodies
}

// sentRequests is each call fakeTable received, as its operation and the key
// it named, in the order they came. ops is the operations the answer function
// was given.
func sentRequests(t *testing.T, ops, bodies []string) []string {
	t.Helper()
	if len(ops) != len(bodies) {
		t.Fatalf("%d operations, %d bodies", len(ops), len(bodies))
	}
	out := make([]string, 0, len(bodies))
	for i, body := range bodies {
		var sent struct {
			Key map[string]map[string]string
		}
		if err := json.Unmarshal([]byte(body), &sent); err != nil {
			t.Fatal(err)
		}
		out = append(out, ops[i]+" "+sent.Key["id"]["S"])
	}
	return out
}

const serverError = `{"__type":"com.amazonaws.dynamodb.v20120810#InternalServerError","message":"failed"}`

// markedMember is what the mark answers for a Member it marked: the item as
// it now is, generation and all.
const markedMember = `{"Attributes":{"id":{"S":"member#player@example.com"},"kind":{"S":"member"},"email":{"S":"player@example.com"},"tools":{"L":[{"S":"wish"}]},"added_at":{"S":"2026-10-05T12:00:00Z"},"generation":{"S":"first"},"removing":{"BOOL":true}}}`

// A removal marks the Member's item before it deletes anything, and deletes
// that item only after every record that could reconnect an old calendar or
// Member link, and the membership's personal wish list, has gone. If the
// mark fails, nothing is deleted. If any later step fails, the marked item
// remains: it ends the Member's access, blocks adding the address again and
// lets Remove be tried again.
func TestDeleteMemberMarksTheMemberFirstAndDeletesThemLast(t *testing.T) {
	// Each read answers the soccer item's attributes and the wish list's.
	const both = `{"Item":{"id":{"S":"x"},"email":{"S":"player@example.com"},"teams":{"L":[]},"secret":{"S":"s1"},"list_id":{"S":"l1"},"share_token":{"S":"t1"}}}`
	var ops []string
	d, bodies := fakeTable(t, func(operation string) (int, string) {
		ops = append(ops, operation)
		switch operation {
		case "GetItem":
			return http.StatusOK, both
		case "UpdateItem":
			return http.StatusOK, markedMember
		}
		return http.StatusOK, `{}`
	})
	if err := d.DeleteMember(context.Background(), "Player@example.com"); err != nil {
		t.Fatal(err)
	}
	want := []string{
		"UpdateItem member#player@example.com",
		"GetItem soccer#player@example.com",
		"DeleteItem soccerlink#s1",
		"DeleteItem soccer#player@example.com",
		"DeleteItem google#player@example.com",
		"DeleteItem icloud#player@example.com",
		"GetItem wish#personal#first#player@example.com",
		"DeleteItem " + wishLinkKey("t1"),
		"DeleteItem wish#personal#first#player@example.com",
		"DeleteItem " + wishHoldsKey("wish#personal#first#player@example.com"),
		"GetItem recap#main",
		"DeleteItem member#player@example.com",
	}
	if got := sentRequests(t, ops, *bodies); !slices.Equal(got, want) {
		t.Fatalf("requests %v, want %v", got, want)
	}
	// The mark sets one attribute, and only on an item that is there: an
	// update with no condition would make an item for an address with none.
	// It answers the item as marked, which names the membership removed.
	var mark struct {
		UpdateExpression          string
		ConditionExpression       string
		ExpressionAttributeNames  map[string]string
		ExpressionAttributeValues map[string]map[string]any
		ReturnValues              string
	}
	if err := json.Unmarshal([]byte((*bodies)[0]), &mark); err != nil {
		t.Fatal(err)
	}
	if mark.UpdateExpression != "SET #removing = :removing" || mark.ConditionExpression != "attribute_exists(#id)" ||
		len(mark.ExpressionAttributeNames) != 2 || mark.ExpressionAttributeNames["#removing"] != "removing" || mark.ExpressionAttributeNames["#id"] != "id" ||
		len(mark.ExpressionAttributeValues) != 1 || mark.ExpressionAttributeValues[":removing"]["BOOL"] != true || mark.ReturnValues != "ALL_NEW" {
		t.Fatalf("the mark sent %s", (*bodies)[0])
	}
	// The Member's item goes only while it is still the one marked, so a
	// removal running late leaves a later invitation of the address alone.
	if last := deleteCondition(t, (*bodies)[len(*bodies)-1]); last != "attribute_exists(#removing) AND #generation = :generation =first" {
		t.Fatalf("the Member's delete held %q", last)
	}

	// Each step failing in turn, the mark first: nothing after it is sent,
	// so the Member's item is deleted only when everything before it went.
	for failAt, step := range want {
		t.Run(step, func(t *testing.T) {
			var ops []string
			d, bodies := fakeTable(t, func(operation string) (int, string) {
				ops = append(ops, operation)
				switch {
				case len(ops) == failAt+1:
					return http.StatusInternalServerError, serverError
				case operation == "GetItem":
					return http.StatusOK, both
				case operation == "UpdateItem":
					return http.StatusOK, markedMember
				}
				return http.StatusOK, `{}`
			})
			err := d.DeleteMember(context.Background(), "player@example.com")
			if err == nil || strings.Contains(err.Error(), "player@") || strings.Contains(err.Error(), wishLinkKey("t1")) {
				t.Fatalf("a failed %s: %v", step, err)
			}
			// Only the mark's failure says the record isn't known to be
			// marked: after it, the mark stands.
			if errors.Is(err, ErrMarkUnconfirmed) != (failAt == 0) {
				t.Fatalf("a failed %s: %v, ErrMarkUnconfirmed %t", step, err, errors.Is(err, ErrMarkUnconfirmed))
			}
			if got := sentRequests(t, ops, *bodies); !slices.Equal(got, want[:failAt+1]) {
				t.Fatalf("requests %v, want %v", got, want[:failAt+1])
			}
		})
	}
}

// deleteCondition is the condition a DeleteItem body held, with the
// generation it named, if any, after an "=".
func deleteCondition(t *testing.T, body string) string {
	t.Helper()
	var sent struct {
		ConditionExpression       string
		ExpressionAttributeValues map[string]map[string]string
	}
	if err := json.Unmarshal([]byte(body), &sent); err != nil {
		t.Fatal(err)
	}
	if g, ok := sent.ExpressionAttributeValues[":generation"]; ok {
		return sent.ConditionExpression + " =" + g["S"]
	}
	return sent.ConditionExpression
}

// A Member without Remembered teams still has its connected calendars,
// personal wish list and record removed, with the Member last; a Member from
// before generations has its list under the empty generation. An address
// with no Member item has nothing to mark, and what is left of its calendar
// is deleted all the same. Its cleanup leaves any newer membership and
// its personal list to the removal that marked them.
func TestDeleteMemberWithoutSoccerOrWithoutTheMember(t *testing.T) {
	const legacy = `{"Attributes":{"id":{"S":"member#player@example.com"},"kind":{"S":"member"},"email":{"S":"player@example.com"},"tools":{"L":[]},"added_at":{"S":"2026-10-05T12:00:00Z"},"removing":{"BOOL":true}}}`
	for name, c := range map[string]struct {
		status        int
		body          string
		wish, deleted string
	}{
		"no Remembered teams": {http.StatusOK, markedMember, "wish#personal#first#player@example.com", "attribute_exists(#removing) AND #generation = :generation =first"},
		"before generations":  {http.StatusOK, legacy, "wish#personal##player@example.com", "attribute_exists(#removing) AND attribute_not_exists(#generation)"},
		"no Member item": {http.StatusBadRequest, `{"__type":"com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException","message":"The conditional request failed"}`,
			"", ""},
	} {
		var ops []string
		d, bodies := fakeTable(t, func(operation string) (int, string) {
			ops = append(ops, operation)
			if operation == "UpdateItem" {
				return c.status, c.body
			}
			return http.StatusOK, `{}`
		})
		if err := d.DeleteMember(context.Background(), "Player@example.com"); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		want := []string{
			"UpdateItem member#player@example.com",
			"GetItem soccer#player@example.com",
			"DeleteItem google#player@example.com",
			"DeleteItem icloud#player@example.com",
		}
		if c.wish != "" {
			want = append(want, "GetItem "+c.wish, "DeleteItem "+c.wish, "DeleteItem "+wishHoldsKey(c.wish), "GetItem recap#main", "DeleteItem member#player@example.com")
		}
		if got := sentRequests(t, ops, *bodies); !slices.Equal(got, want) {
			t.Fatalf("%s: requests %v, want %v", name, got, want)
		}
		if c.deleted != "" {
			if got := deleteCondition(t, (*bodies)[len(*bodies)-1]); got != c.deleted {
				t.Errorf("%s: the Member's delete held %q, want %q", name, got, c.deleted)
			}
		}
	}
}

// A removal that names a grant marks the item only while it doesn't hold
// it, and asks for the item when the condition fails, to tell an item that
// holds the grant from no item: the first is ErrConflict with nothing more
// sent, the second is a removal of what is left, as without the grant.
func TestDeleteMemberLeavesAnItemThatHoldsTheGrantItNames(t *testing.T) {
	const holds = `{"__type":"com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException","message":"The conditional request failed",` +
		`"Item":{"id":{"S":"member#player@example.com"},"kind":{"S":"member"},"email":{"S":"player@example.com"},"tools":{"L":[{"S":"lobby-admin"}]},"generation":{"S":"first"}}}`
	const none = `{"__type":"com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException","message":"The conditional request failed"}`
	for name, c := range map[string]struct {
		answer string
		want   error
		sent   int
	}{
		"an item that holds it": {holds, ErrConflict, 1},
		"no item":               {none, nil, 4},
	} {
		var ops []string
		d, bodies := fakeTable(t, func(operation string) (int, string) {
			ops = append(ops, operation)
			if operation == "UpdateItem" {
				return http.StatusBadRequest, c.answer
			}
			return http.StatusOK, `{}`
		})
		if err := d.DeleteMember(context.Background(), "Player@example.com", "lobby-admin"); !errors.Is(err, c.want) || (c.want == nil && err != nil) {
			t.Fatalf("%s: %v, want %v", name, err, c.want)
		}
		if len(ops) != c.sent {
			t.Fatalf("%s: requests %v, want %d", name, sentRequests(t, ops, *bodies), c.sent)
		}
		var mark struct {
			ConditionExpression                 string
			ExpressionAttributeNames            map[string]string
			ExpressionAttributeValues           map[string]map[string]any
			ReturnValuesOnConditionCheckFailure string
		}
		if err := json.Unmarshal([]byte((*bodies)[0]), &mark); err != nil {
			t.Fatal(err)
		}
		if mark.ConditionExpression != "attribute_exists(#id) AND NOT contains(#tools, :unless0)" || mark.ExpressionAttributeNames["#tools"] != "tools" ||
			len(mark.ExpressionAttributeNames) != 3 || mark.ExpressionAttributeValues[":unless0"]["S"] != "lobby-admin" || len(mark.ExpressionAttributeValues) != 2 ||
			mark.ReturnValuesOnConditionCheckFailure != "ALL_OLD" {
			t.Fatalf("%s: the mark sent %s", name, (*bodies)[0])
		}
	}
}

// A removal that runs late, after another removal finished and the address
// was invited again, finds the new invitation where it expects its marked
// Member: DynamoDB refuses the Member's delete, and that is success, since
// nothing of the membership it removed is left. Its wish list delete named
// only the membership it marked.
func TestALateRemovalLeavesTheNextInvitationAlone(t *testing.T) {
	var ops []string
	d, bodies := fakeTable(t, func(operation string) (int, string) {
		ops = append(ops, operation)
		switch {
		case operation == "UpdateItem":
			return http.StatusOK, markedMember
		case operation == "DeleteItem" && len(ops) == 9:
			return http.StatusBadRequest, `{"__type":"com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException","message":"The conditional request failed"}`
		}
		return http.StatusOK, `{}`
	})
	if err := d.DeleteMember(context.Background(), "player@example.com"); err != nil {
		t.Fatal(err)
	}
	got := sentRequests(t, ops, *bodies)
	if len(got) != 9 || got[5] != "DeleteItem wish#personal#first#player@example.com" || got[8] != "DeleteItem member#player@example.com" {
		t.Fatalf("requests %v", got)
	}
}

// A Member whose item carries a removal's mark is read as ErrRemoving, which
// is an ErrNotFound: everything that checks access reads the Member here. An
// item written before the mark, or before generations, has neither attribute
// and reads as the Member it is.
func TestGetMemberBeingRemoved(t *testing.T) {
	const item = `{"Item":{"id":{"S":"member#player@example.com"},"kind":{"S":"member"},"email":{"S":"player@example.com"},"tools":{"L":[{"S":"soccer"}]},"added_at":{"S":"2026-10-05T12:00:00Z"}%s}}`
	answer := ``
	d, _ := fakeTable(t, func(string) (int, string) { return http.StatusOK, strings.Replace(item, "%s", answer, 1) })
	ctx := context.Background()

	m, err := d.GetMember(ctx, "player@example.com")
	if err != nil || m.Email != "player@example.com" || m.Generation != "" || !slices.Equal(m.Tools, []string{"soccer"}) {
		t.Fatalf("a Member from before the mark: %+v, %v", m, err)
	}
	answer = `,"generation":{"S":"first"},"removing":{"BOOL":true}`
	m, err = d.GetMember(ctx, "player@example.com")
	if !errors.Is(err, ErrRemoving) || !errors.Is(err, ErrNotFound) || m.Email != "" || m.Tools != nil {
		t.Fatalf("a Member being removed: %+v, %v", m, err)
	}
	// The Owner's list still shows them, as being removed, to be removed again.
	answer = `{"Count":2,"ScannedCount":2,"Items":[{"id":{"S":"member#player@example.com"},"kind":{"S":"member"},"email":{"S":"player@example.com"},"tools":{"L":[]},"added_at":{"S":"2026-10-05T12:00:00Z"},"removing":{"BOOL":true}},
		{"id":{"S":"member#stays@example.com"},"kind":{"S":"member"},"email":{"S":"stays@example.com"},"tools":{"L":[]},"added_at":{"S":"2026-10-05T12:00:00Z"}}]}`
	d, _ = fakeTable(t, func(string) (int, string) { return http.StatusOK, answer })
	if all, err := d.ListMembers(ctx); err != nil || len(all) != 2 || all[0].Email != "player@example.com" || !all[0].Removing || all[1].Removing {
		t.Fatalf("the list: %+v, %v, want only player@example.com being removed", all, err)
	}
}

// The records a removal deletes are written only for an address with a
// Member item that no removal has marked: each write is one transaction that
// holds that condition on the Member's item beside the put, so DynamoDB
// applies both or neither. The condition is on an Update that sets the
// Member item's kind to what it is, which the site role may do; a
// ConditionCheck needs a permission it doesn't have. The condition names
// neither a generation nor anything else an item made before these had, so
// such a Member's calendar is still written.
func TestCalendarWritesNeedAMemberWhoIsNotBeingRemoved(t *testing.T) {
	status, body := http.StatusOK, `{}`
	var ops []string
	d, bodies := fakeTable(t, func(operation string) (int, string) {
		ops = append(ops, operation)
		return status, body
	})
	ctx := context.Background()
	writes := []struct {
		kind, key string
		put       func() error
	}{
		{"google", "google#player@example.com", func() error {
			return d.PutGoogle(ctx, Google{Email: "Player@example.com", Token: "sealed-token", CalendarID: "primary", ConnectionID: "google-1"})
		}},
		{"icloud", "icloud#player@example.com", func() error {
			return d.PutICloud(ctx, ICloud{Email: "Player@example.com", Password: "sealed-password", ConnectionID: "icloud-1"})
		}},
	}
	type action struct {
		TableName                 string
		Key                       map[string]map[string]string
		Item                      map[string]map[string]any
		UpdateExpression          string
		ConditionExpression       *string
		ExpressionAttributeNames  map[string]string
		ExpressionAttributeValues map[string]map[string]string
	}
	for i, w := range writes {
		if err := w.put(); err != nil {
			t.Fatalf("%s: %v", w.kind, err)
		}
		if len(*bodies) != i+1 || ops[i] != "TransactWriteItems" {
			t.Fatalf("%s: sent %v", w.kind, ops)
		}
		var sent struct {
			TransactItems []map[string]action
		}
		if err := json.Unmarshal([]byte((*bodies)[i]), &sent); err != nil {
			t.Fatal(err)
		}
		if len(sent.TransactItems) != 2 || len(sent.TransactItems[0]) != 1 || len(sent.TransactItems[1]) != 1 {
			t.Fatalf("%s sent %s", w.kind, (*bodies)[i])
		}
		member, put := sent.TransactItems[0]["Update"], sent.TransactItems[1]["Put"]
		if member.TableName != "site-test-sessions" || member.Key["id"]["S"] != "member#player@example.com" ||
			member.ConditionExpression == nil || *member.ConditionExpression != "attribute_exists(#id) AND attribute_not_exists(#removing)" ||
			member.UpdateExpression != "SET #kind = :member" || len(member.ExpressionAttributeNames) != 3 || member.ExpressionAttributeNames["#id"] != "id" ||
			member.ExpressionAttributeNames["#removing"] != "removing" || member.ExpressionAttributeNames["#kind"] != "kind" ||
			len(member.ExpressionAttributeValues) != 1 || member.ExpressionAttributeValues[":member"]["S"] != "member" {
			t.Fatalf("%s: the Member's condition sent %s", w.kind, (*bodies)[i])
		}
		if put.TableName != "site-test-sessions" || put.Item["id"]["S"] != w.key || put.Item["kind"]["S"] != w.kind || put.Item["email"]["S"] != "player@example.com" || put.ConditionExpression != nil {
			t.Fatalf("%s: the put sent %s", w.kind, (*bodies)[i])
		}
	}

	// DynamoDB cancels the whole transaction and says why for each action in
	// order. The Member's condition refused is ErrNotFound: no Member, or one
	// being removed, and nothing was written. Anything else is a failure that
	// names only the kind of record.
	canceled := func(member string) string {
		return `{"__type":"com.amazonaws.dynamodb.v20120810#TransactionCanceledException","Message":"Transaction cancelled, please refer cancellation reasons for specific reasons [` + member + `, None]","CancellationReasons":[{"Code":"` + member + `","Message":"refused"},{"Code":"None"}]}`
	}
	for _, w := range writes {
		status, body = http.StatusBadRequest, canceled("ConditionalCheckFailed")
		if err := w.put(); !errors.Is(err, ErrNotFound) {
			t.Errorf("%s with no Member, or one being removed: %v, want ErrNotFound", w.kind, err)
		}
		for name, failure := range map[string]string{
			"another write to the Member at the same moment": canceled("TransactionConflict"),
			"a failed write": `{"__type":"com.amazonaws.dynamodb.v20120810#ResourceNotFoundException","message":"Requested resource not found"}`,
		} {
			body = failure
			err := w.put()
			if err == nil || errors.Is(err, ErrNotFound) || strings.Contains(err.Error(), "player@") || !strings.Contains(err.Error(), "put "+w.kind+":") {
				t.Errorf("%s, %s: %v", w.kind, name, err)
			}
		}
	}
}

func TestRenewSessionIsConditional(t *testing.T) {
	status, body := http.StatusOK, `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
	current := time.Date(2027, 1, 4, 12, 0, 0, 0, time.UTC)
	expires := current.Add(48 * time.Hour)
	phone := useragent.Device{System: useragent.IPhone, Browser: useragent.Safari}
	if err := d.RenewSession(context.Background(), "cookie", current, expires, phone); err != nil {
		t.Fatal(err)
	}
	var sent struct {
		Key                       map[string]map[string]string
		UpdateExpression          string
		ConditionExpression       string
		ExpressionAttributeNames  map[string]string
		ExpressionAttributeValues map[string]map[string]string
	}
	if err := json.Unmarshal([]byte((*bodies)[0]), &sent); err != nil {
		t.Fatal(err)
	}
	if sent.Key["id"]["S"] != "session#cookie" || sent.UpdateExpression != "SET #expires = :expires, #system = :system, #browser = :browser" ||
		sent.ConditionExpression != "#expires = :current" || sent.ExpressionAttributeNames["#expires"] != "expires_at" ||
		sent.ExpressionAttributeNames["#system"] != "system" || sent.ExpressionAttributeNames["#browser"] != "browser" ||
		sent.ExpressionAttributeValues[":system"]["S"] != "iPhone" || sent.ExpressionAttributeValues[":browser"]["S"] != "Safari" ||
		sent.ExpressionAttributeValues[":current"]["N"] != "1799064000" || sent.ExpressionAttributeValues[":expires"]["N"] != "1799236800" {
		t.Fatalf("sent %s", (*bodies)[0])
	}

	// GetSession treats a session past its expiry by the real clock as gone,
	// so the session another renewal advanced expires from that clock. The
	// fixed timestamps above are only for the wire format.
	seen := time.Now().Add(24 * time.Hour)
	advanced := seen.Add(48 * time.Hour)
	conditionFailed := `{"__type":"com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException","message":"The conditional request failed"}`
	d, _ = fakeTable(t, func(operation string) (int, string) {
		if operation == "UpdateItem" {
			return http.StatusBadRequest, conditionFailed
		}
		return http.StatusOK, fmt.Sprintf(`{"Item":{"id":{"S":"session#cookie"},"kind":{"S":"session"},"email":{"S":"craig@example.com"},"created_at":{"S":"2026-10-06T12:00:00Z"},"expires_at":{"N":"%d"}}}`, advanced.Unix())
	})
	if err := d.RenewSession(context.Background(), "cookie", seen, advanced, phone); err != nil {
		t.Fatalf("another renewal won: %v", err)
	}

	d, _ = fakeTable(t, func(operation string) (int, string) {
		if operation == "UpdateItem" {
			return http.StatusBadRequest, conditionFailed
		}
		return http.StatusOK, `{}`
	})
	if err := d.RenewSession(context.Background(), "cookie", current, expires, phone); !errors.Is(err, ErrNotFound) {
		t.Fatalf("deleted session: %v, want ErrNotFound", err)
	}
}

// noTools is ReplaceMember's condition on the Tools when none were read: an
// item may hold none as an empty list, as null (written before #206 with no
// Tools) or not at all, and each reads as none.
const noTools = "(attribute_not_exists(#tools) OR attribute_type(#tools, :null) OR #tools = :tools)"

// A Member's item is written only over what was read: a new Member where
// the address has no item, and a change over an item that still has the
// generation read, or still has none when it was written before generations,
// still has the Tools read, as a list in the same order, and that no removal
// has marked. DynamoDB refusing the condition (the address was added,
// changed, removed or invited again since, or is being removed) is
// ErrConflict, and any other failure keeps the Member's address out. Each
// call names only what its condition uses, since DynamoDB refuses a name or
// a value that no expression uses.
func TestMemberWritesAreConditional(t *testing.T) {
	status, body := http.StatusOK, `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
	ctx := context.Background()
	type put struct {
		Item                      map[string]map[string]any
		ConditionExpression       string
		ExpressionAttributeNames  map[string]string
		ExpressionAttributeValues map[string]map[string]any
	}
	last := func() put {
		t.Helper()
		var sent put
		if err := json.Unmarshal([]byte((*bodies)[len(*bodies)-1]), &sent); err != nil {
			t.Fatal(err)
		}
		return sent
	}
	m := Member{Email: "Player@example.com", Tools: []string{"soccer"}, AddedAt: time.Date(2026, 11, 20, 12, 0, 0, 0, time.UTC), Generation: "first"}

	if err := d.CreateMember(ctx, m); err != nil {
		t.Fatal(err)
	}
	if sent := last(); sent.Item["id"]["S"] != "member#player@example.com" || sent.Item["generation"]["S"] != "first" || sent.Item["added_at"]["S"] != "2026-11-20T12:00:00Z" ||
		sent.ConditionExpression != "attribute_not_exists(#id)" || len(sent.ExpressionAttributeNames) != 1 || sent.ExpressionAttributeNames["#id"] != "id" || len(sent.ExpressionAttributeValues) != 0 {
		t.Fatalf("a new Member sent %s", (*bodies)[len(*bodies)-1])
	}

	changed := m
	changed.Tools = []string{"soccer", "wish"}
	if err := d.ReplaceMember(ctx, m, changed); err != nil {
		t.Fatal(err)
	}
	if sent := last(); sent.Item["id"]["S"] != "member#player@example.com" || sent.Item["generation"]["S"] != "first" ||
		fmt.Sprint(sent.Item["tools"]["L"]) != "[map[S:soccer] map[S:wish]]" ||
		sent.ConditionExpression != "#generation = :generation AND attribute_not_exists(#removing) AND #tools = :tools" || len(sent.ExpressionAttributeNames) != 3 ||
		sent.ExpressionAttributeNames["#generation"] != "generation" || sent.ExpressionAttributeNames["#removing"] != "removing" || sent.ExpressionAttributeNames["#tools"] != "tools" ||
		len(sent.ExpressionAttributeValues) != 2 || sent.ExpressionAttributeValues[":generation"]["S"] != "first" ||
		fmt.Sprint(sent.ExpressionAttributeValues[":tools"]["L"]) != "[map[S:soccer]]" {
		t.Fatalf("a change sent %s", (*bodies)[len(*bodies)-1])
	}

	// A Member with no Tools is written with an empty list, never null. One
	// read with none may be held as an empty list, as null or not at all, as
	// items written before #206 are: each is what was read.
	before := m
	before.Generation, before.Tools = "", nil
	if err := d.ReplaceMember(ctx, before, before); err != nil {
		t.Fatal(err)
	}
	sent := last()
	if sent.Item["id"]["S"] != "member#player@example.com" ||
		sent.ConditionExpression != "attribute_exists(#id) AND attribute_not_exists(#generation) AND attribute_not_exists(#removing) AND "+noTools ||
		len(sent.ExpressionAttributeNames) != 4 || sent.ExpressionAttributeNames["#id"] != "id" || sent.ExpressionAttributeNames["#generation"] != "generation" ||
		sent.ExpressionAttributeNames["#removing"] != "removing" || len(sent.ExpressionAttributeValues) != 2 ||
		fmt.Sprint(sent.ExpressionAttributeValues[":tools"]) != "map[L:[]]" || fmt.Sprint(sent.ExpressionAttributeValues[":null"]) != "map[S:NULL]" ||
		fmt.Sprint(sent.Item["tools"]) != "map[L:[]]" {
		t.Fatalf("a change to a Member from before generations sent %s", (*bodies)[len(*bodies)-1])
	}
	none := m
	none.Tools = []string{}
	if err := d.ReplaceMember(ctx, none, m); err != nil {
		t.Fatal(err)
	}
	if sent := last(); sent.ConditionExpression != "#generation = :generation AND attribute_not_exists(#removing) AND "+noTools ||
		len(sent.ExpressionAttributeValues) != 3 || fmt.Sprint(sent.ExpressionAttributeValues[":null"]) != "map[S:NULL]" ||
		fmt.Sprint(sent.ExpressionAttributeValues[":tools"]) != "map[L:[]]" || fmt.Sprint(sent.Item["tools"]["L"]) != "[map[S:soccer]]" {
		t.Fatalf("a change to a Member read with no Tools sent %s", (*bodies)[len(*bodies)-1])
	}
	if _, has := sent.Item["generation"]; has {
		t.Errorf("a Member from before generations was given one: %s", (*bodies)[len(*bodies)-1])
	}
	// Only a removal writes its mark: a Member's item is never put with one,
	// not even for a Member the list said was being removed.
	marked := m
	marked.Removing = true
	for _, err := range []error{d.CreateMember(ctx, marked), d.ReplaceMember(ctx, marked, marked)} {
		if err != nil {
			t.Fatal(err)
		}
	}
	for _, body := range *bodies {
		if strings.Contains(body, `"removing":{`) {
			t.Errorf("a Member write carries the removal's mark: %s", body)
		}
	}

	status, body = http.StatusBadRequest, `{"__type":"com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException","message":"The conditional request failed"}`
	if err := d.CreateMember(ctx, m); !errors.Is(err, ErrConflict) {
		t.Errorf("a new Member, condition refused: %v, want ErrConflict", err)
	}
	if err := d.ReplaceMember(ctx, m, changed); !errors.Is(err, ErrConflict) {
		t.Errorf("a change, condition refused: %v, want ErrConflict", err)
	}
	if err := d.ReplaceMember(ctx, before, before); !errors.Is(err, ErrConflict) {
		t.Errorf("a change to a Member from before generations, condition refused: %v, want ErrConflict", err)
	}
	body = `{"__type":"com.amazonaws.dynamodb.v20120810#ResourceNotFoundException","message":"Requested resource not found"}`
	for _, err := range []error{d.CreateMember(ctx, m), d.ReplaceMember(ctx, m, changed)} {
		if err == nil || errors.Is(err, ErrConflict) || strings.Contains(err.Error(), "player@") || !strings.Contains(err.Error(), "member") {
			t.Errorf("a failed write: %v", err)
		}
	}
}

// A settings change names only the mutable fields and is conditioned on the
// immutable connection ID, sealed credential and settings snapshot. The
// provider-error deletes use the same connection condition, so neither kind
// of operation can update, recreate or delete a newer connection.
func TestCalendarConnectionMutationsAreConditionalAndNarrow(t *testing.T) {
	status, body := http.StatusOK, `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
	ctx := context.Background()
	g := Google{Email: "Player@example.com", Account: "player@gmail.example", Token: "sealed-token", CalendarID: "primary", ConnectionID: "google-1"}
	c := ICloud{Email: "Player@example.com", Account: "player@icloud.example", Password: "sealed-password", Home: "home", CalendarID: "family", ConnectionID: "icloud-1", Daily: true,
		Written: []string{"game-101@soccer.example"}, Times: map[string]GameTime{"game-101@soccer.example": {Start: "20261121T191500", Field: "Field 3"}}}
	if err := d.UpdateGoogleCalendar(ctx, g, "family"); err != nil {
		t.Fatal(err)
	}
	if err := d.UpdateICloudCalendar(ctx, c, "home"); err != nil {
		t.Fatal(err)
	}
	if err := d.UpdateICloudDailySwitch(ctx, c, true, "home"); err != nil {
		t.Fatal(err)
	}
	if err := d.DeleteGoogleConnection(ctx, g); err != nil {
		t.Fatal(err)
	}
	if err := d.DeleteICloudConnection(ctx, c); err != nil {
		t.Fatal(err)
	}
	if len(*bodies) != 5 {
		t.Fatalf("sent %d requests", len(*bodies))
	}
	type sentMutation struct {
		Key                       map[string]map[string]string
		UpdateExpression          string
		ConditionExpression       string
		ExpressionAttributeNames  map[string]string
		ExpressionAttributeValues map[string]map[string]any
	}
	read := func(at int) sentMutation {
		var sent sentMutation
		if err := json.Unmarshal([]byte((*bodies)[at]), &sent); err != nil {
			t.Fatal(err)
		}
		return sent
	}
	googleUpdate := read(0)
	if googleUpdate.Key["id"]["S"] != "google#player@example.com" || googleUpdate.UpdateExpression != "SET #calendar = :calendar, #written = :written, #times = :times ADD #revision :one" ||
		googleUpdate.ConditionExpression != "#connection = :connection AND #credential = :credential AND #calendar = :current_calendar AND (attribute_not_exists(#daily) OR #daily = :current_daily)" ||
		googleUpdate.ExpressionAttributeNames["#credential"] != "token" || googleUpdate.ExpressionAttributeValues[":connection"]["S"] != "google-1" ||
		googleUpdate.ExpressionAttributeValues[":credential"]["S"] != "sealed-token" || googleUpdate.ExpressionAttributeValues[":current_calendar"]["S"] != "primary" || googleUpdate.ExpressionAttributeValues[":calendar"]["S"] != "family" {
		t.Fatalf("Google update sent %s", (*bodies)[0])
	}
	icloudUpdate := read(1)
	if icloudUpdate.Key["id"]["S"] != "icloud#player@example.com" || icloudUpdate.UpdateExpression != "SET #calendar = :calendar" ||
		icloudUpdate.ConditionExpression != "#connection = :connection AND #credential = :credential AND #calendar = :current_calendar AND #daily = :current_daily" ||
		icloudUpdate.ExpressionAttributeNames["#credential"] != "password" || icloudUpdate.ExpressionAttributeValues[":connection"]["S"] != "icloud-1" ||
		icloudUpdate.ExpressionAttributeValues[":credential"]["S"] != "sealed-password" || icloudUpdate.ExpressionAttributeValues[":current_calendar"]["S"] != "family" || icloudUpdate.ExpressionAttributeValues[":calendar"]["S"] != "family" {
		t.Fatalf("iCloud calendar update sent %s", (*bodies)[1])
	}
	switchUpdate := read(2)
	if switchUpdate.UpdateExpression != "SET #daily = :daily, #calendar = :calendar, #written = :written, #times = :times REMOVE #stopped ADD #revision :one" ||
		switchUpdate.ExpressionAttributeNames["#stopped"] != "daily_stopped" || switchUpdate.ConditionExpression != "#connection = :connection AND #credential = :credential AND #calendar = :current_calendar AND #daily = :current_daily" ||
		switchUpdate.ExpressionAttributeNames["#revision"] != "daily_revision" || switchUpdate.ExpressionAttributeValues[":one"]["N"] != "1" ||
		switchUpdate.ExpressionAttributeValues[":current_daily"]["BOOL"] != true || switchUpdate.ExpressionAttributeValues[":daily"]["BOOL"] != true {
		t.Fatalf("iCloud switch update sent %s", (*bodies)[2])
	}
	for at, want := range []struct {
		index      int
		key        string
		credential string
		connection string
	}{{3, "google#player@example.com", "sealed-token", "google-1"}, {4, "icloud#player@example.com", "sealed-password", "icloud-1"}} {
		sent := read(want.index)
		if sent.Key["id"]["S"] != want.key || sent.UpdateExpression != "" || sent.ConditionExpression != "#connection = :connection AND #credential = :credential" ||
			sent.ExpressionAttributeValues[":credential"]["S"] != want.credential || sent.ExpressionAttributeValues[":connection"]["S"] != want.connection {
			t.Fatalf("conditional delete %d sent %s", at, (*bodies)[want.index])
		}
	}

	// A pre-generation record remains mutable only while its credential
	// record still has no connection_id. A missing item or new-generation
	// item therefore cannot satisfy this condition.
	legacy := Google{Email: g.Email, Token: g.Token, CalendarID: g.CalendarID}
	if err := d.UpdateGoogleCalendar(ctx, legacy, "family"); err != nil {
		t.Fatal(err)
	}
	legacyUpdate := read(5)
	if legacyUpdate.ConditionExpression != "attribute_not_exists(#connection) AND #credential = :credential AND #calendar = :current_calendar AND (attribute_not_exists(#daily) OR #daily = :current_daily)" {
		t.Fatalf("legacy update sent %s", (*bodies)[5])
	}

	status, body = http.StatusBadRequest, `{"__type":"com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException","message":"The conditional request failed"}`
	if err := d.UpdateGoogleCalendar(ctx, g, "family"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("condition refused: %v, want ErrNotFound", err)
	}
}

// A daily iCloud save advances the revision with the switch and progress
// only while its connection, destination and revision still match.
func TestUpdateICloudDailyIsConditional(t *testing.T) {
	status, body := http.StatusOK, `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
	c := ICloud{Email: "Player@example.com", Account: "player@icloud.example", Password: "sealed", Home: "home", CalendarID: "family", ConnectionID: "icloud-1", Daily: true,
		Written: []string{"game-101@soccer.example"}, Times: map[string]GameTime{"game-101@soccer.example": {Start: "20261121T191500", Field: "Field 3"}}}
	if err := d.UpdateICloudDaily(context.Background(), c); err != nil {
		t.Fatal(err)
	}
	var sent struct {
		Key                       map[string]map[string]string
		UpdateExpression          string
		ConditionExpression       string
		ExpressionAttributeNames  map[string]string
		ExpressionAttributeValues map[string]map[string]any
	}
	if err := json.Unmarshal([]byte((*bodies)[0]), &sent); err != nil {
		t.Fatal(err)
	}
	names, values := sent.ExpressionAttributeNames, sent.ExpressionAttributeValues
	const liveCalendar = "#connection = :connection AND #credential = :credential AND #calendar = :calendar AND #daily = :on"
	if sent.Key["id"]["S"] != "icloud#player@example.com" ||
		sent.UpdateExpression != "SET #daily = :daily, #written = :written, #times = :times REMOVE #stopped ADD #revision :one" || names["#stopped"] != "daily_stopped" || names["#daily"] != "daily" || names["#written"] != "written" || names["#times"] != "times" ||
		sent.ConditionExpression != liveCalendar+" AND (attribute_not_exists(#revision) OR #revision = :revision)" ||
		values[":on"]["BOOL"] != true || names["#connection"] != "connection_id" || names["#credential"] != "password" || names["#calendar"] != "calendar_id" ||
		names["#revision"] != "daily_revision" || values[":revision"]["N"] != "0" || values[":one"]["N"] != "1" ||
		values[":connection"]["S"] != "icloud-1" || values[":credential"]["S"] != "sealed" || values[":calendar"]["S"] != "family" || values[":daily"]["BOOL"] != true {
		t.Fatalf("sent %s", (*bodies)[0])
	}
	if written, _ := values[":written"]["L"].([]any); len(written) != 1 {
		t.Errorf("written sent as %v", values[":written"])
	}
	if got := sentTimes(values[":times"]); len(got) != 1 || got["game-101@soccer.example"] != (GameTime{Start: "20261121T191500", Field: "Field 3"}) {
		t.Errorf("times sent as %v", values[":times"])
	}
	for _, never := range []string{"player@icloud.example", `"home"`} {
		if strings.Contains((*bodies)[0], never) {
			t.Errorf("the update carries %s: %s", never, (*bodies)[0])
		}
	}
	c.DailyRevision = 4
	if err := d.UpdateICloudDaily(context.Background(), c); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal([]byte((*bodies)[1]), &sent); err != nil {
		t.Fatal(err)
	}
	if sent.ConditionExpression != liveCalendar+" AND #revision = :revision" || sent.ExpressionAttributeValues[":revision"]["N"] != "4" {
		t.Fatalf("nonzero revision sent %s", (*bodies)[1])
	}

	status, body = http.StatusBadRequest, `{"__type":"com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException","message":"The conditional request failed"}`
	if err := d.UpdateICloudDaily(context.Background(), c); !errors.Is(err, ErrNotFound) {
		t.Fatalf("condition refused: %v, want ErrNotFound", err)
	}
	body = `{"__type":"com.amazonaws.dynamodb.v20120810#ResourceNotFoundException","message":"Requested resource not found"}`
	err := d.UpdateICloudDaily(context.Background(), c)
	if err == nil || errors.Is(err, ErrNotFound) || strings.Contains(err.Error(), "player@") || !strings.Contains(err.Error(), "icloud") {
		t.Fatalf("a failed update: %v", err)
	}
}

// Saving a newly authenticated connection carries every connection field,
// including its immutable ID. Settings changes use the narrow methods above,
// but PutICloud still has a complete representation of the record.
func TestPutICloudCarriesTheSwitchAndTheList(t *testing.T) {
	response := `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return http.StatusOK, response })
	c := ICloud{Email: "Player@example.com", Account: "player@icloud.example", Password: "sealed", Home: "home", CalendarID: "family", ConnectionID: "icloud-1", Daily: true, DailyRevision: 4,
		Written: []string{"game-101@soccer.example"}, Times: map[string]GameTime{"game-101@soccer.example": {Start: "20261121T191500", Field: "Field 3"}}}
	if err := d.PutICloud(context.Background(), c); err != nil {
		t.Fatal(err)
	}
	// The put is the second action of the transaction, after the Member's
	// condition.
	var sent struct {
		TransactItems []struct {
			Put struct {
				Item map[string]map[string]any
			}
		}
	}
	if err := json.Unmarshal([]byte((*bodies)[0]), &sent); err != nil || len(sent.TransactItems) != 2 {
		t.Fatalf("sent %s, %v", (*bodies)[0], err)
	}
	item := sent.TransactItems[1].Put.Item
	written, _ := item["written"]["L"].([]any)
	if item["id"]["S"] != "icloud#player@example.com" || item["connection_id"]["S"] != "icloud-1" || item["daily"]["BOOL"] != true || item["daily_revision"]["N"] != "4" || len(written) != 1 {
		t.Fatalf("sent %s", (*bodies)[0])
	}
	if got := sentTimes(item["times"]); len(got) != 1 || got["game-101@soccer.example"] != (GameTime{Start: "20261121T191500", Field: "Field 3"}) {
		t.Fatalf("times sent as %v", item["times"])
	}
	encoded, err := json.Marshal(item)
	if err != nil {
		t.Fatal(err)
	}
	response = `{"Item":` + string(encoded) + "}"
	loaded, err := d.GetICloud(context.Background(), c.Email)
	if err != nil || loaded.DailyRevision != c.DailyRevision {
		t.Fatalf("read revision %d, want %d: %v", loaded.DailyRevision, c.DailyRevision, err)
	}
}

// sentTimes reads the times attribute as it went to DynamoDB: a map by UID
// of maps with a start and a field.
func sentTimes(attribute map[string]any) map[string]GameTime {
	out := map[string]GameTime{}
	byUID, _ := attribute["M"].(map[string]any)
	for uid, v := range byUID {
		entry, _ := v.(map[string]any)
		fields, _ := entry["M"].(map[string]any)
		if len(fields) != 2 {
			continue
		}
		start, _ := fields["start"].(map[string]any)
		field, _ := fields["field"].(map[string]any)
		at := GameTime{}
		at.Start, _ = start["S"].(string)
		at.Field, _ = field["S"].(string)
		out[uid] = at
	}
	return out
}

// Every iCloud connection is listed with its switch, its list and each
// game's time and field. One made before the daily update has none of them,
// and one whose list was written before the times were kept reads with its
// list as it was and a nil map.
func TestListICloud(t *testing.T) {
	d, bodies := fakeTable(t, func(string) (int, string) {
		return http.StatusOK, `{"Count":3,"ScannedCount":9,"Items":[
			{"id":{"S":"icloud#player@example.com"},"kind":{"S":"icloud"},"email":{"S":"player@example.com"},"account":{"S":"player@icloud.example"},"password":{"S":"sealed"},"home":{"S":"home"},"calendar_id":{"S":"family"},"daily":{"BOOL":true},"written":{"L":[{"S":"game-101@soccer.example"}]}},
			{"id":{"S":"icloud#other@example.com"},"kind":{"S":"icloud"},"email":{"S":"other@example.com"},"account":{"S":"other@icloud.example"},"password":{"S":"sealed-2"},"home":{"S":"home-2"},"calendar_id":{"S":""}},
			{"id":{"S":"icloud#zoe@example.com"},"kind":{"S":"icloud"},"email":{"S":"zoe@example.com"},"account":{"S":"zoe@icloud.example"},"password":{"S":"sealed-3"},"home":{"S":"home-3"},"calendar_id":{"S":"family"},"daily":{"BOOL":true},"written":{"L":[{"S":"game-101@soccer.example"},{"S":"session-over-111111@soccer.example"}]},"times":{"M":{"game-101@soccer.example":{"M":{"start":{"S":"20261121T191500"},"field":{"S":"Field 3"}}}}}}]}`
	})
	all, err := d.ListICloud(context.Background())
	if err != nil || len(all) != 3 {
		t.Fatalf("list: %+v, %v", all, err)
	}
	if c := all[0]; c.Email != "player@example.com" || c.Password != "sealed" || c.CalendarID != "family" || !c.Daily || len(c.Written) != 1 || c.Written[0] != "game-101@soccer.example" || c.Times != nil {
		t.Errorf("an item from before the times were kept: %+v", c)
	}
	if c := all[1]; c.Email != "other@example.com" || c.Daily || c.Written != nil || c.Times != nil {
		t.Errorf("second: %+v", c)
	}
	if c := all[2]; len(c.Written) != 2 || len(c.Times) != 1 || c.Times["game-101@soccer.example"] != (GameTime{Start: "20261121T191500", Field: "Field 3"}) {
		t.Errorf("an item with times: %+v", c)
	}
	if !strings.Contains((*bodies)[0], `"FilterExpression":"kind = :k"`) || !strings.Contains((*bodies)[0], `{"S":"icloud"}`) {
		t.Errorf("scan sent %s", (*bodies)[0])
	}
}

// One Member's connection is read the same way: an item from before the
// times were kept gives its list and a nil map, and so does one whose times
// were saved as NULL, as a connection with none is.
func TestGetICloudReadsAnItemFromBeforeTheTimes(t *testing.T) {
	item := `{"Item":{"id":{"S":"icloud#player@example.com"},"kind":{"S":"icloud"},"email":{"S":"player@example.com"},"account":{"S":"player@icloud.example"},"password":{"S":"sealed"},"home":{"S":"home"},"calendar_id":{"S":"family"},"daily":{"BOOL":true},"written":{"L":[{"S":"game-101@soccer.example"},{"S":"game-102@soccer.example"}]}%s}}`
	for name, times := range map[string]string{"no times": ``, "times saved as NULL": `,"times":{"NULL":true}`} {
		d, _ := fakeTable(t, func(string) (int, string) { return http.StatusOK, strings.Replace(item, "%s", times, 1) })
		c, err := d.GetICloud(context.Background(), "player@example.com")
		if err != nil || !c.Daily || c.DailyRevision != 0 || len(c.Written) != 2 || c.Written[1] != "game-102@soccer.example" || c.Times != nil {
			t.Errorf("%s: %+v, %v", name, c, err)
		}
	}
}

func TestGoogleDailyConnectionAndLegacyRead(t *testing.T) {
	ctx := context.Background()
	legacy := `{"email":{"S":"old@example.com"},"token":{"S":"sealed"},"calendar_id":{"S":"primary"}}`
	status, body := http.StatusOK, `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
	g := Google{Email: "player@example.com", Account: "player@google.example", Token: "sealed", CalendarID: "family", Daily: true,
		ConnectionID: "connection", DailyRevision: 4, Written: []string{"abc123"}, Times: map[string]GameTime{"abc123": {Start: "20261121T191500", Field: "Field 3"}}}
	if err := d.PutGoogle(ctx, g); err != nil {
		t.Fatal(err)
	}
	var put struct {
		TransactItems []struct {
			Put struct{ Item json.RawMessage }
		}
	}
	if err := json.Unmarshal([]byte((*bodies)[0]), &put); err != nil || len(put.TransactItems) != 2 {
		t.Fatalf("put: %v, %s", err, (*bodies)[0])
	}
	item := string(put.TransactItems[1].Put.Item)
	body = `{"Items":[` + legacy + "," + item + "]}"
	listed, err := d.ListGoogle(ctx)
	if err != nil || len(listed) != 2 || listed[0].Daily || listed[0].DailyRevision != 0 || listed[0].Written != nil ||
		listed[1].DailyRevision != 4 || !listed[1].Daily || len(listed[1].Written) != 1 || listed[1].Written[0] != "abc123" || listed[1].Times["abc123"] != g.Times["abc123"] {
		t.Fatalf("list: %+v, %v", listed, err)
	}
	if !strings.Contains((*bodies)[1], `"FilterExpression":"kind = :k"`) || !strings.Contains((*bodies)[1], `{"S":"google"}`) {
		t.Fatalf("scan: %s", (*bodies)[1])
	}
	body = `{"Item":` + item + "}"
	loaded, err := d.GetGoogle(ctx, g.Email)
	if err != nil || loaded.DailyRevision != 4 || !loaded.Daily || len(loaded.Written) != 1 || loaded.Written[0] != "abc123" || loaded.Times["abc123"] != g.Times["abc123"] {
		t.Fatalf("get: %+v, %v", loaded, err)
	}
	body = `{}`
	if err := d.UpdateGoogleDailySwitch(ctx, listed[0], true, "family"); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"attribute_not_exists(#connection)", "attribute_not_exists(#daily)", "#credential = :credential", "#calendar = :current_calendar", "ADD #revision :one", `"#revision":"daily_revision"`} {
		if !strings.Contains((*bodies)[3], want) {
			t.Errorf("legacy opt-in lacks %q: %s", want, (*bodies)[3])
		}
	}
	if err := d.UpdateGoogleDaily(ctx, g); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"#connection = :connection AND #credential = :credential AND #calendar = :calendar AND #daily = :on AND #revision = :revision",
		"SET #daily = :daily, #written = :written, #times = :times REMOVE #stopped ADD #revision :one", `"#credential":"token"`, `":revision":{"N":"4"}`, `":one":{"N":"1"}`} {
		if !strings.Contains((*bodies)[4], want) {
			t.Errorf("daily save lacks %q: %s", want, (*bodies)[4])
		}
	}
	status, body = http.StatusBadRequest, `{"__type":"com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException"}`
	if err := d.UpdateGoogleDaily(ctx, g); !errors.Is(err, ErrNotFound) {
		t.Fatalf("stale save: %v", err)
	}
}

// The save that turns the daily update off marks it as not told yet in the
// same write, and the mark is cleared only on the connection that was read.
// It is stored as daily_stopped, and an item without it reads as false.
func TestDailyStoppedIsMarkedAndClearedConditionally(t *testing.T) {
	ctx := context.Background()
	for provider, c := range map[string]struct {
		key, credential string
		save, clear     func(*Dynamo) error
		put             func(*Dynamo, bool) error
		read            func(*Dynamo) (bool, error)
	}{
		"google": {"google#player@example.test", "token",
			func(d *Dynamo) error {
				return d.UpdateGoogleDaily(ctx, Google{Email: "Player@example.test", Token: "sealed", ConnectionID: "one", DailyRevision: 4, DailyStopped: true})
			},
			func(d *Dynamo) error {
				return d.ClearGoogleDailyStopped(ctx, Google{Email: "Player@example.test", Token: "sealed", ConnectionID: "one"})
			},
			func(d *Dynamo, stopped bool) error {
				return d.PutGoogle(ctx, Google{Email: "player@example.test", DailyStopped: stopped})
			},
			func(d *Dynamo) (bool, error) {
				g, err := d.GetGoogle(ctx, "player@example.test")
				return g.DailyStopped, err
			}},
		"icloud": {"icloud#player@example.test", "password",
			func(d *Dynamo) error {
				return d.UpdateICloudDaily(ctx, ICloud{Email: "Player@example.test", Password: "sealed", ConnectionID: "one", DailyRevision: 4, DailyStopped: true})
			},
			func(d *Dynamo) error {
				return d.ClearICloudDailyStopped(ctx, ICloud{Email: "Player@example.test", Password: "sealed", ConnectionID: "one"})
			},
			func(d *Dynamo, stopped bool) error {
				return d.PutICloud(ctx, ICloud{Email: "player@example.test", DailyStopped: stopped})
			},
			func(d *Dynamo) (bool, error) {
				i, err := d.GetICloud(ctx, "player@example.test")
				return i.DailyStopped, err
			}},
	} {
		status, body := http.StatusOK, `{}`
		d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
		if err := errors.Join(c.save(d), c.clear(d)); err != nil {
			t.Fatalf("%s: %v", provider, err)
		}
		type sentUpdate struct {
			Key                       map[string]map[string]string
			UpdateExpression          string
			ConditionExpression       string
			ExpressionAttributeNames  map[string]string
			ExpressionAttributeValues map[string]map[string]any
		}
		var saved, cleared sentUpdate
		if err := errors.Join(json.Unmarshal([]byte((*bodies)[0]), &saved), json.Unmarshal([]byte((*bodies)[1]), &cleared)); err != nil {
			t.Fatal(err)
		}
		if saved.UpdateExpression != "SET #daily = :daily, #written = :written, #times = :times, #stopped = :stopped ADD #revision :one" ||
			saved.ConditionExpression != "#connection = :connection AND #credential = :credential AND #calendar = :calendar AND #daily = :on AND #revision = :revision" ||
			saved.ExpressionAttributeNames["#stopped"] != "daily_stopped" || saved.ExpressionAttributeValues[":stopped"]["BOOL"] != true || saved.ExpressionAttributeValues[":daily"]["BOOL"] != false {
			t.Errorf("%s: the save sent %s", provider, (*bodies)[0])
		}
		if cleared.Key["id"]["S"] != c.key || cleared.UpdateExpression != "REMOVE #stopped" ||
			cleared.ConditionExpression != "#connection = :connection AND #credential = :credential AND #stopped = :stopped" ||
			cleared.ExpressionAttributeNames["#credential"] != c.credential || cleared.ExpressionAttributeNames["#stopped"] != "daily_stopped" || len(cleared.ExpressionAttributeNames) != 3 ||
			cleared.ExpressionAttributeValues[":connection"]["S"] != "one" || cleared.ExpressionAttributeValues[":credential"]["S"] != "sealed" ||
			cleared.ExpressionAttributeValues[":stopped"]["BOOL"] != true || len(cleared.ExpressionAttributeValues) != 3 {
			t.Errorf("%s: clearing the mark sent %s", provider, (*bodies)[1])
		}

		if err := errors.Join(c.put(d, true), c.put(d, false)); err != nil {
			t.Fatal(err)
		}
		if marked, plain := (*bodies)[2], (*bodies)[3]; !strings.Contains(marked, `"daily_stopped":{"BOOL":true}`) || strings.Contains(plain, "daily_stopped") {
			t.Errorf("%s: a connection with the mark was put as %s, and one without as %s", provider, marked, plain)
		}
		for item, want := range map[string]bool{`{"Item":{"daily_stopped":{"BOOL":true}}}`: true, `{"Item":{"daily":{"BOOL":false}}}`: false} {
			body = item
			if got, err := c.read(d); err != nil || got != want {
				t.Errorf("%s: %s reads as %t, %v", provider, item, got, err)
			}
		}

		status, body = http.StatusBadRequest, `{"__type":"com.amazonaws.dynamodb.v20120810#ConditionalCheckFailedException"}`
		if err := c.clear(d); !errors.Is(err, ErrNotFound) {
			t.Errorf("%s: clearing a mark that is gone: %v, want ErrNotFound", provider, err)
		}
	}
}

func TestDynamoFollowsRequireMemberAndCalendarSnapshot(t *testing.T) {
	ctx := context.Background()
	status, body := http.StatusOK, `{}`
	d, bodies := fakeTable(t, func(string) (int, string) { return status, body })
	was := Soccer{Email: "player@example.com", Teams: []RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"111111"}}}, Secret: "first"}
	next := []RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"222222", "111111"}}}
	if err := d.UpdateSoccerTeams(ctx, was, next); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"member#player@example.com", "attribute_exists(#id) AND attribute_not_exists(#removing)", "soccer#player@example.com",
		"SET #teams = :next", "#teams = :previous AND #secret = :secret", `":secret":{"S":"first"}`, `":previous":{"L":[`, `":next":{"L":[`, "222222"} {
		if !strings.Contains((*bodies)[0], want) {
			t.Errorf("follow lacks %q: %s", want, (*bodies)[0])
		}
	}
	status, body = http.StatusBadRequest, `{"__type":"com.amazonaws.dynamodb.v20120810#TransactionCanceledException","CancellationReasons":[{"Code":"None"},{"Code":"ConditionalCheckFailed"}]}`
	if err := d.UpdateSoccerTeams(ctx, was, next); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
}

func TestDynamoCreatesTeamsAndRevokesOnlyTheLegacyLink(t *testing.T) {
	ctx := context.Background()
	d, bodies := fakeTable(t, func(string) (int, string) { return http.StatusOK, "{}" })
	s := Soccer{Email: "player@example.com"}
	if err := d.UpdateSoccerTeams(ctx, s, []RememberedTeam{{Name: "ROVERS", TeamIDs: []string{"111111"}}}); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"attribute_not_exists(#id) OR (#teams = :previous AND (attribute_not_exists(#secret) OR #secret = :secret))",
		"SET #teams = :next, #kind = :kind, #email = :email", `":previous":{"L":[]}`, `":email":{"S":"player@example.com"}`} {
		if !strings.Contains((*bodies)[0], want) {
			t.Errorf("first teams lack %q: %s", want, (*bodies)[0])
		}
	}
	s.Secret = "legacy"
	if err := d.RevokeSoccerLink(ctx, s); err != nil {
		t.Fatal(err)
	}
	var transaction struct {
		TransactItems []map[string]struct {
			Key                                   map[string]map[string]string
			UpdateExpression, ConditionExpression string
		}
	}
	if err := json.Unmarshal([]byte((*bodies)[1]), &transaction); err != nil || len(transaction.TransactItems) != 3 {
		t.Fatalf("revoke: %v, %s", err, (*bodies)[1])
	}
	update := transaction.TransactItems[1]["Update"]
	del := transaction.TransactItems[2]["Delete"]
	if update.Key["id"]["S"] != "soccer#player@example.com" || update.UpdateExpression != "REMOVE #secret" || update.ConditionExpression != "#secret = :secret" ||
		del.Key["id"]["S"] != "soccerlink#legacy" {
		t.Fatalf("revoke: %s", (*bodies)[1])
	}
}
