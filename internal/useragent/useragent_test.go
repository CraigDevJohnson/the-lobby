package useragent

import "testing"

// The strings are written from the formats the browsers' makers document,
// with made-up versions. None is copied from a request to the site.
func TestParse(t *testing.T) {
	const (
		iPhone  = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) "
		iPad    = "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) "
		mac     = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
		windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
		linux   = "Mozilla/5.0 (X11; Linux x86_64) "
		android = "Mozilla/5.0 (Linux; Android 10; K) "
		webkit  = "AppleWebKit/605.1.15 (KHTML, like Gecko) "
		blink   = "AppleWebKit/537.36 (KHTML, like Gecko) "
	)
	for _, c := range []struct {
		name, userAgent string
		want            Device
	}{
		{"Safari on an iPhone", iPhone + "Version/18.1 Mobile/15E148 Safari/604.1", Device{IPhone, Safari}},
		{"the Home Screen app on an iPhone", iPhone + "Mobile/15E148", Device{IPhone, HomeScreenApp}},
		{"Chrome on an iPhone", iPhone + "CriOS/131.0.0.0 Mobile/15E148 Safari/604.1", Device{IPhone, Chrome}},
		{"Firefox on an iPhone", iPhone + "FxiOS/132.0 Mobile/15E148 Safari/605.1.15", Device{IPhone, Firefox}},
		{"Edge on an iPhone", iPhone + "Version/18.0 EdgiOS/131.0.0.0 Mobile/15E148 Safari/604.1", Device{IPhone, Edge}},
		{"Opera on an iPhone", iPhone + "Version/18.1 Mobile/15E148 Safari/604.1 OPT/6.0.0", Device{IPhone, Opera}},
		{"Opera GX on an iPhone", iPhone + "Version/18.1 Mobile/15E148 Safari/604.1 OPX/2.6.0", Device{IPhone, Opera}},
		{"an older Opera on an iPhone", iPhone + "OPiOS/16.0.0.0 Mobile/15E148 Safari/9537.53", Device{IPhone, Opera}},

		{"Safari on an iPad set to mobile pages", iPad + "Version/18.1 Mobile/15E148 Safari/604.1", Device{IPad, Safari}},
		{"the Home Screen app on an iPad set to mobile pages", iPad + "Mobile/15E148", Device{IPad, HomeScreenApp}},
		{"Safari on an iPad, which says it is a Mac", mac + webkit + "Version/18.1 Safari/605.1.15", Device{Mac, Safari}},
		{"a Mac that names no browser", mac + webkit, Device{Mac, ""}},

		{"Chrome on a Mac", mac + blink + "Chrome/131.0.0.0 Safari/537.36", Device{Mac, Chrome}},
		{"Edge on a Mac", mac + blink + "Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0", Device{Mac, Edge}},
		{"Firefox on a Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:132.0) Gecko/20100101 Firefox/132.0", Device{Mac, Firefox}},
		{"Opera on a Mac", mac + blink + "Chrome/131.0.0.0 Safari/537.36 OPR/116.0.0.0", Device{Mac, Opera}},

		{"Chrome on Windows", windows + blink + "Chrome/131.0.0.0 Safari/537.36", Device{Windows, Chrome}},
		{"Edge on Windows", windows + blink + "Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0", Device{Windows, Edge}},
		{"Firefox on Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0", Device{Windows, Firefox}},

		{"Chrome on Linux", linux + blink + "Chrome/131.0.0.0 Safari/537.36", Device{Linux, Chrome}},
		{"Edge on Linux", linux + blink + "Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0", Device{Linux, Edge}},
		{"Firefox on Linux", "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0", Device{Linux, Firefox}},

		{"Chrome on Android", android + blink + "Chrome/131.0.0.0 Mobile Safari/537.36", Device{Android, Chrome}},
		{"Edge on Android", android + blink + "Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0", Device{Android, Edge}},
		{"Firefox on Android", "Mozilla/5.0 (Android 15; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0", Device{Android, Firefox}},
		{"Samsung Internet", android + blink + "SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36", Device{Android, SamsungInternet}},

		{"Chrome on a Chromebook", "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) " + blink + "Chrome/131.0.0.0 Safari/537.36", Device{Chromebook, Chrome}},

		{"no User-Agent", "", Device{}},
		{"a bot", "ExampleBot/2.1 (+https://bot.example/about)", Device{}},
		{"another system's browser whose name ends in Mobile/", "Mozilla/5.0 (Windows Phone 10.0; Android 6.0.1) ExampleMobile/11.0", Device{Android, ""}},
		{"a browser the list doesn't cover, on a system it does", "Mozilla/5.0 (Windows NT 10.0; WOW64; Trident/7.0; rv:11.0) like Gecko", Device{Windows, ""}},
	} {
		t.Run(c.name, func(t *testing.T) {
			if got := Parse(c.userAgent); got != c.want {
				t.Errorf("Parse(%q) = %+v, want %+v", c.userAgent, got, c.want)
			}
		})
	}
}
