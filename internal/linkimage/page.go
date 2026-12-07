package linkimage

import (
	"io"
	"net/netip"
	"net/url"
	"slices"
	"strings"

	"golang.org/x/net/html"
)

// maxAddress is the most bytes a picture's address may have. It matches
// the limit Wish Lists puts on a link.
const maxAddress = 2048

// The meta keys that name a page's picture, best first. A Product's image
// in JSON-LD ranks after them all, and unranked is anything else.
var metaKeys = []string{"og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"}

var (
	productRank = len(metaKeys)
	unranked    = productRank + 1
)

// pictureIn reads the page at address page from r and answers the best
// picture it names, or ErrNoImage, or the error that stopped the reading.
//
// It reads tags as they arrive and keeps only the best picture so far, so
// it holds no more of the page than the tag in hand.
func pictureIn(r io.Reader, page *url.URL) (string, error) {
	best := choice{page: page, rank: unranked}
	z := html.NewTokenizer(r)
	for {
		switch z.Next() {
		case html.ErrorToken:
			switch {
			case z.Err() != io.EOF:
				return "", z.Err()
			case best.picture == "":
				return "", ErrNoImage
			}
			return best.picture, nil
		case html.StartTagToken, html.SelfClosingTagToken:
			switch name, _ := z.TagName(); string(name) {
			case "meta":
				a := attributes(z)
				best.offer(min(metaRank(a["property"]), metaRank(a["name"])), a["content"])
			case "script":
				if mediaType(attributes(z)["type"]) == "application/ld+json" && z.Next() == html.TextToken {
					for _, image := range productImages(z.Text()) {
						best.offer(productRank, image)
					}
				}
			}
		}
	}
}

// attributes reads the attributes of the tag in hand. Where a tag repeats
// an attribute, the first stands, as it does in a browser.
func attributes(z *html.Tokenizer) map[string]string {
	attrs := map[string]string{}
	for {
		key, val, more := z.TagAttr()
		if _, seen := attrs[string(key)]; !seen {
			attrs[string(key)] = string(val)
		}
		if !more {
			return attrs
		}
	}
}

func metaRank(key string) int {
	if i := slices.Index(metaKeys, strings.ToLower(strings.TrimSpace(key))); i >= 0 {
		return i
	}
	return unranked
}

// choice is the best picture a page has named so far.
type choice struct {
	page    *url.URL
	rank    int
	picture string
}

// offer takes candidate when it outranks the picture held and may be shown.
// Of two with one rank, the page's first stays.
func (c *choice) offer(rank int, candidate string) {
	if rank >= c.rank {
		return
	}
	if picture, ok := pictureAddress(c.page, candidate); ok {
		c.rank, c.picture = rank, picture
	}
}

// pictureAddress resolves candidate against the address of the page that
// named it, and reports whether the result may be shown: an https address
// with a public host, no user info, and at most maxAddress bytes.
func pictureAddress(page *url.URL, candidate string) (string, bool) {
	candidate = strings.TrimSpace(candidate)
	if candidate == "" {
		return "", false
	}
	u, err := page.Parse(candidate)
	if err != nil || u.Scheme != "https" || u.User != nil || !publicHost(u.Hostname()) {
		return "", false
	}
	address := u.String()
	return address, len(address) <= maxAddress
}

// publicHost reports whether a browser would take host to the public
// internet. No connection is made to a picture's host here, so its
// spelling is all there is to judge: a public address, or a name that is
// not an address in disguise. Browsers read a name whose last label is a
// number, such as 127.1 or 0x7f000001, as an IPv4 address, and fold
// characters outside ASCII into ones inside it, so neither counts.
func publicHost(host string) bool {
	if a, err := netip.ParseAddr(host); err == nil {
		return public(a)
	}
	labels := strings.Split(strings.TrimSuffix(host, "."), ".")
	for _, label := range labels {
		if label == "" || strings.Trim(strings.ToLower(label), "abcdefghijklmnopqrstuvwxyz0123456789-_") != "" {
			return false
		}
	}
	return !number(labels[len(labels)-1])
}

// number reports whether a browser reads label as a number: decimal
// digits, or 0x and hex digits.
func number(label string) bool {
	digits := "0123456789"
	if hex, ok := strings.CutPrefix(strings.ToLower(label), "0x"); ok {
		label, digits = hex, "0123456789abcdef"
	}
	return strings.Trim(label, digits) == ""
}
