import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

type FocusTarget = () => HTMLElement | null | undefined;
type Focus = (target: HTMLElement) => void;

export function scrollToShow(starts: number[], end: number, view: { top: number; bottom: number }): number | null {
  const start = starts.find((top) => end - top <= view.bottom - view.top);
  if (start === undefined) return null;
  return start < view.top ? start - view.top : Math.max(0, end - view.bottom);
}

const px = (length: string) => parseFloat(length) || 0;

export function focusAction(target: HTMLElement) {
  target.focus({ preventScroll: true });
  const action = target.closest(".mcg-ask, .mcg-actions, .mcx-restore, .mcx-record") ?? target;
  const context = target.closest(".mcg-form, .mcx-backup");
  const starts = context ? [context, ...context.querySelectorAll(".mcg-field")] : [];
  const { top, bottom } = action.getBoundingClientRect();
  const root = document.documentElement;
  const padding = getComputedStyle(root);
  const margin = getComputedStyle(action);
  const by = scrollToShow([...starts.map((el) => el.getBoundingClientRect().top), top], bottom, {
    top: px(padding.scrollPaddingTop) + px(margin.scrollMarginTop),
    bottom: root.clientHeight - px(padding.scrollPaddingBottom) - px(margin.scrollMarginBottom),
  });
  if (by === null) target.scrollIntoView({ block: "start" });
  else if (by) window.scrollBy(0, by);
}

// useFocusNext moves focus in the commit that renders the change it was
// asked with, to what find returns then, so a control that went with the
// change never leaves focus on the page. The request is state, so it lands
// in the same commit as the updates made beside it.
export function useFocusNext() {
  const [next, setNext] = useState<{ find: FocusTarget; focus?: Focus } | null>(null);
  useLayoutEffect(() => {
    if (!next) return;
    const target = next.find();
    if (!target) return;
    if (next.focus) next.focus(target);
    else target.focus();
  }, [next]);
  return useCallback((find: FocusTarget, focus?: Focus) => setNext({ find, focus }), []);
}

function focusReplacement(target: HTMLElement) {
  if (target.closest(".mca-outcome")) return target.focus({ preventScroll: true });
  if (target.closest(".mcx-record, .mcx-backup > .mcx-said")) return focusAction(target);
  target.scrollIntoView({ block: target instanceof HTMLButtonElement ? "center" : "start" });
  target.focus();
}

// A different control or a returning tab can finish the read. Check focus
// when React detaches this control, before the browser drops it to the body.
export function useFocusOnRemoval<T extends HTMLElement>(find: FocusTarget, track?: RefObject<T | null>) {
  const focusNext = useFocusNext();
  const latest = useRef(find);
  useLayoutEffect(() => {
    latest.current = find;
  }, [find]);
  return useCallback(
    (control: T | null) => {
      if (!control) return;
      if (track) track.current = control;
      return () => {
        if (track?.current === control) track.current = null;
        if (document.activeElement === control) {
          focusNext(() => (document.activeElement === document.body ? latest.current() : null), focusReplacement);
        }
      };
    },
    [focusNext, track],
  );
}

// register keeps a row's control in a map by the row's key, so focus can
// go back to it when its question closes.
export function register<T extends HTMLElement>(map: Map<string, T>, k: string) {
  return (el: T | null) => {
    if (el) map.set(k, el);
    else map.delete(k);
  };
}
