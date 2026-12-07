package linkimage

import (
	"encoding/json"
	"slices"
)

// Decoding builds every value in a script, at many times the script's own
// size, and the scripts that describe a product are far shorter than this.
const maxScript = 128 << 10

func productImages(script []byte) []string {
	var doc any
	if len(script) > maxScript || json.Unmarshal(script, &doc) != nil {
		return nil
	}
	var found []string
	for _, top := range list(doc) {
		for _, node := range append([]any{top}, list(object(top)["@graph"])...) {
			if n := object(node); isProduct(n["@type"]) {
				found = append(found, images(n["image"])...)
			}
		}
	}
	return found
}

func list(v any) []any {
	switch v := v.(type) {
	case nil:
		return nil
	case []any:
		return v
	}
	return []any{v}
}

func object(v any) map[string]any {
	o, _ := v.(map[string]any)
	return o
}

func isProduct(types any) bool {
	return slices.ContainsFunc(list(types), func(t any) bool {
		return t == "Product" || t == "https://schema.org/Product" || t == "http://schema.org/Product"
	})
}

func images(v any) []string {
	var found []string
	for _, item := range list(v) {
		if address, ok := item.(string); ok {
			found = append(found, address)
		}
		for _, key := range []string{"url", "contentUrl"} {
			if address, ok := object(item)[key].(string); ok {
				found = append(found, address)
			}
		}
	}
	return found
}
