import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import {
  BACKUPS_PAGE,
  changeOperator,
  changePlayer,
  EDITION,
  getArchives,
  getOperators,
  getPlayers,
  madeAt,
  nameProblem,
  operatorOutcome,
  operatorWorlds,
  playerOutcome,
  removeQuestion,
  restoreArchive,
  restoreOutcome,
  restoreQuestion,
  samePlayer,
  sectionWorlds,
  showMore,
  sizeOf,
  SLOW_AFTER,
  SLOW_CHANGE,
  type Archive,
  type Edition,
  type Player,
  type World,
  type WorldOperators,
} from "./adminTools";
import { NO_WORLDS } from "./mods";
import { register, useFocusNext } from "./focusNext";

// Minecraft Admin's sections under the mods (.impeccable/surfaces/route-minecraft.md,
// "Players, operators and backups, 2026-11-14"): the allowlist every world
// shares, each world's operators, and each world's backups with a restore.
// They need only the grant, so they work while the mods can't be read. Each
// section says so when its list can't be read. One change is sent at a time
// in a section, and the list is read again after it, so the page shows what
// the server has rather than what was asked.

const key = (p: Player) => `${p.edition}:${p.name.toLowerCase()}`;

// A reader keeps only its newest answer, so a read that started earlier but
// landed later never puts an older list back. read gives what it got: the
// list, or null when it couldn't be read.
function useReader<T>(get: () => Promise<T | null>) {
  const [list, setList] = useState<T | null | undefined>(undefined);
  const latest = useRef(0);
  const read = useCallback(async () => {
    const id = ++latest.current;
    const got = await get();
    if (id === latest.current) setList(got);
    return got;
  }, [get]);
  return [list, read] as const;
}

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

// useSlow is true once a change has been on its way for SLOW_AFTER.
function useSlow(waiting: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setSlow(true), SLOW_AFTER);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [waiting]);
  return waiting && slow;
}

// Whether Players or Operators has a change on its way, so a page shown
// again doesn't read that list from under it.
type Changing = { players: boolean; operators: boolean };

// worlds: the worlds the mods last listed this visit, or null when they
// haven't been read.
export function AdminTools({ worlds: listed }: { worlds: World[] | null }) {
  // The allowlist and the operators are read here: the operators section
  // offers the allowlist's players, and a player taken off the allowlist is
  // taken off every world's operators too. undefined: not read yet; null:
  // couldn't be read.
  const [players, readPlayers] = useReader(getPlayers);
  const [operators, readOperators] = useReader(getOperators);
  // What the last operator change in each world did, by world id.
  const [operatorSaid, setOperatorSaid] = useState<Record<string, string>>({});
  // The worlds whose restore was accepted this visit. Every Restore of such
  // a world stays off until the page is reloaded, whatever else is drawn
  // again, so the lock is kept here rather than in a world's own card.
  const [restored, setRestored] = useState<ReadonlySet<string>>(() => new Set());
  const changing = useRef<Changing>({ players: false, operators: false });
  useEffect(() => {
    void readPlayers();
    void readOperators();
  }, [readPlayers, readOperators]);
  useShownAgain(() => {
    if (!changing.current.players) void readPlayers();
    if (!changing.current.operators) void readOperators();
  });

  const worlds = useMemo(() => sectionWorlds(listed, operators), [listed, operators]);

  // A player who leaves the allowlist stops being an operator in every
  // world, so no world's last line about them still stands.
  const removed = useCallback(async () => {
    setOperatorSaid({});
    return readOperators();
  }, [readOperators]);
  const sayOperator = useCallback((world: string, text: string) => {
    setOperatorSaid((said) => ({ ...said, [world]: text }));
  }, []);
  const accepted = useCallback((world: string) => {
    setRestored((r) => (r.has(world) ? r : new Set(r).add(world)));
  }, []);

  return (
    <>
      <Players
        players={players}
        read={readPlayers}
        worlds={worlds}
        operators={operators}
        onRemoved={removed}
        changing={changing.current}
      />
      <Operators
        worlds={worlds}
        players={players ?? []}
        listed={operators}
        read={readOperators}
        said={operatorSaid}
        onSaid={sayOperator}
        changing={changing.current}
      />
      <Backups worlds={worlds} operators={operators} readWorlds={readOperators} restored={restored} onRestored={accepted} />
    </>
  );
}

// id: the heading's, which the page's section links lead to. The heading
// takes focus when one is followed.
function Section({
  id,
  title,
  lead,
  titleRef,
  children,
}: {
  id: string;
  title: string;
  lead: string;
  titleRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  return (
    <section className="mcx" aria-labelledby={id}>
      <h2 ref={titleRef} id={id} className="mcx-title" tabIndex={-1}>
        {title}
      </h2>
      <p className="mcx-lead">{lead}</p>
      {children}
    </section>
  );
}

// A list that couldn't be read, with a way to read it again. Retry stays in
// place while it asks, and says so when the list still can't be read. Only
// what went wrong is the alert, so Retry's own words are never read out as
// a new one.
function Unread({ what, retry }: { what: string; retry: () => Promise<unknown> }) {
  const [checking, setChecking] = useState(false);
  const [said, setSaid] = useState("");
  const again = async () => {
    if (checking) return;
    setChecking(true);
    setSaid("");
    const read = await retry();
    setChecking(false);
    if (read === null) setSaid(`Checked just now. We still can’t load ${what}.`);
  };
  return (
    <div className="mcx-unread">
      <p role="alert">We can’t load {what} right now.</p>
      <button
        className="quiet-button"
        type="button"
        aria-disabled={checking || undefined}
        data-busy={checking || undefined}
        onClick={() => void again()}
      >
        {checking ? "Checking…" : "Retry"}
      </button>
      <p role="status">{said}</p>
    </div>
  );
}

// Escape answers a row's question the way its Keep or Cancel does, unless
// the change is already on its way.
const onEscape = (waiting: boolean, close: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Escape" || waiting) return;
  e.preventDefault();
  close();
};

// What the Players section is sending: an add, or the removal of one
// player, by key.
type PlayersPending = "adding" | { removing: string } | null;

function Players({
  players,
  read,
  worlds,
  operators,
  onRemoved,
  changing,
}: {
  players: Player[] | null | undefined;
  read: () => Promise<Player[] | null>;
  worlds: World[];
  operators: WorldOperators[] | null | undefined;
  onRemoved: () => Promise<WorldOperators[] | null>;
  changing: Changing;
}) {
  const [edition, setEdition] = useState<Edition>("java");
  const [name, setName] = useState("");
  const [pending, setPending] = useState<PlayersPending>(null);
  const [said, setSaid] = useState("");
  // What is wrong with the name typed, under its field: it breaks the
  // server's rules, or the server has no such player.
  const [problem, setProblem] = useState("");
  const [asking, setAsking] = useState("");
  const field = useId();
  const problemId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const question = useRef<HTMLSpanElement>(null);
  const saidLine = useRef<HTMLParagraphElement>(null);
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useFocusNext();
  const adding = pending === "adding";
  const removing = typeof pending === "object" && pending ? pending.removing : "";
  const busy = pending !== null || undefined;
  changing.players = pending !== null;
  const slow = useSlow(pending !== null);

  const change = async (operation: "add" | "remove", p: Player) => {
    if (pending) return;
    // The worlds where a player taken off is an operator until then.
    const before = operation === "remove" ? (operatorWorlds(p, worlds, operators) ?? []) : [];
    setPending(operation === "add" ? "adding" : { removing: key(p) });
    setSaid("");
    const code = await changePlayer(operation, p);
    const [, after] = await Promise.all([read(), operation === "remove" ? onRemoved() : null]);
    setPending(null);
    if (operation === "add" && (code === "player_not_found" || code === "linked_account")) {
      setProblem(playerOutcome(operation, p, code));
      return;
    }
    // What the operators now list says which of them went. If they can't
    // be read, the backend's rule stands: every one went.
    const still = after ? (operatorWorlds(p, worlds, after) ?? []) : [];
    setSaid(playerOutcome(operation, p, code, true, before.filter((w) => !still.includes(w))));
    if (operation === "add") {
      if (code === "") setName("");
    } else {
      setAsking("");
      // The question and its buttons are gone, so focus goes to what happened.
      focusNext(() => saidLine.current);
    }
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending) return;
    const typed = name.trim();
    const wrong = nameProblem(edition, typed);
    if (!wrong) return void change("add", { edition, name: typed });
    setSaid("");
    // Cleared first, so pressing Add player again says it again.
    setProblem("");
    requestAnimationFrame(() => setProblem(wrong));
  };

  // A new name or edition is a new question, so what was wrong with the
  // last one goes.
  const settle = () => {
    if (problem) setProblem("");
  };

  // A question is a new step, so the last change's line goes.
  const ask = (k: string) => {
    if (pending) return;
    setAsking(k);
    setSaid("");
    focusNext(() => question.current);
  };

  const keep = (k: string) => {
    if (pending) return;
    setAsking("");
    focusNext(() => removeButtons.current.get(k));
  };

  const retry = async () => {
    const got = await read();
    if (got !== null) focusNext(() => title.current);
    return got;
  };

  return (
    <Section id="players" title="Players" lead="Who can join. Every world shares this one allowlist." titleRef={title}>
      {players === undefined && <p className="mcx-quiet">Loading the players…</p>}
      {players === null && <Unread what="the players" retry={retry} />}
      {players && players.length === 0 && <p className="mcx-quiet">Nobody is on the allowlist yet.</p>}
      {players && players.length > 0 && (
        <ul className="mcx-list" role="list">
          {players.map((p) => {
            const k = key(p);
            return (
              <li key={k} className="mcx-item">
                <span className="mcx-name">
                  {p.name} <span className="mcx-tag">{EDITION[p.edition]}</span>
                </span>
                {asking === k ? (
                  <span className="mcx-confirm" onKeyDown={onEscape(busy === true, () => keep(k))}>
                    <span ref={question} className="mcx-confirm-question" tabIndex={-1}>
                      {removeQuestion(p, operatorWorlds(p, worlds, operators))}
                    </span>
                    <button
                      className="quiet-button"
                      type="button"
                      aria-disabled={busy}
                      data-busy={removing === k || undefined}
                      onClick={() => void change("remove", p)}
                    >
                      {removing === k ? "Removing…" : "Yes, remove"}
                    </button>
                    <button className="quiet-button" type="button" aria-disabled={busy} onClick={() => keep(k)}>
                      Keep
                    </button>
                  </span>
                ) : (
                  <button
                    ref={register(removeButtons.current, k)}
                    className="quiet-button"
                    type="button"
                    aria-disabled={busy}
                    onClick={() => ask(k)}
                  >
                    Remove<span className="visually-hidden"> {p.name}</span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {players !== undefined && players !== null && (
        <form className="mcx-add" onSubmit={add}>
          <fieldset className="mcx-edition">
            <legend className="mca-find-label">Edition</legend>
            {(["java", "bedrock"] as const).map((e) => (
              <label key={e}>
                <input
                  type="radio"
                  name={`${field}-edition`}
                  checked={edition === e}
                  aria-disabled={adding || undefined}
                  onChange={() => {
                    if (adding) return;
                    setEdition(e);
                    settle();
                  }}
                />
                {EDITION[e]}
              </label>
            ))}
          </fieldset>
          <label className="mca-search" htmlFor={field}>
            <span className="mca-find-label">{edition === "java" ? "Java account name" : "Bedrock gamertag"}</span>
            <input
              id={field}
              type="text"
              value={name}
              readOnly={adding}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={32}
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? problemId : undefined}
              onChange={(e) => {
                setName(e.target.value);
                settle();
              }}
            />
          </label>
          <button className="tactile tactile-small" type="submit" aria-disabled={busy} data-busy={adding || undefined}>
            {adding ? "Adding…" : "Add player"}
          </button>
          {/* Under the field on every width: the form's grid gives it a row
              of its own in the field's column. */}
          {problem && (
            <p id={problemId} className="mcx-error" role="alert">
              {problem}
            </p>
          )}
        </form>
      )}
      <p ref={saidLine} className="mcx-said" role="status" tabIndex={-1}>
        {said || (slow ? SLOW_CHANGE : "")}
      </p>
    </Section>
  );
}

// What the Operators section is sending: which world, which player and
// which way.
type OperatorPending = { world: string; key: string; operation: "add" | "remove" } | null;

function Operators({
  worlds,
  players,
  listed,
  read,
  said,
  onSaid,
  changing,
}: {
  worlds: World[];
  players: Player[];
  listed: WorldOperators[] | null | undefined;
  read: () => Promise<WorldOperators[] | null>;
  said: Record<string, string>;
  onSaid: (world: string, text: string) => void;
  changing: Changing;
}) {
  const [pending, setPending] = useState<OperatorPending>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const title = useRef<HTMLHeadingElement>(null);
  const saidLines = useRef(new Map<string, HTMLParagraphElement>());
  const focusNext = useFocusNext();
  changing.operators = pending !== null;
  const slow = useSlow(pending !== null);

  const change = async (world: World, operation: "add" | "remove", p: Player) => {
    if (pending) return;
    const pressed = document.activeElement;
    setPending({ world: world.id, key: key(p), operation });
    onSaid(world.id, "");
    const code = await changeOperator(world.id, operation, p);
    await read();
    setPending(null);
    setPicked((k) => ({ ...k, [world.id]: "" }));
    onSaid(world.id, operatorOutcome(operation, p, world.name, code));
    // A row or a menu that went took the pressed button with it, so focus
    // goes to what happened in that world.
    focusNext(() => (pressed?.isConnected ? null : saidLines.current.get(world.id)));
  };

  const retry = async () => {
    const got = await read();
    if (got !== null) focusNext(() => title.current);
    return got;
  };

  return (
    <Section
      id="operators"
      title="Operators"
      lead="An operator can change game rules, give items and stop the game from inside it. Only players on the allowlist can be one."
      titleRef={title}
    >
      {listed === undefined && <p className="mcx-quiet">Loading the operators…</p>}
      {listed === null && <Unread what="the operators" retry={retry} />}
      {listed && worlds.length === 0 && <p className="mcx-quiet">{NO_WORLDS.title}</p>}
      {listed &&
        worlds.map((w) => {
          const ops = listed.find((l) => l.id === w.id)?.operators ?? [];
          const offer = players.filter((p) => !ops.some((o) => samePlayer(o, p)));
          const choice = offer.find((p) => key(p) === picked[w.id]);
          const mine = pending?.world === w.id;
          const making = mine && pending.operation === "add";
          return (
            <div key={w.id} className="mcx-world">
              <h3 className="mcx-world-name">{w.name}</h3>
              {ops.length === 0 ? (
                <p className="mcx-quiet">No operators.</p>
              ) : (
                <ul className="mcx-list" role="list">
                  {ops.map((p) => {
                    const leaving = mine && pending.operation === "remove" && pending.key === key(p);
                    return (
                      <li key={key(p)} className="mcx-item">
                        <span className="mcx-name">
                          {p.name} <span className="mcx-tag">{EDITION[p.edition]}</span>
                        </span>
                        <button
                          className="quiet-button"
                          type="button"
                          aria-disabled={pending !== null || undefined}
                          data-busy={leaving || undefined}
                          onClick={() => void change(w, "remove", p)}
                        >
                          {leaving ? "Removing…" : "Remove"}
                          <span className="visually-hidden">
                            {" "}
                            {p.name} as an operator in {w.name}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {offer.length > 0 && (
                <div className="mcx-pick">
                  <label>
                    <span className="visually-hidden">Player to make an operator in {w.name}</span>
                    <select
                      value={picked[w.id] ?? ""}
                      onChange={(e) => setPicked((k) => ({ ...k, [w.id]: e.target.value }))}
                    >
                      <option value="">Choose a player</option>
                      {offer.map((p) => (
                        <option key={key(p)} value={key(p)}>
                          {p.name} ({EDITION[p.edition]})
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="quiet-button"
                    type="button"
                    aria-disabled={pending !== null || !choice || undefined}
                    data-busy={making || undefined}
                    onClick={() => choice && void change(w, "add", choice)}
                  >
                    Make operator
                  </button>
                </div>
              )}
              <p ref={register(saidLines.current, w.id)} className="mcx-said" role="status" tabIndex={-1}>
                {said[w.id] || (mine && slow ? SLOW_CHANGE : "")}
              </p>
            </div>
          );
        })}
    </Section>
  );
}

// readWorlds reads the operators again, which list every world, for when
// the page has no worlds from the mods either. restored: the worlds whose
// restore was accepted this visit.
function Backups({
  worlds,
  operators,
  readWorlds,
  restored,
  onRestored,
}: {
  worlds: World[];
  operators: WorldOperators[] | null | undefined;
  readWorlds: () => Promise<WorldOperators[] | null>;
  restored: ReadonlySet<string>;
  onRestored: (world: string) => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const focusNext = useFocusNext();
  const retry = async () => {
    const got = await readWorlds();
    if (got !== null) focusNext(() => title.current);
    return got;
  };
  return (
    <Section
      id="backups"
      title="Backups"
      lead="Every stop saves a backup of the world. Restoring one replaces the world as it is now, and only works while the world is stopped."
      titleRef={title}
    >
      {worlds.length === 0 && operators === undefined && <p className="mcx-quiet">Loading the worlds…</p>}
      {worlds.length === 0 && operators === null && <Unread what="the worlds" retry={retry} />}
      {worlds.length === 0 && operators && <p className="mcx-quiet">{NO_WORLDS.title}</p>}
      {worlds.map((w) => (
        <WorldBackups key={w.id} world={w} locked={restored.has(w.id)} onRestored={onRestored} />
      ))}
    </Section>
  );
}

// locked: a restore of this world was accepted this visit, so none of its
// backups takes another, and the line under them says so.
function WorldBackups({
  world,
  locked,
  onRestored,
}: {
  world: World;
  locked: boolean;
  onRestored: (world: string) => void;
}) {
  // "closed": not asked for yet, so a visit that never opens it asks nothing.
  const [archives, setArchives] = useState<Archive[] | null | "closed" | "loading">("closed");
  const [count, setCount] = useState(BACKUPS_PAGE);
  // The backup whose Restore is asking first, and the one on its way.
  const [asking, setAsking] = useState("");
  const [restoring, setRestoring] = useState("");
  // What the last restore that wasn't accepted answered.
  const [said, setSaid] = useState("");
  const saidId = useId();
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const question = useRef<HTMLSpanElement>(null);
  const saidLine = useRef<HTMLParagraphElement>(null);
  const restoreButtons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useFocusNext();
  const loading = archives === "loading";

  // read hands focus to what it brought: the first Restore, the line saying
  // there are none, or Retry.
  const read = async () => {
    const got = await getArchives(world.id);
    setArchives(got);
    focusNext(() => box.current?.querySelector<HTMLElement>(".mcx-list button, .mcx-quiet, .mcx-unread button"));
    return got;
  };

  // Show backups stays in place, waiting, until the backups come.
  const open = () => {
    if (archives !== "closed") return;
    setArchives("loading");
    void read();
  };

  // The backups Show more brings in start at the first one it revealed.
  const more = () => {
    const from = count;
    setCount(from + BACKUPS_PAGE);
    focusNext(() => list.current?.children[from]?.querySelector("button"));
  };

  // A question is a new step, so the last answer's line goes.
  const ask = (name: string) => {
    if (restoring || locked) return;
    setAsking(name);
    setSaid("");
    focusNext(() => question.current);
  };

  const keep = (name: string) => {
    if (restoring) return;
    setAsking("");
    focusNext(() => restoreButtons.current.get(name));
  };

  const restore = async (a: Archive) => {
    if (restoring || locked) return;
    setRestoring(a.name);
    setSaid("");
    const code = await restoreArchive(world.id, a.name);
    setRestoring("");
    setAsking("");
    if (code === "") onRestored(world.id);
    else setSaid(restoreOutcome(world.name, code));
    // The question and its buttons are gone, so focus goes to what happened.
    focusNext(() => saidLine.current);
  };

  const shown = Array.isArray(archives) ? archives.slice(0, count) : [];
  const busy = restoring !== "" || locked || undefined;
  const line = locked ? restoreOutcome(world.name, "") : said;

  return (
    <div ref={box} className="mcx-world">
      <h3 className="mcx-world-name">{world.name}</h3>
      {(archives === "closed" || loading) && (
        <button
          className="quiet-button"
          type="button"
          aria-disabled={loading || undefined}
          data-busy={loading || undefined}
          onClick={open}
        >
          {loading ? (
            "Loading the backups…"
          ) : (
            <>
              Show backups<span className="visually-hidden"> of {world.name}</span>
            </>
          )}
        </button>
      )}
      {archives === null && <Unread what={`${world.name}’s backups`} retry={read} />}
      {Array.isArray(archives) && archives.length === 0 && (
        <p className="mcx-quiet" tabIndex={-1}>
          No backups yet.
        </p>
      )}
      {shown.length > 0 && (
        <ul ref={list} className="mcx-list" role="list">
          {shown.map((a) => (
            <li key={a.name} className="mcx-item">
              <span className="mcx-name">
                {madeAt(a.made)} {sizeOf(a.size) && <span className="mcx-tag">{sizeOf(a.size)}</span>}
              </span>
              {asking === a.name ? (
                <span className="mcx-confirm" onKeyDown={onEscape(restoring !== "", () => keep(a.name))}>
                  <span ref={question} className="mcx-confirm-question" tabIndex={-1}>
                    {restoreQuestion(world.name)}
                  </span>
                  <button
                    className="quiet-button"
                    type="button"
                    aria-disabled={busy}
                    data-busy={restoring === a.name || undefined}
                    onClick={() => void restore(a)}
                  >
                    {restoring === a.name ? "Asking…" : "Yes, restore"}
                  </button>
                  <button className="quiet-button" type="button" aria-disabled={busy} onClick={() => keep(a.name)}>
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  ref={register(restoreButtons.current, a.name)}
                  className="quiet-button"
                  type="button"
                  aria-disabled={busy}
                  aria-describedby={locked ? saidId : undefined}
                  onClick={() => ask(a.name)}
                >
                  Restore<span className="visually-hidden"> the backup from {madeAt(a.made)}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {Array.isArray(archives) && archives.length > count && (
        <button className="quiet-button" type="button" onClick={more}>
          {showMore(archives.length - count)}
          <span className="visually-hidden"> backups of {world.name}</span>
        </button>
      )}
      <p ref={saidLine} id={saidId} className="mcx-said" role="status" tabIndex={-1}>
        {line && (
          <>
            {line} <a href="/minecraft">Open the Launcher</a>
          </>
        )}
      </p>
    </div>
  );
}
