package store

import (
	"context"
	"errors"
	"maps"
	"slices"
	"sort"
	"sync"
	"time"

	"github.com/CraigDevJohnson/the-lobby/internal/useragent"
)

// Memory is the store used on a developer's computer and in tests.
type Memory struct {
	mu       sync.Mutex
	members  map[string]Member
	removing map[string]bool // addresses whose record DeleteMember has marked
	mark     error           // what DeleteMember's mark fails with (FailMark)
	cleanup  error           // what DeleteMember answers once it has marked (FailCleanup)
	sessions map[string]Session
	soccer   map[string]Soccer
	links    map[string]string // Member link secret -> email
	google   map[string]Google
	icloud   map[string]ICloud
	wishes   map[string]WishList      // by wishKey
	goals    map[string]MinecraftGoal // by World
	recaps   map[string]FoundryRecap  // by group
	// Now is the clock the site's own withdrawals of a recap card take their
	// time from. Nil means time.Now.
	Now func() time.Time
}

func NewMemory() *Memory {
	return &Memory{members: map[string]Member{}, removing: map[string]bool{}, sessions: map[string]Session{}, soccer: map[string]Soccer{}, links: map[string]string{}, google: map[string]Google{}, icloud: map[string]ICloud{}, wishes: map[string]WishList{}, goals: map[string]MinecraftGoal{}, recaps: map[string]FoundryRecap{}}
}

func (m *Memory) GetMember(_ context.Context, email string) (Member, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	email = NormalizeEmail(email)
	mem, ok := m.members[email]
	switch {
	case !ok:
		return Member{}, ErrNotFound
	case m.removing[email]:
		return Member{}, ErrRemoving
	}
	// Not marked, whatever a write was given.
	mem.Removing = false
	return mem, nil
}

// current reports whether email, normalized, has a Member record that is not
// being removed: the check each write of a Member's calendar records makes,
// under the same lock as the write.
func (m *Memory) current(email string) bool {
	_, ok := m.members[email]
	return ok && !m.removing[email]
}

// PutMember writes a record whatever is there, one being removed included.
// It is not part of Store: tests set a Member up with it.
func (m *Memory) PutMember(_ context.Context, mem Member) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	mem.Email = NormalizeEmail(mem.Email)
	m.members[mem.Email] = mem
	delete(m.removing, mem.Email)
	return nil
}

func (m *Memory) CreateMember(_ context.Context, mem Member) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	mem.Email = NormalizeEmail(mem.Email)
	if _, ok := m.members[mem.Email]; ok {
		return ErrConflict
	}
	m.members[mem.Email] = mem
	return nil
}

func (m *Memory) ReplaceMember(_ context.Context, read, mem Member) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	mem.Email = NormalizeEmail(mem.Email)
	if was, ok := m.members[mem.Email]; !ok || m.removing[mem.Email] || was.Generation != read.Generation || !slices.Equal(was.Tools, read.Tools) {
		return ErrConflict
	}
	m.members[mem.Email] = mem
	left := Member{Email: mem.Email, Generation: read.Generation, Tools: mem.Tools}
	switch foundryChangeOf(read, mem) {
	case gainsFoundry:
		m.recapWithMember(func(r FoundryRecap) FoundryRecap { return r.withFoundry(recapMemberOf(left)) })
	case losesFoundryOrAdmin:
		m.recapWithMember(func(r FoundryRecap) FoundryRecap { return r.withoutGrant(left, m.now()) })
	}
	return nil
}

func (m *Memory) DeleteMember(_ context.Context, email string, unless ...string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.mark != nil {
		return errors.Join(ErrMarkUnconfirmed, m.mark)
	}
	email = NormalizeEmail(email)
	if mem, ok := m.members[email]; ok {
		if slices.ContainsFunc(unless, func(g string) bool { return slices.Contains(mem.Tools, g) }) {
			return ErrConflict
		}
		m.removing[email] = true
	}
	if m.cleanup != nil {
		return m.cleanup
	}
	if s, ok := m.soccer[email]; ok && s.Secret != "" {
		delete(m.links, s.Secret)
	}
	delete(m.soccer, email)
	delete(m.google, email)
	delete(m.icloud, email)
	if mem, ok := m.members[email]; ok {
		delete(m.wishes, personalWishKey(email, mem.Generation))
		removed := NewRecapMember(email, mem.Generation)
		m.recapWithMember(func(r FoundryRecap) FoundryRecap { return r.withoutMember(removed, m.now()) })
	}
	delete(m.members, email)
	delete(m.removing, email)
	return nil
}

// FailMark makes DeleteMember fail with err before it marks anything, as
// DynamoDB failing the mark's request without making it does: the answer is
// ErrMarkUnconfirmed. Nil lets the mark through again. It is not part of
// Store.
func (m *Memory) FailMark(err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.mark = err
}

// FailCleanup makes DeleteMember stop with err once it has marked the
// Member's record and before it deletes anything, as DynamoDB failing
// part-way does. Nil lets a removal finish again. It is not part of Store:
// tests leave a removal unfinished with it.
func (m *Memory) FailCleanup(err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.cleanup = err
}

func (m *Memory) GetGoogle(_ context.Context, email string) (Google, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	g, ok := m.google[NormalizeEmail(email)]
	if !ok {
		return Google{}, ErrNotFound
	}
	return g.clone(), nil
}

func (g Google) clone() Google {
	g.Written, g.Times = slices.Clone(g.Written), maps.Clone(g.Times)
	return g
}

func (m *Memory) PutGoogle(_ context.Context, g Google) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	g.Email = NormalizeEmail(g.Email)
	if !m.current(g.Email) {
		return ErrNotFound
	}
	m.google[g.Email] = g.clone()
	return nil
}

func (m *Memory) UpdateGoogleCalendar(_ context.Context, current Google, calendarID string) error {
	return m.updateGoogleSettings(current, calendarID, nil)
}

func (m *Memory) UpdateGoogleDailySwitch(_ context.Context, current Google, on bool, calendarID string) error {
	return m.updateGoogleSettings(current, calendarID, &on)
}

func (m *Memory) updateGoogleSettings(current Google, calendarID string, daily *bool) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	email := NormalizeEmail(current.Email)
	live, ok := m.google[email]
	was := live.record()
	if !ok || !current.record().sameDestination(was) || current.Daily != live.Daily {
		return ErrNotFound
	}
	next := was.nextSettings(calendarID, daily)
	if next.calendarID != live.CalendarID {
		live.Written, live.Times = nil, nil
	}
	live.CalendarID, live.Daily, live.DailyRevision, live.DailyStopped = next.calendarID, next.daily, next.dailyRevision, next.dailyStopped
	m.google[email] = live
	return nil
}

func (m *Memory) ListGoogle(_ context.Context) ([]Google, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]Google, 0, len(m.google))
	for _, g := range m.google {
		out = append(out, g.clone())
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Email < out[j].Email })
	return out, nil
}

func (m *Memory) UpdateGoogleDaily(_ context.Context, g Google) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	email := NormalizeEmail(g.Email)
	live, ok := m.google[email]
	if !ok || !g.DailyCurrent(live) {
		return ErrNotFound
	}
	live.Daily, live.Written, live.Times, live.DailyStopped = g.Daily, slices.Clone(g.Written), maps.Clone(g.Times), g.DailyStopped
	live.DailyRevision++
	m.google[email] = live
	return nil
}

func (m *Memory) ClearGoogleDailyStopped(_ context.Context, current Google) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	email := NormalizeEmail(current.Email)
	live, ok := m.google[email]
	if !ok || live.ConnectionID != current.ConnectionID || live.Token != current.Token || !live.DailyStopped {
		return ErrNotFound
	}
	live.DailyStopped = false
	m.google[email] = live
	return nil
}

func (m *Memory) DeleteGoogleConnection(_ context.Context, current Google) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	email := NormalizeEmail(current.Email)
	live, ok := m.google[email]
	if !ok || live.ConnectionID != current.ConnectionID || live.Token != current.Token {
		return ErrNotFound
	}
	delete(m.google, email)
	return nil
}

func (m *Memory) GetICloud(_ context.Context, email string) (ICloud, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	c, ok := m.icloud[NormalizeEmail(email)]
	if !ok {
		return ICloud{}, ErrNotFound
	}
	c.Written, c.Times = append([]string(nil), c.Written...), maps.Clone(c.Times)
	return c, nil
}

func (m *Memory) PutICloud(_ context.Context, c ICloud) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	c.Email = NormalizeEmail(c.Email)
	if !m.current(c.Email) {
		return ErrNotFound
	}
	c.Written, c.Times = append([]string(nil), c.Written...), maps.Clone(c.Times)
	m.icloud[c.Email] = c
	return nil
}

func (m *Memory) UpdateICloudCalendar(_ context.Context, current ICloud, calendarID string) error {
	return m.updateICloudSettings(current, calendarID, nil)
}

func (m *Memory) UpdateICloudDailySwitch(_ context.Context, current ICloud, on bool, calendarID string) error {
	return m.updateICloudSettings(current, calendarID, &on)
}

func (m *Memory) updateICloudSettings(current ICloud, calendarID string, daily *bool) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	email := NormalizeEmail(current.Email)
	live, ok := m.icloud[email]
	was := live.record()
	if !ok || !current.record().sameDestination(was) || current.Daily != live.Daily {
		return ErrNotFound
	}
	next := was.nextSettings(calendarID, daily)
	if next.calendarID != live.CalendarID {
		live.Written, live.Times = nil, nil
	}
	live.CalendarID, live.Daily, live.DailyRevision, live.DailyStopped = next.calendarID, next.daily, next.dailyRevision, next.dailyStopped
	m.icloud[email] = live
	return nil
}

func (m *Memory) DeleteICloudConnection(_ context.Context, current ICloud) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	email := NormalizeEmail(current.Email)
	live, ok := m.icloud[email]
	if !ok || live.ConnectionID != current.ConnectionID || live.Password != current.Password {
		return ErrNotFound
	}
	delete(m.icloud, email)
	return nil
}

func (m *Memory) ListICloud(_ context.Context) ([]ICloud, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]ICloud, 0, len(m.icloud))
	for _, c := range m.icloud {
		c.Written, c.Times = append([]string(nil), c.Written...), maps.Clone(c.Times)
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Email < out[j].Email })
	return out, nil
}

func (m *Memory) UpdateICloudDaily(_ context.Context, c ICloud) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	email := NormalizeEmail(c.Email)
	was, ok := m.icloud[email]
	if !ok || !c.DailyCurrent(was) {
		return ErrNotFound
	}
	was.Daily, was.Written, was.Times, was.DailyStopped = c.Daily, append([]string(nil), c.Written...), maps.Clone(c.Times), c.DailyStopped
	was.DailyRevision++
	m.icloud[email] = was
	return nil
}

func (m *Memory) ClearICloudDailyStopped(_ context.Context, current ICloud) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	email := NormalizeEmail(current.Email)
	live, ok := m.icloud[email]
	if !ok || live.ConnectionID != current.ConnectionID || live.Password != current.Password || !live.DailyStopped {
		return ErrNotFound
	}
	live.DailyStopped = false
	m.icloud[email] = live
	return nil
}

func (m *Memory) DeleteICloud(_ context.Context, email string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.icloud, NormalizeEmail(email))
	return nil
}

func (m *Memory) ListMembers(_ context.Context) ([]Member, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]Member, 0, len(m.members))
	for _, mem := range m.members {
		mem.Removing = m.removing[mem.Email]
		out = append(out, mem)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Email < out[j].Email })
	return out, nil
}

func (m *Memory) GetSession(_ context.Context, id string) (Session, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s, ok := m.sessions[id]
	if !ok || !s.ExpiresAt.After(time.Now()) {
		return Session{}, ErrNotFound
	}
	return s, nil
}

func (m *Memory) PutSession(_ context.Context, s Session) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sessions[s.ID] = s
	return nil
}

func (m *Memory) RenewSession(_ context.Context, id string, currentExpiresAt, expiresAt time.Time, device useragent.Device) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	s, ok := m.sessions[id]
	if !ok {
		return ErrNotFound
	}
	if !s.ExpiresAt.Equal(currentExpiresAt) {
		if s.ExpiresAt.After(currentExpiresAt) {
			return nil
		}
		return ErrNotFound
	}
	s.ExpiresAt, s.Device = expiresAt, device
	m.sessions[id] = s
	return nil
}

func (m *Memory) DeleteSession(_ context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.sessions, id)
	return nil
}

func (m *Memory) ListSessions(_ context.Context) ([]Session, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := time.Now()
	out := make([]Session, 0, len(m.sessions))
	for _, s := range m.sessions {
		if s.ExpiresAt.After(now) {
			out = append(out, s)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

func (m *Memory) GetSoccer(_ context.Context, email string) (Soccer, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s, ok := m.soccer[NormalizeEmail(email)]
	if !ok {
		return Soccer{}, ErrNotFound
	}
	s.Teams = cloneTeams(s.Teams)
	return s, nil
}

// PutSoccer seeds an existing calendar in tests.
func (m *Memory) PutSoccer(_ context.Context, s Soccer) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	s.Email = NormalizeEmail(s.Email)
	if !m.current(s.Email) {
		return ErrNotFound
	}
	s.Teams = cloneTeams(s.Teams)
	m.soccer[s.Email] = s
	return nil
}

func (m *Memory) UpdateSoccerTeams(_ context.Context, was Soccer, teams []RememberedTeam) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	email := NormalizeEmail(was.Email)
	live := m.soccer[email]
	if !m.current(email) || live.Secret != was.Secret || !slices.EqualFunc(live.Teams, was.Teams, func(a, b RememberedTeam) bool {
		return a.Name == b.Name && slices.Equal(a.TeamIDs, b.TeamIDs)
	}) {
		return ErrNotFound
	}
	live.Email, live.Teams = email, cloneTeams(teams)
	m.soccer[email] = live
	return nil
}

func (m *Memory) RevokeSoccerLink(_ context.Context, was Soccer) error {
	if was.Secret == "" {
		return nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	email := NormalizeEmail(was.Email)
	live := m.soccer[email]
	if !m.current(email) || live.Secret != was.Secret {
		return ErrNotFound
	}
	delete(m.links, was.Secret)
	live.Secret = ""
	m.soccer[email] = live
	return nil
}

func (m *Memory) SoccerLink(_ context.Context, secret string) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	email, ok := m.links[secret]
	if !ok {
		return "", ErrNotFound
	}
	return email, nil
}

// PutSoccerLink seeds a legacy Member link in tests.
func (m *Memory) PutSoccerLink(_ context.Context, secret, email string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	email = NormalizeEmail(email)
	if !m.current(email) {
		return ErrNotFound
	}
	m.links[secret] = email
	return nil
}

// cloneTeams copies Remembered teams, so a caller changing what it was
// given or got back cannot change what is stored, as with DynamoDB.
func cloneTeams(teams []RememberedTeam) []RememberedTeam {
	if teams == nil {
		return nil
	}
	out := make([]RememberedTeam, len(teams))
	for i, t := range teams {
		out[i] = RememberedTeam{Name: t.Name, TeamIDs: append([]string(nil), t.TeamIDs...)}
	}
	return out
}

func (m *Memory) ListWishLists(_ context.Context) ([]WishList, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]WishList, 0, len(m.wishes))
	for _, l := range m.wishes {
		if l.Kind == WishPersonal && (!m.current(l.Owner) || m.members[l.Owner].Generation != l.OwnerGeneration) {
			continue
		}
		out = append(out, l.clone())
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out, nil
}

// editing reports whether by is still the Member the request checked, with
// every grant and list to co-edit the change needs: the check each wish list
// write makes, under the same lock as the write.
func (m *Memory) editing(by WishEditor) bool {
	email := NormalizeEmail(by.Email)
	mem, ok := m.members[email]
	if !ok || m.removing[email] || mem.Generation != by.Generation || !holds(mem.Tools, by.Need) {
		return false
	}
	return !slices.ContainsFunc(by.CoEdits, func(id string) bool {
		return !slices.Contains(m.wishes[managedWishKey(id)].Editors, by.coEditor())
	})
}

func (m *Memory) allowed(fences []wishFence) error {
	for _, f := range fences {
		if !m.editing(f.member) {
			return f.refused
		}
	}
	return nil
}

// shared is the key of the list whose public link has this token, or "".
func (m *Memory) shared(token string) string {
	for key, l := range m.wishes {
		if token != "" && l.Share.Token == token {
			return key
		}
	}
	return ""
}

func (m *Memory) changeWish(c wishChange, err error) (WishList, error) {
	return singleListResult(m.changeWishes(c, err))
}

func (m *Memory) changeWishes(c wishChange, err error) ([]WishList, error) {
	if err != nil {
		return nil, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := m.allowed(c.fences); err != nil {
		return nil, err
	}
	stored := make([]WishList, len(c.keys))
	for i, key := range c.keys {
		stored[i] = m.wishes[key].clone()
	}
	next, err := c.apply(stored)
	if err != nil {
		return nil, err
	}
	for i, key := range c.keys {
		if holder := m.shared(next[i].Share.Token); holder != "" && holder != key {
			return nil, ErrConflict
		}
	}
	for i, key := range c.keys {
		if next[i].ID == "" {
			delete(m.wishes, key)
		} else {
			m.wishes[key] = next[i].clone()
		}
	}
	return next, nil
}

func (m *Memory) SaveWishList(_ context.Context, by WishEditor, l WishList) (WishList, error) {
	return m.changeWish(saveWish(by, l))
}

func (m *Memory) DeleteWishList(_ context.Context, by WishEditor, l WishList) error {
	_, err := m.changeWish(deleteWish(by, l))
	return err
}

func (m *Memory) ChangeReceivedWish(_ context.Context, by WishEditor, target WishList, wishID string, action ReceivedAction) (WishList, error) {
	return m.changeWish(receiveWish(by, target, wishID, action))
}

func (m *Memory) MoveWish(_ context.Context, by WishEditor, source, destination WishList, wishID string) (WishList, WishList, error) {
	lists, err := m.changeWishes(moveWish(by, source, destination, wishID))
	if err != nil {
		return WishList{}, WishList{}, err
	}
	return lists[0], lists[1], nil
}

func (m *Memory) SetWishShare(_ context.Context, by WishEditor, target WishList, share WishShare) (WishList, error) {
	return m.changeWish(shareWish(by, target, share))
}

func (m *Memory) SetWishCoEditors(_ context.Context, by WishEditor, target WishList, editors []WishCoEditor) (WishList, error) {
	return m.changeWish(setCoEditors(by, target, editors))
}

func (m *Memory) WishCoEditors(_ context.Context, listID string) ([]WishCoEditor, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return slices.Clone(m.wishes[managedWishKey(listID)].Editors), nil
}

func (m *Memory) SetWishPurchase(_ context.Context, target WishList, token string, shopper *WishEditor, p WishPurchase) (WishList, error) {
	return m.changeWish(purchaseWish(target, token, shopper, p))
}

func (m *Memory) HoldWish(_ context.Context, target WishList, shopper WishEditor, h WishHold) (WishList, error) {
	return m.changeWish(holdChange(target, shopper, h, WishList.held))
}

func (m *Memory) ReleaseWishHold(_ context.Context, target WishList, shopper WishEditor, h WishHold) (WishList, error) {
	return m.changeWish(holdChange(target, shopper, h, WishList.released))
}

func (m *Memory) RekeyWishLists(_ context.Context, keys map[string]string, write bool) (WishRekey, error) {
	clean, known := cleanRekeyKeys(keys)
	m.mu.Lock()
	defer m.mu.Unlock()
	var out WishRekey
	for key, l := range m.wishes {
		out.ListsRead++
		next, moved := l.adoptAll(clean)
		if moved != (Moved{}) {
			out.ListsChanged++
			out.UnitsMoved += moved.Units
			out.HoldsMoved += moved.Holds
			if write {
				m.wishes[key] = next.clone()
			}
		}
		unknown := next.unknownKeys(known)
		out.UnknownUnits += unknown.Units
		out.UnknownHolds += unknown.Holds
	}
	return out, nil
}

func (m *Memory) GetSharedWishList(_ context.Context, token string) (WishList, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	l, ok := m.wishes[m.shared(token)]
	if !ok {
		return WishList{}, ErrNotFound
	}
	if err := m.allowed(l.recipient(true)); err != nil {
		return WishList{}, err
	}
	return l.clone(), nil
}

// PutWishList seeds a wish list in tests, whatever is there and whoever owns it.
func (m *Memory) PutWishList(_ context.Context, l WishList) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	l.Owner, l.Editors = NormalizeEmail(l.Owner), coEditorSet(l.Editors)
	key, err := wishKey(l.Kind, l.ID, l.Owner, l.OwnerGeneration)
	if err != nil {
		return err
	}
	m.wishes[key] = l.clone()
	return nil
}

// HasWishList reports whether a record is kept for the list, shown or not.
// It is not part of Store: tests check what a removal left with it.
func (m *Memory) HasWishList(kind, id, owner, generation string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	key, err := wishKey(kind, id, owner, generation)
	if err != nil {
		return false
	}
	_, ok := m.wishes[key]
	return ok
}
