import assert from "node:assert/strict";
import { test } from "node:test";
import { shortDate } from "./shortDate.ts";

const year = (d: Date) =>
  new Intl.DateTimeFormat(undefined, { year: "numeric" }).formatToParts(d).find((part) => part.type === "year")!.value;

test("a short date gives the year only when it isn't this year", () => {
  const now = new Date(2026, 11, 7, 12, 0);
  const thisYear = shortDate(new Date(2026, 2, 14), now);
  assert.ok(!thisYear.includes(year(now)), thisYear);
  for (const other of [new Date(2025, 2, 14), new Date(2027, 0, 2)]) {
    assert.ok(shortDate(other, now).includes(year(other)), shortDate(other, now));
  }
});
