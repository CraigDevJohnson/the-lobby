// Package store holds what the site itself remembers: who the Members are,
// which Tools each may use, and their Sign-in sessions. Tool backends keep
// their own data (ADR 0001), except a Member's Let's Plan Soccer calendar:
// their Remembered teams, their Member link's secret, their Google and
// iCloud connections, and the games the daily update has added to each
// calendar are kept here, so the soccer backend stores nothing (ADR 0011).
// The family's wish lists are kept here too, one record each (ADR 0019), and
// so are each Minecraft World's family goal and a Foundry group's recap
// (ADR 0023).
package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/useragent"
)

var ErrNotFound = errors.New("not found")

// ErrRemoving is GetMember's answer for an address whose Member is being
// removed: DeleteMember marked the record and has not deleted it yet, because
// deleting their calendar failed part-way. It is an ErrNotFound, so sign-in,
// a Sign-in session, the Tools, a Member link and the daily iCloud update all
// treat the address as nobody's. The Owner's commands tell it apart, to
// remove the Member again and to refuse adding the address until that is done.
var ErrRemoving = fmt.Errorf("the member is being removed: %w", ErrNotFound)

// ErrMarkUnconfirmed is DeleteMember's answer when its request to mark the
// record failed. DynamoDB can make a write and still answer with a failure,
// so the record may or may not be marked: the Member may still have access
// or may have lost it. Nothing was deleted, and removing them again settles
// it. It wraps the request's own failure.
var ErrMarkUnconfirmed = errors.New("the member's record may or may not be marked as being removed; remove them again")

// ErrConflict is a Member write refused because the record is no longer what
// the caller read: the address was added, removed or invited again since.
// A wish list, goal or recap write answers it too, when the record is no
// longer at the revision the caller read, or already exists for a create.
var ErrConflict = errors.New("conflict")

// ErrAccessChanged is a wish list, goal or recap write refused because the
// Member making it is no longer the Member the request checked: removed,
// being removed, invited again, or without a grant, a list to co-edit or a
// recap to write that the change needs. A shopper is refused with it on
// their own personal list too.
var ErrAccessChanged = errors.New("access changed")

// ErrWishPurchased is a purchase refused because other buyers already hold
// too many of the wish's units for the count asked.
var ErrWishPurchased = errors.New("the wish is already purchased")

// ErrWishNotBuyer is a purchase refused because the caller names no buyer,
// or an undo refused because every unit purchased is another buyer's.
var ErrWishNotBuyer = errors.New("not the wish's buyer")

// ErrWishHeld is a purchase or a hold refused because every unit that is not
// purchased is held by shoppers whose holds have not ended.
var ErrWishHeld = errors.New("the wish's remaining units are held")

// ErrReceivedFull is a wish received refused because the list's Received
// archive already holds MaxReceived wishes.
var ErrReceivedFull = errors.New("the received wishes are full")

// ErrListFull means a move or restore would exceed MaxWishes.
var ErrListFull = errors.New("the wish list is full")

// ErrWishOnList means the destination already holds the wish ID in its
// active or Received wishes.
var ErrWishOnList = errors.New("the wish is already on the list")

type Member struct {
	Email      string
	Tools      []string
	AddedAt    time.Time
	Generation string
	// Removing says that DeleteMember has marked the record and not deleted
	// it yet. Only ListMembers sets it, since GetMember answers ErrRemoving
	// for such a record, and no write reads it.
	Removing bool
}

type Session struct {
	ID               string
	Email            string
	MemberGeneration string
	CreatedAt        time.Time
	ExpiresAt        time.Time
	// Device is what the browser said it was at sign-in or at the latest
	// renewal. It is empty on a session from before the site kept it, until
	// that session renews. The User-Agent itself is not kept.
	Device useragent.Device
}

// Soccer is a Member's Let's Plan Soccer calendar: the Teams it follows and
// the secret of any existing Member link. New calendars have no secret.
type Soccer struct {
	Email  string
	Teams  []RememberedTeam
	Secret string
}

// RememberedTeam is a Team a Member's calendar follows from one Session to
// the next: its name and its Team IDs, newest first, at most two, since a
// Team ID belongs to one Session.
type RememberedTeam struct {
	Name    string   `json:"name" dynamodbav:"name"`
	TeamIDs []string `json:"team_ids" dynamodbav:"team_ids"`
}

// Google is a Member's Google access for adding games to Google Calendar:
// the Google account it belongs to, its refresh token sealed with the
// site's token key (so the table alone never gives it away), and the
// calendar the Member picked, "primary" until they pick another.
// ConnectionID changes on every connection, even when Google returns the
// same refresh token, so work holding an older snapshot cannot change it.
type Google struct {
	Email        string
	Account      string
	Token        string
	CalendarID   string
	ConnectionID string
	Daily        bool
	Written      []string
	Times        map[string]GameTime
	// DailyRevision binds a scheduled save to its settings and progress snapshot.
	// Connections saved before daily updates start at zero.
	DailyRevision int64
	// DailyStopped says a run turned Daily off and the Member has not been
	// told yet (ADR 0022).
	DailyStopped bool
}

// ICloud is a Member's iCloud access for adding games to iCloud Calendar
// (ADR 0012): the Apple Account address, its app-specific password sealed
// with the site's token key, where Apple keeps the account's calendars, and
// the calendar the Member picked, "" until they add or turn the daily update
// on. Daily says the Member turned the daily update on (ADR 0015), and
// Written is the UIDs it has put, or found already there, in CalendarID.
// Times is where the league had each of those games when the daily update
// last looked, by UID, so it can tell a game the league has moved since
// (ADR 0017). A game written before Times was kept has no entry until the
// next run, and a Session-over notice never has one. ConnectionID changes
// on every connection so work holding an older snapshot cannot change it.
// DailyRevision starts at zero for records written before revisions were kept.
// DailyStopped says a run turned Daily off and the Member has not been told
// yet (ADR 0022).
type ICloud struct {
	Email         string
	Account       string
	Password      string
	Home          string
	CalendarID    string
	ConnectionID  string
	Daily         bool
	Written       []string
	Times         map[string]GameTime
	DailyRevision int64
	DailyStopped  bool
}

// GameTime is a game's start and field as the backend's calendar file gives
// them: the start as Boise wall-clock digits, such as 20261121T191500, and
// the field as a person reads it, such as "Field 3".
type GameTime struct {
	Start string `dynamodbav:"start"`
	Field string `dynamodbav:"field"`
}

// WishGrant is Wish Lists' grant, which a personal list's public link needs
// its recipient to hold.
const WishGrant = "wish"

// The kinds of wish list (ADR 0019).
const (
	WishPersonal = "personal"
	WishManaged  = "managed"
)

// MaxWishes and MaxReceived are the most wishes a list and its Received
// archive hold, and MaxWishLinks and MaxWishLinksBytes the most external wish
// list links it holds and their UTF-8 bytes together, so that a list with
// every field at its longest still fits in one DynamoDB item.
const (
	MaxWishes         = 50
	MaxReceived       = 24
	MaxWishLinks      = 4
	MaxWishLinksBytes = 1024
)

// ReceivedAction is what an editor does with one wish and their list's
// Received archive.
type ReceivedAction string

const (
	// WishReceive moves one of the list's wishes to the end of Received, and
	// drops any purchase mark on it in the same write.
	WishReceive ReceivedAction = "receive"
	// WishRestore puts a received wish back at the end of the list's wishes,
	// with no mark.
	WishRestore ReceivedAction = "restore"
	// WishRemove deletes a received wish for good.
	WishRemove ReceivedAction = "remove"
)

// WishList is one of the family's wish lists, kept as one record. A personal
// list belongs to the membership that made it, Owner and OwnerGeneration,
// and each membership has at most one. A managed list belongs to the family
// and has neither. Revision starts at 1 and advances with list edits and
// share changes. ID stays fixed. Notes holds optional sizes and gift preferences.
// Links holds the addresses of the person's wish lists at other stores. A
// save with nil Links keeps the stored ones, and one with an empty slice
// clears them, which stores nil.
//
// Received is the wishes the editors have marked as received, oldest first,
// kept apart from Wishes for the editors alone: no shopper or public link
// sees them, and none has a purchase mark. A wish ID is in Wishes or
// Received, never both.
//
// Purchases is how many units of each wish each buyer holds, by wish ID and
// then by the buyer's opaque key. Every count is at least one: a buyer who
// holds none has no entry, and a wish nobody bought has none either.
// PurchaseRevision counts changes to the purchases and the holds apart from
// Revision, so neither shows in what a recipient reads or refuses their save.
//
// Holds is the time each hold ends, in Unix seconds, by wish ID and then by
// the shopper's opaque key: one unit each, and one hold for each shopper and
// wish. It may still carry holds that have ended, since nothing removes one
// until a write changes the holds, or the list's holds record expires. Only
// ActiveHolds says which still keep a unit. A hold is never moved with a
// wish: removing, receiving, restoring or moving it drops the wish's holds.
//
// Editors is a managed list's co-editors as SetWishCoEditors left them, some
// of whom may have lost the grant or their membership since. A personal list
// never has any.
//
// Share, Received, Purchases, Holds, Editors, PurchaseRevision and the
// AddedAt of each wish already on the list are the store's own: SaveWishList
// keeps what is stored, whatever its argument holds.
type WishList struct {
	ID               string
	Kind             string
	Name             string
	Notes            *string
	Links            *[]string
	Revision         int64
	Wishes           []Wish
	Received         []Wish
	Owner            string
	OwnerGeneration  string
	Share            WishShare
	Purchases        map[string]map[string]int
	Holds            map[string]map[string]int64
	Editors          []WishCoEditor
	PurchaseRevision int64
}

// WishShare is a list's public link. Sharing is off while Token is empty.
// ShowNotes shows each wish's notes through it, and ShowListNotes the list
// notes, each only when the editor turns it on.
type WishShare struct {
	Token         string
	ShowNotes     bool
	ShowListNotes bool
}

// MaxWishQuantity is the most units a wish can ask for.
const MaxWishQuantity = 10

// Wish is one gift idea on a wish list. Everything but ID and Title may be
// empty. Quantity is how many units the recipient asks for; a wish saved
// before quantities has none, and asks for one (Wanted). A save that omits
// Quantity keeps the existing wish's value. AddedAt is when the wish was
// first saved, in Unix seconds, and 0 for a wish saved before the site kept
// it. Only the save that puts a wish on its list sets it.
// A wish received and put back keeps it, as it keeps every other field.
type Wish struct {
	ID       string `dynamodbav:"id"`
	Title    string `dynamodbav:"title"`
	URL      string `dynamodbav:"url,omitempty"`
	Notes    string `dynamodbav:"notes,omitempty"`
	Occasion string `dynamodbav:"occasion,omitempty"`
	Priority string `dynamodbav:"priority,omitempty"`
	Category string `dynamodbav:"category,omitempty"`
	Budget   string `dynamodbav:"budget,omitempty"`
	Quantity int    `dynamodbav:"quantity,omitempty"`
	AddedAt  int64  `dynamodbav:"added_at,omitempty"`
	// Image is the https address of a picture the site found at URL, or ""
	// for none. Only the site sets it.
	Image string `dynamodbav:"image,omitempty"`
}

// Wanted is how many units of w the recipient asks for.
func (w Wish) Wanted() int { return max(w.Quantity, 1) }

// WishPurchase is a shopper's change to one wish's purchases. Buyers are the
// shopper's opaque keys, at most a signed-in Member's and their browser's,
// and what any of them holds is the shopper's own. Old is the read-only key
// of Buyers[0] from before a buyer-key secret was configured: what it holds is
// adopted under Buyers[0] and never written back under Old. Units is how many
// the shopper holds afterwards, all under the first key that holds some
// already, or the first key, and none to undo. AtLeast, a mark as made before
// quantities, keeps what the shopper holds when that is more.
//
// A shopper who holds a unit of the wish uses the hold first: a purchase that
// adds units takes the hold's for the first, and the holds of other shoppers
// stay out of the units it can add. Now is when the shopper asked, which
// decides which holds have ended; zero means the clock.
type WishPurchase struct {
	WishID  string
	Buyers  []string
	Old     string
	Units   int
	AtLeast bool
	Now     time.Time
}

// WishHoldFor is how long a hold keeps its unit.
const WishHoldFor = 24 * time.Hour

// WishHold is a shopper's request to hold one unit of a wish, or to release
// it. Buyer is the shopper's opaque key, the one their purchase marks use.
// Old is Buyer's read-only key from before a buyer-key secret was configured:
// what it holds on the wish is adopted under Buyer and never written back
// under Old. Now is when the shopper asked, which decides which holds have
// ended and when a new one ends, WishHoldFor later; zero means the clock.
type WishHold struct {
	WishID string
	Buyer  string
	Old    string
	Now    time.Time
}

// Hold is a hold that keeps a unit: whose it is, and when it ends in Unix
// seconds.
type Hold struct {
	Buyer string
	Until int64
}

// WishEditor is the Member changing a wish list, or shopping from it, as the
// request's access check read them, the grants the change needs, and the IDs
// of the managed lists it needs them to co-edit. The write holds only while
// their record is still that membership, is not being removed and holds every
// grant in Need, and while they are still a co-editor of every list in
// CoEdits.
type WishEditor struct {
	Email      string
	Generation string
	Need       []string
	CoEdits    []string
}

type Store interface {
	// GetMember is the Member with this address. An address with no record
	// answers ErrNotFound, and so does one whose Member is being removed, as
	// ErrRemoving: everything that checks access reads the Member here, so
	// this is where a removal that has begun ends their access.
	GetMember(ctx context.Context, email string) (Member, error)
	// CreateMember writes a new Member's record, and only while the address
	// has none, not even one being removed. Otherwise it changes nothing and
	// answers ErrConflict.
	CreateMember(ctx context.Context, m Member) error
	// ReplaceMember writes m over the record read came from, and only while
	// that record is still read: the same Generation, which is none for a
	// record made before generations, the same Tools in the same order, and
	// not being removed. A record changed, removed or invited again since the
	// read is left as it is, and the answer is ErrConflict: a late change
	// never brings back a removed Member, replaces the new invitation's Tools
	// and Generation, undoes a removal's mark, or puts back a grant that
	// another writer gave or took meanwhile. When a grant change ends the
	// publisher's right to write, the same transaction withdraws their recap
	// card. A writer losing FoundryGrant moves the revision even without a
	// card, so an earlier save cannot land after the grant returns. The
	// writer or a Member with a place in the group gaining FoundryGrant moves
	// it too, so group settings read while they were left out can't drop
	// them. For anyone else, gaining it leaves the recap as it is. If the
	// recap can't be read or keeps changing hands, the Member stays as
	// they were and the error is distinct from ErrConflict.
	ReplaceMember(ctx context.Context, read, m Member) error
	// DeleteMember first marks the Member's record as being removed, which
	// ends their access at once (GetMember), and their personal wish list's
	// public link with it. Then it stops their Member link, deletes their
	// Let's Plan Soccer calendar, forgets their Google and iCloud access,
	// deletes the personal wish list of the membership it marked, takes that
	// membership out of the recap's group, dropping the published card if it
	// published that and the draft if it was the group's writer, and deletes
	// the record last, only while it is still the record it marked.
	// If any of that fails, the marked record stays: the address can't be
	// added again, and the removal can be tried again until it finishes. A
	// removal that runs late, after the address was invited again, leaves
	// the new membership's record, wish list and place in the recap's group
	// alone. The membership's place among a managed list's co-editors stays
	// until the list's co-editors are next set: it lets nobody edit, since the
	// membership is gone and a new invitation has another generation. A
	// removal that names grants in unless is refused while the record holds
	// one of them, whether or not it is marked already: the mark checks it at
	// the moment it is set, nothing is marked or deleted, and the answer is
	// ErrConflict. When the mark's own request fails the answer is
	// ErrMarkUnconfirmed: the record may or may not be marked, and nothing
	// after it is tried.
	DeleteMember(ctx context.Context, email string, unless ...string) error
	// ListMembers is every Member record, one being removed included and
	// marked Removing, so the Owner still sees it and can remove it again.
	ListMembers(ctx context.Context) ([]Member, error)
	GetSession(ctx context.Context, id string) (Session, error)
	PutSession(ctx context.Context, s Session) error
	// RenewSession advances the session's expiry and sets its Device, and
	// changes nothing else, while it still has currentExpiresAt. An
	// already-advanced expiry means another renewal won the race: that is also
	// success, and that renewal's Device stands. A missing session answers
	// ErrNotFound.
	RenewSession(ctx context.Context, id string, currentExpiresAt, expiresAt time.Time, device useragent.Device) error
	DeleteSession(ctx context.Context, id string) error
	// ListSessions is every Sign-in session that hasn't expired, for Lobby
	// Admin's "last here" and its sign-out. A session's ID is its cookie's
	// value, so nothing that reads this may pass the IDs on.
	ListSessions(ctx context.Context) ([]Session, error)
	GetSoccer(ctx context.Context, email string) (Soccer, error)
	// UpdateSoccerTeams replaces the Teams only while both Teams and Secret
	// still match was. An empty snapshot can create the first calendar.
	UpdateSoccerTeams(ctx context.Context, was Soccer, teams []RememberedTeam) error
	// RevokeSoccerLink removes the matching legacy secret and its lookup in one write.
	RevokeSoccerLink(ctx context.Context, was Soccer) error
	// SoccerLink is the Member whose Member link has this secret.
	SoccerLink(ctx context.Context, secret string) (email string, err error)
	GetGoogle(ctx context.Context, email string) (Google, error)
	// PutGoogle and PutICloud require an active Member in the same transaction.
	PutGoogle(ctx context.Context, g Google) error
	// A manual copy remembers the destination only while daily updates are off.
	UpdateGoogleCalendar(ctx context.Context, current Google, calendarID string) error
	// UpdateGoogleDailySwitch and UpdateICloudDailySwitch are the Member's own
	// choice, so they clear DailyStopped.
	UpdateGoogleDailySwitch(ctx context.Context, current Google, on bool, calendarID string) error
	ListGoogle(ctx context.Context) ([]Google, error)
	// UpdateGoogleDaily and UpdateICloudDaily save the switch, DailyStopped and
	// game history only while the same connection and destination are enabled at
	// the revision the run read. Success advances that revision in the same
	// write. A superseded run gets ErrNotFound and leaves the current history
	// intact.
	UpdateGoogleDaily(ctx context.Context, g Google) error
	// ClearGoogleDailyStopped and ClearICloudDailyStopped record that the
	// Member has been told. They change only current, the connection the
	// caller read, while it still has the mark, and answer ErrNotFound
	// otherwise.
	ClearGoogleDailyStopped(ctx context.Context, current Google) error
	// DeleteGoogleConnection deletes only current, the connection the caller
	// read: one Google refused, or the one an explicit disconnect read before
	// it asked Google to revoke the token. A connection made since is left as
	// it is, and the answer is ErrNotFound.
	DeleteGoogleConnection(ctx context.Context, current Google) error
	GetICloud(ctx context.Context, email string) (ICloud, error)
	PutICloud(ctx context.Context, c ICloud) error
	// A manual copy preserves an active daily destination. Changing the daily
	// destination explicitly starts its event history afresh.
	UpdateICloudCalendar(ctx context.Context, current ICloud, calendarID string) error
	UpdateICloudDailySwitch(ctx context.Context, current ICloud, on bool, calendarID string) error
	// DeleteICloudConnection is the conditional counterpart to
	// DeleteGoogleConnection, for a connection Apple refused. An explicit
	// iCloud disconnect asks Apple nothing first, so it uses DeleteICloud,
	// which forgets whichever connection is live.
	DeleteICloudConnection(ctx context.Context, current ICloud) error
	DeleteICloud(ctx context.Context, email string) error
	// ListICloud is every iCloud connection, for the daily update.
	ListICloud(ctx context.Context) ([]ICloud, error)
	UpdateICloudDaily(ctx context.Context, c ICloud) error
	ClearICloudDailyStopped(ctx context.Context, current ICloud) error
	// ListWishLists is every list the family sees: each managed list, and
	// the personal list of each Member whose record is there, is not being
	// removed and has the generation the list was made under.
	ListWishLists(ctx context.Context) ([]WishList, error)
	// SaveWishList writes l over the version the editor read, l.Revision,
	// or creates it at revision 0, and answers it as saved, one revision on.
	// A personal list is always by's own. The write holds only while by is
	// still the Member checked, with every grant by.Need and a co-editor of
	// every list in by.CoEdits (else ErrAccessChanged), and the list still
	// has l's ID and revision, or for a create there is no list there yet
	// (else ErrConflict). It keeps the list's Share, its Received wishes, its
	// co-editors, the marks on the wishes l still has, and no others. A wish
	// the list already has keeps its stored AddedAt,
	// and only a wish new to the list takes l's. A received wish's ID among
	// l's wishes is ErrConflict: a save never puts a received wish back or
	// holds it twice.
	// A co-editor creates nothing: a create by a by with CoEdits is
	// ErrAccessChanged. A new managed list starts with no co-editors, whatever
	// a list with its ID had before.
	SaveWishList(ctx context.Context, by WishEditor, l WishList) (WishList, error)
	// ChangeReceivedWish does action to target's wish wishID, and answers the
	// list one revision on. It holds as SaveWishList does: a personal list is
	// always by's own, by must still be the Member checked (else
	// ErrAccessChanged), and the list must still have target's ID and
	// revision, with the wish among its wishes to receive it, or among its
	// Received wishes to restore or remove it (else ErrConflict). A wish
	// received when Received holds MaxReceived is ErrReceivedFull, and one
	// restored when the list holds MaxWishes is ErrListFull.
	ChangeReceivedWish(ctx context.Context, by WishEditor, target WishList, wishID string, action ReceivedAction) (WishList, error)
	// MoveWish appends an active wish to another list the same editor can
	// change. Both lists advance one revision or neither changes. Only the
	// moved wish loses its purchase marks. The membership, grants and lists
	// to co-edit must still match (ErrAccessChanged). Both lists must be
	// distinct, saved and current, and the wish must still be active
	// (ErrConflict). A destination at capacity returns ErrListFull. A matching
	// wish ID, including one in Received, returns ErrWishOnList.
	MoveWish(ctx context.Context, by WishEditor, source, destination WishList, wishID string) (from, to WishList, err error)
	// DeleteWishList deletes the list l names by Kind, ID and Revision, with
	// its marks, its public link and its co-editors, on the same conditions as
	// SaveWishList. A co-editor deletes nothing: a by with CoEdits is
	// ErrAccessChanged.
	DeleteWishList(ctx context.Context, by WishEditor, l WishList) error
	// GetSharedWishList is the list whose public link has this token. A
	// token turned off or replaced answers ErrNotFound. So does a personal
	// list's once its membership is removed or being removed, and while that
	// Member doesn't hold WishGrant, since only they can turn the link off.
	// The link and the marks stay stored, and work again with the grant. A
	// managed list's link depends on no Member.
	GetSharedWishList(ctx context.Context, token string) (WishList, error)
	// SetWishShare turns target's public link on, off or to another token,
	// or changes which notes it shows, keeping every purchase mark. A
	// personal list is always by's own. It answers ErrAccessChanged as
	// SaveWishList does, ErrNotFound when the list is gone, and ErrConflict
	// when it has another revision or the token is another list's. A list
	// shared that way already is left as it is, whatever its revision.
	SetWishShare(ctx context.Context, by WishEditor, target WishList, share WishShare) (WishList, error)
	// SetWishCoEditors makes editors the whole set of target's co-editors, and
	// answers the list one revision on. It answers ErrAccessChanged as
	// SaveWishList does, and to any by with CoEdits, since a co-editor names no
	// others. It answers ErrNotFound when the list is gone or personal,
	// ErrConflict when it has another revision, and an error of its own for
	// more than MaxWishCoEditors. A list with that set already is left as it
	// is, whatever its revision. It does not check that editors are Members.
	SetWishCoEditors(ctx context.Context, by WishEditor, target WishList, editors []WishCoEditor) (WishList, error)
	// WishCoEditors is the co-editors of the managed list with this ID, none
	// when it has none or is not there.
	WishCoEditors(ctx context.Context, listID string) ([]WishCoEditor, error)
	// SetWishPurchase sets how many units of one of target's wishes the
	// buyer holds, as p says, and leaves the list's Revision alone. A public
	// caller gives the link's token, and a nil shopper for a guest. A
	// private caller gives no token and must give a shopper. The write holds
	// only while the shopper is still that Member with every grant, and is
	// not the list's recipient (else ErrAccessChanged), while the list, the
	// wish and the recipient's membership are still there and a public
	// caller's link still works, as in GetSharedWishList (else ErrNotFound),
	// and while the list has target's revision (else ErrConflict). More
	// units than the buyer holds need the other buyers' units and these to
	// fit in the units the wish asks for now (else ErrWishPurchased), and, but
	// for the unit the buyer's own hold keeps, in the units nobody holds
	// (else ErrWishHeld). Fewer always fit. A count the buyer already holds
	// is left as it is, whatever the revision.
	SetWishPurchase(ctx context.Context, target WishList, token string, shopper *WishEditor, p WishPurchase) (WishList, error)
	// HoldWish keeps one unit of target's wish for the shopper until WishHoldFor
	// after h.Now, and leaves the list's Revision alone. It holds as
	// SetWishPurchase does for a private caller: the shopper must still be the
	// Member checked with the grants they need and not the list's recipient
	// (else ErrAccessChanged), the list, the wish and the recipient's
	// membership must still be there (else ErrNotFound), and the list must
	// have target's revision (else ErrConflict). It needs a unit that is
	// neither purchased nor held: ErrWishPurchased when every unit is
	// purchased, ErrWishHeld when the rest are held. A shopper whose
	// hold keeps a unit already keeps that hold, ending when it did, whatever
	// the revision. One whose hold keeps none, because the quantity was
	// lowered, is refused like anyone else. A hold that has ended is not in
	// the way.
	HoldWish(ctx context.Context, target WishList, shopper WishEditor, h WishHold) (WishList, error)
	// ReleaseWishHold ends the shopper's hold on the wish, on the same
	// conditions as HoldWish. A shopper with no hold on it leaves the list as
	// it is, whatever the revision.
	ReleaseWishHold(ctx context.Context, target WishList, shopper WishEditor, h WishHold) (WishList, error)
	// RekeyWishLists moves purchase marks and holds on every wish list in the
	// store, including personal lists hidden by ListWishLists, from each old
	// buyer key in keys to its new buyer key. Units under both keys are added
	// together, and a hold under both keeps the later end. With write false it
	// writes nothing and reports what would move. Each written list advances
	// its purchase revision under the same conditions a purchase write uses,
	// retrying on conflict without double counting. Keys not among keys' values
	// are counted as unknown.
	RekeyWishLists(ctx context.Context, keys map[string]string, write bool) (WishRekey, error)
	// GetMinecraftGoal is one Minecraft World's goal, read by its own key. A
	// World that never had one, or whose goal was cleared, answers Set false
	// with the revision a later write must name.
	GetMinecraftGoal(ctx context.Context, world string) (MinecraftGoal, error)
	// SaveMinecraftGoal writes g over the revision g.Revision, which the
	// editor read, and answers it as saved, one revision on. It holds only
	// while by is still the Member checked with every grant by.Need (else
	// ErrAccessChanged) and the World's record is still at that revision,
	// none for 0 (else ErrConflict).
	SaveMinecraftGoal(ctx context.Context, by GoalEditor, g MinecraftGoal) (MinecraftGoal, error)
	// ClearMinecraftGoal removes the World's goal on the same conditions. The
	// record stays, one revision on, so a stale write can't follow a clear.
	ClearMinecraftGoal(ctx context.Context, by GoalEditor, world string, revision int64) (MinecraftGoal, error)
	// GetFoundryRecap is one group's recap, read by its own key. A group with
	// no record answers one with nothing but its Group. A published card
	// comes back only while the membership that published it can still write
	// (FoundryRecap.MayWrite). Otherwise the answer is the recap with its card
	// withdrawn now, and the record stays as it is.
	GetFoundryRecap(ctx context.Context, group string) (FoundryRecap, error)
	// SetFoundryRecapGroup is a change to the group by the Owner, for whom
	// by.Need is Lobby Admin's grant, or by an admin, for whom it is
	// FoundryGrant and FoundryAdminGrant. It is made to the recap as read and
	// answered one revision on. Naming another writer or none drops the draft
	// and withdraws the published card. Leaving the writer out of the Members
	// withdraws the card alone, and only if they published it and don't hold
	// Foundry Admin. Changing World leaves cards, writer and members alone; a
	// non-empty World outside ^[a-z0-9][a-z0-9-]{0,63}$ answers
	// ErrInvalidWorld. It holds only while by is still the Member checked with
	// every grant in by.Need (else ErrAccessChanged), the record is still at
	// read's revision, none for 0, and a publisher whose card stays up by
	// Foundry Admin still holds it (else ErrConflict).
	SetFoundryRecapGroup(ctx context.Context, by WishEditor, read FoundryRecap, to RecapGroupSettings, at time.Time) (FoundryRecap, error)
	// SaveFoundryRecapDraft replaces the draft and changes nothing the
	// group's players get. It holds only while by is a current Member with
	// FoundryGrant who is read's writer with a place in the group or holds
	// FoundryAdminGrant too (else ErrAccessChanged), and the record is still
	// at read's revision, none for 0 (else ErrConflict).
	SaveFoundryRecapDraft(ctx context.Context, by RecapMember, read FoundryRecap, c RecapCard) (FoundryRecap, error)
	// PublishFoundryRecap gives the group's players a copy of the draft, on
	// the same conditions, and makes by the card's publisher. A draft with an
	// empty part answers ErrRecapIncomplete.
	PublishFoundryRecap(ctx context.Context, by RecapMember, read FoundryRecap, at time.Time) (FoundryRecap, error)
	// WithdrawFoundryRecap drops the published card, whoever published it, and
	// keeps the draft, on the same conditions. With no card published it answers
	// ErrRecapNotPublished.
	WithdrawFoundryRecap(ctx context.Context, by RecapMember, read FoundryRecap, at time.Time) (FoundryRecap, error)
}

// wishKey is where a wish list's record is kept: a managed list by its ID,
// and a personal list by its owner's membership, generation first, since a
// generation never holds "#", so the key names one membership. It is
// ErrNotFound for any other kind.
func wishKey(kind, id, email, generation string) (string, error) {
	switch kind {
	case WishManaged:
		return managedWishKey(id), nil
	case WishPersonal:
		return personalWishKey(email, generation), nil
	}
	return "", fmt.Errorf("wish list kind: %w", ErrNotFound)
}

func managedWishKey(id string) string { return "wish#managed#" + id }

func personalWishKey(email, generation string) string {
	return "wish#personal#" + generation + "#" + NormalizeEmail(email)
}

// holds reports whether tools has every grant in need.
func holds(tools, need []string) bool {
	for _, g := range need {
		if !slices.Contains(tools, g) {
			return false
		}
	}
	return true
}

// NormalizeEmail makes the address the lookup key: lower case, trimmed.
func NormalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

// NewMember makes a record for a new membership. Generation binds Sign-in
// sessions to this invitation of the address, so removing and later adding
// the same address cannot make an earlier session valid again. Records made
// before generations were introduced use "" and remain compatible until
// that Member is removed.
func NewMember(email string, tools []string, addedAt time.Time) (Member, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return Member{}, err
	}
	return Member{
		Email:      NormalizeEmail(email),
		Tools:      tools,
		AddedAt:    addedAt,
		Generation: base64.RawURLEncoding.EncodeToString(raw),
	}, nil
}

// wishLinkKey is where a public link's lookup is kept. It holds the token's
// digest, which can't be followed back to the link.
func wishLinkKey(token string) string {
	digest := sha256.Sum256([]byte(token))
	return "wishlink#" + hex.EncodeToString(digest[:])
}

// apply receives one private copy per key in key order. An empty WishList
// represents an absent record on input and a deletion on output.
type wishChange struct {
	keys   []string
	fences []wishFence
	apply  func(stored []WishList) ([]WishList, error)
}

func singleListResult(lists []WishList, err error) (WishList, error) {
	if err != nil {
		return WishList{}, err
	}
	return lists[0], nil
}

func changeOneList(apply func(stored WishList) (WishList, error)) func([]WishList) ([]WishList, error) {
	return func(stored []WishList) ([]WishList, error) {
		next, err := apply(stored[0])
		return []WishList{next}, err
	}
}

// wishFence is a membership a change needs, with its grants and the lists it
// co-edits, and what the change answers without it.
type wishFence struct {
	member  WishEditor
	refused error
}

// recipient is the fence a personal list's shoppers and public readers need:
// the list shows only beside the membership that made it, and its public
// link only while they also hold the grant to turn it off. A managed list
// has none.
func (l WishList) recipient(public bool) []wishFence {
	if l.Kind != WishPersonal {
		return nil
	}
	by := WishEditor{Email: l.Owner, Generation: l.OwnerGeneration}
	if public {
		by.Need = []string{WishGrant}
	}
	return []wishFence{{by, ErrNotFound}}
}

// changed reports whether next is anything other than l left alone.
func (l WishList) changed(next WishList) bool {
	return l.Revision != next.Revision || l.PurchaseRevision != next.PurchaseRevision
}

func cloneLists(lists []WishList) []WishList {
	out := make([]WishList, len(lists))
	for i, l := range lists {
		out[i] = l.clone()
	}
	return out
}

func anyChanged(stored, next []WishList) bool {
	for i, l := range stored {
		if l.changed(next[i]) {
			return true
		}
	}
	return false
}

// wishEdit is a change by an editor: a personal list is always their own.
func wishEdit(by WishEditor, l WishList, apply func(stored WishList) (WishList, error)) (wishChange, error) {
	key, err := wishKey(l.Kind, l.ID, by.Email, by.Generation)
	return wishChange{[]string{key}, []wishFence{{by, ErrAccessChanged}}, changeOneList(apply)}, err
}

func saveWish(by WishEditor, l WishList) (wishChange, error) {
	if l.Revision == 0 && len(by.CoEdits) > 0 {
		return wishChange{}, ErrAccessChanged
	}
	return wishEdit(by, l, func(stored WishList) (WishList, error) {
		switch {
		case l.Revision == 0 && stored.ID != "",
			l.Revision != 0 && (stored.ID != l.ID || stored.Revision != l.Revision),
			slices.ContainsFunc(l.Wishes, func(w Wish) bool { return wishAt(stored.Received, w.ID) >= 0 }):
			return WishList{}, ErrConflict
		}
		return l.saved(by, stored), nil
	})
}

func receiveWish(by WishEditor, target WishList, wishID string, action ReceivedAction) (wishChange, error) {
	return wishEdit(by, target, func(stored WishList) (WishList, error) {
		if stored.ID != target.ID || stored.Revision != target.Revision {
			return WishList{}, ErrConflict
		}
		return stored.received(wishID, action)
	})
}

func (l WishList) received(wishID string, action ReceivedAction) (WishList, error) {
	switch action {
	case WishReceive:
		i := wishAt(l.Wishes, wishID)
		switch {
		case i < 0:
			return WishList{}, ErrConflict
		case len(l.Received) >= MaxReceived:
			return WishList{}, ErrReceivedFull
		}
		l.Received = append(slices.Clone(l.Received), l.Wishes[i])
		l.Wishes = slices.Delete(slices.Clone(l.Wishes), i, i+1)
	case WishRestore:
		i := wishAt(l.Received, wishID)
		switch {
		case i < 0:
			return WishList{}, ErrConflict
		case len(l.Wishes) >= MaxWishes:
			return WishList{}, ErrListFull
		}
		l.Wishes = append(slices.Clone(l.Wishes), l.Received[i])
		l.Received = slices.Delete(slices.Clone(l.Received), i, i+1)
	case WishRemove:
		i := wishAt(l.Received, wishID)
		if i < 0 {
			return WishList{}, ErrConflict
		}
		l.Received = slices.Delete(slices.Clone(l.Received), i, i+1)
	default:
		return WishList{}, fmt.Errorf("received action %q", action)
	}
	delete(l.Purchases, wishID)
	delete(l.Holds, wishID)
	l.Revision++
	return l, nil
}

func moveWish(by WishEditor, source, destination WishList, wishID string) (wishChange, error) {
	asked := []WishList{source, destination}
	keys := make([]string, len(asked))
	for i, l := range asked {
		key, err := wishKey(l.Kind, l.ID, by.Email, by.Generation)
		if err != nil {
			return wishChange{}, err
		}
		keys[i] = key
	}
	if keys[0] == keys[1] || source.ID == destination.ID {
		return wishChange{}, ErrConflict
	}
	return wishChange{keys, []wishFence{{by, ErrAccessChanged}}, func(stored []WishList) ([]WishList, error) {
		for i, l := range asked {
			if stored[i].ID == "" || stored[i].ID != l.ID || stored[i].Revision != l.Revision {
				return nil, ErrConflict
			}
		}
		return stored[0].movedTo(stored[1], wishID)
	}}, nil
}

func (l WishList) movedTo(to WishList, wishID string) ([]WishList, error) {
	i := wishAt(l.Wishes, wishID)
	switch {
	case i < 0:
		return nil, ErrConflict
	case wishAt(to.Wishes, wishID) >= 0 || wishAt(to.Received, wishID) >= 0:
		return nil, ErrWishOnList
	case len(to.Wishes) >= MaxWishes:
		return nil, ErrListFull
	}
	to.Wishes = append(slices.Clone(to.Wishes), l.Wishes[i])
	l.Wishes = slices.Delete(slices.Clone(l.Wishes), i, i+1)
	delete(l.Purchases, wishID)
	delete(to.Purchases, wishID)
	delete(l.Holds, wishID)
	delete(to.Holds, wishID)
	l.Revision++
	to.Revision++
	return []WishList{l, to}, nil
}

func wishAt(wishes []Wish, id string) int {
	return slices.IndexFunc(wishes, func(w Wish) bool { return w.ID == id })
}

func deleteWish(by WishEditor, l WishList) (wishChange, error) {
	switch {
	case l.Revision < 1:
		// No list is ever saved at revision 0.
		return wishChange{}, ErrConflict
	case len(by.CoEdits) > 0:
		return wishChange{}, ErrAccessChanged
	}
	return wishEdit(by, l, func(stored WishList) (WishList, error) {
		if stored.ID != l.ID || stored.Revision != l.Revision {
			return WishList{}, ErrConflict
		}
		return WishList{}, nil
	})
}

func shareWish(by WishEditor, target WishList, share WishShare) (wishChange, error) {
	if share.Token == "" {
		share = WishShare{}
	}
	return wishEdit(by, target, func(stored WishList) (WishList, error) {
		switch {
		case stored.ID == "" || stored.ID != target.ID:
			return WishList{}, ErrNotFound
		case stored.Share == share:
			return stored, nil
		case stored.Revision != target.Revision:
			return WishList{}, ErrConflict
		}
		stored.Share = share
		stored.Revision++
		return stored, nil
	})
}

func purchaseWish(target WishList, token string, shopper *WishEditor, p WishPurchase) (wishChange, error) {
	key, err := wishKey(target.Kind, target.ID, target.Owner, target.OwnerGeneration)
	if err != nil {
		return wishChange{}, err
	}
	var fences []wishFence
	switch {
	case shopper == nil && token == "",
		shopper != nil && target.Kind == WishPersonal && NormalizeEmail(shopper.Email) == NormalizeEmail(target.Owner):
		return wishChange{}, ErrAccessChanged
	case shopper != nil:
		fences = append(fences, wishFence{*shopper, ErrAccessChanged})
	}
	return wishChange{[]string{key}, append(fences, target.recipient(token != "")...), changeOneList(func(stored WishList) (WishList, error) {
		if stored.ID != target.ID || token != "" && stored.Share.Token != token {
			return WishList{}, ErrNotFound
		}
		next, err := stored.purchased(p)
		switch {
		case err != nil:
			return WishList{}, err
		case stored.changed(next) && stored.Revision != target.Revision:
			return WishList{}, ErrConflict
		}
		return next, nil
	})}, nil
}

func (l WishList) purchased(p WishPurchase) (WishList, error) {
	i := slices.IndexFunc(l.Wishes, func(w Wish) bool { return w.ID == p.WishID })
	switch {
	case i < 0:
		return WishList{}, ErrNotFound
	case len(p.Buyers) == 0 || slices.Contains(p.Buyers, ""):
		return WishList{}, ErrWishNotBuyer
	case p.Units < 0:
		return WishList{}, fmt.Errorf("purchase of %d units", p.Units)
	}
	rev := l.PurchaseRevision
	l, _ = l.Adopt(p.WishID, p.Old, p.Buyers[0])
	marks := l.Purchases[p.WishID]
	own, total := 0, 0
	for b, n := range marks {
		total += n
		if slices.Contains(p.Buyers, b) {
			own += n
		}
	}
	holder := p.Buyers[0]
	if i := slices.IndexFunc(p.Buyers, func(b string) bool { return marks[b] > 0 }); i >= 0 {
		holder = p.Buyers[i]
	}
	units := p.Units
	if p.AtLeast {
		units = max(units, own)
	}
	now := clock(p.Now)
	holds := l.activeHolds(i, now)
	// The buyer's own hold keeps one of the units they add.
	spent := slices.IndexFunc(holds, func(h Hold) bool { return slices.Contains(p.Buyers, h.Buyer) })
	covered := 0
	if spent >= 0 {
		covered = 1
	}
	wanted := l.Wishes[i].Wanted()
	switch {
	case units == 0 && own == 0 && total > 0:
		return WishList{}, ErrWishNotBuyer
	case units == own:
		return l, nil
	case units > own && total-own+units > wanted:
		return WishList{}, ErrWishPurchased
	case units > own && units-own-covered > wanted-total-len(holds):
		return WishList{}, ErrWishHeld
	}
	next := maps.Clone(marks)
	for _, b := range p.Buyers {
		delete(next, b)
	}
	if units > 0 {
		if next == nil {
			next = map[string]int{}
		}
		next[holder] = units
	}
	if len(next) == 0 {
		delete(l.Purchases, p.WishID)
	} else {
		if l.Purchases == nil {
			l.Purchases = map[string]map[string]int{}
		}
		l.Purchases[p.WishID] = next
	}
	if units > own && spent >= 0 {
		l.endHold(p.WishID, holds[spent].Buyer)
		l.dropEndedHolds(now)
	}
	l.PurchaseRevision = rev + 1
	return l, nil
}

// saved is l as a save by by writes it over stored: at the next revision, a
// personal list as by's own, a managed list as nobody's, never with nil
// wishes, and with stored's link, its Received wishes, its co-editors and its
// marks on the wishes l has.
func (l WishList) saved(by WishEditor, stored WishList) WishList {
	l.Revision++
	l.Owner, l.OwnerGeneration = "", ""
	if l.Kind == WishPersonal {
		l.Owner, l.OwnerGeneration = NormalizeEmail(by.Email), by.Generation
	}
	if l.Notes == nil {
		// Older editors omit list notes. Keep the notes at the revision being saved.
		l.Notes = stored.Notes
	} else if *l.Notes == "" {
		l.Notes = nil
	}
	switch {
	case l.Links == nil:
		l.Links = stored.Links
	case len(*l.Links) == 0:
		l.Links = nil
	default:
		l.Links = new(slices.Clone(*l.Links))
	}
	l.Wishes = slices.Clone(l.Wishes)
	if l.Wishes == nil {
		l.Wishes = []Wish{}
	}
	for i, w := range l.Wishes {
		prev := wishAt(stored.Wishes, w.ID)
		if prev < 0 {
			continue
		}
		l.Wishes[i].AddedAt = stored.Wishes[prev].AddedAt
		if w.Quantity == 0 {
			l.Wishes[i].Quantity = stored.Wishes[prev].Quantity
		}
	}
	l.Share, l.Received, l.Purchases, l.Holds, l.Editors, l.PurchaseRevision = stored.Share, stored.Received, stored.Purchases, stored.Holds, stored.Editors, stored.PurchaseRevision
	maps.DeleteFunc(l.Purchases, func(id string, _ map[string]int) bool {
		return !slices.ContainsFunc(l.Wishes, func(w Wish) bool { return w.ID == id })
	})
	maps.DeleteFunc(l.Holds, func(id string, _ map[string]int64) bool {
		return !slices.ContainsFunc(l.Wishes, func(w Wish) bool { return w.ID == id })
	})
	return l
}

// clone copies a wish list, so a caller changing what it was given or got
// back cannot change what is stored, as with DynamoDB.
func (l WishList) clone() WishList {
	if l.Notes != nil {
		l.Notes = new(*l.Notes)
	}
	if l.Links != nil {
		l.Links = new(slices.Clone(*l.Links))
	}
	l.Wishes, l.Received, l.Purchases, l.Holds, l.Editors = slices.Clone(l.Wishes), slices.Clone(l.Received), maps.Clone(l.Purchases), maps.Clone(l.Holds), slices.Clone(l.Editors)
	for id, marks := range l.Purchases {
		l.Purchases[id] = maps.Clone(marks)
	}
	for id, holds := range l.Holds {
		l.Holds[id] = maps.Clone(holds)
	}
	return l
}
