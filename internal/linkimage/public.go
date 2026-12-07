package linkimage

import (
	"context"
	"net"
	"net/netip"
	"slices"
	"syscall"
)

// dialPublic connects to addr, refusing every address that is not on the
// public internet. The check runs on each address a connection is about to
// be made to, after the name has been looked up, so a name cannot give one
// answer to a check and another to the connection.
//
// An address written out in addr is also judged before any socket is asked
// for. Where the system has no IPv6, asking for the socket fails first, and
// a link to a private IPv6 address would answer as unreachable.
func dialPublic(ctx context.Context, network, addr string) (net.Conn, error) {
	if to, err := netip.ParseAddrPort(addr); err == nil && !public(to.Addr()) {
		return nil, ErrNotPublic
	}
	d := net.Dialer{Control: func(_, address string, _ syscall.RawConn) error {
		to, err := netip.ParseAddrPort(address)
		if err != nil || !public(to.Addr()) {
			return ErrNotPublic
		}
		return nil
	}}
	return d.DialContext(ctx, network, addr)
}

// public reports whether a is a global unicast address on the public
// internet.
//
// For IPv6 that is the one block set aside for global unicast, less the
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
