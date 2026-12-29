package recap

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"os/exec"
	"slices"
	"strings"
	"testing"
)

// A recap is a record in the site's own table. Nothing in this package can
// reach Foundry's backend: it brings in neither the signer nor Foundry's
// Tool, and uses net/http only to serve.
func TestTheRecapHasNoWayToABackend(t *testing.T) {
	out, err := exec.Command("go", "list", "-deps", ".").Output()
	if err != nil {
		t.Fatal(err)
	}
	deps := strings.Fields(string(out))
	if !slices.Contains(deps, "github.com/CraigDevJohnson/the-lobby/internal/store") {
		t.Fatalf("the package's dependencies were not read: %v", deps)
	}
	for _, dep := range deps {
		if strings.HasSuffix(dep, "/the-lobby/internal/backend") || strings.HasSuffix(dep, "/the-lobby/internal/foundry") || strings.HasSuffix(dep, "/the-lobby/internal/party") {
			t.Errorf("the recap brings in %s", dep)
		}
	}

	files, err := os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	asks := []string{"Client", "DefaultClient", "Transport", "DefaultTransport", "Get", "Head", "Post", "PostForm", "NewRequest", "NewRequestWithContext"}
	for _, f := range files {
		if !strings.HasSuffix(f.Name(), ".go") || strings.HasSuffix(f.Name(), "_test.go") {
			continue
		}
		tree, err := parser.ParseFile(token.NewFileSet(), f.Name(), nil, 0)
		if err != nil {
			t.Fatal(err)
		}
		ast.Inspect(tree, func(n ast.Node) bool {
			use, ok := n.(*ast.SelectorExpr)
			if !ok {
				return true
			}
			if from, ok := use.X.(*ast.Ident); ok && from.Name == "http" && slices.Contains(asks, use.Sel.Name) {
				t.Errorf("%s uses http.%s", f.Name(), use.Sel.Name)
			}
			return true
		})
	}
}
