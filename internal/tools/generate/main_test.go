package main

import (
	"bytes"
	"os"
	"strings"
	"testing"
)

const input = `{
	"tools":[
		{"id":"chess","name":"Chess","href":"/play","kind":"cabinet","privacyTopic":"Games","apiPrefix":null},
		{"id":"arbiter","name":"Referee","href":"/play/judge","kind":"admin","privacyTopic":"Games","apiPrefix":"/api/ref","includes":"chess"}
	],
	"pages":{"chess":{"file":"board.html","memberFile":"player.html","path":"/play"},"arbiter":{"file":"judge.html","path":"/play/judge"}}
}`

func TestGeneratePreservesToolOrderAndPageFiles(t *testing.T) {
	src, err := generate([]byte(input))
	if err != nil {
		t.Fatal(err)
	}
	again, err := generate([]byte(input))
	if err != nil || !bytes.Equal(src, again) {
		t.Fatalf("regeneration changed the result: %v", err)
	}
	first, second, ok := strings.Cut(string(src), `ID: "arbiter"`)
	if !ok || !strings.Contains(first, `ID: "chess"`) || !strings.Contains(first, `File: "board.html"`) ||
		!strings.Contains(first, `MemberFile: "player.html"`) || strings.Contains(second, "MemberFile") ||
		!strings.Contains(first, `Kind: "cabinet"`) || !strings.Contains(second, `Kind: "admin"`) ||
		!strings.Contains(second, `File: "judge.html"`) || !strings.Contains(second, `APIPrefix: "/api/ref"`) ||
		strings.Contains(first, "Includes") || !strings.Contains(second, `Includes: "chess"`) {
		t.Fatalf("wrong order or page data:\n%s", src)
	}
}

func TestToolCanOpenAnotherToolsPage(t *testing.T) {
	alias := strings.Replace(input, `"includes":"chess"`, `"includes":"chess","opens":"chess"`, 1)
	alias = strings.Replace(alias, `,"arbiter":{"file":"judge.html","path":"/play/judge"}`, "", 1)
	src, err := generate([]byte(alias))
	if err != nil {
		t.Fatal(err)
	}
	_, entry, ok := strings.Cut(string(src), `ID: "arbiter"`)
	if !ok || !strings.Contains(entry, `Path: "/play/judge"`) || !strings.Contains(entry, `Redirect: "/play"`) ||
		!strings.Contains(entry, `Includes: "chess"`) || strings.Contains(entry, ".html") {
		t.Fatalf("expected a redirect and the original grant:\n%s", src)
	}
	for _, bad := range []string{
		strings.Replace(alias, `"opens":"chess"`, `"opens":"missing"`, 1),
		strings.Replace(alias, `"opens":"chess"`, `"opens":"arbiter"`, 1),
		strings.Replace(alias, `"href":"/play/judge"`, `"href":"/play"`, 1),
		strings.Replace(input, `"includes":"chess"`, `"opens":"chess"`, 1),
		strings.Replace(strings.Replace(alias, `"pages":{`, `"pages":{"welcome":{"path":"/","file":"welcome.html"},`, 1), `"opens":"chess"`, `"opens":"welcome"`, 1),
	} {
		if _, err := generate([]byte(bad)); err == nil {
			t.Errorf("accepted invalid redirect: %s", bad)
		}
	}
}

func TestGenerateRejectsIncompleteRegistrations(t *testing.T) {
	for _, tc := range []struct{ old, replacement, want string }{
		{`"tools":[`, `"tools":[null,`, "web/src/tools.ts"},
		{`"id":"chess"`, `"id":"missing"`, "web/src/pages.ts"},
		{`"id":"arbiter"`, `"id":"chess"`, "duplicate"},
		{`"id":"chess"`, `"id":"bad id"`, "web/src/tools.ts"},
		{`"kind":"cabinet"`, `"kind":"unknown"`, "kind"},
		{`,"kind":"admin"`, ``, "kind"},
		{`"privacyTopic":"Games"`, `"privacyTopic":"  "`, "privacyTopic"},
		{`,"apiPrefix":null`, ``, "apiPrefix"},
		{`"includes":"chess"`, `"includes":"missing"`, "includes"},
		{`"includes":"chess"`, `"includes":"arbiter"`, "includes"},
		{`"/api/ref"`, `""`, "apiPrefix"},
		{`"/api/ref"`, `"/players"`, "apiPrefix"},
		{`"href":"/play"`, `"href":"/signin"`, "reserved"},
		{`"href":"/play"`, `"href":"/healthz"`, "reserved"},
		{`"href":"/play"`, `"href":"/account"`, "reserved"},
		{`"href":"/play"`, `"href":"/lobby"`, "reserved"},
		{`"href":"/play"`, `"href":"/vip"`, "reserved"},
		{`"href":"/play"`, `"href":"/api/wish"`, "reserved"},
		{`"path":"/play"`, `"path":"/other"`, "web/src/pages.ts"},
		{`"file":"board.html",`, ``, "web/src/pages.ts"},
		{`"board.html"`, `"nested/board.html"`, "web/src/pages.ts"},
		{`"player.html"`, `""`, "web/src/pages.ts"},
		{`"player.html"`, `"nested/player.html"`, "web/src/pages.ts"},
		{`"player.html"`, `"board.html"`, "duplicate file"},
		{`"player.html"`, `"judge.html"`, "duplicate file"},
		{`"pages":{`, `"pages":{"other":{"file":"other.html","memberFile":"player.html"},`, "duplicate file"},
		{`"pages":{`, `"pages":{"other":{"file":"board.html"},`, "duplicate file"},
		{`"pages":{`, `"pages":{"other":{"file":"other.html","path":"/play"},`, "duplicate path"},
	} {
		t.Run(tc.old+" to "+tc.replacement, func(t *testing.T) {
			broken := strings.Replace(input, tc.old, tc.replacement, 1)
			if _, err := generate([]byte(broken)); err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Errorf("got %v, want error naming %q", err, tc.want)
			}
		})
	}
}

// Only the two front pages' own addresses are taken, not what is under them.
func TestACabinetCanBeUnderAFrontPagesAddress(t *testing.T) {
	src, err := generate([]byte(strings.ReplaceAll(input, "/play/judge", "/lobby/admin")))
	if err != nil || !strings.Contains(string(src), `Path: "/lobby/admin"`) {
		t.Errorf("/lobby/admin: %v\n%s", err, src)
	}
}

func TestCheckDoesNotRewriteTheCatalog(t *testing.T) {
	t.Chdir(t.TempDir())
	src := []byte("generated")
	if err := checkCatalog(src); err == nil || !strings.Contains(err.Error(), "go generate") {
		t.Errorf("want regeneration instructions for missing output, got %v", err)
	}
	if _, err := os.Stat(output); !os.IsNotExist(err) {
		t.Fatalf("check should leave the file missing, got %v", err)
	}
	if err := os.WriteFile(output, src, 0644); err != nil {
		t.Fatal(err)
	}
	if err := checkCatalog(src); err != nil {
		t.Fatal(err)
	}
	if err := checkCatalog([]byte("changed")); err == nil || !strings.Contains(err.Error(), "go generate") {
		t.Errorf("want regeneration instructions for stale output, got %v", err)
	}
	if got, err := os.ReadFile(output); err != nil || !bytes.Equal(src, got) {
		t.Errorf("check changed the file: %q, %v", got, err)
	}
}
