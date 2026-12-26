import { Component } from "react";
import { sectionIds } from "./adminNav.ts";

export type Spot<T> = { el: T; top: number; bottom: number };

// spotToHold is what the Member is using: the focused control while it is in
// view, or else the first section heading in view, or the last one above it.
export function spotToHold<T>(focused: Spot<T> | null, headings: Spot<T>[], view: { top: number; bottom: number }): Spot<T> | null {
  const seen = ({ top, bottom }: Spot<T>) => bottom > view.top && top < view.bottom;
  if (focused && seen(focused)) return focused;
  return headings.find(seen) ?? headings.filter(({ bottom }) => bottom <= view.top).at(-1) ?? null;
}

function spot(el: Element): Spot<Element> {
  const { top, bottom } = el.getBoundingClientRect();
  return { el, top, bottom };
}

// HoldPlace keeps what the Member is using where it was in the window when
// an answer listed in `on` changes the page's height above it. A browser's
// own scroll anchoring doesn't hold every one of these, and not every browser
// has it.
//
// `among` picks the headings to hold on a page that isn't Minecraft Admin.
//
// It is a class because only getSnapshotBeforeUpdate reads the page before
// React changes it. The page moves by the difference, in the same frame, so
// it adds to a scroll under way and doesn't replace it.
export class HoldPlace extends Component<{ on: readonly unknown[]; among?: string }, object, Spot<Element> | null> {
  getSnapshotBeforeUpdate({ on, among }: { on: readonly unknown[]; among?: string }) {
    if (this.props.on.every((answer, i) => answer === on[i])) return null;
    const active = document.activeElement;
    const focused = active && active !== document.body ? spot(active) : null;
    // The top of the page stays the top until the Member goes somewhere.
    if (!focused && window.scrollY === 0) return null;
    const root = document.documentElement;
    const headings = among ? [...document.querySelectorAll(among)] : sectionIds.flatMap((id) => document.getElementById(id) ?? []);
    return spotToHold(focused, headings.filter((el) => el.getClientRects().length).map(spot), {
      top: parseFloat(getComputedStyle(root).scrollPaddingTop) || 0,
      bottom: root.clientHeight,
    });
  }

  componentDidUpdate(_: unknown, __: unknown, held: Spot<Element> | null) {
    if (!held?.el.getClientRects().length) return;
    const moved = held.el.getBoundingClientRect().top - held.top;
    if (moved) window.scrollBy(0, moved);
  }

  render() {
    return null;
  }
}
