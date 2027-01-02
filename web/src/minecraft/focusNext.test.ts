import assert from "node:assert/strict";
import test from "node:test";
import { scrollToShow, showWhole } from "./focusNext.ts";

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

// A window 640 px tall, with text of font px, whose page keeps padTop clear
// at its top, and a box in it with its own scroll margin. moves is what the
// window and the box were asked to do.
function page(box: { top: number; bottom: number; margin?: number }, { font = 16, padTop = 0 } = {}) {
  const moves: unknown[] = [];
  const root = { clientHeight: 640, style: { fontSize: `${font}px`, scrollPaddingTop: `${padTop}px`, scrollPaddingBottom: "0px" } };
  const margin = `${box.margin ?? 0}px`;
  const el = {
    style: { scrollMarginTop: margin, scrollMarginBottom: margin },
    getBoundingClientRect: () => box,
    scrollIntoView: (how: unknown) => moves.push(["into view", how]),
  };
  Object.assign(globalThis, {
    document: { documentElement: root },
    getComputedStyle: (of: { style: unknown }) => of.style,
    window: { scrollBy: (how: unknown) => moves.push(["by", how]) },
  });
  return { el: el as unknown as Element, moves };
}

test("a box that ends under the window comes up until all of it shows, in one jump", () => {
  const { el, moves } = page({ top: 700, bottom: 900 });
  showWhole(el);
  assert.deepEqual(moves, [["by", { top: 260, behavior: "instant" }]]);
});

test("a box keeps its scroll margin clear of the window's edge", () => {
  const { el, moves } = page({ top: 700, bottom: 900, margin: 12 });
  showWhole(el);
  assert.deepEqual(moves, [["by", { top: 272, behavior: "instant" }]]);
});

test("the room a caller asks for is in rem, so it grows with the text", () => {
  const small = page({ top: 700, bottom: 900 });
  showWhole(small.el, 0.75);
  assert.deepEqual(small.moves, [["by", { top: 272, behavior: "instant" }]]);
  const large = page({ top: 700, bottom: 900 }, { font: 32 });
  showWhole(large.el, 0.75);
  assert.deepEqual(large.moves, [["by", { top: 284, behavior: "instant" }]]);
});

test("a box that starts over the window comes down to its start, clear of the page's padding", () => {
  const { el, moves } = page({ top: -100, bottom: 100 }, { padTop: 48 });
  showWhole(el, 0.75);
  assert.deepEqual(moves, [["by", { top: -160, behavior: "instant" }]]);
});

test("a box that shows whole leaves the page where it is", () => {
  const { el, moves } = page({ top: 12, bottom: 628 });
  showWhole(el, 0.75);
  assert.deepEqual(moves, []);
});

test("a box taller than the window shows from its start, with the room it asked for over it", () => {
  const { el, moves } = page({ top: 700, bottom: 1317 });
  showWhole(el, 0.75);
  assert.deepEqual(moves, [
    ["into view", { block: "start", behavior: "instant" }],
    ["by", { top: -12, behavior: "instant" }],
  ]);
  const plain = page({ top: 700, bottom: 1341 });
  showWhole(plain.el);
  assert.deepEqual(plain.moves, [["into view", { block: "start", behavior: "instant" }]]);
});
