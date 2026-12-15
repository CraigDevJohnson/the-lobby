package main

import (
	"strings"
	"testing"
)

func TestGenerate(t *testing.T) {
	const input = `{
		"sections":["yours"],
		"tools":[{"id":"chess","name":"Chess","href":"/play","section":"yours","privacyTopic":"Games"}],
		"pages":{"chess":{"file":"board.html","path":"/play"}}
	}`
	src, err := generate([]byte(input))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(src), `{ID: "chess", Name: "Chess", Path: "/play", Section: "yours", File: "board.html", APIGet: ""}`) {
		t.Fatalf("want the declared file for a page without an API, got:\n%s", src)
	}
	for _, tc := range []struct{ old, replacement string }{
		{`"tools":[`, `"tools":[null,`},
		{`"id":"chess",`, `"id":"missing",`},
		{`"section":"yours"`, `"section":"unknown"`},
		{`"path":"/play"`, `"path":"/other"`},
		{`"file":"board.html",`, ``},
		{`"pages":{`, `"pages":{"other":{"file":"board.html"},`},
		{`"pages":{`, `"pages":{"other":{"file":"other.html","path":"/play"},`},
	} {
		broken := strings.Replace(input, tc.old, tc.replacement, 1)
		if _, err := generate([]byte(broken)); err == nil {
			t.Errorf("accepted invalid catalog: %s", broken)
		}
	}
}
