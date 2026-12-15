// Package tools lists the site's Tools in The VIP Lobby's display order.
package tools

//go:generate go run ./generate

type Tool struct {
	ID, Name, Path, Section, File string
	PrivacyTopic                  string
	APIPrefix                     string // Empty for a Tool without an API.
}
