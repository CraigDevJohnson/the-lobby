// Command gopatch checks the Go release line pinned in go.mod.
package main

import (
	"encoding/json"
	"fmt"
	"go/version"
	"io"
	"log"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"
)

var patchVersion = regexp.MustCompile(`^go[1-9][0-9]*\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`)

func main() {
	log.SetFlags(0)
	if err := check("https://go.dev/dl/?mode=json"); err != nil {
		log.Fatal(err)
	}
}

func pinnedVersion() (string, error) {
	data, err := os.ReadFile("go.mod")
	if err != nil {
		return "", err
	}
	var pin string
	for line := range strings.Lines(string(data)) {
		line, _, _ = strings.Cut(line, "//")
		fields := strings.Fields(line)
		if len(fields) == 0 || fields[0] != "go" {
			continue
		}
		if pin != "" || len(fields) != 2 || !patchVersion.MatchString("go"+fields[1]) {
			return "", fmt.Errorf("go.mod must contain one go directive in the form go X.Y.Z")
		}
		pin = "go" + fields[1]
	}
	if pin == "" {
		return "", fmt.Errorf("go.mod is missing its go directive")
	}
	return pin, nil
}

func check(url string) error {
	pin, err := pinnedVersion()
	if err != nil {
		return err
	}

	client := http.Client{Timeout: 15 * time.Second}
	resp, err := client.Get(url)
	if err != nil {
		return fmt.Errorf("fetch Go release feed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("Go release feed returned %s", resp.Status)
	}
	const limit = 1 << 20
	body, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return fmt.Errorf("read Go release feed: %w", err)
	}
	if len(body) > limit {
		return fmt.Errorf("Go release feed exceeds %d bytes", limit)
	}
	latest, err := latestPatch(version.Lang(pin), body)
	if err != nil {
		return err
	}
	switch version.Compare(pin, latest) {
	case -1:
		return fmt.Errorf("go.mod pins %s, but %s is available. Run go mod edit -go=%s", pin, latest, strings.TrimPrefix(latest, "go"))
	case 1:
		return fmt.Errorf("go.mod pins %s, newer than %s in the Go release feed. Check the pin and retry", pin, latest)
	}
	fmt.Printf("go.mod pins %s, the latest stable patch for %s\n", pin, version.Lang(pin))
	return nil
}

func latestPatch(line string, body []byte) (string, error) {
	var releases []struct {
		Version string
		Stable  *bool
	}
	if err := json.Unmarshal(body, &releases); err != nil {
		return "", fmt.Errorf("parse Go release feed: %w", err)
	}
	if releases == nil {
		return "", fmt.Errorf("Go release feed must be a JSON array")
	}
	var latest string
	for _, r := range releases {
		if r.Stable == nil || !version.IsValid(r.Version) {
			return "", fmt.Errorf("invalid release in Go feed")
		}
		if !*r.Stable {
			continue
		}
		if !patchVersion.MatchString(r.Version) {
			return "", fmt.Errorf("invalid stable version in Go feed")
		}
		if version.Lang(r.Version) == line && version.Compare(r.Version, latest) > 0 {
			latest = r.Version
		}
	}
	if latest == "" {
		return "", fmt.Errorf("Go release feed has no stable patch for %s", line)
	}
	return latest, nil
}
