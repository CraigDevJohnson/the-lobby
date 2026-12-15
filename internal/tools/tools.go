// Package tools lists the site's Tools in The VIP Lobby's display order.
package tools

//go:generate go run ./generate

type Tool struct {
	ID, Name, Path, Section, File string
	APIGet                        string // A GET route for a Tool with an API, empty for a page alone.
}
