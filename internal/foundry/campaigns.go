package foundry

import (
	jsonv2 "encoding/json/v2"
	"log/slog"
	"regexp"
	"strings"
	"unicode/utf8"
)

var (
	worldID            = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}$`)
	lineBreakOrControl = regexp.MustCompile(`[\p{Cc}\p{Zl}\p{Zp}]`)
)

// LoadCampaigns accepts the entire map or none of it. Decoder errors can
// include private keys, so the only diagnostic is a fixed warning.
func LoadCampaigns(raw string, log *slog.Logger) map[string]string {
	if raw == "" {
		return nil
	}
	names := parseCampaigns(raw)
	if names == nil {
		log.Warn("FOUNDRY_CAMPAIGNS is invalid, ignoring campaign names")
	}
	return names
}

func parseCampaigns(raw string) map[string]string {
	var names map[string]string
	if err := jsonv2.Unmarshal([]byte(raw), &names); err != nil || len(names) == 0 || len(names) > 16 {
		return nil
	}
	for id, name := range names {
		if !worldID.MatchString(id) || lineBreakOrControl.MatchString(name) {
			return nil
		}
		name = strings.TrimSpace(name)
		if name == "" || utf8.RuneCountInString(name) > 60 {
			return nil
		}
		names[id] = name
	}
	return names
}
