import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Confirm } from "../Confirm";
import {
  afterRead,
  BACKUPS_PAGE,
  changeOperator,
  current,
  changePlayer,
  EDITION,
  emptyPlayerAndOperatorLists,
  getArchives,
  getOperators,
  getPlayers,
  hasRow,
  lostAccess,
  madeAt,
  madeParts,
  nameHelp,
  nameProblem,
  operatorLine,
  operatorWorlds,
  playerLine,
  playerOutcome,
  removeQuestion,
  restoreAccepted,
  restoreArchive,
  restoreQuestion,
  restoreRefused,
  retireOperator,
  samePlayer,
  sectionWorlds,
  showMore,
  sizeOf,
  SLOW_AFTER,
  SLOW_CHANGE,
  UNREAD,
  WERE_NO_WORLDS,
  worldsRead,
  type AcceptedRestores,
  type Archive,
  type Edition,
  type Got,
  type Listing,
  type Lost,
  type OperatorChange,
  type Player,
  type PlayerChange,
  type World,
  type WorldOperators,
  type WorldsRead,
} from "./adminTools";
import { useFailedRead, useRetry, type Retry, type RetryResult } from "./failedReads";
import { NO_WORLDS } from "./mods";
import { register, useFocusNext } from "./focusNext";
import { AdminQuestion, AdminSection, DisclosureMark, WorldHeading } from "./AdminSection";
import { AdminGoals, type Ledger } from "./AdminGoals";
import { useMedia } from "./useMedia";
import { useShownAgain } from "./useShownAgain";

// Minecraft Admin's sections under the mods (.impeccable/surfaces/route-minecraft.md,
// "Players, operators and backups, 2026-11-14"): the allowlist every world
// shares, each world's operators, and each world's backups with a restore.
// They need only the grant, so they work while the mods can't be read. A
// section that has never read its list says it can't load it; one whose
// newest read failed keeps the list it has and says it may be out of date.
// One change is sent at a time in a section, and the list is read again
// after it, so the page shows what the server has rather than what was
// asked.

const ADD_PLAYER = "add-player";

const key = (p: Player) => `${p.edition}:${p.name.toLowerCase()}`;

// A reader keeps only its newest answer, so a read that started earlier but
// landed later never puts an older list back, and a read that fails never
// takes away a list already shown. read gives what it got, its number,
// which the Listing's at names once that read gave the list, and whether
// the section shows its answer: false when a newer read had started.
// onLost hears an answer that says the Member is signed out or has lost
// the grant. keep changes the list kept, for what the page knows without
// reading it.
type Reading<T> = { got: Got<T>; id: number; applied: boolean };

function useReader<T>(get: () => Promise<Got<T>>, onLost: (code: Lost) => void) {
  const [listing, setListing] = useState<Listing<T>>(UNREAD);
  const started = useRef(0);
  const read = useCallback(async (): Promise<Reading<T>> => {
    const id = ++started.current;
    const got = await get();
    const applied = id === started.current;
    if (applied) setListing((l) => afterRead(l, got, id));
    if (!got.ok && lostAccess(got.code)) onLost(got.code);
    return { got, id, applied };
  }, [get, onLost]);
  const retry = useRetry(async (): Promise<RetryResult> => {
    const { got, applied } = await read();
    if (!applied) return "superseded";
    return got.ok ? "loaded" : "failed";
  });
  return [listing, read, retry, setListing] as const;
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

// worlds: the worlds the mods last listed this visit, or null when they
// haven't been read. onLost: a read or a change was answered signed out or
// no access, which the page takes at once. restored: the backups whose
// restore was accepted this visit, which the page keeps, so the lock
// outlasts these sections being taken away and shown again.
export function AdminTools({
  worlds: listed,
  modsFailed,
  onLost,
  restored,
  onRestored,
  ledger,
}: {
  worlds: World[] | null;
  modsFailed: boolean;
  ledger: Ledger;
  onLost: (code: Lost) => void;
  restored: AcceptedRestores;
  onRestored: (world: string, backup: Archive) => void;
}) {
  // The allowlist and the operators are read here: the operators section
  // offers the allowlist's players, and a player taken off the allowlist is
  // taken off every world's operators too.
  const [players, readPlayers, retryPlayers] = useReader(getPlayers, onLost);
  const [operators, readOperators, retryOperators, keepOperators] = useReader(getOperators, onLost);
  // A player taken off the allowlist: the operators are read again, and when
  // the removal went through, a list kept from before that read drops them,
  // since the backend has ended their operator status in every world.
  const removed = useCallback(
    async (p: Player, confirmed: boolean) => {
      const reading = await readOperators();
      if (confirmed) keepOperators((l) => retireOperator(l, p, reading.id));
      return reading;
    },
    [readOperators, keepOperators],
  );
  const [playerChange, setPlayerChange] = useState<PlayersPending>(null);
  const [operatorChange, setOperatorChange] = useState<OperatorPending>(null);
  // A removal also refreshes the operator list after the write.
  const operatorsBusy = !!operatorChange || (!!playerChange && playerChange !== "adding");
  const checkOperators = { ...retryOperators, checking: retryOperators.checking || operatorsBusy };
  useEffect(() => {
    void readPlayers();
    void readOperators();
  }, [readPlayers, readOperators]);
  useShownAgain(() => {
    if (!playerChange) void retryPlayers.start();
    if (!operatorsBusy) void retryOperators.start();
  });

  const worlds = useMemo(() => sectionWorlds(listed, operators.list), [listed, operators.list]);
  const found = worldsRead({ list: listed, failed: modsFailed }, operators);
  useFailedRead("players", players.failed ? retryPlayers.start : undefined, !!playerChange);
  useFailedRead(found === "unavailable" ? "worlds" : "operators", operators.failed ? retryOperators.start : undefined, operatorsBusy);

  return (
    <>
      <AdminGoals worlds={worlds} found={found} ledger={ledger} onLost={onLost} />
      <Players
        players={players}
        read={readPlayers}
        retry={{ ...retryPlayers, checking: retryPlayers.checking || !!playerChange }}
        worlds={worlds}
        operators={operators}
        onRemoved={removed}
        onLost={onLost}
        pending={playerChange}
        setPending={setPlayerChange}
      />
      <Operators
        worlds={worlds}
        allowlist={players}
        listed={operators}
        read={readOperators}
        retry={checkOperators}
        onLost={onLost}
        pending={operatorChange}
        setPending={setOperatorChange}
      />
      <Backups
        worlds={worlds}
        found={found}
        retryWorlds={checkOperators}
        restored={restored}
        onRestored={onRestored}
        onLost={onLost}
      />
    </>
  );
}

// A list that couldn't be read, with a way to read it again. It is there
// from the start, empty, so the first failure arrives in a status that
// already exists and sections that fail together are read out in turn.
// stale: a list read earlier this visit is still shown, so this is one
// quiet line over it rather than a status in its place. A Retry that still
// fails is the alert. Retry stays outside both live regions. focusLoaded
// takes focus from this Retry when it brings the list.
function Unread({
  failed,
  what,
  stale,
  retry: { checking, start },
  focusLoaded,
}: {
  failed: boolean;
  what: string;
  stale?: boolean;
  retry: Retry;
  focusLoaded: () => void;
}) {
  const [said, setSaid] = useState("");
  // What a Retry said belongs to the failure it was pressed on. Once the
  // list is read or checked again, by any path, a later failure starts as a
  // status again.
  if ((!failed || checking) && said) setSaid("");
  const again = async (pressed: HTMLElement) => {
    if (checking) return;
    const result = await start();
    if (result === "failed") setSaid(`Checked just now. We still can’t ${stale ? "read" : "load"} ${what}.`);
    if (result === "loaded" && document.activeElement === pressed) focusLoaded();
  };
  return (
    <div className="mcx-unread" data-stale={(failed && stale) || undefined}>
      <p role="status">{failed && !stale && `We can’t load ${what} right now.`}</p>
      {failed && stale && <p>We couldn’t read {what} again just now, so this may be out of date.</p>}
      {failed && (
        <button
          className="quiet-button"
          type="button"
          aria-disabled={checking || undefined}
          data-busy={checking || undefined}
          onClick={(e) => void again(e.currentTarget)}
        >
          {checking ? "Checking…" : "Retry"}
          <span className="visually-hidden"> {what}</span>
        </button>
      )}
      <p role="alert">{failed && said}</p>
    </div>
  );
}

// What the Players section is sending: an add, or the removal of one
// player, by key.
type PlayersPending = "adding" | { removing: string } | null;

function Players({
  players,
  read,
  retry,
  worlds,
  operators,
  onRemoved,
  onLost,
  pending,
  setPending,
}: {
  players: Listing<Player[]>;
  read: () => Promise<Reading<Player[]>>;
  retry: Retry;
  worlds: World[];
  operators: Listing<WorldOperators[]>;
  onRemoved: (p: Player, confirmed: boolean) => Promise<Reading<WorldOperators[]>>;
  onLost: (code: Lost) => void;
  pending: PlayersPending;
  setPending: (pending: PlayersPending) => void;
}) {
  const [edition, setEdition] = useState<Edition>("java");
  const [name, setName] = useState("");
  // The last change, whose line is drawn from it and the players as last
  // read, never kept as words.
  const [done, setDone] = useState<PlayerChange | null>(null);
  // What is wrong with the name typed, under its field: it breaks the
  // server's rules, or the server has no such player.
  const [problem, setProblem] = useState("");
  const [asking, setAsking] = useState("");
  const editionGroup = useId();
  const problemId = useId();
  const helpId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const saidLine = useRef<HTMLParagraphElement>(null);
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useFocusNext();
  const adding = pending === "adding";
  const removing = typeof pending === "object" && pending ? pending.removing : "";
  const busy = pending !== null || undefined;
  const slow = useSlow(pending !== null);

  // The name takes focus only if focus hasn't moved since Add player was pressed.
  const refuse = (why: string, pressed: Element | null) => {
    setProblem(why);
    if (document.activeElement === pressed) focusNext(() => field.current);
  };

  const change = async (operation: "add" | "remove", p: Player) => {
    if (pending) return;
    const pressed = document.activeElement;
    // The worlds where a player taken off is an operator until then, or
    // null when the operators couldn't be read.
    const before = operation === "remove" ? operatorWorlds(p, worlds, current(operators)) : [];
    setPending(operation === "add" ? "adding" : { removing: key(p) });
    setDone(null);
    const code = await changePlayer(operation, p);
    if (lostAccess(code)) {
      setPending(null);
      return onLost(code);
    }
    // The operators are read before the players, so the row leaves in the
    // commit that says what happened and focus never rests on nothing.
    const after = operation === "remove" ? await onRemoved(p, code === "") : null;
    const { id } = await read();
    setPending(null);
    // The field's error was cleared when the add was sent, so the same
    // refusal again is a new alert.
    if (operation === "add" && (code === "player_not_found" || code === "linked_account")) {
      refuse(playerOutcome(operation, p, code), pressed);
      return;
    }
    // What the operators now list says which of them went. If they can't
    // be read, the backend's rule stands: every one went.
    const still = after?.got.ok ? (operatorWorlds(p, worlds, after.got.list) ?? []) : [];
    setDone({ player: p, operation, code, after: id, operatorIn: before && before.filter((w) => !still.includes(w)) });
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
    if (!wrong) {
      // A name the page can send: what was wrong with the last one goes,
      // and comes back only if the server refuses this one.
      setProblem("");
      return void change("add", { edition, name: typed });
    }
    setDone(null);
    // Cleared first, so pressing Add player again says it again.
    setProblem("");
    const pressed = document.activeElement;
    requestAnimationFrame(() => refuse(wrong, pressed));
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
    setDone(null);
    focusNext(() => question.current);
  };

  const keep = (k: string) => {
    if (pending) return;
    setAsking("");
    focusNext(() => removeButtons.current.get(k));
  };

  const list = players.list;
  return (
    <AdminSection id="players" lead="The player list (allowlist) controls who can join. All worlds share it." titleRef={title}>
      {list === undefined && !players.failed && <p className="mcx-quiet">Loading the players…</p>}
      <Unread
        failed={players.failed}
        what="the players"
        stale={list !== undefined}
        retry={retry}
        focusLoaded={() => focusNext(() => title.current)}
      />
      {list && list.length === 0 && <p className="mcx-quiet">Nobody is on the player list yet.</p>}
      {list && list.length > 0 && (
        <ul className="mcx-list" role="list">
          {list.map((p) => {
            const k = key(p);
            return (
              <li key={k} className="mcx-item">
                <span className="mcx-name">
                  {p.name} <span className="mcx-tag">{EDITION[p.edition]}</span>
                </span>
                {asking === k ? (
                  <Confirm
                    className="mcx-confirm"
                    question={<AdminQuestion {...removeQuestion(p, operatorWorlds(p, worlds, current(operators)))} />}
                    keep="Keep"
                    confirm="Yes, remove"
                    waiting="Removing…"
                    pending={removing === k}
                    held={pending !== null && "both"}
                    onKeep={() => keep(k)}
                    onConfirm={() => void change("remove", p)}
                    questionRef={question}
                  />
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

      {list !== undefined && (
        <form className="mcx-add" onSubmit={add}>
          <fieldset className="mcx-edition">
            <legend className="mca-find-label">Edition</legend>
            {(["java", "bedrock"] as const).map((e) => (
              <label key={e}>
                <input
                  type="radio"
                  name={editionGroup}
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
          <label className="mca-search" htmlFor={ADD_PLAYER}>
            <span className="mca-find-label">{edition === "java" ? "Java account name" : "Bedrock gamertag"}</span>
            <input
              ref={field}
              id={ADD_PLAYER}
              type="text"
              value={name}
              readOnly={adding}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={32}
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? `${problemId} ${helpId}` : helpId}
              onChange={(e) => {
                setName(e.target.value);
                settle();
              }}
            />
          </label>
          <button className="tactile tactile-small" type="submit" aria-disabled={busy} data-busy={adding || undefined}>
            {adding ? "Adding…" : "Add player"}
          </button>
          {problem && (
            <p id={problemId} className="mcx-error mcg-problem" role="alert">
              {problem}
            </p>
          )}
          <p id={helpId} className="mcx-help">
            {nameHelp(edition)}
          </p>
        </form>
      )}
      <p ref={saidLine} className="mcx-said" role="status" tabIndex={-1}>
        {(done && playerLine(done, players)) || (slow ? SLOW_CHANGE : "")}
      </p>
    </AdminSection>
  );
}

// What the Operators section is sending: which world, which player and
// which way.
type OperatorPending = { world: string; key: string; operation: "add" | "remove" } | null;

// An operator's row, by its world and player.
const operatorRow = (w: World, p: Player) => `${w.id} ${key(p)}`;

function Operators({
  worlds,
  allowlist,
  listed,
  read,
  retry,
  onLost,
  pending,
  setPending,
}: {
  worlds: World[];
  allowlist: Listing<Player[]>;
  listed: Listing<WorldOperators[]>;
  read: () => Promise<Reading<WorldOperators[]>>;
  retry: Retry;
  onLost: (code: Lost) => void;
  pending: OperatorPending;
  setPending: (pending: OperatorPending) => void;
}) {
  // The last change in each world, by world id. Its line is drawn from it
  // and the operators as last read, never kept as words. Both are Maps: a
  // world's id comes from the server, and an object would answer an id
  // such as "constructor" with what it inherits.
  const [changes, setChanges] = useState<ReadonlyMap<string, OperatorChange>>(() => new Map());
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(() => new Map());
  const compact = useMedia("(max-width: 24rem)");
  // The row whose Remove is asking first: one question for the section.
  const [asking, setAsking] = useState("");
  const hintId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const saidLines = useRef(new Map<string, HTMLParagraphElement>());
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useFocusNext();
  const slow = useSlow(pending !== null);

  // A later read can empty the world's line that holds focus, and an empty
  // line is hidden, so focus left there moves to the section's title. It
  // runs before paint, while the hidden line still has focus.
  useLayoutEffect(() => {
    const at = document.activeElement;
    for (const line of saidLines.current.values()) if (line === at && !line.textContent) title.current?.focus();
  });

  const ask = (row: string) => {
    if (pending) return;
    setAsking(row);
    focusNext(() => question.current);
  };

  const keep = (row: string) => {
    if (pending) return;
    setAsking("");
    focusNext(() => removeButtons.current.get(row));
  };

  // A question goes with its row: an operator taken off the allowlist in
  // Players is not asked about again if they are made an operator later.
  const rowGone =
    asking !== "" &&
    !worlds.some((w) => listed.list?.find((l) => l.id === w.id)?.operators.some((p) => operatorRow(w, p) === asking));
  useEffect(() => {
    if (rowGone) setAsking("");
  }, [rowGone]);

  const change = async (world: World, operation: "add" | "remove", p: Player) => {
    if (pending) return;
    const pressed = document.activeElement;
    setPending({ world: world.id, key: key(p), operation });
    setChanges((c) => {
      const next = new Map(c);
      next.delete(world.id);
      return next;
    });
    const code = await changeOperator(world.id, operation, p);
    if (lostAccess(code)) {
      setPending(null);
      return onLost(code);
    }
    const { id } = await read();
    setPending(null);
    if (operation === "remove") setAsking("");
    setPicked((k) => new Map(k).set(world.id, ""));
    setChanges((c) => new Map(c).set(world.id, { player: p, operation, code, after: id }));
    // A row or a menu that went took the pressed button with it, so focus
    // goes to what happened in that world, or to the section's title when
    // that world has gone too.
    focusNext(() => {
      if (pressed?.isConnected) return null;
      const line = saidLines.current.get(world.id);
      return line?.textContent ? line : title.current;
    });
  };

  const list = listed.list;
  const onlyAdd =
    pending === null &&
    emptyPlayerAndOperatorLists(allowlist, worlds, listed) &&
    worlds.every((w) => !operatorLine(w, changes, listed));

  return (
    <AdminSection
      id="operators"
      lead="Operators can change game rules, give items and stop the game. Choose them from the player list."
      titleRef={title}
    >
      {list === undefined && !listed.failed && <p className="mcx-quiet">Loading the operators…</p>}
      <Unread
        failed={listed.failed}
        what="the operators"
        stale={list !== undefined}
        retry={retry}
        focusLoaded={() => focusNext(() => title.current)}
      />
      {current(listed) && worlds.length === 0 && <p className="mcx-quiet">{NO_WORLDS.title}</p>}
      {list && worlds.length > 0 && current(allowlist)?.length === 0 && (
        <p className="mcx-quiet">
          <a className="mcx-next" href={`#${ADD_PLAYER}`}>Add a player first</a>
        </p>
      )}
      {list &&
        worlds.map((w) => {
          const ops = list.find((l) => l.id === w.id)?.operators ?? [];
          const offer = (allowlist.list ?? []).filter((p) => !ops.some((o) => samePlayer(o, p)));
          const choice = offer.find((p) => key(p) === picked.get(w.id));
          const hint = choice ? (compact ? `${choice.name} (${EDITION[choice.edition]})` : "") : "Choose a player first.";
          const mine = pending?.world === w.id;
          const making = mine && pending.operation === "add";
          return (
            <div key={w.id} className="mcx-world" hidden={onlyAdd}>
              <WorldHeading name={w.name} scope="operators" />
              {ops.length === 0 ? (
                <p className="mcx-quiet">No operators.</p>
              ) : (
                <ul className="mcx-list" role="list">
                  {ops.map((p) => {
                    const row = operatorRow(w, p);
                    const leaving = mine && pending.operation === "remove" && pending.key === key(p);
                    return (
                      <li key={key(p)} className="mcx-item">
                        <span className="mcx-name">
                          {p.name} <span className="mcx-tag">{EDITION[p.edition]}</span>
                        </span>
                        {asking === row ? (
                          <Confirm
                            className="mcx-confirm"
                            question={`Remove ${p.name} as an operator in ${w.name}?`}
                            keep="Keep"
                            confirm="Yes, remove"
                            waiting="Removing…"
                            pending={leaving}
                            held={pending !== null && "both"}
                            onKeep={() => keep(row)}
                            onConfirm={() => void change(w, "remove", p)}
                            questionRef={question}
                          />
                        ) : (
                          <button
                            ref={register(removeButtons.current, row)}
                            className="quiet-button"
                            type="button"
                            aria-disabled={pending !== null || undefined}
                            onClick={() => ask(row)}
                          >
                            Remove
                            <span className="visually-hidden">
                              {" "}
                              {p.name} as an operator in {w.name}
                            </span>
                          </button>
                        )}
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
                      value={picked.get(w.id) ?? ""}
                      onChange={(e) => setPicked((k) => new Map(k).set(w.id, e.target.value))}
                    >
                      <option value="">{compact ? "Choose…" : "Choose a player"}</option>
                      {offer.map((p) => (
                        <option key={key(p)} value={key(p)}>
                          {p.name} ({EDITION[p.edition]})
                        </option>
                      ))}
                    </select>
                  </label>
                  {hint && (
                    <p id={`${hintId}-${w.id}`} className="mcx-help">
                      {hint}
                    </p>
                  )}
                  <button
                    className="quiet-button"
                    type="button"
                    aria-disabled={pending !== null || !choice || undefined}
                    aria-describedby={hint ? `${hintId}-${w.id}` : undefined}
                    data-busy={making || undefined}
                    onClick={() => choice && void change(w, "add", choice)}
                  >
                    Make operator
                  </button>
                </div>
              )}
              <p ref={register(saidLines.current, w.id)} className="mcx-said" role="status" tabIndex={-1}>
                {operatorLine(w, changes, listed) || (mine && slow ? SLOW_CHANGE : "")}
              </p>
            </div>
          );
        })}
    </AdminSection>
  );
}

function RestoreQuestion({ world, made }: { world: string; made: Date }) {
  const { question, notes } = restoreQuestion(world, madeAt(made));
  return (
    <>
      {question}
      {notes.map(({ lead, detail }) => (
        <span key={lead} className="mcx-restore-note">
          {" "}
          <strong>{lead}</strong> {detail}
        </span>
      ))}
    </>
  );
}

// retryWorlds reads the operators again, which list every world, for when
// the page has no worlds from the mods either. Operators reports that read's
// failure for both. restored: the backups whose restore was accepted this visit.
function Backups({
  worlds,
  found,
  retryWorlds,
  restored,
  onRestored,
  onLost,
}: {
  worlds: World[];
  found: WorldsRead;
  retryWorlds: Retry;
  restored: AcceptedRestores;
  onRestored: (world: string, backup: Archive) => void;
  onLost: (code: Lost) => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const focusNext = useFocusNext();
  return (
    <AdminSection
      id="backups"
      lead="Each world saves a backup when it stops. You can restore a backup only while the world is stopped. Dates and times are local to this device."
      titleRef={title}
    >
      {found === "loading" && <p className="mcx-quiet">Loading the worlds…</p>}
      <Unread
        failed={found === "unavailable"}
        what="the worlds"
        retry={retryWorlds}
        focusLoaded={() => focusNext(() => title.current)}
      />
      {found === "stale" && <p className="mcx-quiet">The world list may be out of date.</p>}
      {found === "empty" && <p className="mcx-quiet">{NO_WORLDS.title}</p>}
      {found === "was-empty" && <p className="mcx-quiet">{WERE_NO_WORLDS}</p>}
      {worlds.map((w) => (
        <WorldBackups
          key={w.id}
          world={w}
          accepted={restored.get(w.id)}
          onRestored={onRestored}
          onLost={onLost}
        />
      ))}
    </AdminSection>
  );
}

// accepted: the backup whose restore of this world was accepted this visit.
// What came of a restore is one status. An accepted one is said in its
// backup's row, or under the world's name while that row isn't shown.
function WorldBackups({
  world,
  accepted,
  onRestored,
  onLost,
}: {
  world: World;
  accepted: Archive | undefined;
  onRestored: (world: string, backup: Archive) => void;
  onLost: (code: Lost) => void;
}) {
  const [archives, setArchives] = useState<Archive[] | "failed" | "closed" | "loading">("closed");
  const [count, setCount] = useState(BACKUPS_PAGE);
  const [asking, setAsking] = useState("");
  const [restoring, setRestoring] = useState("");
  const [refused, setRefused] = useState("");
  const saidId = useId();
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const saidLine = useRef<HTMLParagraphElement>(null);
  const saidLink = useRef<HTMLAnchorElement>(null);
  const restoreButtons = useRef(new Map<string, HTMLButtonElement>());
  const latestRead = useRef(0);
  const focusNext = useFocusNext();
  const loading = archives === "loading";
  const open = archives !== "closed" && !loading;

  const read = async (): Promise<RetryResult> => {
    const request = ++latestRead.current;
    const got = await getArchives(world.id);
    const focused = document.activeElement;
    const onResult = [saidLine, saidLink].find((r) => r.current && r.current === focused);
    if (!got.ok && lostAccess(got.code)) onLost(got.code);
    if (request !== latestRead.current) return "superseded";
    setArchives(got.ok ? got.list : "failed");
    // The result moves into its row when the list brings that row back.
    if (onResult) focusNext(() => onResult.current);
    return got.ok ? "loaded" : "failed";
  };
  const retry = useRetry(read);
  useFailedRead("backups", archives === "failed" ? retry.start : undefined);

  const focusResult = () =>
    focusNext(() => box.current?.querySelector<HTMLElement>(".mcx-list button, .mcx-quiet, .mcx-unread button"));

  const show = async (pressed: HTMLButtonElement) => {
    if (archives !== "closed") return;
    setArchives("loading");
    const result = await read();
    if (result !== "superseded" && document.activeElement === pressed) focusResult();
  };

  const hide = () => {
    if (loading || restoring) return;
    ++latestRead.current;
    setArchives("closed");
    setCount(BACKUPS_PAGE);
    setAsking("");
  };

  // The backups Show more brings in start at the first one it revealed.
  const more = () => {
    const from = count;
    setCount(from + BACKUPS_PAGE);
    focusNext(() => list.current?.children[from]?.querySelector("button"));
  };

  // A question is a new step, so the last answer's line goes.
  const ask = (name: string) => {
    if (restoring || accepted) return;
    setAsking(name);
    setRefused("");
    focusNext(() => question.current);
  };

  const keep = (name: string) => {
    if (restoring) return;
    setAsking("");
    focusNext(() => restoreButtons.current.get(name));
  };

  const restore = async (a: Archive) => {
    if (restoring || accepted) return;
    setRestoring(a.name);
    setRefused("");
    const code = await restoreArchive(world.id, a.name);
    setRestoring("");
    if (lostAccess(code)) return onLost(code);
    setAsking("");
    if (code === "") onRestored(world.id, a);
    else setRefused(code);
    // The question and its buttons are gone, so focus goes to what happened.
    focusNext(() => saidLine.current);
  };

  const shown = Array.isArray(archives) ? archives.slice(0, count) : [];
  const busy = restoring !== "" || accepted !== undefined || undefined;
  const line = accepted ? restoreAccepted(world.name, madeAt(accepted.made)) : refused ? restoreRefused(world.name, refused) : "";
  const said = (
    <p ref={saidLine} id={saidId} className="mcx-said" role="status" tabIndex={-1}>
      {line && (
        <>
          {line}
          {refused !== "unknown_world" && (
            <a ref={saidLink} className="mcx-next" href="/minecraft">
              {accepted ? "Check progress on the Launcher" : "Open the Launcher"}
            </a>
          )}
        </>
      )}
    </p>
  );

  return (
    <div ref={box} className="mcx-world">
      <WorldHeading name={world.name} scope="backups" />
      {!line && (
        <p className="mcx-check">
          <a className="mcx-next" href="/minecraft">Check {world.name} on the Launcher</a>{" "}
          <span>Or ask someone with Launcher access.</span>
        </p>
      )}
      <button
        className="mcx-toggle"
        type="button"
        aria-expanded={open}
        aria-disabled={loading || restoring !== "" || undefined}
        data-busy={loading || undefined}
        onClick={(e) => (open ? hide() : void show(e.currentTarget))}
      >
        <DisclosureMark />
        {loading ? (
          "Loading the backups…"
        ) : (
          <>
            {open ? "Hide backups" : "Show backups"}
            <span className="visually-hidden"> of {world.name}</span>
          </>
        )}
      </button>
      {accepted && !hasRow(shown, accepted) && said}
      <Unread failed={archives === "failed"} what={`${world.name}’s backups`} retry={retry} focusLoaded={focusResult} />
      {Array.isArray(archives) && archives.length === 0 && (
        <p className="mcx-quiet" tabIndex={-1}>
          No backups yet.
        </p>
      )}
      {shown.length > 0 && (
        <ul ref={list} className="mcx-list" role="list">
          {shown.map((a) => (
            <li key={a.name} className="mcx-item mcx-backup" data-accepted={a.name === accepted?.name || undefined}>
              <span className="mcx-name">
                {madeParts(a.made).map((part) => (
                  <Fragment key={part}>
                    <span className="mcx-made">{part}</span>{" "}
                  </Fragment>
                ))}
                {sizeOf(a.size) && <span className="mcx-tag">{sizeOf(a.size)}</span>}
              </span>
              {asking === a.name ? (
                <Confirm
                  className="mcx-confirm mcx-restore"
                  question={<RestoreQuestion world={world.name} made={a.made} />}
                  keep={`Keep ${world.name} as it is`}
                  confirm="Yes, restore"
                  waiting="Restoring…"
                  pending={restoring === a.name}
                  onKeep={() => keep(a.name)}
                  onConfirm={() => void restore(a)}
                  questionRef={question}
                />
              ) : (
                <button
                  ref={register(restoreButtons.current, a.name)}
                  className="quiet-button"
                  type="button"
                  aria-disabled={busy}
                  aria-describedby={accepted ? saidId : undefined}
                  onClick={() => ask(a.name)}
                >
                  Review restore<span className="visually-hidden"> of the backup from {madeAt(a.made)}</span>
                </button>
              )}
              {a.name === accepted?.name && said}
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
      {!accepted && said}
    </div>
  );
}
