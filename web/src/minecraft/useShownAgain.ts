import { useEffect, useRef } from "react";

// useShownAgain calls again when the page is shown again: from another tab,
// or restored from the browser's history.
export function useShownAgain(again: () => void) {
  const latest = useRef(again);
  latest.current = again;
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === "visible") latest.current();
    };
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) latest.current();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", restored);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", restored);
    };
  }, []);
}
