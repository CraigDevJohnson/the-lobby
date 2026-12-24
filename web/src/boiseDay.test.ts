import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, boiseDay, today } from "./boiseDay.ts";

test("days are Boise's and are added across the days the clocks change", () => {
  assert.equal(today(new Date("2026-12-20T20:00:00Z")), "2026-12-20");
  assert.equal(today(new Date("2026-12-21T06:59:00Z")), "2026-12-20");
  assert.equal(today(new Date("2026-12-21T07:00:00Z")), "2026-12-21");
  assert.equal(boiseDay("2026-12-20T03:10:00Z"), "2026-12-19");
  assert.equal(addDays("2027-03-13", 1), "2027-03-14");
  assert.equal(addDays("2026-12-20", 60), "2027-02-18");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});
