package minecraft

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/CraigDevJohnson/the-lobby/internal/store"
)

// Build notes, titled Pass the Build on the Launcher: one short note per
// World for its next player. A trial (#246), offered only where the site sets
// Notes. They live in the site's table and never reach the backend, so a note
// can be read and left while its World is stopped. Keep their text and their
// writers out of logs.
//
//	GET  /api/minecraft/notes?world=<id>&world=<id>  the named Worlds' notes
//	POST /api/minecraft/notes                        leave the next note
//	POST /api/minecraft/notes/withdraw               withdraw your own note
//
// All three need the Launcher's grant, minecraft. Both writes name the Member
// the page read the notes for, and are refused for anyone else.

const (
	// NotesPath reads the Worlds' notes and leaves the next one.
	NotesPath = "/api/minecraft/notes"
	// WithdrawNotePath withdraws the reader's own note.
	WithdrawNotePath = "/api/minecraft/notes/withdraw"
)

const (
	// maxChanged and maxNext are in characters, as the page counts them.
	maxChanged = 280
	maxNext    = 140
	// maxNoteWorlds is the most Worlds one read may name.
	maxNoteWorlds = 8
	// maxNoteBody fits both texts at four bytes a character with room to spare.
	maxNoteBody = 8 << 10
)

// NoteStore is the part of the site's store the notes use.
type NoteStore interface {
	GetMinecraftNote(ctx context.Context, world string) (store.MinecraftNote, error)
	SaveMinecraftNote(ctx context.Context, by store.NoteEditor, n store.MinecraftNote) (store.MinecraftNote, error)
	WithdrawMinecraftNote(ctx context.Context, by store.NoteEditor, world string, revision int64) (store.MinecraftNote, error)
}

// noteEntry is one World's place for a note as its reader sees it. Mine says
// the reader wrote the note; who else did is never sent.
type noteEntry struct {
	World    string    `json:"world"`
	Revision int64     `json:"revision"`
	Note     *noteView `json:"note"`
}

type noteView struct {
	Changed   string `json:"changed"`
	Next      string `json:"next"`
	WrittenAt string `json:"written_at"`
	Mine      bool   `json:"mine"`
}

func entryOf(n store.MinecraftNote, reader string) noteEntry {
	e := noteEntry{World: n.World, Revision: n.Revision}
	if n.Set {
		e.Note = &noteView{Changed: n.Changed, Next: n.Next, WrittenAt: n.WrittenAt.UTC().Format(stampLayout), Mine: n.By == reader}
	}
	return e
}

func (t *Tool) notesOffered(w http.ResponseWriter) bool {
	if t.Notes == nil {
		w.Header().Set("Cache-Control", "no-store")
		writeError(w, http.StatusNotFound, "not_offered", "this site doesn't offer Build notes")
	}
	return t.Notes != nil
}

func (t *Tool) notesUnavailable(w http.ResponseWriter, err error) {
	t.Log.Error("minecraft build note", "err", err)
	writeError(w, http.StatusServiceUnavailable, "tool_unavailable", "Build notes can't be reached right now.")
}

// noteWorlds are the Worlds a read names, 1 to maxNoteWorlds, each once.
func noteWorlds(r *http.Request) ([]string, bool) {
	q, err := url.ParseQuery(r.URL.RawQuery)
	ids := q["world"]
	if err != nil || len(q) != 1 || len(ids) == 0 || len(ids) > maxNoteWorlds {
		return nil, false
	}
	for i, id := range ids {
		if !worldID.MatchString(id) || slices.Contains(ids[:i], id) {
			return nil, false
		}
	}
	return ids, true
}

// GET /api/minecraft/notes?world=<id>&world=<id>
func (t *Tool) notes(w http.ResponseWriter, r *http.Request) {
	if !t.notesOffered(w) {
		return
	}
	reader, ok := t.allow(w, r, Grant)
	if !ok {
		return
	}
	ids, ok := noteWorlds(r)
	if !ok {
		writeError(w, http.StatusBadRequest, "bad_request", fmt.Sprintf("name 1 to %d Worlds, each once", maxNoteWorlds))
		return
	}
	entries := make([]noteEntry, 0, len(ids))
	for _, id := range ids {
		n, err := t.Notes.GetMinecraftNote(r.Context(), id)
		if err != nil {
			t.notesUnavailable(w, err)
			return
		}
		entries = append(entries, entryOf(n, reader))
	}
	// Reader is the asker's own address, so the page can tell whose answer
	// this is when the account changes while it is on its way.
	writeJSON(w, http.StatusOK, map[string]any{"reader": reader, "notes": entries})
}

// noteWriter is the Member a note is written as, once a write may go on.
func (t *Tool) noteWriter(w http.ResponseWriter, r *http.Request, change string) (store.NoteEditor, bool) {
	// The cross-site rule comes first on every write, offered or not.
	if !sameSite(w, r, change+" from the Minecraft Launcher page") || !t.notesOffered(w) {
		return store.NoteEditor{}, false
	}
	if _, ok := t.allow(w, r, Grant); !ok {
		return store.NoteEditor{}, false
	}
	return t.editor(w, r, Grant)
}

// noteLine is what a Member typed as one line of plain text: line breaks and
// runs of spaces become one space. Any other control character refuses it, and
// so does a Unicode format character (Cf), such as a zero width space or a mark
// that turns the text around, except the joiner inside an emoji. A line longer
// than limit characters is refused too. The form in web/src/minecraft/notes.ts
// keeps the same rules, and testdata/note_text.json holds both to them. It
// also refuses half of a character, which arrives here as U+FFFD.
func noteLine(typed string, limit int) (string, bool) {
	line := strings.Join(strings.Fields(typed), " ")
	unseen := func(r rune) bool { return unicode.IsControl(r) || (unicode.Is(unicode.Cf, r) && r != '\u200d') }
	return line, utf8.RuneCountInString(line) <= limit && !strings.ContainsFunc(line, unseen)
}

// blank says a line shows nothing: it is empty, or only spaces and joiners.
func blank(line string) bool { return strings.Trim(line, " \u200d") == "" }

type noteRequest struct {
	Reader   string  `json:"reader"`
	World    *string `json:"world"`
	Changed  *string `json:"changed"`
	Next     string  `json:"next"`
	Revision *int64  `json:"revision"`
}

func (in noteRequest) named() bool {
	return in.Reader != "" && in.World != nil && worldID.MatchString(*in.World) && in.Revision != nil && *in.Revision >= 0
}

// sameReader refuses a write from a page that was read for another Member. A
// browser's tabs share its sign-in, so the account can change under a page
// after it last asked who is signed in.
func sameReader(w http.ResponseWriter, in noteRequest, by store.NoteEditor) bool {
	if in.Reader != by.Email {
		writeError(w, http.StatusConflict, "reader_changed", "another Member is signed in now, so nothing changed")
		return false
	}
	return true
}

// POST /api/minecraft/notes: leave the World's next note over the revision
// the page read. Any Member with the grant may, whoever left the last one.
func (t *Tool) leaveNote(w http.ResponseWriter, r *http.Request) {
	by, ok := t.noteWriter(w, r, "leave a note")
	if !ok {
		return
	}
	var in noteRequest
	if !askedUpTo(maxNoteBody, r, &in) || !in.named() || in.Changed == nil {
		writeError(w, http.StatusBadRequest, "bad_request", "send who the page is for, a World, what changed, an optional next step and the revision you read")
		return
	}
	if !sameReader(w, in, by) {
		return
	}
	changed, ok := noteLine(*in.Changed, maxChanged)
	if !ok || blank(changed) {
		writeError(w, http.StatusBadRequest, "bad_changed", fmt.Sprintf("Say what changed in 1 to %d characters of plain text.", maxChanged))
		return
	}
	next, ok := noteLine(in.Next, maxNext)
	if blank(next) {
		next = ""
	}
	if !ok {
		writeError(w, http.StatusBadRequest, "bad_next", fmt.Sprintf("Keep the next step to %d characters of plain text.", maxNext))
		return
	}
	saved, err := t.Notes.SaveMinecraftNote(r.Context(), by, store.MinecraftNote{World: *in.World, Changed: changed, Next: next,
		By: by.Email, WrittenAt: t.now().UTC().Truncate(time.Second), Revision: *in.Revision})
	if err != nil {
		t.noteRefused(w, err, "This world’s note changed while you were writing. The card shows it as it is now. Yours isn’t saved yet.")
		return
	}
	t.Log.Info("minecraft build note left", "world", saved.World)
	writeJSON(w, http.StatusOK, entryOf(saved, by.Email))
}

// POST /api/minecraft/notes/withdraw: take the reader's own note back. The
// revision keeps moving, so a write from before it can't bring a note back.
func (t *Tool) withdrawNote(w http.ResponseWriter, r *http.Request) {
	by, ok := t.noteWriter(w, r, "withdraw a note")
	if !ok {
		return
	}
	var in noteRequest
	if !asked(r, &in) || !in.named() {
		writeError(w, http.StatusBadRequest, "bad_request", "send who the page is for, a World and the revision you read")
		return
	}
	if !sameReader(w, in, by) {
		return
	}
	const changed = "This world’s note changed, so nothing was withdrawn. The card shows it as it is now."
	cur, err := t.Notes.GetMinecraftNote(r.Context(), *in.World)
	switch {
	case err != nil:
		t.notesUnavailable(w, err)
		return
	case cur.Revision != *in.Revision:
		t.noteRefused(w, store.ErrConflict, changed)
		return
	case !cur.Set:
		writeJSON(w, http.StatusOK, entryOf(cur, by.Email))
		return
	case cur.By != by.Email:
		writeError(w, http.StatusForbidden, "not_writer", "Only the player who left this note can withdraw it.")
		return
	}
	gone, err := t.Notes.WithdrawMinecraftNote(r.Context(), by, *in.World, cur.Revision)
	if err != nil {
		t.noteRefused(w, err, changed)
		return
	}
	t.Log.Info("minecraft build note withdrawn", "world", gone.World)
	writeJSON(w, http.StatusOK, entryOf(gone, by.Email))
}

func (t *Tool) noteRefused(w http.ResponseWriter, err error, conflict string) {
	switch {
	case errors.Is(err, store.ErrConflict):
		writeError(w, http.StatusConflict, "conflict", conflict)
	case errors.Is(err, store.ErrAccessChanged):
		writeError(w, http.StatusForbidden, "no_access", "you don't have access to this Cabinet")
	default:
		t.notesUnavailable(w, err)
	}
}
