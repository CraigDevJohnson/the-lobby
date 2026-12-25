// Invented Members and prepared polls for the Game Night prototype. Nobody
// here is real, and no one has an address.

import { newPoll, vote, confirm } from "./rule.js";

export const TOOLS = {
  foundry: { name: "Foundry", href: "/foundry" },
  minecraft: { name: "Minecraft Launcher", href: "/minecraft" },
};

// grants are each person's Tools, apart from any invitation to a poll.
export const PEOPLE = {
  juniper: { name: "Juniper", timeZone: "America/Boise", grants: ["foundry", "minecraft"] },
  marlow: { name: "Marlow", timeZone: "America/New_York", grants: ["foundry"] },
  tamsin: { name: "Tamsin", timeZone: "Europe/London", grants: ["foundry", "minecraft"] },
  okon: { name: "Okon", timeZone: "Asia/Tokyo", grants: ["minecraft"] },
  bexley: { name: "Bexley", timeZone: "America/Boise", grants: ["foundry"] },
  quill: { name: "Quill", timeZone: "America/Boise", grants: ["foundry", "minecraft"] },
};

export const NAMES = Object.fromEntries(Object.entries(PEOPLE).map(([id, p]) => [id, p.name]));

export const INVITED = ["juniper", "marlow", "tamsin", "okon", "bexley"];

// Friday evening, Saturday afternoon and Sunday midday in Boise. The first
// falls on Saturday in London and Tokyo.
export const SLOTS = ["2027-01-16T02:00:00Z", "2027-01-16T20:00:00Z", "2027-01-17T19:00:00Z"];

export function seen(poll, viewer) {
  const p = PEOPLE[viewer];
  return { names: NAMES, grants: p.grants, timeZone: p.timeZone, tools: TOOLS };
}

function base(tool = "foundry") {
  return newPoll({
    title: tool === "foundry" ? "Saltmarsh, chapter four" : "Build night on the family world",
    host: "juniper", tool, minimum: 3, slots: SLOTS, invited: INVITED,
  });
}

// cast applies rows of [member, "ymn"] answers, one letter per time, with
// "-" for no answer yet.
export function cast(poll, rows) {
  const answer = { y: "yes", m: "maybe", n: "no" };
  for (const [member, letters] of rows) {
    [...letters].forEach((letter, slot) => {
      if (letter === "-") return;
      const r = vote(poll, member, slot, answer[letter]);
      if (!r.ok) throw new Error(`${member} could not vote: ${r.reason}`);
      poll = r.poll;
    });
  }
  return poll;
}

export const SCENARIOS = [
  {
    id: "replay",
    title: "Four votes without the host, three with",
    look: "Friday has four yeses and no host. Saturday has three with the host. Only Saturday can be confirmed.",
    build: () => cast(base(), [
      ["juniper", "nyn"], ["marlow", "yyn"], ["tamsin", "yym"], ["okon", "ynn"], ["bexley", "ymn"],
    ]),
  },
  {
    id: "missing-host",
    title: "The host has not answered",
    look: "Everyone else agrees on Friday, but the host has said nothing. No time is playable.",
    build: () => cast(base(), [
      ["marlow", "yyn"], ["tamsin", "ynn"], ["okon", "ymn"], ["bexley", "yyn"],
    ]),
  },
  {
    id: "tie",
    title: "Two playable times tie",
    look: "Friday and Saturday both have the host and three yeses. Nothing is picked. The host chooses.",
    build: () => cast(base(), [
      ["juniper", "yyn"], ["marlow", "yym"], ["tamsin", "ynn"], ["okon", "nyn"], ["bexley", "mmn"],
    ]),
  },
  {
    id: "none",
    title: "No playable time",
    look: "Maybes do not count. No time reaches three firm yeses, so there is nothing to confirm.",
    build: () => cast(base(), [
      ["juniper", "yyy"], ["marlow", "mnn"], ["tamsin", "nmn"], ["okon", "nnm"], ["bexley", "ymn"],
    ]),
  },
  {
    id: "late-change",
    title: "A vote changes just before confirmation",
    look: "As Juniper, tick the box under Saturday and confirm. Marlow drops out first, and the confirmation is refused.",
    build: () => cast(base(), [
      ["juniper", "nyn"], ["marlow", "nyn"], ["tamsin", "nyn"], ["okon", "nnn"], ["bexley", "nmn"],
    ]),
    lateChange: { member: "marlow", slot: 1, answer: "no" },
  },
  {
    id: "confirmed",
    title: "Confirmed, then someone drops out",
    look: "Saturday is confirmed. View it as Marlow, Tamsin and Okon. As Tamsin, answer no for it: the time stays, with a warning. As Juniper, cancel.",
    build: () => {
      const poll = cast(base(), [
        ["juniper", "nyy"], ["marlow", "nyy"], ["tamsin", "nyy"], ["okon", "nyn"], ["bexley", "nmy"],
      ]);
      return confirm(poll, "juniper", 1).poll;
    },
  },
  {
    id: "minecraft",
    title: "A Minecraft night, confirmed",
    look: "The same poll for Minecraft. Okon holds Minecraft and gets the way in. Marlow and Bexley are invited but hold only Foundry.",
    build: () => {
      const poll = cast(base("minecraft"), [
        ["juniper", "yny"], ["marlow", "yny"], ["tamsin", "nny"], ["okon", "ynn"], ["bexley", "mnn"],
      ]);
      return confirm(poll, "juniper", 0).poll;
    },
  },
];
