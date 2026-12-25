// Whether the league's schedule service is down, as the page knows it: asked
// once as the page opens, then corrected by what people's own lookups hear.

// What a lookup that worked says about the league.
// "team": the league itself answered. Teams and games are always read live.
// "list": the backend answered, perhaps from the Team list it keeps.
type Heard = "team" | "list";

const listeners = new Set<(heard: Heard) => void>();

export function heardLeague(heard: Heard) {
  for (const listen of listeners) listen(heard);
}

export type LeagueWatch = {
  // Asks again while the warning shows, for a person who comes back to it.
  again: () => void;
  stop: () => void;
};

// Asks whether the league is answering and says when that changes. If the
// question fails, nothing is known and nothing is said.
export function watchLeague(ask: () => Promise<boolean>, onDown: (down: boolean) => void): LeagueWatch {
  let down = false;
  // Only the newest question counts, and none sent before the league
  // answered a lookup.
  let latest = 0;
  const set = (now: boolean) => {
    if (now === down) return;
    down = now;
    onDown(now);
  };
  const look = () => {
    const id = ++latest;
    ask().then(
      (answering) => {
        if (id === latest) set(!answering);
      },
      () => {},
    );
  };
  const listen = (heard: Heard) => {
    if (heard === "team") {
      latest++;
      set(false);
    } else if (down) {
      look();
    }
  };
  listeners.add(listen);
  look();
  return {
    again: () => {
      if (down) look();
    },
    stop: () => {
      latest++;
      listeners.delete(listen);
    },
  };
}
