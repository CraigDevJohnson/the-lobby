import { listOf, type Choice, type Group } from "../recapGroup/group.ts";
import type { Member, Roster } from "./members";

// The Tool whose page shows the card. The group's players and its writer need
// it as well as their place.
export const FOUNDRY = "foundry";

const isFoundryAdmin = (m: Member) => m.tools.includes("foundry-admin");

// The Members the group's form offers. One being removed is left out: the
// site puts them in no group and refuses a save that names them.
export const choicesOf = (r: Roster): Choice[] =>
  r.members
    .filter((m) => !m.removing)
    .map((m) => ({ email: m.email, foundry: m.tools.includes(FOUNDRY), admin: isFoundryAdmin(m) }));

// The line in the writer's row.
export const writerLine = (self: boolean) => (self ? "You write the Foundry recap." : "Writes the Foundry recap.");

// mayWrite says whether m may be able to write the recap, as its writer or a
// Foundry Admin. null is a group the page couldn't read, whose writer may be
// anyone. Never a Member being removed, whom the site lets write nothing.
export const mayWrite = (g: Group | null, m: Member) => !m.removing && (!g || g.writer === m.email || isFoundryAdmin(m));

// removalEnds is what removing a Member does to the recap, for Remove's
// question. It is "" for anyone who can't write it.
export function removalEnds(g: Group | null, m: Member): string {
  const published = "If they published the card, it comes down.";
  if (!g) return `If they’re the Foundry group’s writer, its draft is deleted and the group has no writer. ${published}`;
  if (g.writer !== m.email) {
    return g.published && isFoundryAdmin(m) ? "If they published the Foundry recap’s card, it comes down." : "";
  }
  const what = listOf([g.draft && "its draft is deleted", "its group has no writer"]);
  return `They write the Foundry recap, so ${what}.${g.published ? ` ${published}` : ""}`;
}

// takesCardDown says whether taking Foundry from a Member is asked about
// first: they write the recap and a card is published, or the page can't tell.
export const takesCardDown = (g: Group | null, email: string) => !g || (g.writer === email && g.published);

// What a row asks before it takes Foundry from the recap's writer, and its
// two answers. A newer answer from the site can change the words while the
// question is open, to a card that is not published any more.
export function foundryAsk(g: Group | null, email: string, self: boolean) {
  const who = self ? "you" : "they";
  const comesDown = `If ${who} published its card, the card comes down. Giving Foundry back doesn’t bring it back.`;
  const does = !g
    ? `We couldn’t read the Foundry recap. ${comesDown}`
    : takesCardDown(g, email)
      ? `${self ? "You" : "They"} write the Foundry recap. ${comesDown}${g.draft ? " The draft stays." : ""}`
      : "No recap card comes down.";
  return {
    question: `Take Foundry from ${self ? "yourself" : email}? ${does}`,
    keep: "Keep Foundry",
    confirm: "Yes, take Foundry",
  };
}
