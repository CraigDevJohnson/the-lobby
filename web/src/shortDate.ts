// shortDate is a day and short month in the reader's own locale and time
// zone, with the year only when it isn't now's.
export const shortDate = (d: Date, now: Date) =>
  d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
