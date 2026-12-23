import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

type FocusTarget = () => HTMLElement | null | undefined;

// useFocusNext moves focus in the commit that renders the change it was
// asked with, to what find returns then, so a control that went with the
// change never leaves focus on the page. The request is state, so it lands
// in the same commit as the updates made beside it.
export function useFocusNext() {
  const [next, setNext] = useState<{ find: FocusTarget; block?: ScrollLogicalPosition } | null>(null);
  useLayoutEffect(() => {
    if (!next) return;
    const target = next.find();
    if (!target) return;
    if (next.block) target.scrollIntoView({ block: next.block });
    target.focus({ preventScroll: !!next.block });
  }, [next]);
  return useCallback((find: FocusTarget, block?: ScrollLogicalPosition) => setNext({ find, block }), []);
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
          focusNext(() => {
            if (document.activeElement !== document.body) return null;
            const target = latest.current();
            target?.scrollIntoView({ block: target instanceof HTMLButtonElement ? "center" : "start" });
            return target;
          });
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
