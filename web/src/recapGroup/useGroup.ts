import { useEffect, useRef, useState } from "react";
import { useFocusNext } from "../minecraft/focusNext";
import type { Group, Route } from "./group";
import { createGroupRequests, START, type Held } from "./groupRequests";

// The recap's group as a page holds it, for its settings and for whatever else
// on the page speaks of it. lost is called when the site refuses this Member
// the group.
export type GroupHeld<G extends Group> = ReturnType<typeof useGroup<G>>;

export function useGroup<G extends Group>(route: Route<G>, lost?: () => void) {
  const [held, setHeld] = useState<Held<G>>(START);
  const card = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const line = useRef<HTMLParagraphElement>(null);
  const focusNext = useFocusNext();

  // When what had focus in the settings goes with the render, focus goes to
  // what the save did, or else to the title.
  const [requests] = useState(() =>
    createGroupRequests(route, {
      show: setHeld,
      refocus(to) {
        const had = document.activeElement;
        const here = card.current?.contains(had) ?? false;
        if (to === "line") focusNext(() => (here ? line.current : null));
        else focusNext(() => (here && !had?.isConnected ? title.current : null));
        return here;
      },
      lost,
    }),
  );
  useEffect(() => requests.stop, [requests]);

  const { said, group } = held;
  return {
    ...held,
    ...requests,
    by: route.by,
    said: said && said.revision === group?.revision ? said : null,
    owed: held.owed !== null,
    refs: { card, title, line },
  };
}
