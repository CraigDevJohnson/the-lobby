package store

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// MinecraftNote holds one World's Build note at mcnote#<world>: what the last
// player changed and one optional next step for the next player. It is a trial
// (#246). By stays on the server. Revision starts at zero and advances on a
// withdrawal too, which keeps a stale write from following one.
type MinecraftNote struct {
	World     string
	Set       bool
	Changed   string
	Next      string
	By        string
	WrittenAt time.Time
	Revision  int64
}

// NoteEditor carries the membership the store checks in the same transaction.
type NoteEditor = WishEditor

func minecraftNoteKey(world string) string { return "mcnote#" + world }

type minecraftNoteItem struct {
	ID        string `dynamodbav:"id"`
	Kind      string `dynamodbav:"kind"`
	World     string `dynamodbav:"world"`
	Set       bool   `dynamodbav:"set"`
	Changed   string `dynamodbav:"changed,omitempty"`
	Next      string `dynamodbav:"next,omitempty"`
	By        string `dynamodbav:"by,omitempty"`
	WrittenAt string `dynamodbav:"written_at,omitempty"`
	Revision  int64  `dynamodbav:"revision"`
}

func (it minecraftNoteItem) note() (MinecraftNote, error) {
	n := MinecraftNote{World: it.World, Set: it.Set, Changed: it.Changed, Next: it.Next, By: it.By, Revision: it.Revision}
	if it.WrittenAt != "" {
		at, err := time.Parse(time.RFC3339, it.WrittenAt)
		if err != nil {
			return MinecraftNote{}, fmt.Errorf("minecraft note's time: %w", err)
		}
		n.WrittenAt = at.UTC()
	}
	return n, nil
}

func newMinecraftNoteItem(n MinecraftNote) minecraftNoteItem {
	it := minecraftNoteItem{ID: minecraftNoteKey(n.World), Kind: "mcnote", World: n.World, Set: n.Set, Revision: n.Revision}
	if n.Set {
		it.Changed, it.Next, it.By = n.Changed, n.Next, n.By
		it.WrittenAt = n.WrittenAt.UTC().Format(time.RFC3339)
	}
	return it
}

// GetMinecraftNote reads one World's note with a consistent read of its own
// record, never a scan. A World with no note, or one withdrawn, has Set false.
func (d *Dynamo) GetMinecraftNote(ctx context.Context, world string) (MinecraftNote, error) {
	var it minecraftNoteItem
	err := d.get(ctx, minecraftNoteKey(world), &it)
	if errors.Is(err, ErrNotFound) {
		return MinecraftNote{World: world}, nil
	}
	if err != nil {
		return MinecraftNote{}, err
	}
	return it.note()
}

func (d *Dynamo) SaveMinecraftNote(ctx context.Context, by NoteEditor, n MinecraftNote) (MinecraftNote, error) {
	n.Set = true
	return d.writeMinecraftNote(ctx, by, n)
}

func (d *Dynamo) WithdrawMinecraftNote(ctx context.Context, by NoteEditor, world string, revision int64) (MinecraftNote, error) {
	return d.writeMinecraftNote(ctx, by, MinecraftNote{World: world, Revision: revision})
}

func (d *Dynamo) writeMinecraftNote(ctx context.Context, by NoteEditor, n MinecraftNote) (MinecraftNote, error) {
	read := n.Revision
	n.Revision++
	if err := d.writeOverRevision(ctx, by, newMinecraftNoteItem(n), read); err != nil {
		return MinecraftNote{}, fmt.Errorf("write minecraft note: %w", err)
	}
	return n, nil
}

func (m *Memory) GetMinecraftNote(_ context.Context, world string) (MinecraftNote, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if n, ok := m.notes[world]; ok {
		return n, nil
	}
	return MinecraftNote{World: world}, nil
}

func (m *Memory) SaveMinecraftNote(_ context.Context, by NoteEditor, n MinecraftNote) (MinecraftNote, error) {
	n.Set = true
	return m.writeMinecraftNote(by, n)
}

func (m *Memory) WithdrawMinecraftNote(_ context.Context, by NoteEditor, world string, revision int64) (MinecraftNote, error) {
	return m.writeMinecraftNote(by, MinecraftNote{World: world, Revision: revision})
}

func (m *Memory) writeMinecraftNote(by NoteEditor, n MinecraftNote) (MinecraftNote, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.editing(by) {
		return MinecraftNote{}, ErrAccessChanged
	}
	if m.notes[n.World].Revision != n.Revision {
		return MinecraftNote{}, ErrConflict
	}
	n.Revision++
	n.WrittenAt = n.WrittenAt.UTC()
	m.notes[n.World] = n
	return n, nil
}
