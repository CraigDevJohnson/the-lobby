package linkimage

import (
	"encoding/json"
	"slices"
)

// productImages answers the images of each Schema.org Product in one
// JSON-LD script, in the script's order. The Product may be the top-level
// object, an item of a top-level list, or an item of either one's @graph.
// A script that is not JSON names none.
func productImages(script []byte) []string {
	var doc any
	if err := json.Unmarshal(script, &doc); err != nil {
		return nil
	}
	var found []string
	for _, top := range list(doc) {
		for _, node := range append([]any{top}, list(object(top)["@graph"])...) {
			if n := object(node); product(n["@type"]) {
				found = append(found, images(n["image"])...)
			}
		}
	}
	return found
}

// list reads a JSON-LD value that may be one item or a list of items.
func list(v any) []any {
	switch v := v.(type) {
	case nil:
		return nil
	case []any:
		return v
	}
	return []any{v}
}

// object reads v as a JSON object, which is empty when v is anything else.
func object(v any) map[string]any {
	o, _ := v.(map[string]any)
	return o
}

func product(types any) bool {
	return slices.ContainsFunc(list(types), func(t any) bool {
		return t == "Product" || t == "https://schema.org/Product" || t == "http://schema.org/Product"
	})
}

// images reads a Product's image: an address, an ImageObject that holds
// one in url or contentUrl, or a list of either.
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
