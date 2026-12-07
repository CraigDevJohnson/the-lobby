package linkimage

import (
	"compress/gzip"
	"context"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"
)

const (
	shop  = "https://shop.example.com"
	chair = "https://cdn.example.com/chair.png"
)

func TestFindRefusesWhatIsNotAPlainWebLink(t *testing.T) {
	links := []string{
		"",
		"shop.test",
		"/chair",
		"//shop.test/chair",
		"ftp://shop.test/chair",
		"file:///etc/passwd",
		"javascript:alert(1)",
		"data:text/html,<p>chair</p>",
		"mailto:someone@shop.test",
		"http:shop.test",
		"http://",
		"https:///chair",
		"http://:80/chair",
		"https://someone@shop.test/chair",
		"https://someone:secret@shop.test/chair",
		"http://shop.test:8080/chair",
		"http://shop.test:443/chair",
		"https://shop.test:80/chair",
		"https://shop.test:8443/chair",
		"http://shop .test/chair",
		"http://[::1",
		"https://shop.test/\x7f",
	}
	for _, link := range links {
		find(t, New(), link, "", ErrNotPublic)
	}
}

func TestFindFollowsALinkOnItsSchemesOwnPort(t *testing.T) {
	w := newWeb(t)
	w.serve("http://shop.test", webPage(ogImage(chair)))
	w.serve(shop, webPage(ogImage(chair)))
	for _, link := range []string{
		"http://shop.test/chair",
		"http://shop.test:80/chair",
		"HTTP://shop.test/chair",
		"https://shop.example.com/chair",
		"https://shop.example.com:443/chair",
	} {
		find(t, w.finder(), link, chair, nil)
	}
}

// TestPublic holds the full list of ranges.

func TestFindRefusesAnAddressThatIsNotPublic(t *testing.T) {
	links := []string{
		"http://localhost/",
		"https://localhost/",
		"http://127.0.0.1/",
		"http://127.1.2.3/",
		"http://0.0.0.0/",
		"http://10.0.0.8/",
		"http://100.64.0.1/",
		"http://169.254.169.254/latest/meta-data/",
		"http://172.16.0.1/",
		"http://192.168.1.1/",
		"http://192.0.2.1/",
		"http://198.18.0.1/",
		"http://224.0.0.1/",
		"http://255.255.255.255/",
		"http://[::1]/",
		"http://[::]/",
		"http://[::ffff:127.0.0.1]/",
		"http://[::ffff:10.0.0.8]/",
		"http://[::127.0.0.1]/",
		"http://[64:ff9b::7f00:1]/",
		"http://[2002:7f00:1::1]/",
		"http://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/",
		"http://[2001:db8::1]/",
		"http://[100::1]/",
		"http://[fd12:3456:789a::1]/",
		"http://[fe80::1]/",
		"http://[ff02::1]/",
	}
	for _, link := range links {
		find(t, New(), link, "", ErrNotPublic)
	}
}

func TestFindLeavesALoopbackListenerAlone(t *testing.T) {
	b := newBystander(t, "tcp4", "127.0.0.1:0")
	for _, host := range []string{"127.0.0.1", "localhost", "[::ffff:127.0.0.1]"} {
		find(t, New(), "http://"+host+":"+b.port+"/chair", "", ErrNotPublic)
		find(t, New(), "https://"+host+":"+b.port+"/chair", "", ErrNotPublic)
	}
	if !b.untouched(t) {
		t.Error("a lookup connected to the loopback listener")
	}
}

func TestFindHoldsEveryRedirectToTheSameRules(t *testing.T) {
	b := newBystander(t, "tcp4", "127.0.0.1:0")
	w := newWeb(t)
	w.stand("http://backstage.test:8080", b.addr)
	w.stand("https://backstage.test:8443", b.addr)
	w.serve("http://shop.test", http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		rw.Header().Set("Location", r.URL.Query().Get("to"))
		rw.WriteHeader(http.StatusFound)
	}))
	for _, to := range []string{
		"http://127.0.0.1:" + b.port + "/",
		"http://localhost:" + b.port + "/",
		"http://backstage.test:8080/",
		"https://backstage.test:8443/",
		"http://localhost/",
		"http://127.0.0.1/",
		"http://[::1]/",
		"http://10.0.0.8/",
		"http://169.254.169.254/latest/meta-data/",
		"https://someone:secret@shop.example.com/",
		"ftp://shop.test/chair",
		"file:///etc/passwd",
		"http://shop .test/",
	} {
		find(t, w.finder(), "http://shop.test/?to="+url.QueryEscape(to), "", ErrNotPublic)
	}
	if !b.untouched(t) {
		t.Error("a redirect led a lookup to the loopback listener")
	}
}

func TestFindSendsABareGetOnEveryHop(t *testing.T) {
	w := newWeb(t)
	crumb := func(rw http.ResponseWriter) {
		http.SetCookie(rw, &http.Cookie{Name: "visitor", Value: "1", Path: "/"})
	}
	first := w.serve("http://shop.test", http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		crumb(rw)
		if r.URL.Path == "/start" {
			http.Redirect(rw, r, "/again", http.StatusFound)
			return
		}
		http.Redirect(rw, r, shop+"/chair", http.StatusTemporaryRedirect)
	}))
	last := w.serve(shop, http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		crumb(rw)
		webPage(ogImage(chair)).ServeHTTP(rw, r)
	}))

	f := w.finder()
	find(t, f, "http://shop.test/start", chair, nil)
	find(t, f, "http://shop.test/start", chair, nil)

	hops := append(first.all(), last.all()...)
	if len(hops) != 6 {
		t.Fatalf("two lookups made %d requests, want 6", len(hops))
	}
	for _, r := range hops {
		if r.Method != http.MethodGet {
			t.Errorf("%s: method %s, want GET", r.URL.Path, r.Method)
		}
		for _, name := range []string{"Cookie", "Authorization", "Proxy-Authorization", "Referer"} {
			if _, sent := r.Header[name]; sent {
				t.Errorf("%s: sent a %s header", r.URL.Path, name)
			}
		}
		if got, want := r.Header.Get("User-Agent"), "Mozilla/5.0 (compatible; TheLobby-LinkPreview/1.0)"; got != want {
			t.Errorf("%s: User-Agent %q, want %q", r.URL.Path, got, want)
		}
	}
}

// TestMain points the environment's proxy settings at a listener.
func TestFindUsesNoProxyFromTheEnvironment(t *testing.T) {
	w := newWeb(t)
	w.serve("http://shop.test", webPage(ogImage(chair)))
	w.serve(shop, webPage(ogImage(chair)))
	find(t, w.finder(), "http://shop.test/chair", chair, nil)
	find(t, w.finder(), shop+"/chair", chair, nil)
	if !proxy.untouched(t) {
		t.Error("a lookup connected to the environment's proxy")
	}
}

// stall answers nothing for as long as it is asked.
var stall = http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { <-r.Context().Done() })

// trickle sends head at once, then a byte at a time for as long as it is
// asked.
func trickle(head string) http.Handler {
	return http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		rw.Header().Set("Content-Type", "text/html")
		io.WriteString(rw, head)
		tick := time.NewTicker(time.Millisecond)
		defer tick.Stop()
		for {
			rw.(http.Flusher).Flush()
			select {
			case <-r.Context().Done():
				return
			case <-tick.C:
				io.WriteString(rw, " ")
			}
		}
	})
}

func TestFindGivesUpOnAPageThatStalls(t *testing.T) {
	cases := map[string]http.Handler{
		"no answer at all":              stall,
		"a body that trickles":          trickle("<html><head>"),
		"a trickle after the picture":   trickle("<html><head>" + ogImage(chair) + "</head>"),
		"a redirect to a stalling page": http.RedirectHandler("http://slow.test/", http.StatusFound),
	}
	for name, h := range cases {
		t.Run(name, func(t *testing.T) {
			w := newWeb(t)
			w.serve("http://shop.test", h)
			w.serve("http://slow.test", stall)
			f := w.finder()
			f.patience = 100 * time.Millisecond
			find(t, f, "http://shop.test/chair", "", ErrUnreachable)
		})
	}
}

func TestFindGivesUpWithinThreeSeconds(t *testing.T) {
	if testing.Short() {
		t.Skip("waits three seconds")
	}
	t.Parallel()
	w := newWeb(t)
	w.serve("http://shop.test", trickle("<html><head>"))
	start := time.Now()
	find(t, w.finder(), "http://shop.test/chair", "", ErrUnreachable)
	if took := time.Since(start); took > 3*time.Second+time.Second/2 {
		t.Errorf("Find took %v, want 3s at most", took)
	}
}

func TestFindGivesUpWhenItsCallerDoes(t *testing.T) {
	w := newWeb(t)
	w.serve("http://shop.test", stall)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if got, err := w.finder().Find(ctx, "http://shop.test/chair"); got != "" || err != ErrUnreachable {
		t.Errorf("Find = %q, %v; want ErrUnreachable", got, err)
	}
}

func TestFindFollowsAtMostThreeRedirects(t *testing.T) {
	cases := []struct {
		redirects int
		want      string
		wantErr   error
	}{
		{0, chair, nil},
		{3, chair, nil},
		{4, "", ErrUnreachable},
		{1000, "", ErrUnreachable},
	}
	for _, c := range cases {
		t.Run(strconv.Itoa(c.redirects), func(t *testing.T) {
			w := newWeb(t)
			seen := w.serve("http://shop.test", http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
				if n, _ := strconv.Atoi(r.URL.Path[1:]); n < c.redirects {
					http.Redirect(rw, r, "/"+strconv.Itoa(n+1), http.StatusMovedPermanently)
					return
				}
				webPage(ogImage(chair)).ServeHTTP(rw, r)
			}))
			find(t, w.finder(), "http://shop.test/0", c.want, c.wantErr)
			if got, want := len(seen.all()), min(c.redirects, 3)+1; got != want {
				t.Errorf("made %d requests, want %d", got, want)
			}
		})
	}
}

func TestFindFollowsEachKindOfRedirect(t *testing.T) {
	for _, status := range []int{301, 302, 303, 307, 308} {
		w := newWeb(t)
		w.serve("http://shop.test", http.RedirectHandler(shop+"/chair", status))
		w.serve(shop, webPage(ogImage(chair)))
		find(t, w.finder(), "http://shop.test/old", chair, nil)
	}
}

// endless sends head, then padding for as long as it is asked.
func endless(head string) http.Handler {
	padding := strings.Repeat("<p>padding</p>\n", 4096)
	return http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		rw.Header().Set("Content-Type", "text/html")
		io.WriteString(rw, head)
		for r.Context().Err() == nil {
			if _, err := io.WriteString(rw, padding); err != nil {
				return
			}
		}
	})
}

// gzipped answers body as compressed HTML.
func gzipped(body string) http.Handler {
	return http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		if !strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
			http.Error(rw, "gzip only", http.StatusNotAcceptable)
			return
		}
		rw.Header().Set("Content-Type", "text/html")
		rw.Header().Set("Content-Encoding", "gzip")
		z := gzip.NewWriter(rw)
		io.WriteString(z, body)
		z.Close()
	})
}

func TestFindReadsTheFirstHalfMegabyteOfAPage(t *testing.T) {
	tag := ogImage(chair)
	spaces := func(n int) string { return strings.Repeat(" ", n) }
	cases := []struct {
		name    string
		page    http.Handler
		want    string
		wantErr error
	}{
		{"the picture ends on the last byte read", document(spaces(maxPage-len(tag)) + tag + spaces(maxPage)), chair, nil},
		{"the picture is cut by one byte", document(spaces(maxPage-len(tag)+1) + tag), "", ErrNoImage},
		{"the picture comes after the last byte read", document(spaces(maxPage) + tag), "", ErrNoImage},
		{"a page with no end, picture first", endless(tag), chair, nil},
		{"a page with no end and no picture", endless(""), "", ErrNoImage},
		{"compressed, picture ends on the last byte read", gzipped(spaces(maxPage-len(tag)) + tag + spaces(8*maxPage)), chair, nil},
		{"compressed, picture after the last byte read", gzipped(spaces(maxPage) + tag), "", ErrNoImage},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := newWeb(t)
			w.serve("http://shop.test", c.page)
			find(t, w.finder(), "http://shop.test/chair", c.want, c.wantErr)
		})
	}
}

func TestFindCapsTheResponseHeaders(t *testing.T) {
	cases := []struct {
		bytes   int
		want    string
		wantErr error
	}{
		{maxHeaders / 4, chair, nil},
		{maxHeaders * 4, "", ErrUnreachable},
	}
	for _, c := range cases {
		w := newWeb(t)
		w.serve("http://shop.test", http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
			rw.Header().Set("X-Padding", strings.Repeat("x", c.bytes))
			webPage(ogImage(chair)).ServeHTTP(rw, r)
		}))
		find(t, w.finder(), "http://shop.test/chair", c.want, c.wantErr)
	}
}

func TestFindGivesUpWhenNothingAnswers(t *testing.T) {
	w := newWeb(t)
	b := newBystander(t, "tcp4", "127.0.0.1:0")
	w.stand("http://gone.test", b.addr)
	w.stand("https://gone.example.com", b.addr)
	find(t, w.finder(), "http://gone.test/chair", "", ErrUnreachable)
	find(t, w.finder(), "https://gone.example.com/chair", "", ErrUnreachable)
}

func TestFindReadsOnlyAWebPageAnsweredOK(t *testing.T) {
	cases := []struct {
		name        string
		status      int
		contentType string
		wantErr     error
	}{
		{"a page", 200, "text/html; charset=utf-8", nil},
		{"a page with no charset", 200, "text/html", nil},
		{"a page in capitals", 200, "Text/HTML;charset=UTF-8", nil},
		{"an XHTML page", 200, "application/xhtml+xml", nil},
		{"created", 201, "text/html", ErrRefused},
		{"partial content", 206, "text/html", ErrRefused},
		{"multiple choices", 300, "text/html", ErrRefused},
		{"a redirect to nowhere", 302, "text/html", ErrRefused},
		{"not modified", 304, "text/html", ErrRefused},
		{"forbidden", 403, "text/html", ErrRefused},
		{"not found", 404, "text/html", ErrRefused},
		{"server error", 500, "text/html", ErrRefused},
		{"unavailable", 503, "text/html", ErrRefused},
		{"no content type", 200, "", ErrRefused},
		{"plain text", 200, "text/plain", ErrRefused},
		{"JSON", 200, "application/json", ErrRefused},
		{"XML", 200, "application/xml", ErrRefused},
		{"a picture", 200, "image/png", ErrRefused},
		{"a download", 200, "application/octet-stream", ErrRefused},
		{"nearly HTML", 200, "text/htmlx", ErrRefused},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := newWeb(t)
			w.serve("http://shop.test", http.HandlerFunc(func(rw http.ResponseWriter, _ *http.Request) {
				rw.Header()["Content-Type"] = nil
				if c.contentType != "" {
					rw.Header().Set("Content-Type", c.contentType)
				}
				rw.WriteHeader(c.status)
				io.WriteString(rw, "<html><head>"+ogImage(chair)+"</head></html>")
			}))
			want := chair
			if c.wantErr != nil {
				want = ""
			}
			find(t, w.finder(), "http://shop.test/chair", want, c.wantErr)
		})
	}
}
