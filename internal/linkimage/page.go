package linkimage

import (
	"io"
	"net/url"
	"strings"

	"golang.org/x/net/html"
)

const maxAddress = 2048

type rank int

const (
	openGraph rank = iota
	twitterCard
	product
	unranked
)

func (r rank) outranks(other rank) bool { return r < other }

var metaKeys = map[string]rank{
	"og:image":            openGraph,
	"og:image:url":        openGraph,
	"og:image:secure_url": openGraph,
	"twitter:image":       twitterCard,
	"twitter:image:src":   twitterCard,
}

func pictureIn(r io.Reader, page *url.URL) (string, error) {
	best := choice{page: page, rank: unranked}
	z := html.NewTokenizer(r)
	for {
		switch z.Next() {
		case html.ErrorToken:
			switch {
			case best.picture != "":
				return best.picture, nil
			case z.Err() == io.EOF:
				return "", ErrNoImage
			}
			return "", z.Err()
		case html.StartTagToken, html.SelfClosingTagToken:
			switch name, _ := z.TagName(); string(name) {
			case "meta":
				a := attributes(z)
				best.offer(metaRank(a["property"]), a["content"])
				best.offer(metaRank(a["name"]), a["content"])
				if best.rank == openGraph {
					return best.picture, nil
				}
			case "script":
				if mediaType(attributes(z)["type"]) == "application/ld+json" && z.Next() == html.TextToken {
					for _, image := range productImages(z.Text()) {
						best.offer(product, image)
					}
				}
			}
		}
	}
}

// attributes reads the attributes of the tag in hand. Where a tag repeats
// an attribute, the tokenizer has kept the first, as a browser does.
func attributes(z *html.Tokenizer) map[string]string {
	attrs := map[string]string{}
	for {
		key, val, more := z.TagAttr()
		attrs[string(key)] = string(val)
		if !more {
			return attrs
		}
	}
}

func metaRank(key string) rank {
	if rank, ok := metaKeys[lower(strings.TrimSpace(key))]; ok {
		return rank
	}
	return unranked
}

type choice struct {
	page    *url.URL
	rank    rank
	picture string
}

func (c *choice) offer(as rank, candidate string) {
	if !as.outranks(c.rank) {
		return
	}
	if picture, ok := pictureAddress(c.page, candidate); ok {
		c.rank, c.picture = as, picture
	}
}

func pictureAddress(page *url.URL, candidate string) (string, bool) {
	candidate = strings.TrimSpace(candidate)
	if candidate == "" {
		return "", false
	}
	u, err := page.Parse(candidate)
	if err != nil || u.Scheme != "https" || !webAddress(u) || !publicHost(u.Hostname()) {
		return "", false
	}
	u.RawQuery = browserQuery(u.RawQuery)
	address := u.String()
	// The url package takes a host in a scheme-relative address that it
	// refuses in a whole one, so an address is kept only if it reads back.
	if _, err := url.Parse(address); err != nil {
		return "", false
	}
	return address, len(address) <= maxAddress
}

// browserQuery percent-encodes the bytes of a query that a browser encodes
// before it asks. A picture's address is then kept as a browser sends it,
// with no double quote, angle bracket or space for a careless reader to
// trip on, and a lookup asks for a link as a browser would. The url package
// already writes the rest of an address this way.
func browserQuery(query string) string {
	const hex = "0123456789ABCDEF"
	var b strings.Builder
	for _, c := range []byte(query) {
		if c <= ' ' || c >= 0x7f || strings.IndexByte(`"'<>`, c) >= 0 {
			b.Write([]byte{'%', hex[c>>4], hex[c&0xf]})
		} else {
			b.WriteByte(c)
		}
	}
	return b.String()
}
