package linkimage

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"testing"
)

// findOn stands a shop whose every page has head in its head, and looks up
// its page at /chairs/oak.
func findOn(t *testing.T, head, want string, wantErr error) {
	t.Helper()
	w := newWeb(t)
	w.serve(shop, webPage(head))
	find(t, w.finder(), shop+"/chairs/oak", want, wantErr)
}

func meta(attr, key, address string) string {
	return `<meta ` + attr + `="` + key + `" content="` + address + `">`
}

func jsonLD(doc string) string {
	return `<script type="application/ld+json">` + doc + `</script>`
}

func cdn(name string) string { return "https://cdn.example.com/" + name + ".png" }

func TestFindReadsEachWayAPageNamesItsPicture(t *testing.T) {
	cases := map[string]string{
		"og:image:secure_url as a property": meta("property", "og:image:secure_url", chair),
		"og:image as a property":            meta("property", "og:image", chair),
		"og:image:url as a property":        meta("property", "og:image:url", chair),
		"twitter:image as a property":       meta("property", "twitter:image", chair),
		"twitter:image:src as a property":   meta("property", "twitter:image:src", chair),
		"og:image:secure_url as a name":     meta("name", "og:image:secure_url", chair),
		"og:image as a name":                meta("name", "og:image", chair),
		"og:image:url as a name":            meta("name", "og:image:url", chair),
		"twitter:image as a name":           meta("name", "twitter:image", chair),
		"twitter:image:src as a name":       meta("name", "twitter:image:src", chair),
		"a tag in capitals":                 `<META PROPERTY="OG:Image" CONTENT="` + chair + `">`,
		"a tag closed XML-style":            `<meta property="og:image" content="` + chair + `" />`,
		"a tag with no quotes":              `<meta property=og:image content=` + chair + `>`,
		"content before the key":            `<meta content="` + chair + `" property="og:image">`,
		"space around the address":          meta("property", "og:image", "\n  "+chair+"  "),
		"an escaped address":                meta("property", "og:image", "https://cdn.example.com/chair.png?w=1&amp;h=2"),

		"a Product with an address":            jsonLD(`{"@context":"https://schema.org","@type":"Product","name":"Chair","image":"` + chair + `"}`),
		"a Product with a list of addresses":   jsonLD(`{"@type":"Product","image":["` + chair + `","` + cdn("side") + `"]}`),
		"a Product with an ImageObject":        jsonLD(`{"@type":"Product","image":{"@type":"ImageObject","url":"` + chair + `"}}`),
		"an ImageObject with a contentUrl":     jsonLD(`{"@type":"Product","image":{"@type":"ImageObject","contentUrl":"` + chair + `"}}`),
		"a Product with a list of ImageObject": jsonLD(`{"@type":"Product","image":[{"width":800},{"url":"` + chair + `"}]}`),
		"a Product in a top-level list":        jsonLD(`[{"@type":"Organization","image":"` + cdn("logo") + `"},{"@type":"Product","image":"` + chair + `"}]`),
		"a Product in @graph":                  jsonLD(`{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":"Product","image":"` + chair + `"}]}`),
		"a Product among several types":        jsonLD(`{"@type":["Thing","Product"],"image":"` + chair + `"}`),
		"a Product typed by its full address":  jsonLD(`{"@type":"https://schema.org/Product","image":"` + chair + `"}`),
		"a script type with a charset":         `<script type="application/LD+JSON; charset=utf-8">{"@type":"Product","image":"` + chair + `"}</script>`,
		"a Product in the second script":       jsonLD(`{"@type":"BreadcrumbList"}`) + jsonLD(`{"@type":"Product","image":"`+chair+`"}`),
		"a Product after a broken script":      jsonLD(`{"@type":"Product","image":`) + jsonLD(`{"@type":"Product","image":"`+chair+`"}`),
	}
	for name, head := range cases {
		t.Run(name, func(t *testing.T) {
			want := chair
			if name == "an escaped address" {
				want = "https://cdn.example.com/chair.png?w=1&h=2"
			}
			findOn(t, head, want, nil)
		})
	}
}

func TestFindPrefersPicturesInAFixedOrder(t *testing.T) {
	sources := []string{
		meta("property", "og:image:secure_url", cdn("0")),
		meta("name", "og:image", cdn("1")),
		meta("property", "og:image:url", cdn("2")),
		meta("name", "twitter:image", cdn("3")),
		meta("property", "twitter:image:src", cdn("4")),
		jsonLD(`{"@type":"Product","image":"` + cdn("5") + `"}`),
	}
	for best := range sources {
		lesser := sources[best:]
		var worstFirst, bestFirst string
		for _, s := range lesser {
			worstFirst = s + worstFirst
			bestFirst += s
		}
		findOn(t, worstFirst, cdn(strconv.Itoa(best)), nil)
		findOn(t, bestFirst, cdn(strconv.Itoa(best)), nil)
	}
}

func TestFindTakesTheFirstOfTwoPicturesNamedTheSameWay(t *testing.T) {
	cases := map[string]string{
		"two og:image tags":  meta("property", "og:image", chair) + meta("property", "og:image", cdn("side")),
		"two Products":       jsonLD(`{"@type":"Product","image":"`+chair+`"}`) + jsonLD(`{"@type":"Product","image":"`+cdn("side")+`"}`),
		"url and contentUrl": jsonLD(`{"@type":"Product","image":{"contentUrl":"` + cdn("side") + `","url":"` + chair + `"}}`),
		"a tag that names two keys takes the better": meta("name", "twitter:image", cdn("side")) +
			`<meta name="twitter:image" property="og:image" content="` + chair + `">`,
		"a tag that repeats an attribute keeps the first": `<meta property="og:image" property="og:video" content="` + chair + `" content="` + cdn("side") + `">`,
	}
	for name, head := range cases {
		t.Run(name, func(t *testing.T) { findOn(t, head, chair, nil) })
	}
}

func TestFindTakesNoPictureFromAnythingElse(t *testing.T) {
	tag := ogImage(chair)
	cases := map[string]string{
		"nothing":                         "",
		"an og tag that is not the image": meta("property", "og:image:width", chair) + meta("property", "og:video", chair) + meta("property", "og:url", chair),
		"a key that only starts the same": meta("property", "og:image:secure_url2", chair) + meta("name", "twitter:image0", chair),
		"a key in another attribute":      `<meta itemprop="og:image" content="` + chair + `">`,
		"a meta tag with no content":      `<meta property="og:image">`,
		"a link and an img":               `<link rel="image_src" href="` + chair + `"><img src="` + chair + `">`,
		"a tag inside a comment":          "<!-- " + tag + " -->",
		"a tag inside a script":           "<script>var head = '" + tag + "';</script>",
		"a tag inside a style":            "<style>/* " + tag + " */</style>",
		"a tag inside a textarea":         "<textarea>" + tag + "</textarea>",
		"a tag escaped as text":           "&lt;meta property=&quot;og:image&quot; content=&quot;" + chair + "&quot;&gt;",
		"JSON-LD that is not a Product":   jsonLD(`{"@type":"Article","image":"`+chair+`"}`) + jsonLD(`{"@type":"ProductGroup","image":"`+chair+`"}`),
		"a Product with no image":         jsonLD(`{"@type":"Product","name":"Chair","url":"` + chair + `"}`),
		"a Product with an odd image":     jsonLD(`{"@type":"Product","image":[7,null,true,{"url":7},[["` + chair + `"]]]}`),
		"a Product in plain JSON":         `<script type="application/json">{"@type":"Product","image":"` + chair + `"}</script>`,
		"a Product in an untyped script":  `<script>{"@type":"Product","image":"` + chair + `"}</script>`,
		"a Product nested out of reach":   jsonLD(`{"@type":"WebPage","mainEntity":{"@type":"Product","image":"` + chair + `"}}`),
		"JSON-LD that is not JSON":        jsonLD(`{"@type":"Product","image":"` + chair + `"`),
		"JSON-LD that is a bare value":    jsonLD(`"`+chair+`"`) + jsonLD(`7`) + jsonLD(`null`) + jsonLD(``),
	}
	for name, head := range cases {
		t.Run(name, func(t *testing.T) { findOn(t, head, "", ErrNoImage) })
	}
}

func TestFindResolvesAPictureAgainstThePage(t *testing.T) {
	cases := map[string]string{
		"../img/oak.png":                            shop + "/img/oak.png",
		"/img/oak.png":                              shop + "/img/oak.png",
		"oak.png":                                   shop + "/chairs/oak.png",
		"oak.png?size=large#top":                    shop + "/chairs/oak.png?size=large#top",
		"//cdn.example.com/oak.png":                 "https://cdn.example.com/oak.png",
		"HTTPS://CDN.example.com/a":                 "https://CDN.example.com/a",
		"https://cdn.example.com":                   "https://cdn.example.com",
		"https://cdn.example.com./a":                "https://cdn.example.com./a",
		"https://cdn.example.com:8443/oak.png":      "https://cdn.example.com:8443/oak.png",
		"https://xn--bcher-kva.example/oak.png":     "https://xn--bcher-kva.example/oak.png",
		"https://8.8.8.8/oak.png":                   "https://8.8.8.8/oak.png",
		"https://[2001:4860:4860::8888]/oak.png":    "https://[2001:4860:4860::8888]/oak.png",
		"https://cdn.example.com/a b.png":           "https://cdn.example.com/a%20b.png",
		"https://cdn.example.com/" + longPath(2048): "https://cdn.example.com/" + longPath(2048),
	}
	for candidate, want := range cases {
		findOn(t, ogImage(candidate), want, nil)
	}
}

// longPath is a path that brings an address on cdn.example.com to n bytes.
func longPath(n int) string {
	return strings.Repeat("a", n-len("https://cdn.example.com/"))
}

func TestFindResolvesAPictureAgainstWhereARedirectLed(t *testing.T) {
	w := newWeb(t)
	w.serve("http://shop.test", http.RedirectHandler(shop+"/chairs/oak", http.StatusFound))
	w.serve(shop, webPage(ogImage("../img/oak.png")))
	find(t, w.finder(), "http://shop.test/old/path/to/oak", shop+"/img/oak.png", nil)
}

func TestFindSkipsAPictureThatMayNotBeShown(t *testing.T) {
	candidates := []string{
		"",
		"   ",
		"http://cdn.example.com/oak.png",
		"ftp://cdn.example.com/oak.png",
		"data:image/png;base64,AAAA",
		"javascript:alert(1)",
		"https:cdn.example.com/oak.png",
		"https://",
		"https:///oak.png",
		"https://someone@cdn.example.com/oak.png",
		"https://someone:secret@cdn.example.com/oak.png",
		"https://cdn.example.com/" + longPath(2049),
		"https://cdn.example.com/\x01oak.png",
		"https://cdn example.com/oak.png",
		"https://cdn..example.com/oak.png",
		"https://bücher.example/oak.png",
		"https://127.0.0.1/oak.png",
		"https://10.0.0.8/oak.png",
		"https://169.254.169.254/oak.png",
		"https://192.168.1.1:8443/oak.png",
		"https://[::1]/oak.png",
		"https://[::ffff:8.8.8.8]/oak.png",
		"https://[fd12:3456:789a::1]/oak.png",
		"https://[fe80::1%25en0]/oak.png",
		"https://[2002:808:808::1]/oak.png",
		"https://127.0.0.1./oak.png",
		"https://127.1/oak.png",
		"https://2130706433/oak.png",
		"https://0x7f000001/oak.png",
		"https://0x7f.0.0.1/oak.png",
		"https://example.0x/oak.png",
		"https://１２７.０.０.１/oak.png",
	}
	for _, candidate := range candidates {
		t.Run(candidate, func(t *testing.T) {
			findOn(t, ogImage(candidate), "", ErrNoImage)
			findOn(t, ogImage(candidate)+meta("name", "twitter:image", chair), chair, nil)
			quoted, _ := json.Marshal(candidate)
			findOn(t, jsonLD(`{"@type":"Product","image":[`+string(quoted)+`,"`+chair+`"]}`), chair, nil)
		})
	}
}

func TestFindTakesNoRelativePictureFromAPlainHTTPPage(t *testing.T) {
	w := newWeb(t)
	w.serve("http://shop.test", webPage(ogImage("/img/oak.png")+meta("name", "twitter:image", "//cdn.example.com/oak.png")))
	find(t, w.finder(), "http://shop.test/chairs/oak", "", ErrNoImage)
}
