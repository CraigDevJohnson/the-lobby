import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ADD_PLAYER, arrivalSection } from "./adminNav";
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
  hasNameFormatError,
  lostAccess,
  nameHelp,
  nameProblem,
  operatorLine,
  operatorOffer,
  operatorWorlds,
  playerLine,
  playerOutcome,
  removeQuestion,
  retireOperator,
  samePlayer,
  sectionWorlds,
  showMore,
  SLOW_AFTER,
  SLOW_CHANGE,
  UNREAD,
  worldsRead,
  type Archive,
  type Edition,
  type Got,
  type Listing,
  type Lost,
  type OperatorChange,
  type Player,
  type PlayerChange,
  type World,
  type WorldArchives,
  type WorldOperators,
  type WorldsRead,
} from "./adminTools";
import { RetryButton, WorldsUnread } from "./FailedSections";
import { HoldPlace } from "./HoldPlace";
import { KeptCopies, useRelease } from "./KeptCopies";
import { useFailedRead, useRetry, type Retry, type RetryResult } from "./failedReads";
import { NO_WORLDS } from "./mods";
import { BackupName, RestoreQuestion, ReviewButton, ReviewRefusal, useRestoreRecords } from "./RestoreRecord";
import { restoreOf, sentWords, type RestoreRequests, type Restores, type WorldRestore } from "./restores";
import { register, focusAction, useFocusNext, useFocusOnRemoval } from "./focusNext";
import { AdminQuestion, AdminSection, DisclosureMark, WorldHeading } from "./AdminSection";
import { AdminGoals, type Ledger } from "./AdminGoals";
import { useMedia } from "./useMedia";
import { useAdminRefresh } from "./adminVisit";

// Minecraft Admin's sections under the mods (.impeccable/surfaces/route-minecraft.md,
// "Players, operators and backups, 2026-11-14"): the allowlist every world
// shares, each world's operators, and each world's backups with a restore.
// They need only the grant, so they work while the mods can't be read. A
// section that has never read its list says it can't load it; one whose
// newest read failed keeps the list it has and says it may be out of date.
// One change is sent at a time in a section, and the list is read again
// after it, so the page shows what the server has rather than what was
// asked.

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
// no access, which the page takes at once.
export function AdminTools({
  worlds: listed,
  modsFailed,
  launcher,
  onLost,
  restores,
  requests,
  say,
  ledger,
}: {
  worlds: World[] | null;
  modsFailed: boolean;
  launcher: boolean;
  ledger: Ledger;
  onLost: (code: Lost) => void;
  restores: Restores;
  requests: RestoreRequests;
  say: (text: string) => void;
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
    void retryPlayers.start();
    void retryOperators.start();
  }, [readPlayers, readOperators]);
  useAdminRefresh(() => {
    if (!playerChange) void retryPlayers.start();
    if (!operatorsBusy) void retryOperators.start();
  });

  const found = worldsRead({ list: listed, failed: modsFailed }, operators);
  const worlds = useMemo(() => (found === "loading" ? [] : sectionWorlds(listed, operators.list)), [found, listed, operators.list]);
  useFailedRead("players", players.failed ? retryPlayers.start : undefined, !!playerChange);
  const missingWorlds = found === "unavailable" || found === "was-empty";
  useFailedRead(missingWorlds ? "worlds" : "operators", operators.failed ? retryOperators.start : undefined, operatorsBusy);

  return (
    <>
      <HoldPlace on={[players, operators]} />
      <AdminGoals worlds={worlds} found={found} ledger={ledger} onLost={onLost} />
      <Players
        players={players}
        read={readPlayers}
        retry={{ ...retryPlayers, checking: retryPlayers.checking || !!playerChange }}
        worlds={worlds}
        // With no worlds to name yet, a removal can't say where it ends
        // operator status, only that it does.
        operators={found === "loading" ? UNREAD : operators}
        onRemoved={removed}
        onLost={onLost}
        pending={playerChange}
        setPending={setPlayerChange}
      />
      <Operators
        worlds={worlds}
        found={found}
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
        launcher={launcher}
        restores={restores}
        requests={requests}
        say={say}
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
// fails is the alert. Retry stays outside both live regions.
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
  focusLoaded: () => HTMLElement | null | undefined;
}) {
  const [said, setSaid] = useState("");
  // What a Retry said belongs to the failure it was pressed on. Once the
  // list is read or checked again, by any path, a later failure starts as a
  // status again.
  if ((!failed || checking) && said) setSaid("");
  const keepFocus = useFocusOnRemoval(focusLoaded);
  const again = async () => {
    if (checking) return;
    const result = await start();
    if (result === "failed") setSaid(`Checked just now. We still can’t ${stale ? "read" : "load"} ${what}.`);
  };
  return (
    <div className="mcx-unread" data-stale={(failed && stale) || undefined}>
      <p role="status">{failed && !stale && `We can’t load ${what} right now.`}</p>
      {failed && stale && <p>We couldn’t read {what} again just now, so this may be out of date.</p>}
      {failed && (
        <RetryButton ref={keepFocus} what={what} checking={checking} onClick={() => void again()} />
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
    // A hidden section stays mounted. A removed one must not refresh
    // either list, even if the change succeeded.
    if (!title.current) return;
    // The operators are read before the players, so the row leaves in the
    // commit that says what happened and focus never rests on nothing.
    const after = operation === "remove" ? await onRemoved(p, code === "") : null;
    if (after && (!title.current || (!after.got.ok && lostAccess(after.got.code)))) return;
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
      focusNext(() => document.activeElement === document.body ? saidLine.current : null);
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
  // On a direct visit the fragment can arrive before the player list and its form.
  const hasForm = list !== undefined;
  useLayoutEffect(() => {
    if (hasForm && document.activeElement === document.body && !window.scrollY && arrivalSection(location.hash) === ADD_PLAYER) {
      field.current?.focus();
    }
  }, [hasForm]);

  const showNameHelp = !problem || !hasNameFormatError(edition, name.trim());
  return (
    <AdminSection id="players" lead="The player list (allowlist) controls who can join. All worlds share it." titleRef={title}>
      {list === undefined && !players.failed && <p className="mcx-quiet">Loading the players…</p>}
      <Unread
        failed={players.failed}
        what="the players"
        stale={list !== undefined}
        retry={retry}
        focusLoaded={() => title.current}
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

      {hasForm && (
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
              aria-describedby={[problem && problemId, showNameHelp && helpId].filter(Boolean).join(" ")}
              onChange={(e) => {
                setName(e.target.value);
                settle();
              }}
            />
          </label>
          <button className="tactile tactile-small" type="submit" aria-disabled={busy} data-busy={adding || undefined}>
            {adding ? "Adding…" : "Add player"}
          </button>
          {showNameHelp && (
            <p id={helpId} className="mcx-help">
              {nameHelp(edition)}
            </p>
          )}
          {problem && (
            <p id={problemId} className="mcx-error mcg-problem" role="alert">
              {problem}
            </p>
          )}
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
  found,
  allowlist,
  listed,
  read,
  retry,
  onLost,
  pending,
  setPending,
}: {
  worlds: World[];
  found: WorldsRead;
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
  const keepOfferFocus = useFocusOnRemoval<HTMLButtonElement>(() => title.current);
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
    const code = await changeOperator(world.id, operation, p);
    if (!title.current) return;
    if (lostAccess(code)) {
      setPending(null);
      return onLost(code);
    }
    const { id } = await read();
    setPending(null);
    if (operation === "remove") setAsking("");
    setPicked((k) => (k.get(world.id) === key(p) ? new Map(k).set(world.id, "") : k));
    setChanges((c) => new Map(c).set(world.id, { player: p, operation, code, after: id }));
    focusNext(() => {
      if (pressed?.isConnected || document.activeElement !== document.body) return null;
      const line = saidLines.current.get(world.id);
      return line?.textContent ? line : title.current;
    });
  };

  const list = listed.list;
  const onlyAdd =
    pending === null &&
    emptyPlayerAndOperatorLists(allowlist, worlds, listed) &&
    worlds.every((w) => !operatorLine(w, changes, listed));
  const reuse = operatorOffer(worlds, changes, allowlist, listed);
  const sending = (w: World, p: Player) => pending?.operation === "add" && pending.world === w.id && pending.key === key(p);

  return (
    <AdminSection
      id="operators"
      lead="Operators can change game rules, give items and stop the game. Choose them from the player list."
      titleRef={title}
    >
      {list === undefined && !listed.failed && <p className="mcx-quiet">Loading the operators…</p>}
      {list && found === "loading" && <p className="mcx-quiet">Loading the worlds…</p>}
      <Unread
        failed={listed.failed}
        what="the operators"
        stale={list !== undefined}
        retry={retry}
        focusLoaded={() => title.current}
      />
      {current(listed) && found === "empty" && <p className="mcx-quiet">{NO_WORLDS.title}</p>}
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
                            Remove operator
                            <span className="visually-hidden">
                              {" "}
                              {p.name} in {w.name}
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
                    data-busy={(choice && sending(w, choice)) || undefined}
                    onClick={() => choice && void change(w, "add", choice)}
                  >
                    Make operator
                  </button>
                </div>
              )}
              <p ref={register(saidLines.current, w.id)} className="mcx-said" role="status" tabIndex={-1}>
                {mine ? slow && SLOW_CHANGE : operatorLine(w, changes, listed)}
              </p>
              {reuse?.from === w.id && (
                <div className="mcx-reuse" role="group" aria-labelledby={`${hintId}-reuse`}>
                  <p id={`${hintId}-reuse`}>
                    Make {reuse.player.name} ({EDITION[reuse.player.edition]}) an operator in another world?
                  </p>
                  {reuse.worlds.map((other) => (
                    <button
                      key={other.id}
                      ref={keepOfferFocus}
                      className="quiet-button"
                      type="button"
                      aria-disabled={pending !== null || undefined}
                      data-busy={sending(other, reuse.player) || undefined}
                      onClick={() => void change(other, "add", reuse.player)}
                    >
                      Make operator in {other.name}
                      <span className="visually-hidden">
                        {" "}
                        for {reuse.player.name} ({EDITION[reuse.player.edition]})
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
    </AdminSection>
  );
}

function Backups({
  worlds,
  found,
  launcher,
  restores,
  requests,
  say,
  onLost,
}: {
  worlds: World[];
  found: WorldsRead;
  launcher: boolean;
  restores: Restores;
  requests: RestoreRequests;
  say: (text: string) => void;
  onLost: (code: Lost) => void;
}) {
  return (
    <AdminSection
      id="backups"
      lead={
        <>
          Each world saves a backup when it stops. <strong>Review restore</strong> checks whether the world can be
          restored and tells you if it needs to stop first. Nothing changes until you confirm. Dates and times are local to this device.
        </>
      }
    >
      {found === "loading" && <p className="mcx-quiet">Loading the worlds…</p>}
      <WorldsUnread section="backups" found={found} />
      {found === "stale" && <p className="mcx-quiet">The world list may be out of date.</p>}
      {found === "empty" && <p className="mcx-quiet">{NO_WORLDS.title}</p>}
      {worlds.map((w) => (
        <WorldBackups key={w.id} world={w} launcher={launcher} restore={restoreOf(restores, w.id)} requests={requests} say={say} onLost={onLost} />
      ))}
    </AdminSection>
  );
}

function WorldBackups({
  world,
  launcher,
  restore,
  requests,
  say,
  onLost,
}: {
  world: World;
  launcher: boolean;
  restore: WorldRestore;
  requests: RestoreRequests;
  say: (text: string) => void;
  onLost: (code: Lost) => void;
}) {
  const [archives, setArchives] = useState<WorldArchives | "failed" | "closed" | "loading">("closed");
  const [count, setCount] = useState(BACKUPS_PAGE);
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const refusal = useRef<HTMLParagraphElement>(null);
  const check = useRef<HTMLParagraphElement>(null);
  const restoreButtons = useRef(new Map<string, HTMLButtonElement>());
  const latestRead = useRef(0);
  const focusNext = useFocusNext();
  const loading = archives === "loading";
  const open = archives !== "closed" && !loading;
  const lists = typeof archives === "object" ? archives : null;

  const { review } = restore;
  const reviewed = review.step === "idle" ? "" : review.backup.name;
  const restoring = review.step === "restoring";
  const known = useRestoreRecords({ world, restore, requests, launcher, say });
  const { last, unsure, held } = known.view;
  const changed = () => review.step === "refused" ? refusal.current : null;
  const trackQuestion = useFocusOnRemoval(changed, question);
  const trackAnswer = useFocusOnRemoval(changed);
  const trackRefusal = useFocusOnRemoval(known.resultLine, refusal);
  const outcomeLine = () => changed() ?? known.resultLine();
  const trackLauncher = useFocusOnRemoval(outcomeLine);
  const trackCheck = useFocusOnRemoval(outcomeLine, check);
  const trackCheckLink = useFocusOnRemoval(() => check.current ?? outcomeLine());

  const read = async (): Promise<RetryResult> => {
    const request = ++latestRead.current;
    requests.close(world.id);
    const got = await getArchives(world.id);
    const focused = known.focused();
    if (!got.ok && lostAccess(got.code)) onLost(got.code);
    if (request !== latestRead.current) return "superseded";
    setArchives(got.ok ? got.list : "failed");
    // The result moves into its row when the list brings that row back.
    if (focused) focusNext(() => (document.activeElement === document.body ? focused.current : null), focusAction);
    return got.ok ? "loaded" : "failed";
  };
  const retry = useRetry(read);
  const releases = useRelease({ world, read, onAsk: () => requests.close(world.id), onLost, say });
  // One change at a time in the World's box, and its list stays open until
  // that change has its answer.
  const changing = restoring || releases.releasing;
  useFailedRead("backups", archives === "failed" ? retry.start : undefined);

  const firstResult = () =>
    box.current?.querySelector<HTMLElement>(":scope > .mcx-list button, :scope > .mcx-quiet, :scope > .mcx-unread button");

  const show = async (pressed: HTMLButtonElement) => {
    if (archives !== "closed") return;
    setArchives("loading");
    const result = await read();
    if (result !== "superseded" && document.activeElement === pressed) focusNext(firstResult);
  };

  const hide = () => {
    if (loading || changing) return;
    ++latestRead.current;
    setArchives("closed");
    setCount(BACKUPS_PAGE);
    requests.close(world.id);
    releases.clear();
  };

  // The backups Show more brings in start at the first one it revealed.
  const more = () => {
    const from = count;
    setCount(from + BACKUPS_PAGE);
    focusNext(() => list.current?.children[from]?.querySelector("button"));
  };

  const ask = async ({ name, made }: Archive) => {
    releases.clear();
    await requests.review(world.id, { name, made });
    focusNext(() => (document.activeElement === document.body ? question.current : null), focusAction);
  };

  const keep = (name: string) => {
    if (restoring) return;
    requests.close(world.id);
    focusNext(() => restoreButtons.current.get(name), focusAction);
  };

  const confirm = async () => {
    const sent = await requests.restore(world.id);
    focusNext(() => {
      if (document.activeElement === document.body) return refusal.current ?? known.resultLine();
      if (sent) say(sentWords(world.name, sent));
    }, focusAction);
  };

  const shown = lists ? lists.backups.slice(0, count) : [];

  return (
    <div ref={box} className="mcx-world">
      <HoldPlace on={[restore]} />
      <WorldHeading name={world.name} scope="backups" />
      {last?.outcome !== "accepted" && !unsure && (
        <p ref={trackCheck} className="mcx-check" tabIndex={-1}>
          {launcher ? (
            <a ref={trackCheckLink} className="mcx-next" href="/minecraft">Check {world.name} on the Worlds tab</a>
          ) : (
            `If ${world.name} needs to stop, ask someone with Minecraft access.`
          )}
        </p>
      )}
      <button
        ref={toggle}
        className="mcx-toggle"
        type="button"
        aria-expanded={open}
        aria-disabled={loading || (open && changing) || undefined}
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
      <div ref={known.summary}>
        <Unread
          failed={known.failed}
          what={`${world.name}’s last restore`}
          stale={last !== null}
          retry={known.retry}
          focusLoaded={() => known.resultLine() ?? toggle.current}
        />
        {known.records.map(({ backup, record }) => !shown.some((a) => a.name === backup) && record)}
      </div>
      <Unread failed={archives === "failed"} what={`${world.name}’s backups`} retry={retry} focusLoaded={firstResult} />
      {lists?.backups.length === 0 && (
        <p className="mcx-quiet" tabIndex={-1}>
          No backups yet.
        </p>
      )}
      {shown.length > 0 && (
        <ul ref={list} className="mcx-list" role="list">
          {shown.map((a, i) => (
            <li key={a.name} className="mcx-item mcx-backup" data-accepted={a.name === last?.backup.name || undefined}>
              <BackupName archive={a} newest={i === 0} />
              {reviewed === a.name && (review.step === "asking" || restoring) ? (
                <Confirm
                  className="mcx-confirm mcx-restore"
                  question={<RestoreQuestion world={world.name} made={a.made} />}
                  keep={`Keep ${world.name} as it is`}
                  confirm="Yes, restore"
                  waiting="Restoring…"
                  pending={restoring}
                  onKeep={() => keep(a.name)}
                  onConfirm={() => void confirm()}
                  questionRef={trackQuestion}
                  keepRef={trackAnswer}
                  confirmRef={trackAnswer}
                />
              ) : (
                <ReviewButton
                  made={a.made}
                  checking={review.step === "checking" && reviewed === a.name}
                  held={held || changing || review.step === "checking"}
                  describedBy={held ? known.receiptId : undefined}
                  buttonRef={register(restoreButtons.current, a.name)}
                  onPress={() => void ask(a)}
                />
              )}
              {reviewed === a.name && (
                <ReviewRefusal world={world.name} review={review} launcher={launcher} lineRef={trackRefusal} linkRef={trackLauncher} />
              )}
              {known.records.map(({ backup, record }) => backup === a.name && record)}
            </li>
          ))}
        </ul>
      )}
      {lists && lists.backups.length > count && (
        <button className="quiet-button" type="button" onClick={more}>
          {showMore(lists.backups.length - count)}
          <span className="visually-hidden"> backups of {world.name}</span>
        </button>
      )}
      <KeptCopies world={world} lists={lists} held={restoring || review.step === "checking"} releases={releases} />
    </div>
  );
}
