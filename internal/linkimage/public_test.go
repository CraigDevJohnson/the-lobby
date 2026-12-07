package linkimage

import (
	"context"
	"errors"
	"net"
	"net/netip"
	"testing"
)

func TestPublic(t *testing.T) {
	cases := []struct {
		kind string
		addr string
		want bool
	}{
		{"a public IPv4 address", "8.8.8.8", true},
		{"the last address before private space", "9.255.255.255", true},
		{"the first address after private space", "11.0.0.0", true},
		{"the last address before carrier-grade NAT", "100.63.255.255", true},
		{"the first address after carrier-grade NAT", "100.128.0.0", true},
		{"the last address before 172.16", "172.15.255.255", true},
		{"the first address after 172.31", "172.32.0.0", true},
		{"the last address before multicast", "223.255.255.255", true},
		{"a public IPv6 address", "2001:4860:4860::8888", true},
		{"another public IPv6 address", "2606:4700:4700::1111", true},

		{"no address", "", false},
		{"unspecified", "0.0.0.0", false},
		{"this network", "0.1.2.3", false},
		{"private 10", "10.1.2.3", false},
		{"carrier-grade NAT", "100.64.0.1", false},
		{"carrier-grade NAT, last", "100.127.255.255", false},
		{"loopback", "127.0.0.1", false},
		{"loopback, far end", "127.255.255.254", false},
		{"link-local", "169.254.169.254", false},
		{"private 172", "172.16.0.1", false},
		{"private 172, last", "172.31.255.255", false},
		{"reserved for protocols", "192.0.0.8", false},
		{"documentation 1", "192.0.2.1", false},
		{"6to4 relays", "192.88.99.1", false},
		{"private 192", "192.168.1.1", false},
		{"benchmarking", "198.18.0.1", false},
		{"benchmarking, last", "198.19.255.255", false},
		{"documentation 2", "198.51.100.1", false},
		{"documentation 3", "203.0.113.1", false},
		{"multicast", "224.0.0.1", false},
		{"multicast, last", "239.255.255.255", false},
		{"reserved", "240.0.0.1", false},
		{"broadcast", "255.255.255.255", false},

		{"IPv6 unspecified", "::", false},
		{"IPv6 loopback", "::1", false},
		{"IPv4-mapped, private", "::ffff:10.0.0.1", false},
		{"IPv4-mapped, public", "::ffff:8.8.8.8", false},
		{"IPv4-compatible", "::8.8.8.8", false},
		{"NAT64", "64:ff9b::808:808", false},
		{"local NAT64", "64:ff9b:1::808:808", false},
		{"discard", "100::1", false},
		{"Teredo", "2001:0:4136:e378:8000:63bf:3fff:fdd2", false},
		{"IPv6 benchmarking", "2001:2::1", false},
		{"IPv6 documentation", "2001:db8::1", false},
		{"6to4", "2002:808:808::1", false},
		{"IPv6 documentation, the newer range", "3fff::1", false},
		{"unassigned IPv6", "4000::1", false},
		{"unique-local", "fd12:3456:789a::1", false},
		{"unique-local, fc", "fc00::1", false},
		{"IPv6 link-local", "fe80::1", false},
		{"IPv6 link-local with a zone", "fe80::1%lo0", false},
		{"public IPv6 with a zone", "2606:4700:4700::1111%lo0", false},
		{"IPv6 multicast", "ff02::1", false},
	}
	for _, c := range cases {
		t.Run(c.kind, func(t *testing.T) {
			var a netip.Addr
			if c.addr != "" {
				a = netip.MustParseAddr(c.addr)
			}
			if got := public(a); got != c.want {
				t.Errorf("public(%s) = %v, want %v", c.addr, got, c.want)
			}
		})
	}
}

func TestAdmitTakesOnlyPublicAddressesOnWebPorts(t *testing.T) {
	cases := []struct {
		address string
		want    error
	}{
		{"8.8.8.8:80", nil},
		{"8.8.8.8:443", nil},
		{"[2606:4700:4700::1111]:80", nil},
		{"[2606:4700:4700::1111]:443", nil},
		{"8.8.8.8:0", ErrNotPublic},
		{"8.8.8.8:22", ErrNotPublic},
		{"8.8.8.8:8080", ErrNotPublic},
		{"8.8.8.8:8443", ErrNotPublic},
		{"[2606:4700:4700::1111]:25", ErrNotPublic},
		{"127.0.0.1:80", ErrNotPublic},
		{"10.0.0.8:443", ErrNotPublic},
		{"169.254.169.254:80", ErrNotPublic},
		{"[::1]:443", ErrNotPublic},
		{"[::ffff:8.8.8.8]:443", ErrNotPublic},
		{"[fe80::1%lo0]:80", ErrNotPublic},
		{"8.8.8.8", ErrNotPublic},
		{"shop.test:80", ErrNotPublic},
		{"", ErrNotPublic},
	}
	for _, c := range cases {
		if got := admit("tcp", c.address, nil); got != c.want {
			t.Errorf("admit(%q) = %v, want %v", c.address, got, c.want)
		}
	}
}

// The dialer unwraps an IPv4 address written inside an IPv6 one, so admit
// would see only a public IPv4 address.
func TestDialPublicJudgesAnAddressAsWritten(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	for _, addr := range []string{"[::ffff:8.8.8.8]:80", "[::ffff:93.184.216.34]:443"} {
		conn, err := dialPublic(ctx, "tcp", addr)
		if err == nil {
			conn.Close()
		}
		if err != ErrNotPublic {
			t.Errorf("dialPublic(%s) = %v, want ErrNotPublic", addr, err)
		}
	}
}

func TestDialPublicRefusesWhatLeadsToLoopback(t *testing.T) {
	cases := []struct{ network, listen, host string }{
		{"tcp4", "127.0.0.1:0", "127.0.0.1"},
		{"tcp4", "127.0.0.1:0", "localhost"},
		{"tcp6", "[::1]:0", "::1"},
		{"tcp6", "[::1]:0", "localhost"},
	}
	for _, c := range cases {
		t.Run(c.network+" "+c.host, func(t *testing.T) {
			b := newBystander(t, c.network, c.listen)
			conn, err := dialPublic(context.Background(), "tcp", net.JoinHostPort(c.host, b.port))
			if err == nil {
				conn.Close()
			}
			if !errors.Is(err, ErrNotPublic) {
				t.Errorf("dialPublic(%s) = %v, want ErrNotPublic", c.host, err)
			}
			if !b.untouched(t) {
				t.Errorf("dialPublic(%s) connected to the listener", c.host)
			}
		})
	}
}
