// What one visit to the Foundry page asks the site, and what the page then
// shows. The status and the recap are separate requests, so a recap that
// fails takes nothing from the status or from Open Foundry.

import { TEXTS, utc } from "./rule.js";

export const LABELS = {
  session: "Session",
  played_on: "Date played",
  last_decision: "Last decision",
  objective: "Current objective",
  open_question: "Open question",
};

// The player page's own words for each state, shortened. Open Foundry is the
// main control only where opening it is the sensible next step.
const STATES = {
  stopped: {
    label: "Foundry is stopped",
    meaning: "It isn't running, so there's no game to join yet.",
    primary: false,
    caveat: "It won't open while Foundry is stopped.",
  },
  starting: {
    label: "Foundry is starting",
    meaning: "It's on its way up.",
    primary: false,
    caveat: "It may not open until Foundry is responding.",
  },
  ready: {
    label: "Foundry is responding",
    meaning: "Its join page is answering. Whether a game is open yet, you'll see in Foundry.",
    primary: true,
    caveat: "",
  },
  unavailable: {
    label: "We can't check Foundry right now",
    meaning: "That doesn't mean it's down. You can still try opening it.",
    primary: true,
    caveat: "We can't confirm Foundry is up, so it may not open.",
  },
};

// visit makes the page's requests, all of them reads, and returns what to
// draw. recap is { kind: "none" }, { kind: "card", card } or
// { kind: "failed" }. writing is the writer's draft answer, or null.
export function visit(site, as) {
  const read = (path) => site.request("GET", path, { as });
  const server = read("/api/foundry/server");
  if (server.status === 401) return { kind: "signed-out" };
  if (server.status === 403) return { kind: "no-access" };
  const state = server.status === 200 ? server.body.state : "unavailable";
  const view = {
    kind: "foundry",
    state,
    ...STATES[state],
    checkedAt: server.body.checked_at ?? null,
    href: server.body.join_url,
    recap: { kind: "none" },
    writing: null,
  };
  const recap = read("/api/foundry/recap");
  if (recap.status === 200) {
    if (recap.body.recap) view.recap = { kind: "card", card: recap.body.recap };
    if (recap.body.writer) {
      const draft = read("/api/foundry/recap/draft");
      if (draft.status === 200) view.writing = draft.body;
    }
  } else if (recap.status !== 401 && recap.status !== 403) {
    view.recap = { kind: "failed" };
  }
  return view;
}

// sessionLine says which session a card is from and how long ago it was
// played, so an old recap reads as old: "Session 11 · played Sat, Dec 12 ·
// 12 days ago". today is a calendar day. Without it there is no age.
export function sessionLine(card, today = "") {
  const session = card.session ? `Session ${card.session}` : "Session not set";
  const at = utc(card.played_on);
  if (Number.isNaN(at)) return `${session} · date not set`;
  const sameYear = !today || card.played_on.slice(0, 4) === today.slice(0, 4);
  const day = new Intl.DateTimeFormat("en-US", {
    weekday: "short", month: "short", day: "numeric", year: sameYear ? undefined : "numeric", timeZone: "UTC",
  }).format(at);
  const age = today ? ago(Math.round((utc(today) - at) / 86_400_000)) : "";
  return [session, `played ${day}`, age].filter(Boolean).join(" · ");
}

function ago(days) {
  if (days < 0) return "";
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

// chatMessage is the comparison: the same card as text to pin in a chat.
export function chatMessage(card) {
  return [
    `Previously on... (${sessionLine(card)})`,
    ...TEXTS.map((part) => `${LABELS[part]}: ${card[part]}`),
  ].join("\n");
}
