package party

import (
	"encoding/json/jsontext"
	jsonv2 "encoding/json/v2"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	maxPartyBody     = 64 << 10
	maxPortraitBytes = 100_000
	maxMembers       = 12
	maxCompanions    = 4
	maxTextRunes     = 80
)

var (
	worldIDPattern     = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}$`)
	exportIDPattern    = regexp.MustCompile(`^[A-Za-z0-9-]{1,40}$`)
	memberIDPattern    = regexp.MustCompile(`^m([1-9]|1[0-2])$`)
	companionIDPattern = regexp.MustCompile(`^m([1-9]|1[0-2])c[1-4]$`)
	portraitIDPattern  = regexp.MustCompile(`^m([1-9]|1[0-2])(c[1-4])?$`)
	lineBreakOrControl = regexp.MustCompile(`[\p{Cc}\p{Zl}\p{Zp}]`)
)

// partyExport is a validated party manifest parsed from the Foundry backend.
// Code after parseExport trusts every field.
type partyExport struct {
	id         string
	exportedAt string
	members    []partyMember
}

type partyMember struct {
	id         string
	name       string
	summary    string
	portrait   bool
	companions []partyCompanion
}

type partyCompanion struct {
	id       string
	name     string
	portrait bool
}

func (e *partyExport) companionCount() int {
	total := 0
	for _, m := range e.members {
		total += len(m.companions)
	}
	return total
}

type partyAnswer struct {
	Party *partyJSON `json:"party"`
}

type partyJSON struct {
	AsOf    string       `json:"as_of"`
	Members []memberJSON `json:"members"`
}

type memberJSON struct {
	Name       string          `json:"name"`
	Summary    string          `json:"summary,omitempty"`
	Portrait   *string         `json:"portrait"`
	Companions []companionJSON `json:"companions"`
}

type companionJSON struct {
	Name     string  `json:"name"`
	Portrait *string `json:"portrait"`
}

func (e *partyExport) answer() partyAnswer {
	members := make([]memberJSON, len(e.members))
	for i, m := range e.members {
		companions := make([]companionJSON, len(m.companions))
		for j, c := range m.companions {
			companions[j] = companionJSON{
				Name:     c.name,
				Portrait: e.portraitURL(c.id, c.portrait),
			}
		}
		members[i] = memberJSON{
			Name:       m.name,
			Summary:    m.summary,
			Portrait:   e.portraitURL(m.id, m.portrait),
			Companions: companions,
		}
	}
	return partyAnswer{
		Party: &partyJSON{
			AsOf:    e.exportedAt,
			Members: members,
		},
	}
}

func (e *partyExport) portraitURL(id string, has bool) *string {
	if !has {
		return nil
	}
	u := PortraitPrefix + e.id + "/" + id
	return &u
}

type rawExport struct {
	Export     *string      `json:"export"`
	ExportedAt *string      `json:"exported_at"`
	Members    *[]rawMember `json:"members"`
}

type rawMember struct {
	ID         *string         `json:"id"`
	Name       *string         `json:"name"`
	Summary    jsontext.Value  `json:"summary"`
	Portrait   *bool           `json:"portrait"`
	Companions *[]rawCompanion `json:"companions"`
}

type rawCompanion struct {
	ID       *string `json:"id"`
	Name     *string `json:"name"`
	Portrait *bool   `json:"portrait"`
}

func parseExport(data []byte) (*partyExport, bool) {
	var raw rawExport
	if err := jsonv2.Unmarshal(data, &raw); err != nil {
		return nil, false
	}
	if raw.Export == nil || raw.ExportedAt == nil || raw.Members == nil {
		return nil, false
	}
	if !exportIDPattern.MatchString(*raw.Export) {
		return nil, false
	}
	if _, err := time.Parse(time.RFC3339, *raw.ExportedAt); err != nil {
		return nil, false
	}
	if len(*raw.Members) > maxMembers {
		return nil, false
	}

	seen := make(map[string]bool, len(*raw.Members))
	members := make([]partyMember, len(*raw.Members))
	for i, rm := range *raw.Members {
		if rm.ID == nil || rm.Name == nil || rm.Portrait == nil || rm.Companions == nil {
			return nil, false
		}
		if !memberIDPattern.MatchString(*rm.ID) || seen[*rm.ID] || !validName(*rm.Name) {
			return nil, false
		}
		seen[*rm.ID] = true

		summary, ok := parseSummary(rm.Summary)
		if !ok {
			return nil, false
		}
		if len(*rm.Companions) > maxCompanions {
			return nil, false
		}

		companions := make([]partyCompanion, len(*rm.Companions))
		for j, rc := range *rm.Companions {
			if rc.ID == nil || rc.Name == nil || rc.Portrait == nil {
				return nil, false
			}
			if !companionIDPattern.MatchString(*rc.ID) || !strings.HasPrefix(*rc.ID, *rm.ID+"c") || seen[*rc.ID] || !validName(*rc.Name) {
				return nil, false
			}
			seen[*rc.ID] = true
			companions[j] = partyCompanion{
				id:       *rc.ID,
				name:     *rc.Name,
				portrait: *rc.Portrait,
			}
		}
		members[i] = partyMember{
			id:         *rm.ID,
			name:       *rm.Name,
			summary:    summary,
			portrait:   *rm.Portrait,
			companions: companions,
		}
	}
	return &partyExport{
		id:         *raw.Export,
		exportedAt: *raw.ExportedAt,
		members:    members,
	}, true
}

func parseSummary(raw jsontext.Value) (string, bool) {
	if len(raw) == 0 {
		return "", true
	}
	if raw.Kind() != '"' {
		return "", false
	}
	var s string
	if err := jsonv2.Unmarshal(raw, &s); err != nil {
		return "", false
	}
	if s == "" {
		return "", true
	}
	if !validName(s) {
		return "", false
	}
	return s, true
}

func validName(s string) bool {
	n := utf8.RuneCountInString(s)
	return n >= 1 && n <= maxTextRunes && strings.TrimSpace(s) != "" && !lineBreakOrControl.MatchString(s)
}

func parseWorlds(data []byte) ([]string, bool) {
	var raw struct {
		Worlds *[]string `json:"worlds"`
	}
	if err := jsonv2.Unmarshal(data, &raw); err != nil || raw.Worlds == nil {
		return nil, false
	}
	seen := make(map[string]bool, len(*raw.Worlds))
	worlds := make([]string, 0, len(*raw.Worlds))
	for _, w := range *raw.Worlds {
		if !worldIDPattern.MatchString(w) {
			return nil, false
		}
		if !seen[w] {
			seen[w] = true
			worlds = append(worlds, w)
		}
	}
	return worlds, true
}

func validJPEG(data []byte) bool {
	return len(data) >= 3 && len(data) <= maxPortraitBytes && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF
}
