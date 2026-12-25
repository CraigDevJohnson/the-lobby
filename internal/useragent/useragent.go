// Package useragent reads which kind of device and which browser sent a
// request, from the browser's own description of itself, its User-Agent.
// Your devices names a Member's sign-ins with it (ADR 0021).
//
// It says a system and a browser from a short list and nothing finer, because
// browsers no longer say it: Safari names no iPhone model, and Chrome on
// Android sends one fixed model and version. An iPad's Safari calls itself a
// Mac unless it is asked not to, so it reads as one.
package useragent

import "strings"

// System is the kind of device, in the words Your devices shows. Empty is one
// the list doesn't cover.
type System string

const (
	IPhone     System = "iPhone"
	IPad       System = "iPad"
	Mac        System = "Mac"
	Windows    System = "Windows"
	Android    System = "Android"
	Chromebook System = "Chromebook"
	Linux      System = "Linux"
)

// Browser is the browser, in the words Your devices shows. Empty is one the
// list doesn't cover.
type Browser string

const (
	Safari          Browser = "Safari"
	Chrome          Browser = "Chrome"
	Firefox         Browser = "Firefox"
	Edge            Browser = "Edge"
	SamsungInternet Browser = "Samsung Internet"
	Opera           Browser = "Opera"
	// HomeScreenApp is the site opened from an iPhone's or iPad's Home Screen,
	// which keeps its own cookies and so its own Sign-in session.
	HomeScreenApp Browser = "Home Screen app"
)

// Device is what a User-Agent says sent it. Either part may be empty.
type Device struct {
	System  System
	Browser Browser
}

// entry reads a User-Agent that holds token as value.
type entry[V any] struct {
	token string
	value V
}

// The first entry whose token a User-Agent holds decides, so a more exact
// token stands above one that others send too.
var systems = []entry[System]{
	{"iPhone", IPhone},
	{"iPad", IPad},
	{"Android", Android}, // these say Linux too
	{"CrOS", Chromebook},
	{"Windows", Windows},
	{"Macintosh", Mac},
	{"Linux", Linux},
}

// Nearly every browser says Safari, and most say Chrome, beside its own name.
var browsers = []entry[Browser]{
	{"Edg/", Edge},
	{"EdgA/", Edge},   // Android
	{"EdgiOS/", Edge}, // iPhone and iPad
	{"OPR/", Opera},
	{"OPT/", Opera},   // iPhone and iPad
	{"OPX/", Opera},   // Opera GX on them
	{"OPiOS/", Opera}, // and before OPT
	{"SamsungBrowser/", SamsungInternet},
	{"Firefox/", Firefox},
	{"FxiOS/", Firefox}, // iPhone and iPad
	{"Chrome/", Chrome},
	{"CriOS/", Chrome}, // iPhone and iPad
	{"Safari/", Safari},
	// An iPhone or iPad says Mobile/ and a build. With none of the names above
	// it is the site's own window from the Home Screen, or another app showing
	// the site inside itself, which says the same. Parse keeps it for those
	// two systems alone.
	{"Mobile/", HomeScreenApp},
}

// Parse reads a User-Agent. What it doesn't know it leaves empty.
func Parse(userAgent string) Device {
	d := Device{System: first(systems, userAgent), Browser: first(browsers, userAgent)}
	if d.Browser == HomeScreenApp && d.System != IPhone && d.System != IPad {
		d.Browser = ""
	}
	return d
}

func first[V any](table []entry[V], userAgent string) (unknown V) {
	for _, e := range table {
		if strings.Contains(userAgent, e.token) {
			return e.value
		}
	}
	return unknown
}
