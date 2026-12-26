import { latestRead } from "../pageReads.ts";

// Whether the league's schedule service is down, as the page knows it: asked
// once as the page opens, then corrected by what people's own lookups hear.

// What a lookup that worked says about the league.
// "team": the league itself answered. Last known games are not that.
// "list": the backend answered, perhaps from the Team list it keeps.
type Heard = "team" | "list";

const listeners = new Set<(heard: Heard) => void>();

export function heardLeague(heard: Heard) {
  for (const listen of listeners) listen(heard);
}

export type LeagueWatch = {
  // Asks again for a person who comes back to the page, while the warning
  // shows or a Team waits for the league. An outage newer than the page's
  // question leaves Teams waiting with no warning.
  again: (waiting?: boolean) => void;
  stop: () => void;
};

// Asks whether the league is answering and says when that changes. If the
// question fails, nothing is known and nothing is said. onAnswering hears
// every sign that the league answers, also when no warning showed: "list" when
// it is only the backend saying so, perhaps from a check it made earlier.
export function watchLeague(ask: (signal: AbortSignal) => Promise<boolean>, onDown: (down: boolean) => void, onAnswering: (heard: Heard) => void = () => {}): LeagueWatch {
  let down = false;
  // Only the newest question counts, and none sent before the league
  // answered a lookup.
  const pending = latestRead();
  let latest = 0;
  const set = (now: boolean) => {
    if (now === down) return;
    down = now;
    onDown(now);
  };
  const look = () => {
    const id = ++latest;
    ask(pending.start()).then(
      (answering) => {
        if (id !== latest) return;
        set(!answering);
        if (answering) onAnswering("list");
      },
      () => {},
    );
  };
  const listen = (heard: Heard) => {
    if (heard === "team") {
      latest++;
      set(false);
      onAnswering(heard);
    } else if (down) {
      look();
    }
  };
  listeners.add(listen);
  look();
  return {
    again: (waiting = false) => {
      if (down || waiting) look();
    },
    stop: () => {
      latest++;
      pending.cancel();
      listeners.delete(listen);
    },
  };
}
