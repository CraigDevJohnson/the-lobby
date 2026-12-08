package linkimage

import (
	"bufio"
	"compress/gzip"
	"context"
	"crypto/tls"
	"crypto/x509"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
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
		t.Run(link, func(t *testing.T) { refusedAtOnce(t, link) })
	}
}

func TestFindFollowsALinkOnItsSchemesOwnPort(t *testing.T) {
	w := newWeb(t)
	w.serve("http://shop.test", webPage(ogImage(chair)))
	w.serve("http://shop.test.", webPage(ogImage(chair)))
	w.serve(shop, webPage(ogImage(chair)))
	for _, link := range []string{
		"http://shop.test/chair",
		"http://shop.test:80/chair",
		"http://shop.test:/chair",
		"http://shop.test./chair",
		"HTTP://shop.test/chair",
		"https://shop.example.com/chair",
		"https://shop.example.com:443/chair",
	} {
		find(t, w.finder(), link, chair, nil)
	}
}

func TestFindRefusesAnAddressThatIsNotPublic(t *testing.T) {
	// The system is asked where localhost is, so these two wait on its answer.
	for _, link := range []string{"http://localhost/", "https://localhost/"} {
		find(t, New(), link, "", ErrNotPublic)
	}
	links := []string{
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
		t.Run(link, func(t *testing.T) { refusedAtOnce(t, link) })
	}
}

func TestFindRefusesANameThatReadsAsAnAddress(t *testing.T) {
	hosts := []string{"127.1", "2130706433", "0x7f000001", "0X7F000001", "0177.0.0.1", "0x7f.0.0.1", "127.0.0.1.", "shop.test.7", "shop.0x"}
	for _, host := range hosts {
		w := newWeb(t)
		seen := w.serve("http://"+host, webPage(ogImage(chair)))
		find(t, w.finder(), "http://"+host+"/chair", "", ErrNotPublic)
		if len(seen.all()) != 0 {
			t.Errorf("a lookup asked %s for a page", host)
		}
	}
}

func TestFindRefusesANameThatFoldsIntoAnAddress(t *testing.T) {
	dialledAs := map[string]string{
		"１２７.１":      "127.1",
		"０ｘ７ｆ０００００１": "0x7f000001",
		"０１７７.０.０.１": "0177.0.0.1",
		"127。1":      "127.1",
		"127.0.0.1。": "127.0.0.1.",
	}
	for typed, dialled := range dialledAs {
		w := newWeb(t)
		seen := w.serve("http://"+dialled, webPage(ogImage(chair)))
		find(t, w.finder(), "http://"+typed+"/chair", "", ErrNotPublic)
		if len(seen.all()) != 0 {
			t.Errorf("a lookup of %s asked %s for a page", typed, dialled)
		}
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
	w.stand("http://2130706433", b.addr)
	w.stand("http://0x7f.1", b.addr)
	w.stand("http://127.1", b.addr)
	w.serve("http://shop.test", http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		rw.Header().Set("Location", r.URL.Query().Get("to"))
		rw.WriteHeader(http.StatusFound)
	}))
	for _, to := range []string{
		"http://127.0.0.1:" + b.port + "/",
		"http://localhost:" + b.port + "/",
		"http://backstage.test:8080/",
		"https://backstage.test:8443/",
		"http://2130706433/",
		"http://0x7f.1/",
		"http://１２７.１/",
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
	want := http.Header{
		"User-Agent":      {"Mozilla/5.0 (compatible; LinkPreview/1.0)"},
		"Accept":          {"text/html, application/xhtml+xml"},
		"Accept-Encoding": {"gzip"},
		"Connection":      {"close"},
	}
	for _, r := range hops {
		if r.Method != http.MethodGet || r.ContentLength != 0 {
			t.Errorf("%s: %s with a body of %d bytes, want a GET with none", r.URL.Path, r.Method, r.ContentLength)
		}
		if !reflect.DeepEqual(r.Header, want) {
			t.Errorf("%s: sent the headers %v, want only %v", r.URL.Path, r.Header, want)
		}
	}
}

func TestFindAsksForAQueryAsABrowserWritesIt(t *testing.T) {
	asked := map[string]string{
		"http://shop.test/chair?q=oak chair":            "q=oak%20chair",
		"http://shop.test/chair?q=caf\u00e9":            "q=caf%C3%A9",
		`http://shop.test/chair?q="oak"&size=<1>&x='y'`: "q=%22oak%22&size=%3C1%3E&x=%27y%27",
		"http://shop.test/chair?q=oak%20chair&n=1":      "q=oak%20chair&n=1",
		"http://shop.test/moved":                        "q=oak%20chair",
	}
	for link, want := range asked {
		w := newWeb(t)
		seen := w.serve("http://shop.test", http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/moved" {
				rw.Header().Set("Location", "/chair?q=oak chair")
				rw.WriteHeader(http.StatusFound)
				return
			}
			webPage(ogImage(chair)).ServeHTTP(rw, r)
		}))
		find(t, w.finder(), link, chair, nil)
		requests := seen.all()
		if len(requests) == 0 {
			t.Errorf("%s: no request reached the shop", link)
			continue
		}
		if got := requests[len(requests)-1].URL.RawQuery; got != want {
			t.Errorf("%s: asked with the query %q, want %q", link, got, want)
		}
	}
}

func TestFindTrustsNoCertificateItsRootsDoNotVouchFor(t *testing.T) {
	w := newWeb(t)
	seen := w.serve(shop, webPage(ogImage(chair)))
	f := w.finder()
	f.roots = x509.NewCertPool()
	find(t, f, shop+"/chair", "", ErrUnreachable)
	if len(seen.all()) != 0 {
		t.Error("a lookup asked a page whose certificate its roots do not vouch for")
	}
}

func TestFindUsesNoProxyFromTheEnvironment(t *testing.T) {
	w := newWeb(t)
	w.serve("http://shop.test", webPage(ogImage(chair)))
	w.serve(shop, webPage(ogImage(chair)))
	find(t, w.finder(), "http://shop.test/chair", chair, nil)
	find(t, w.finder(), shop+"/chair", chair, nil)
	if !environmentProxy.untouched(t) {
		t.Error("a lookup connected to the environment's proxy")
	}
}

var stall = http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { <-r.Context().Done() })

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

func TestFindGivesUpOnAPageThatStallsForThreeSeconds(t *testing.T) {
	cases := map[string]http.Handler{
		"no answer at all":              stall,
		"a body that trickles":          trickle("<html><head>"),
		"a redirect to a stalling page": http.RedirectHandler("http://slow.test/", http.StatusFound),
	}
	for name, h := range cases {
		t.Run(name, func(t *testing.T) {
			timed(t, func(t *testing.T, w *web) {
				w.serve("http://shop.test", h)
				w.serve("http://slow.test", stall)
				start := time.Now()
				find(t, w.finder(), "http://shop.test/chair", "", ErrUnreachable)
				if took := time.Since(start); took != 3*time.Second {
					t.Errorf("Find gave up after %v, want 3s", took)
				}
			})
		})
	}
}

func TestFindAnswersAtTheFirstOpenGraphPicture(t *testing.T) {
	timed(t, func(t *testing.T, w *web) {
		w.serve("http://shop.test", trickle("<html><head>"+meta("name", "twitter:image", cdn("side"))+ogImage(chair)))
		start := time.Now()
		find(t, w.finder(), "http://shop.test/chair", chair, nil)
		if took := time.Since(start); took != 0 {
			t.Errorf("Find took %v, want 0s: it waited for more of the page", took)
		}
	})
}

func TestFindAnswersAsSoonAsThePageDoes(t *testing.T) {
	cases := []struct {
		name    string
		page    http.Handler
		want    string
		wantErr error
	}{
		{"a whole page with a picture", webPage(meta("name", "twitter:image", chair)), chair, nil},
		{"a whole page with no picture", webPage(""), "", ErrNoImage},
		{"an answer that is not a page", http.NotFoundHandler(), "", ErrRefused},
		{"a redirect to a page", http.RedirectHandler("http://next.test/chair", http.StatusFound), chair, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			timed(t, func(t *testing.T, w *web) {
				w.serve("http://shop.test", c.page)
				w.serve("http://next.test", webPage(ogImage(chair)))
				start := time.Now()
				find(t, w.finder(), "http://shop.test/chair", c.want, c.wantErr)
				if took := time.Since(start); took != 0 {
					t.Errorf("Find took %v, want 0s", took)
				}
			})
		})
	}
}

func cut(head string) http.Handler {
	return http.HandlerFunc(func(rw http.ResponseWriter, _ *http.Request) {
		rw.Header().Set("Content-Type", "text/html")
		rw.Header().Set("Content-Length", strconv.Itoa(len(head)+1))
		io.WriteString(rw, head)
	})
}

func TestFindKeepsThePictureOfAPageThatStops(t *testing.T) {
	head := "<html><head>" + meta("name", "twitter:image", chair)
	cases := []struct {
		name    string
		page    http.Handler
		want    string
		wantErr error
		after   time.Duration
	}{
		{"a stall after the picture", trickle(head), chair, nil, 3 * time.Second},
		{"a stall inside the next tag", trickle(head + `<meta property="og:image" content="` + cdn("side")), chair, nil, 3 * time.Second},
		{"a connection cut after the picture", cut(head), chair, nil, 0},
		{"a connection cut inside the picture's tag", cut(`<html><head><meta name="twitter:image" content="` + chair), "", ErrUnreachable, 0},
		{"a connection cut before any picture", cut("<html><head>"), "", ErrUnreachable, 0},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			timed(t, func(t *testing.T, w *web) {
				w.serve("http://shop.test", c.page)
				start := time.Now()
				find(t, w.finder(), "http://shop.test/chair", c.want, c.wantErr)
				if took := time.Since(start); took != c.after {
					t.Errorf("Find took %v, want %v", took, c.after)
				}
			})
		})
	}
}

func TestFindGivesUpWhenItsCallerDoes(t *testing.T) {
	timed(t, func(t *testing.T, w *web) {
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		seen := w.serve("http://shop.test", http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
			cancel()
			<-r.Context().Done()
		}))
		start := time.Now()
		if got, err := w.finder().Find(ctx, "http://shop.test/chair"); got != "" || err != ErrUnreachable {
			t.Errorf("Find = %q, %v; want ErrUnreachable", got, err)
		}
		if took := time.Since(start); took != 0 {
			t.Errorf("Find went on for %v after its caller gave up", took)
		}
		if n := len(seen.all()); n != 1 {
			t.Errorf("the page was asked %d times, want 1: the caller is to give up with a request out", n)
		}
	})
}

// Each of the four answers comes within three seconds, and the four together
// do not.
func TestFindSpendsOnePatienceAcrossItsRedirects(t *testing.T) {
	timed(t, func(t *testing.T, w *web) {
		w.serve("http://shop.test", http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
			time.Sleep(800 * time.Millisecond)
			if n, _ := strconv.Atoi(r.URL.Path[1:]); n < 3 {
				http.Redirect(rw, r, "/"+strconv.Itoa(n+1), http.StatusFound)
				return
			}
			webPage(ogImage(chair)).ServeHTTP(rw, r)
		}))
		start := time.Now()
		find(t, w.finder(), "http://shop.test/0", "", ErrUnreachable)
		if took := time.Since(start); took != 3*time.Second {
			t.Errorf("Find gave up after %v, want 3s", took)
		}
	})
}

func TestFindLeavesNothingOpenWhenItEnds(t *testing.T) {
	for ending, givesUp := range map[string]bool{"its time runs out": false, "its caller gives up": true} {
		after := 3 * time.Second
		if givesUp {
			after = 0
		}
		t.Run("a dial that never connects, and "+ending, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				stopped := false
				testOver := make(chan struct{})
				defer close(testOver)
				f := newFinder(func(dial context.Context, _, _ string) (net.Conn, error) {
					if givesUp {
						cancel()
					}
					select {
					case <-dial.Done():
						stopped = true
					case <-testOver:
					}
					return nil, net.ErrClosed
				}, nil)
				start := time.Now()
				if got, err := f.Find(ctx, "http://shop.test/chair"); got != "" || err != ErrUnreachable {
					t.Errorf("Find = %q, %v; want ErrUnreachable", got, err)
				}
				if took := time.Since(start); took != after {
					t.Errorf("Find took %v, want %v", took, after)
				}
				synctest.Wait()
				if !stopped {
					t.Error("the dial was still waiting after the lookup ended")
				}
			})
		})

		t.Run("a handshake that stalls, and "+ending, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				hungUp := false
				f := newFinder(func(context.Context, string, string) (net.Conn, error) {
					near, far := net.Pipe()
					t.Cleanup(func() { far.Close() })
					go func() {
						// The handshake is under way once its first byte is here.
						far.Read(make([]byte, 1))
						if givesUp {
							cancel()
						}
						io.Copy(io.Discard, far)
						hungUp = true
					}()
					return near, nil
				}, nil)
				start := time.Now()
				if got, err := f.Find(ctx, "https://slow.example.com/chair"); got != "" || err != ErrUnreachable {
					t.Errorf("Find = %q, %v; want ErrUnreachable", got, err)
				}
				if took := time.Since(start); took != after {
					t.Errorf("Find took %v, want %v", took, after)
				}
				synctest.Wait()
				if !hungUp {
					t.Error("the connection was still open after the lookup ended")
				}
			})
		})

		t.Run("a dial that connects too late, and "+ending, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				stopped, hungUp := false, false
				testOver := make(chan struct{})
				defer close(testOver)
				f := newFinder(func(dial context.Context, _, _ string) (net.Conn, error) {
					if givesUp {
						cancel()
					}
					select {
					case <-dial.Done():
						stopped = true
					case <-testOver:
						return nil, net.ErrClosed
					}
					near, far := net.Pipe()
					t.Cleanup(func() { far.Close() })
					go func() {
						io.Copy(io.Discard, far)
						hungUp = true
					}()
					return near, nil
				}, nil)
				start := time.Now()
				if got, err := f.Find(ctx, "https://slow.example.com/chair"); got != "" || err != ErrUnreachable {
					t.Errorf("Find = %q, %v; want ErrUnreachable", got, err)
				}
				if took := time.Since(start); took != after {
					t.Errorf("Find took %v, want %v", took, after)
				}
				synctest.Wait()
				switch {
				case !stopped:
					t.Error("the dial was still waiting after the lookup ended")
				case !hungUp:
					t.Error("the connection was still open after the lookup ended")
				}
			})
		})
	}
}

func TestFindLeavesOnTimeWhenThePeerStopsReading(t *testing.T) {
	lent := httptest.NewTLSServer(nil)
	lent.Close()
	roots := x509.NewCertPool()
	roots.AddCert(lent.Certificate())
	peer := &tls.Config{Certificates: lent.TLS.Certificates}

	synctest.Test(t, func(t *testing.T) {
		// A pipe holds nothing, so once the far side stops reading, a write
		// to it waits. A full send buffer does the same.
		reached := false
		f := newFinder(func(context.Context, string, string) (net.Conn, error) {
			near, far := net.Pipe()
			t.Cleanup(func() { far.Close() })
			go func() {
				_, err := http.ReadRequest(bufio.NewReader(tls.Server(far, peer)))
				reached = err == nil
			}()
			return near, nil
		}, roots)
		start := time.Now()
		find(t, f, "https://shop.example.com/chair", "", ErrUnreachable)
		if took := time.Since(start); took != 3*time.Second {
			t.Errorf("Find took %v, want 3s: closing the connection waited on a peer that reads nothing", took)
		}
		synctest.Wait()
		if !reached {
			t.Error("the request never reached the peer, so no goodbye was tried")
		}
	})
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
	const maxPage = 512 << 10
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
		{"a better picture comes after the last byte read", document(meta("name", "twitter:image", cdn("side")) + spaces(maxPage) + tag), cdn("side"), nil},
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

func hollow(wire int, then string) http.Handler {
	return http.HandlerFunc(func(rw http.ResponseWriter, _ *http.Request) {
		rw.Header().Set("Content-Type", "text/html")
		rw.Header().Set("Content-Encoding", "gzip")
		sent := &tally{to: rw}
		z := gzip.NewWriter(sent)
		for sent.bytes < wire {
			if z.Flush() != nil {
				return
			}
		}
		io.WriteString(z, then)
		z.Close()
	})
}

type tally struct {
	to    io.Writer
	bytes int
}

func (c *tally) Write(p []byte) (int, error) {
	n, err := c.to.Write(p)
	c.bytes += n
	return n, err
}

func TestFindCapsTheBytesOfOneAnswer(t *testing.T) {
	cases := []struct {
		name    string
		page    http.Handler
		want    string
		wantErr error
	}{
		{"half a megabyte spent on nothing", hollow(512<<10, ogImage(chair)), chair, nil},
		{"a megabyte spent on nothing", hollow(1<<20, ogImage(chair)), "", ErrUnreachable},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := newWeb(t)
			w.serve("http://shop.test", c.page)
			find(t, w.finder(), "http://shop.test/chair", c.want, c.wantErr)
		})
	}
}

func TestFindReadsNoMoreThanItsCapFromOneConnection(t *testing.T) {
	w := newWeb(t)
	w.serve("http://shop.test", hollow(1<<20, ogImage(chair)))
	var read atomic.Int64
	f := patient(newFinder(func(ctx context.Context, network, addr string) (net.Conn, error) {
		conn, err := w.dial(ctx, network, addr)
		if err != nil {
			return nil, err
		}
		return &thousands{Conn: conn, read: &read}, nil
	}, w.roots))
	find(t, f, "http://shop.test/chair", "", ErrUnreachable)
	if got := read.Load(); got > maxWire {
		t.Errorf("the lookup read %d bytes from one connection, which is %d over its cap", got, got-maxWire)
	}
}

// thousands gives a connection's bytes a thousand at a time, so the read that
// reaches a cap is offered more bytes than the cap has left.
type thousands struct {
	net.Conn
	read *atomic.Int64
}

func (c *thousands) Read(p []byte) (int, error) {
	n, err := io.ReadFull(c.Conn, p[:min(len(p), 1000)])
	c.read.Add(int64(n))
	return n, err
}

func TestFindCapsTheResponseHeaders(t *testing.T) {
	cases := []struct {
		bytes   int
		want    string
		wantErr error
	}{
		{48 << 10, chair, nil},
		{96 << 10, "", ErrUnreachable},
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
		{"XHTML with a letter from outside ASCII", 200, "appl\u0130cation/xhtml+xml", ErrRefused},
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
