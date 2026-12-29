package foundry

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"maps"
	"net/http"
	"strings"
	"testing"
)

const testCampaigns = `{"test-world":"The Test Campaign"}`

func TestLoadCampaigns(t *testing.T) {
	var buf bytes.Buffer
	log := slog.New(slog.NewTextHandler(&buf, nil))
	id, name := strings.Repeat("x", 64), strings.Repeat("🐉", 60)
	sixteen := map[string]string{id: name}
	for i := range 15 {
		sixteen[fmt.Sprintf("world-%d", i)] = "A test name"
	}
	full, err := json.Marshal(sixteen)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		raw  string
		want map[string]string
	}{
		{"", nil},
		{` {"0":"X","a-1":"  The Test Campaign  "} `, map[string]string{"0": "X", "a-1": "The Test Campaign"}},
		{string(full), sixteen},
	} {
		if got := LoadCampaigns(c.raw, log); !maps.Equal(got, c.want) || buf.Len() != 0 {
			t.Fatalf("got %v, want %v with no warnings, log %q", got, c.want, buf.String())
		}
	}

	for _, raw := range []string{
		" ", "null", "{}", "[]", "not json", `{"test-world":"One"}{}`,
		`{"test-world":"One","test-world":"Two"}`, `{"test-world":"One","test-\u0077orld":"Two"}`,
		`{"test-world":"One","bad":false}`, `{"test-world":null}`, `{"test-world":1}`,
		`{"test-world":{}}`, `{"test-world":["One"]}`, `{"test-world":"\ud800"}`,
		`{"":"One"}`, `{"-test":"One"}`, `{"TEST":"One"}`, `{"a_b":"One"}`, `{"é":"One"}`,
		`{"` + id + `x":"One"}`, `{"test-world":"` + name + `x"}`,
		`{"extra":"One",` + string(full[1:]),
		`{"test-world":""}`, `{"test-world":" \u00a0 "}`, `{"test-world":"One\nTwo"}`,
		`{"test-world":"\rOne"}`, `{"test-world":"One\t"}`, `{"test-world":"\u0000One"}`,
		`{"test-world":"One\u007f"}`, `{"test-world":"\u0085One"}`,
		`{"test-world":"One\u2028Two"}`, `{"test-world":"One\u2029"}`,
	} {
		buf.Reset()
		if got := LoadCampaigns(raw, log); got != nil {
			t.Errorf("accepted %q", raw)
		}
		line := buf.String()
		if strings.Count(line, "\n") != 1 || !strings.Contains(line, "level=WARN") || !strings.Contains(line, "FOUNDRY_CAMPAIGNS") {
			t.Errorf("want one warning for %q, got %q", raw, line)
		}
		if strings.Contains(line, "test-world") || strings.Contains(line, "One") || strings.Contains(line, "Two") {
			t.Errorf("warning contains part of the map: %q", line)
		}
	}
}

func TestForwardCampaigns(t *testing.T) {
	for _, route := range []struct {
		path, state string
		status      int
	}{
		{statusPath, "ready", 200}, {adminStatusPath, "ready", 200},
		{startPath, "ready", 200}, {startPath, "starting", 202},
		{stopPath, "stopping", 202}, {stopPath, "stopped", 200},
		{statusPath, "unknown", 200}, {adminStatusPath, "unresponsive", 200},
	} {
		for _, c := range []struct {
			name, setting, fields string
			mapped                bool
		}{
			{"mapped", testCampaigns, `,"world":"test-world"`, true},
			{"replace", testCampaigns, `,"world":"test-world","campaign":"Forged"`, true},
			{"unmapped", testCampaigns, `,"world":"other-world","campaign":"Forged"`, false},
			{"unset", "", `,"world":"test-world"`, false},
			{"invalid map", `{"test-world":"Invalid\nName"}`, `,"world":"test-world"`, false},
			{"absent", testCampaigns, "", false},
			{"forged", testCampaigns, `,"campaign":"Forged"`, false},
			{"number", testCampaigns, `,"world":42`, false},
			{"null", testCampaigns, `,"world":null,"campaign":null`, false},
			{"object", testCampaigns, `,"world":{"id":"test-world"}`, false},
			{"array", testCampaigns, `,"world":["test-world"]`, false},
			{"no game", testCampaigns, `,"no_world":true,"world":"test-world"`, false},
			{"false flag", testCampaigns, `,"no_world":false,"world":"test-world"`, true},
			{"escaped key", testCampaigns, `,"\u0077orld":"test-world"`, true},
		} {
			t.Run(route.path+"/"+route.state+"/"+c.name, func(t *testing.T) {
				raw := fmt.Sprintf(`{ "state":%q, "join_url":"https://example.test/join", "other":12345678901234567890, "checks":{ "agent":"online"%s } }`, route.state, c.fields)
				site, rec := newSite(t, Granted, nil, answer(route.status, raw), func(tool *Tool) {
					tool.CampaignsByWorldID = LoadCampaigns(c.setting, tool.Log)
					tool.JoinURL = "https://other.example.test/join"
				})
				var res *http.Response
				var body string
				if route.path == startPath || route.path == stopPath {
					res, body = change(t, site.URL, route.path)
				} else {
					res, body = call(t, http.MethodGet, site.URL+route.path)
				}
				if res.StatusCode != route.status || (c.fields == "" && body != raw) {
					t.Fatalf("got %d %s, expected %d and an unchanged body when no fields are filtered", res.StatusCode, body, route.status)
				}
				var got struct {
					Checks map[string]json.RawMessage
					Other  json.RawMessage
				}
				if err := json.Unmarshal([]byte(body), &got); err != nil {
					t.Fatal(err)
				}
				want := ""
				if c.mapped && route.state == "ready" {
					want = `"The Test Campaign"`
				}
				if got.Checks["world"] != nil || string(got.Checks["campaign"]) != want || string(got.Checks["agent"]) != `"online"` || string(got.Other) != "12345678901234567890" {
					t.Errorf("expected only the site's campaign %q and the original unrelated fields, got %s", want, body)
				}
				if c.name == "no game" && string(got.Checks["no_world"]) != "true" {
					t.Errorf("lost no_world in %s", body)
				}
				for _, value := range []string{"test-world", "other-world", "Forged", "Invalid\\nName"} {
					if strings.Contains(body, value) || strings.Contains(rec.logged(), value) {
						t.Errorf("response or log contains %q", value)
					}
				}
				if !strings.Contains(rec.logged(), "FOUNDRY_JOIN_URL") || strings.Contains(rec.logged(), "The Test Campaign") {
					t.Errorf("unexpected log %q", rec.logged())
				}
			})
		}
	}
}

func TestForwardRejectsAmbiguousCampaigns(t *testing.T) {
	for _, fields := range []string{
		`"checks":{"world":"test-world"},"\u0063hecks":{}`,
		`"checks":{"world":"test-world","world":null}`,
		`"checks":{"campaign":"Forged","campaign":null}`,
		`"checks":{"world":"test-world","no_world":true,"no_world":false}`,
	} {
		raw := `{"state":"ready","join_url":"https://example.test/join",` + fields + `}`
		site, rec := newSite(t, Granted, nil, answer(http.StatusOK, raw))
		res, body := call(t, http.MethodGet, site.URL+adminStatusPath)
		if res.StatusCode != http.StatusServiceUnavailable || code(t, body) != "tool_unavailable" {
			t.Errorf("got %d %s", res.StatusCode, body)
		}
		for _, value := range []string{"test-world", "Forged"} {
			if strings.Contains(body, value) || strings.Contains(rec.logged(), value) {
				t.Errorf("response or log contains %q", value)
			}
		}
	}
}
