// Days as Boise's calendar has them, whatever the viewer's time zone. A day
// is written YYYY-MM-DD, so days compare as text. No DOM here, so Node's test
// runner can check it (boiseDay.test.ts).

const BOISE = new Intl.DateTimeFormat("en-US", { timeZone: "America/Boise", year: "numeric", month: "2-digit", day: "2-digit" });

// today is the day it is in Boise.
export function today(now = new Date()): string {
  const parts = BOISE.formatToParts(now);
  return ["year", "month", "day"].map((field) => parts.find((p) => p.type === field)?.value).join("-");
}

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// boiseDay is the day a moment falls on in Boise.
export const boiseDay = (iso: string) => today(new Date(iso));
