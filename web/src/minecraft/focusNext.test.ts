import assert from "node:assert/strict";
import test from "node:test";
import { scrollToShow } from "./focusNext.ts";

const view = { top: 60, bottom: 860 };

test("a question already in view with its row leaves the page where it is", () => {
  assert.equal(scrollToShow([300, 380], 700, view), 0);
  assert.equal(scrollToShow([60, 140], 860, view), 0);
});

test("a question that opens past the foot of the view brings in its answers and no more", () => {
  assert.equal(scrollToShow([600, 680], 1000, view), 140);
});

test("a row hidden above comes back while the question’s answers still fit", () => {
  assert.equal(scrollToShow([20, 100], 500, view), -40);
  assert.equal(scrollToShow([20, 100], 820, view), -40);
});

test("a long draft shows the first field that still fits with the answers", () => {
  assert.equal(scrollToShow([-290, -100, 50, 190, 420], 700, view), -160);
  assert.equal(scrollToShow([-290, -100, 50, 190, 420], 701, view), -10);
});

test("the bottom of a question is enough even if an older receipt follows", () => {
  assert.equal(scrollToShow([90, 350], 830, view), 0);
  assert.equal(scrollToShow([90, 350], 900, view), 40);
});

test("a question that fits only without its row is shown without it", () => {
  assert.equal(scrollToShow([500, 600], 1301, view), 441);
  assert.equal(scrollToShow([-41, 59], 760, view), -1);
});

test("a question too tall for the view has no scroll that shows it whole", () => {
  assert.equal(scrollToShow([100, 200], 1001, view), null);
  assert.equal(scrollToShow([200], 1001, view), null);
});
