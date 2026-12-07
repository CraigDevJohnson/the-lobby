package linkimage

import (
	"context"
	"net"
	"net/netip"
	"slices"
	"strings"
	"syscall"
)

// dialPublic connects to addr, refusing every address that is not on the
// public internet. The check runs on each address a connection is about to
// be made to, after the name has been looked up, so a name cannot give one
// answer to a check and another to the connection.
//
// An address written out in addr is also judged as written, before any
// socket is asked for. The dialer unwraps an IPv4 address written inside an
// IPv6 one, and would show the check only the IPv4 address. And where the
// system has no IPv6, asking for the socket fails first, so a link to a
// private IPv6 address would answer as unreachable.
func dialPublic(ctx context.Context, network, addr string) (net.Conn, error) {
	if to, err := netip.ParseAddrPort(addr); err == nil && !reachable(to) {
		return nil, ErrNotPublic
	}
	d := net.Dialer{Control: admit}
	return d.DialContext(ctx, network, addr)
}

func admit(_, address string, _ syscall.RawConn) error {
	to, err := netip.ParseAddrPort(address)
	if err != nil || !reachable(to) {
		return ErrNotPublic
	}
	return nil
}

func reachable(to netip.AddrPort) bool {
	return public(to.Addr()) && (to.Port() == 80 || to.Port() == 443)
}

// For IPv6, public is the one block set aside for global unicast, less the
// ranges in notPublic. Everything outside the block is refused without
// being listed: loopback, unspecified, unique-local, link-local, multicast,
// discard, and the IPv4-mapped, IPv4-compatible and NAT64 forms that carry
// an IPv4 address. An address with a zone is outside it too.
func public(a netip.Addr) bool {
	if !a.IsValid() || (a.Is6() && !globalUnicast6.Contains(a)) {
		return false
	}
	return !slices.ContainsFunc(notPublic, func(p netip.Prefix) bool { return p.Contains(a) })
}

var globalUnicast6 = netip.MustParsePrefix("2000::/3")

var notPublic = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),       // unspecified, "this network"
	netip.MustParsePrefix("10.0.0.0/8"),      // private
	netip.MustParsePrefix("100.64.0.0/10"),   // carrier-grade NAT
	netip.MustParsePrefix("127.0.0.0/8"),     // loopback
	netip.MustParsePrefix("169.254.0.0/16"),  // link-local
	netip.MustParsePrefix("172.16.0.0/12"),   // private
	netip.MustParsePrefix("192.0.0.0/24"),    // reserved for protocols
	netip.MustParsePrefix("192.0.2.0/24"),    // documentation
	netip.MustParsePrefix("192.88.99.0/24"),  // reserved, once 6to4 relays
	netip.MustParsePrefix("192.168.0.0/16"),  // private
	netip.MustParsePrefix("198.18.0.0/15"),   // benchmarking
	netip.MustParsePrefix("198.51.100.0/24"), // documentation
	netip.MustParsePrefix("203.0.113.0/24"),  // documentation
	netip.MustParsePrefix("224.0.0.0/4"),     // multicast
	netip.MustParsePrefix("240.0.0.0/4"),     // reserved, and broadcast
	netip.MustParsePrefix("2001::/23"),       // reserved for protocols: Teredo, benchmarking
	netip.MustParsePrefix("2001:db8::/32"),   // documentation
	netip.MustParsePrefix("2002::/16"),       // 6to4
	netip.MustParsePrefix("3fff::/20"),       // documentation
}

// privateNames are the names set aside for a machine or a network of one's
// own: RFC 6761, RFC 6762, RFC 8375 and ICANN's reservation of internal.
// Nothing under them is on the public internet.
var privateNames = []string{"localhost", "local", "internal", "home.arpa"}

// publicHost reports whether a browser would take host to the public
// internet. No connection is made to a picture's host here, so its
// spelling is all there is to judge: a public address, or a name that
// could be public. A name with no dot, or under one of privateNames, is
// not. Nor is one a browser settles by itself: it reads a name whose last
// label is a number as an IPv4 address, and folds characters outside ASCII
// into ones inside it.
func publicHost(host string) bool {
	if a, err := netip.ParseAddr(host); err == nil {
		return public(a)
	}
	name := lower(strings.TrimSuffix(host, "."))
	labels := strings.Split(name, ".")
	for _, label := range labels {
		if label == "" || strings.Trim(label, "abcdefghijklmnopqrstuvwxyz0123456789-_") != "" {
			return false
		}
	}
	if len(labels) < 2 || number(labels[len(labels)-1]) {
		return false
	}
	return !slices.ContainsFunc(privateNames, func(private string) bool {
		return name == private || strings.HasSuffix(name, "."+private)
	})
}

// disguised reports whether host is a name that some readers take for an
// IPv4 address: one whose last label is a number, such as 127.1,
// 0x7f000001 or 0177.0.0.1. Browsers read those as addresses and so do some
// resolvers, where this package would look a name up. An address written
// the plain way is not disguised.
func disguised(host string) bool {
	if _, err := netip.ParseAddr(host); err == nil {
		return false
	}
	host = strings.TrimSuffix(host, ".")
	return number(host[strings.LastIndex(host, ".")+1:])
}

func number(label string) bool {
	digits := "0123456789"
	if hex, ok := strings.CutPrefix(lower(label), "0x"); ok {
		label, digits = hex, "0123456789abcdef"
	}
	return strings.Trim(label, digits) == ""
}
