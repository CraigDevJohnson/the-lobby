import { useCallback, useRef, useState } from "react";

// useHeld keeps a value in state and in a ref, so an answer that arrives
// before the next render reads what is on screen.
export function useHeld<T>(first: T) {
  const [value, setValue] = useState(first);
  const now = useRef(first);
  const set = useCallback((v: T) => {
    now.current = v;
    setValue(v);
  }, []);
  return [value, now, set] as const;
}
