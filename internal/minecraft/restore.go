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

var (
	restoreRefusals = map[int][]string{
		http.StatusNotFound: {"archive_not_found", "no_server"},
		http.StatusConflict: {"not_stopped", "unknown_world", "archive_incomplete"},
	}
	receiptRefusals = map[int][]string{http.StatusConflict: {"unknown_world"}}
	releaseRefusals = map[int][]string{
		http.StatusNotFound: {"archive_not_found"},
		http.StatusConflict: {"unknown_world", "no_newer_archive", "restore_in_progress"},
	}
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
		t.writeBackendError(w, err)
	case status == http.StatusAccepted:
		writeJSON(w, http.StatusAccepted, map[string]bool{"accepted": true})
	default:
		t.knownRefusal(w, status, answer, restoreRefusals)
	}
}

// released is the backend's answer to a release, and the site's.
type released struct {
	World    string `json:"world"`
	Released string `json:"released"`
}

// POST /api/minecraft/admin/archives/release: release one kept copy of a
// world. Only a 200 that names the same world and copy means it was released.
func (t *Tool) release(w http.ResponseWriter, r *http.Request) {
	if !t.admin(w, r, "release a kept backup") {
		return
	}
	var a struct {
		World   string `json:"world"`
		Archive string `json:"archive"`
	}
	if !asked(r, &a) || !worldID.MatchString(a.World) || !keptArchive(a.Archive) {
		writeError(w, http.StatusBadRequest, "bad_request", "send a world and one of its kept backups")
		return
	}
	body, _ := json.Marshal(a)
	status, answer, err := t.ask(r.Context(), http.MethodPost, "/server/archives/release", "", body)
	switch {
	case err != nil:
		t.writeBackendError(w, err)
	case status == http.StatusOK:
		want := released{World: a.World, Released: a.Archive}
		var got released
		if json.Unmarshal(answer, &got) != nil || got != want {
			t.unavailable(w, errors.New("the backend's answer didn't name the backup to release"))
			return
		}
		writeJSON(w, http.StatusOK, want)
	default:
		t.knownRefusal(w, status, answer, releaseRefusals)
	}
}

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

// keptArchive is the name of a copy kept before a loader upgrade.
func keptArchive(name string) bool {
	stamp, kept := strings.CutPrefix(name, "keep/")
	return kept && ordinaryArchive(stamp)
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
// &check=1 the backend also checks whether the world may be restored.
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
		t.writeBackendError(w, err)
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

func receiptQuery(raw string) (world string, check, ok bool) {
	q, err := url.ParseQuery(raw)
	world, check = q.Get("world"), q.Has("check")
	want := url.Values{"world": {world}}
	if check {
		want.Set("check", "1")
	}
	return world, check, err == nil && worldID.MatchString(world) && maps.EqualFunc(q, want, slices.Equal)
}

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
