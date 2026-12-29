// Package tools lists the site's grants in invite order.
package tools

import "slices"

//go:generate go run ./generate

type Tool struct {
	ID, Name, Path, Kind, File string
	MemberFile                 string
	Redirect                   string // Destination path instead of an HTML file.
	PrivacyTopic               string
	APIPrefix                  string // Empty for a Tool without an API.
	Includes                   string // The ID of the Tool that comes with this one, or empty.
}

// WithIncluded is ids with the Tools that come with any of them added at the
// end: Minecraft Admin brings the Launcher and Foundry Admin brings Foundry,
// never the reverse (#356). Everything that saves a Member's Tools passes
// them through here. Nothing that reads a record does, so a list shows what
// is saved.
func WithIncluded(ids []string) []string {
	out := slices.Clone(ids)
	for _, t := range All {
		if t.Includes != "" && slices.Contains(ids, t.ID) && !slices.Contains(out, t.Includes) {
			out = append(out, t.Includes)
		}
	}
	return out
}

// IncludedBy says whether id comes with one of the Tools in held, so it
// can't be taken alone.
func IncludedBy(id string, held []string) bool {
	return slices.ContainsFunc(All, func(t Tool) bool { return t.Includes == id && slices.Contains(held, t.ID) })
}
