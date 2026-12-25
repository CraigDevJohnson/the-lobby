// Invented people, two invented groups and an invented story for the Foundry
// recap prototype. Nobody here is real, nobody has an address, and none of
// the story comes from a game anyone plays.

import { newRecap, publish, save } from "./rule.js";

// grants are each person's Tools, apart from any group. look is what to try
// while looking at the page as that person.
const CAST = {
  juniper: {
    name: "Juniper",
    grants: ["foundry"],
    look: "Juniper writes the recap for Lantern Road. The draft is for session 12 and still holds a note that is not for players. Take the note out, read the preview, publish, then withdraw. Juniper has no Foundry Admin: ask the site to start Foundry.",
  },
  marlow: {
    name: "Marlow",
    grants: ["foundry"],
    look: "Marlow plays in Lantern Road and has Foundry, so the published card shows while Foundry is stopped. Nothing on this page starts it.",
  },
  tamsin: {
    name: "Tamsin",
    grants: ["foundry", "foundry-admin"],
    look: "Tamsin plays in Lantern Road and holds Foundry Admin, but is not the writer. Ask the site to read the draft, publish or withdraw as Tamsin. Starting Foundry works.",
  },
  okon: {
    name: "Okon",
    grants: ["minecraft"],
    look: "Okon is in Lantern Road without Foundry. A place in the group is not enough.",
  },
  bexley: {
    name: "Bexley",
    grants: ["foundry"],
    look: "Bexley has Foundry and plays in Glass Orchard, a second group. A Foundry grant alone shows nothing of Lantern Road.",
  },
  quill: {
    name: "Quill",
    grants: ["foundry", "foundry-admin"],
    look: "Quill holds Foundry Admin and plays in Glass Orchard. Server control reads nothing and writes nothing.",
  },
};

export const PEOPLE = Object.fromEntries(Object.entries(CAST).map(([id, person]) => [id, { id, ...person }]));

// Lantern Road is the one group picked for the recap. Glass Orchard is there
// to ask as a player from a second group.
export const GROUPS = {
  "lantern-road": { name: "Lantern Road", members: ["juniper", "marlow", "tamsin", "okon"], writer: "juniper" },
  "glass-orchard": { name: "Glass Orchard", members: ["bexley", "quill"], writer: "bexley" },
};

export const SELECTED = "lantern-road";

// What players have been given: session 11.
export const PUBLISHED = {
  session: 11,
  played_on: "2026-12-12",
  last_decision: "You gave the brass key to the lamplighters instead of selling it to Master Vane.",
  objective: "Reach the Hollow Bell before the new moon and find out what the key opens.",
  open_question: "Who has been putting out the lanterns on the road north of Brindle?",
};

// The detail held back from players. It sits in the writer's draft below, in
// a note the writer has not taken out yet, and nowhere in the published card.
export const HELD_BACK = "Sister Avel";

// The writer's working copy: session 12, not published.
export const DRAFT = {
  session: 12,
  played_on: "2026-12-19",
  last_decision: "You opened the Hollow Bell with the brass key and took the map from inside it.",
  objective: "Follow the map to the drowned chapel before the lamplighters get there.",
  open_question: `Who has been putting out the lanterns? Not for players yet: it is ${HELD_BACK}.`,
};

// prepared is the world the page starts from: session 11 published, session
// 12 in draft, Foundry stopped.
export function prepared() {
  const published = publish(save(newRecap(SELECTED), PUBLISHED), "2026-12-13T17:30:00Z").recap;
  return { people: PEOPLE, groups: GROUPS, recap: save(published, DRAFT), host: "stopped", starts: 0, recapBroken: false };
}
