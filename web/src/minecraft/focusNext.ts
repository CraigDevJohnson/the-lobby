import { useCallback, useEffect, useRef } from "react";

// useFocusNext moves focus once the render after a change has landed, to
// what find returns then, so a control that went with the change never
// leaves focus on the page.
export function useFocusNext() {
  const next = useRef<(() => HTMLElement | null | undefined) | null>(null);
  useEffect(() => {
    const find = next.current;
    next.current = null;
    find?.()?.focus();
  });
  return useCallback((find: () => HTMLElement | null | undefined) => {
    next.current = find;
  }, []);
}

// register keeps a row's control in a map by the row's key, so focus can
// go back to it when its question closes.
export function register<T extends HTMLElement>(map: Map<string, T>, k: string) {
  return (el: T | null) => {
    if (el) map.set(k, el);
    else map.delete(k);
  };
}
