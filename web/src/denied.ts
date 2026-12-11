import type { Me } from "./App";

// A Tool a Denied panel can point to instead, for a Member who holds its
// grant.
export type Instead = { grant: string; href: string; label: string };

export type Recovery = { email: string | null; instead: Instead | null };

// recovery says what a Denied panel can add once the site has said who is
// signed in: their address, and the Tool to open instead when they hold its
// grant. No answer, or a Visitor's, adds neither.
export function recovery(me: Me | null, instead?: Instead): Recovery {
  if (me?.role !== "member") return { email: null, instead: null };
  return { email: me.email, instead: instead && me.tools?.includes(instead.grant) ? instead : null };
}
