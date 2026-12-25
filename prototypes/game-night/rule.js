// The Game Night voting rule. A throwaway prototype for issue #242, with
// invented Members only. Nothing here reads or writes the site.
//
// A poll: {
//   title, host, tool, minimum,      minimum counts the host
//   slots: [ISO instant, ...],       one to three, each a single instant
//   invited: [member id, ...],       the host is one of them
//   votes: { [member]: { [slot index]: "yes" | "maybe" | "no" } },
//   outcome: { kind: "open" }
//          | { kind: "confirmed", slot }
//          | { kind: "cancelled", slot | null },
// }
// Every change returns { ok: true, poll } with a new poll, or
// { ok: false, reason } and leaves the poll as it was.

export const ANSWERS = ["yes", "maybe", "no"];
export const MAX_SLOTS = 3;

export function newPoll({ title, host, tool, minimum, slots, invited }) {
  if (slots.length < 1 || slots.length > MAX_SLOTS) throw new Error(`a poll offers one to ${MAX_SLOTS} times`);
  if (new Set(slots.map((s) => Date.parse(s))).size !== slots.length) throw new Error("two times are the same instant");
  if (!invited.includes(host)) throw new Error("the host is one of the invited");
  if (!Number.isInteger(minimum) || minimum < 1 || minimum > invited.length) throw new Error("the minimum counts the host and fits the invited");
  return { title, host, tool, minimum, slots: [...slots], invited: [...invited], votes: {}, outcome: { kind: "open" } };
}

// tally counts one time. Only a firm yes counts toward the minimum, and the
// time is playable only when the host is one of those yeses.
export function tally(poll, slot) {
  const groups = { yes: [], maybe: [], no: [], waiting: [] };
  for (const member of poll.invited) {
    groups[poll.votes[member]?.[slot] ?? "waiting"].push(member);
  }
  const hostIn = groups.yes.includes(poll.host);
  const short = Math.max(0, poll.minimum - groups.yes.length);
  return { slot, ...groups, hostIn, short, playable: hostIn && short === 0 };
}

// board is what the poll shows: each time's tally, the playable times in
// offer order, and the pick. The pick is the single playable time with the
// most yeses. With a tie among playable times there is no pick, and the host
// chooses. A time that is not playable is never the pick, however popular.
export function board(poll) {
  const slots = poll.slots.map((_, i) => tally(poll, i));
  const playable = slots.filter((t) => t.playable);
  const most = Math.max(0, ...playable.map((t) => t.yes.length));
  const leaders = playable.filter((t) => t.yes.length === most);
  return {
    slots,
    playable: playable.map((t) => t.slot),
    pick: leaders.length === 1 ? leaders[0].slot : null,
    tie: leaders.length > 1 ? leaders.map((t) => t.slot) : [],
  };
}

export function vote(poll, member, slot, answer) {
  if (!poll.invited.includes(member)) return { ok: false, reason: "not-invited" };
  if (!ANSWERS.includes(answer) || !(slot in poll.slots)) return { ok: false, reason: "bad-vote" };
  if (poll.outcome.kind === "cancelled") return { ok: false, reason: "cancelled" };
  // After confirmation an answer can still change, so a Member can say they
  // dropped out. The outcome stays as the host set it.
  const votes = { ...poll.votes, [member]: { ...poll.votes[member], [slot]: answer } };
  return { ok: true, poll: { ...poll, votes } };
}

// confirm counts again from the votes as they are now, not as the host's
// screen last showed them.
export function confirm(poll, actor, slot) {
  if (actor !== poll.host) return { ok: false, reason: "only-host" };
  if (poll.outcome.kind !== "open") return { ok: false, reason: poll.outcome.kind };
  if (!(slot in poll.slots)) return { ok: false, reason: "bad-vote" };
  const now = tally(poll, slot);
  if (!now.hostIn) return { ok: false, reason: "host-out" };
  if (now.short > 0) return { ok: false, reason: "short", short: now.short };
  return { ok: true, poll: { ...poll, outcome: { kind: "confirmed", slot } } };
}

// cancel ends the poll. It never moves the session to another time: a new
// time needs a new poll and new answers.
export function cancel(poll, actor) {
  if (actor !== poll.host) return { ok: false, reason: "only-host" };
  if (poll.outcome.kind === "cancelled") return { ok: false, reason: "cancelled" };
  const slot = poll.outcome.kind === "confirmed" ? poll.outcome.slot : null;
  return { ok: true, poll: { ...poll, outcome: { kind: "cancelled", slot } } };
}

// plainPoll is the comparison: an ordinary poll's answer for the same votes,
// the time or times with the most yeses, whoever they are.
export function plainPoll(poll) {
  const counts = poll.slots.map((_, i) => tally(poll, i).yes.length);
  const most = Math.max(...counts);
  return { most, winners: counts.flatMap((n, i) => (n === most ? [i] : [])) };
}

export function when(iso, timeZone) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short", month: "short", day: "numeric",
    hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short",
  }).format(new Date(iso));
}

// viewFor is everything one person may see. It answers null for anyone who
// is not invited, the same as for a poll that does not exist. People appear
// by display name alone, and the view holds no address. The way to the
// player screen is offered only to a viewer who holds that Tool's own grant,
// checked here apart from the invitation. It is a plain path: opening it
// starts nothing and grants nothing.
export function viewFor(poll, viewer, { names, grants, timeZone, tools }) {
  if (!poll.invited.includes(viewer)) return null;
  const b = board(poll);
  const name = (id) => names[id];
  const isHost = viewer === poll.host;
  const tool = tools[poll.tool];
  const slots = b.slots.map((t) => ({
    slot: t.slot,
    when: when(poll.slots[t.slot], timeZone),
    yes: t.yes.map(name), maybe: t.maybe.map(name), no: t.no.map(name), waiting: t.waiting.map(name),
    hostIn: t.hostIn, short: t.short, playable: t.playable,
    yours: poll.votes[viewer]?.[t.slot] ?? null,
  }));
  const { outcome } = poll;
  const decided = outcome.slot ?? null;
  return {
    title: poll.title,
    host: name(poll.host),
    youHost: isHost,
    minimum: poll.minimum,
    toolName: tool.name,
    slots,
    pick: outcome.kind === "open" ? b.pick : null,
    tie: outcome.kind === "open" ? b.tie : [],
    outcome: {
      kind: outcome.kind,
      slot: decided,
      when: decided === null ? null : when(poll.slots[decided], timeZone),
      // A confirmed session someone has since left stays where it is. This
      // says so to everyone, and the host decides whether to cancel.
      trouble: outcome.kind === "confirmed" && !b.slots[decided].playable
        ? { hostIn: b.slots[decided].hostIn, short: b.slots[decided].short }
        : null,
    },
    destination: outcome.kind === "confirmed"
      ? (grants.includes(poll.tool) ? { name: tool.name, href: tool.href } : { name: tool.name, href: null })
      : null,
    can: {
      vote: outcome.kind !== "cancelled",
      confirm: isHost && outcome.kind === "open" ? b.playable : [],
      cancel: isHost && outcome.kind !== "cancelled",
    },
  };
}
