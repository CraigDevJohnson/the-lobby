import { useCallback, useLayoutEffect, useState } from "react";

// useFocusNext moves focus in the commit that renders the change it was
// asked with, to what find returns then, so a control that went with the
// change never leaves focus on the page. The request is state, so it lands
// in the same commit as the updates made beside it.
export function useFocusNext() {
  const [next, setNext] = useState<{ find: () => HTMLElement | null | undefined } | null>(null);
  useLayoutEffect(() => {
    next?.find()?.focus();
  }, [next]);
  return useCallback((find: () => HTMLElement | null | undefined) => setNext({ find }), []);
}

// register keeps a row's control in a map by the row's key, so focus can
// go back to it when its question closes.
export function register<T extends HTMLElement>(map: Map<string, T>, k: string) {
  return (el: T | null) => {
    if (el) map.set(k, el);
    else map.delete(k);
  };
}
