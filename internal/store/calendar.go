package store

// calendarRecord holds the settings and revision a conditional update checks.
// The game history itself is carried only when a run saves progress.
type calendarRecord struct {
	key, connectionID, credentialName, credential string
	calendarID                                    string
	daily                                         bool
	dailyRevision                                 int64
	dailyStopped                                  bool
}

func (g Google) record() calendarRecord {
	return calendarRecord{
		key: googleKey(g.Email), connectionID: g.ConnectionID, credentialName: "token", credential: g.Token,
		calendarID: g.CalendarID, daily: g.Daily, dailyRevision: g.DailyRevision, dailyStopped: g.DailyStopped,
	}
}

func (c ICloud) record() calendarRecord {
	return calendarRecord{
		key: icloudKey(c.Email), connectionID: c.ConnectionID, credentialName: "password", credential: c.Password,
		calendarID: c.CalendarID, daily: c.Daily, dailyRevision: c.DailyRevision, dailyStopped: c.DailyStopped,
	}
}

func (r calendarRecord) sameDestination(live calendarRecord) bool {
	return r.key == live.key && r.connectionID == live.connectionID &&
		r.credential == live.credential && r.calendarID == live.calendarID
}

// Only the live switch must be on. A run whose credentials were refused
// can turn that switch off as part of its conditional save.
func (r calendarRecord) dailyCurrent(live calendarRecord) bool {
	return live.daily && r.dailyRevision == live.dailyRevision && r.sameDestination(live)
}

// DailyCurrent reports whether this run may still write to the live connection.
func (g Google) DailyCurrent(live Google) bool {
	return g.record().dailyCurrent(live.record())
}

// DailyCurrent reports whether this run may still write to the live connection.
func (c ICloud) DailyCurrent(live ICloud) bool {
	return c.record().dailyCurrent(live.record())
}

// nextSettings applies either the Member's daily switch or a one-time copy
// (daily == nil). A copy remembers its destination only while daily updates
// are off. Pausing an active schedule keeps its destination and game history.
// The Member setting the switch leaves nothing to tell them about it.
func (r calendarRecord) nextSettings(calendarID string, daily *bool) calendarRecord {
	next := r
	switch {
	case daily != nil:
		next.daily, next.dailyStopped = *daily, false
		if next.daily {
			next.calendarID = calendarID
		}
	case !r.daily:
		next.calendarID = calendarID
	}
	if r.calendarID != next.calendarID || r.daily != next.daily {
		next.dailyRevision++
	}
	return next
}
