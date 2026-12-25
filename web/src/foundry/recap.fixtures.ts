// An invented group's recap, for the tests beside it.
import type { Card, Draft, Standing } from "./recap.ts";

export const SESSION_11: Card = {
  session: 11,
  played_on: "2026-12-12",
  last_decision: "You gave the brass key to the lamplighters instead of selling it to Master Vane.",
  objective: "Reach the Hollow Bell before the new moon and find out what the key opens.",
  open_question: "Who has been putting out the lanterns on the road north of Brindle?",
};

export const SESSION_12: Card = {
  session: 12,
  played_on: "2026-12-19",
  last_decision: "You opened the Hollow Bell with the brass key and took the map from inside it.",
  objective: "Follow the map to the drowned chapel before the lamplighters get there.",
  open_question: "Who drew the map, and why was it left in the bell?",
};

export const EMPTY_CARD: Card = { session: null, played_on: "", last_decision: "", objective: "", open_question: "" };

const PUBLISHED_AT = "2026-12-20T19:42:00Z";
export const NOT_PUBLISHED: Standing = { kind: "draft" };
export const PUBLISHED: Standing = { kind: "published", at: Date.parse(PUBLISHED_AT) };
export const WITHDRAWN: Standing = { kind: "withdrawn", at: Date.parse(PUBLISHED_AT) };

export const draftOf = (card: Card, revision: number, standing: Standing = NOT_PUBLISHED, changed = false): Draft => ({
  card,
  standing,
  changed,
  revision,
});

// The same draft as the site sends it.
export const wire = ({ card, standing, changed, revision }: Draft) => ({
  draft: card,
  standing: { kind: standing.kind, at: standing.kind === "draft" ? null : new Date(standing.at).toISOString() },
  changed,
  revision,
});
