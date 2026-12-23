package minecraft

import (
	"encoding/json"
	"errors"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
)

// restore and lastRestore build their own answers. The backend answers an
// accepted restore with the world's status, which minecraft-admin alone does
// not give access to, so nothing it sends is passed on as it came.

// The reasons the backend gives for refusing, by status. One that isn't
// listed is trouble: its text could say something about the world.
var (
	restoreRefusals = map[int][]string{
		http.StatusNotFound: {"archive_not_found", "no_server"},
		http.StatusConflict: {"not_stopped", "unknown_world", "archive_incomplete"},
	}
	receiptRefusals = map[int][]string{http.StatusConflict: {"unknown_world"}}
)

// POST /api/minecraft/admin/restore: put one archive in place of a stopped
// world, which then starts. Only the backend's 202 means it was accepted.
func (t *Tool) restore(w http.ResponseWriter, r *http.Request) {
	if !t.admin(w, r, "restore a world") {
		return
	}
	var a struct {
		World   string `json:"world"`
		Archive string `json:"archive"`
	}
	if !asked(r, &a) || !worldID.MatchString(a.World) || !ordinaryArchive(a.Archive) {
		writeError(w, http.StatusBadRequest, "bad_request", "send a world and one of its archives")
		return
	}
	body, _ := json.Marshal(a)
	status, answer, err := t.ask(r.Context(), http.MethodPost, "/server/restore", "", body)
	switch {
	case err != nil:
		t.trouble(w, err)
	case status == http.StatusAccepted:
		writeJSON(w, http.StatusAccepted, map[string]bool{"accepted": true})
	default:
		t.knownRefusal(w, status, answer, restoreRefusals)
	}
}

// receipt is the last restore of a world the backend accepted, and the
// latest it knows of how that went.
type receipt struct {
	Archive    string    `json:"archive"`
	AcceptedAt time.Time `json:"accepted_at"`
	Outcome    string    `json:"outcome"`
}

var outcomes = []string{"accepted", "restored", "failed", "unconfirmed"}

func ordinaryArchive(name string) bool {
	stamp, err := time.Parse("20060102T150405Z.tar.gz", name)
	return archiveName.MatchString(name) && err == nil && stamp.Year() > 0
}

func (r receipt) valid() bool {
	return ordinaryArchive(strings.TrimPrefix(r.Archive, "keep/")) &&
		!r.AcceptedAt.IsZero() && r.AcceptedAt.Year() >= 1 && r.AcceptedAt.Year() <= 9999 &&
		slices.Contains(outcomes, r.Outcome)
}

// restoreView is a world's receipt, null when the backend has none, and,
// only when the page asked, whether the world may be restored now.
type restoreView struct {
	World    string   `json:"world"`
	Receipt  *receipt `json:"receipt"`
	Eligible *bool    `json:"eligible,omitempty"`
}

// GET /api/minecraft/admin/restore?world=<id>: the world's receipt. With
// &check=1 the backend also checks whether the world may be restored. A
// backend from before this route answers 405, which is trouble like any
// other: never no receipt, and never a world that may be restored.
func (t *Tool) lastRestore(w http.ResponseWriter, r *http.Request) {
	if !t.admin(w, r, "") {
		return
	}
	world, check, ok := receiptQuery(r.URL.RawQuery)
	if !ok {
		writeError(w, http.StatusBadRequest, "bad_request", "send one world's id, and check=1 to ask whether it can be restored")
		return
	}
	path := "/server/restore?world=" + world
	if check {
		path += "&check=1"
	}
	status, answer, err := t.ask(r.Context(), http.MethodGet, path, "", nil)
	switch {
	case err != nil:
		t.trouble(w, err)
	case status == http.StatusOK:
		view, ok := readRestore(answer, world, check)
		if !ok {
			t.unavailable(w, errors.New("the backend's last restore could not be read"))
			return
		}
		writeJSON(w, http.StatusOK, view)
	default:
		t.knownRefusal(w, status, answer, receiptRefusals)
	}
}

// receiptQuery reads a query of one world's id and, at most, one check=1.
func receiptQuery(raw string) (world string, check, ok bool) {
	q, err := url.ParseQuery(raw)
	world, check = q.Get("world"), q.Has("check")
	want := url.Values{"world": {world}}
	if check {
		want.Set("check", "1")
	}
	return world, check, err == nil && worldID.MatchString(world) && maps.EqualFunc(q, want, slices.Equal)
}

// readRestore reads the backend's answer about world into the site's own
// view, which drops every field it doesn't name. A receipt that is left out
// is not the same as none, and nor is a check left out the same as a no.
func readRestore(answer []byte, world string, check bool) (restoreView, bool) {
	var sent struct {
		World    string          `json:"world"`
		Receipt  json.RawMessage `json:"receipt"`
		Eligible *bool           `json:"eligible"`
	}
	if json.Unmarshal(answer, &sent) != nil || sent.World != world || sent.Receipt == nil || check && sent.Eligible == nil {
		return restoreView{}, false
	}
	view := restoreView{World: world}
	if json.Unmarshal(sent.Receipt, &view.Receipt) != nil {
		return restoreView{}, false
	}
	if view.Receipt != nil {
		view.Receipt.AcceptedAt = view.Receipt.AcceptedAt.UTC()
		if !view.Receipt.valid() {
			return restoreView{}, false
		}
	}
	if check {
		view.Eligible = sent.Eligible
	}
	return view, true
}
