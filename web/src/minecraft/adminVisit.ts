import { createContext, useContext, useEffect, useEffectEvent, useRef } from "react";

// A return refreshes the mounted sections only after the site has
// confirmed the same Member can still use Admin.
export const AdminVisit = createContext(0);

export function useAdminRefresh(again: () => void) {
  const visit = useContext(AdminVisit);
  const seen = useRef(visit);
  const refresh = useEffectEvent(again);
  useEffect(() => {
    if (seen.current === visit) return;
    seen.current = visit;
    refresh();
  }, [visit]);
}
