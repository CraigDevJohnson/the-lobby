import { Component, useCallback, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  EXPO_OUT,
  HOP_MS,
  LAND_MS,
  LAND_STEP_MS,
  mayMove,
  onScreen,
  pileMove,
  ROW_MS,
  sameOrder,
  shift,
  STAMP_MS,
  SWING_MS,
  VIEW_MS,
  type Place,
  type RowMove,
} from "./motion";

const rise: Keyframe[] = [
  { opacity: 0.85, transform: "translateY(0.5rem)" },
  { opacity: 1, transform: "none" },
];

// useViewRise lifts the view into place when another list, or Your
// purchases, takes its place. The view's heading, live regions and editor sit
// outside it and stay put. Never on arrival, and a newer change cuts it.
export function useViewRise(ref: RefObject<HTMLElement | null>, identity: string) {
  const was = useRef(identity);
  const rising = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    if (was.current === identity) return;
    was.current = identity;
    rising.current?.cancel();
    rising.current = null;
    const el = ref.current;
    if (el && mayMove(el) && onScreen(el.getBoundingClientRect())) {
      rising.current = el.animate(rise, { duration: VIEW_MS, easing: EXPO_OUT });
    }
  }, [identity, ref]);
  useLayoutEffect(() => () => rising.current?.cancel(), []);
}

export function useOneShot<Cue>() {
  const [cue, setCue] = useState<Cue | null>(null);
  useLayoutEffect(() => {
    if (cue !== null) setCue(null);
  }, [cue]);
  return [cue, setCue] as const;
}

const rowMoves: Record<RowMove, { frames: Keyframe[]; duration: number }> = {
  stamp: { frames: [{ scale: 1.2 }, { scale: 1 }], duration: STAMP_MS },
  swing: { frames: [{ rotate: "-7deg" }, { rotate: "0deg" }], duration: SWING_MS },
};

export function useRowMove(move: RowMove | undefined): RefObject<HTMLParagraphElement | null> {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!move || !el || !mayMove(el) || !onScreen(el.getBoundingClientRect())) return;
    const { frames, duration } = rowMoves[move];
    el.animate(frames, { duration, easing: EXPO_OUT });
  }, [move]);
  return ref;
}

// In the drawing's own units: the presents are 100 to 150 of them tall.
const land: Keyframe[] = [
  { opacity: 0, transform: "translateY(-34px)" },
  { opacity: 1, transform: "none" },
];
const hop: Keyframe[] = [
  { transform: "none", easing: "ease-out" },
  { transform: "translateY(-26px)", offset: 0.35, easing: EXPO_OUT },
  { transform: "none" },
];

export function usePresents(shown: boolean) {
  const presentsRef = useRef<SVGGElement>(null);
  const shownBefore = useRef(false);
  const [added, setAdded] = useOneShot<true>();
  useLayoutEffect(() => {
    const move = pileMove({ shown, shownBefore: shownBefore.current, added: added !== null });
    if (shown) shownBefore.current = true;
    const pile = presentsRef.current;
    if (!move || !pile || !mayMove(pile) || !onScreen(pile.getBoundingClientRect())) return;
    if (move === "hop") {
      pile.animate(hop, { duration: HOP_MS });
      return;
    }
    [...pile.children].forEach((gift, i) => {
      gift.animate(land, { duration: LAND_MS, delay: i * LAND_STEP_MS, easing: EXPO_OUT, fill: "backwards" });
    });
  }, [shown, added]);
  const hopPresents = useCallback(() => setAdded(true), [setAdded]);
  return { presentsRef, hopPresents };
}

// Where each row stood just before React changed the list, measured from the
// list's own corner, and how far it had faded in if it was still arriving.
type Seen = Map<Element, Place & { opacity: number | null }>;

type MovingRowsProps = {
  ids: readonly string[];
  children?: ReactNode;
};

// Measure before React commits so a rapid search starts the next move from
// the actual position of each row, even partway through the last move.
export class MovingRows extends Component<MovingRowsProps, object, Seen | null> {
  private list: HTMLUListElement | null = null;
  private moves = new Map<Element, Animation>();

  private keep = (el: HTMLUListElement | null) => {
    this.list = el;
  };

  private play(row: Element, frames: Keyframe[]) {
    const move = row.animate(frames, { duration: ROW_MS, easing: EXPO_OUT });
    this.moves.set(row, move);
    const land = () => {
      if (this.moves.get(row) === move) this.moves.delete(row);
    };
    move.finished.then(land, land);
  }

  getSnapshotBeforeUpdate(before: MovingRowsProps): Seen | null {
    const list = this.list;
    if (!list || sameOrder(before.ids, this.props.ids) || !mayMove(list)) return null;
    const corner = list.getBoundingClientRect();
    const seen: Seen = new Map();
    for (const row of list.children) {
      const box = row.getBoundingClientRect();
      const opacity = this.moves.has(row) ? Number(getComputedStyle(row).opacity) : null;
      seen.set(row, { left: box.left - corner.left, top: box.top - corner.top, opacity });
    }
    return seen;
  }

  componentDidUpdate(_props: MovingRowsProps, _state: object, seen: Seen | null) {
    const list = this.list;
    if (!seen || !list) return;
    // Rows can only be read at rest, so every move under way is lifted off
    // before any row is read, and none starts until all have been.
    for (const move of this.moves.values()) move.cancel();
    this.moves.clear();
    const corner = list.getBoundingClientRect();
    const rows = [...list.children].map((row) => ({ row, box: row.getBoundingClientRect() }));
    for (const { row, box } of rows) {
      if (!onScreen(box)) continue;
      const was = seen.get(row);
      // After filtering, the old row may start outside the shorter list.
      if (!was || was.top >= corner.height || was.top + box.height <= 0) {
        this.play(row, rise);
        continue;
      }
      const by = shift(was, { left: box.left - corner.left, top: box.top - corner.top });
      if (!by && was.opacity === null) continue;
      this.play(row, [
        { opacity: was.opacity ?? 1, transform: by ? `translate(${by.left}px, ${by.top}px)` : "none" },
        { opacity: 1, transform: "none" },
      ]);
    }
  }

  componentWillUnmount() {
    for (const move of this.moves.values()) move.cancel();
    this.moves.clear();
  }

  render() {
    const { ids, children } = this.props;
    return (
      <ul ref={this.keep} className="wish-items wish-items-moving" hidden={ids.length === 0}>
        {children}
      </ul>
    );
  }
}
