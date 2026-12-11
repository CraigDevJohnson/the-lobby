import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { Confirm } from "../Confirm";
import {
  changeOperator,
  changePlayer,
  EDITION,
  getArchives,
  getOperators,
  getPlayers,
  madeAt,
  nameProblem,
  operatorOutcome,
  playerOutcome,
  restoreArchive,
  restoreOutcome,
  samePlayer,
  sizeOf,
  type Archive,
  type Edition,
  type Player,
  type WorldOperators,
} from "./adminTools";
import { register, useFocusNext } from "./focusNext";

// Minecraft Admin's sections under the mods (.impeccable/surfaces/route-minecraft.md,
// "Players, operators and backups, 2026-11-14"): the allowlist every world
// shares, each world's operators, and each world's backups with a restore.
// Each section says so when its list can't be read. One change is sent at a
// time in a section, and the list is read again after it, so the
// page shows what the server has rather than what was asked.

type World = { id: string; name: string };

const key = (p: Player) => `${p.edition}:${p.name.toLowerCase()}`;

// A reader keeps only its newest answer, so a read that started earlier but
// landed later never puts an older list back.
function useReader<T>(get: () => Promise<T | null>) {
  const [list, setList] = useState<T | null | undefined>(undefined);
  const latest = useRef(0);
  const read = useCallback(async () => {
    const id = ++latest.current;
    const got = await get();
    if (id === latest.current) setList(got);
    return got !== null;
  }, [get]);
  return [list, read] as const;
}

export function AdminTools({ worlds }: { worlds: World[] }) {
  // The allowlist and the operators are read here: the operators section
  // offers the allowlist's players, and a player taken off the allowlist is
  // taken off every world's operators too. undefined: not read yet; null:
  // couldn't be read.
  const [players, readPlayers] = useReader(getPlayers);
  const [operators, readOperators] = useReader(getOperators);
  useEffect(() => {
    void readPlayers();
    void readOperators();
  }, [readPlayers, readOperators]);

  return (
    <>
      <Players players={players} read={readPlayers} onRemoved={readOperators} />
      <Operators worlds={worlds} players={players ?? []} listed={operators} read={readOperators} />
      <Backups worlds={worlds} />
    </>
  );
}

function Section({
  title,
  lead,
  titleRef,
  children,
}: {
  title: string;
  lead: string;
  titleRef?: Ref<HTMLHeadingElement>;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="mcx" aria-labelledby={id}>
      <h2 ref={titleRef} id={id} className="mcx-title" tabIndex={titleRef ? -1 : undefined}>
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
function Unread({ what, retry }: { what: string; retry: () => Promise<boolean> }) {
  const [checking, setChecking] = useState(false);
  const [said, setSaid] = useState("");
  const again = async () => {
    if (checking) return;
    setChecking(true);
    setSaid("");
    const read = await retry();
    setChecking(false);
    if (!read) setSaid(`Checked just now. We still can’t load ${what}.`);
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

// What the Players section is sending: an add, or the removal of one
// player, by key.
type PlayersPending = "adding" | { removing: string } | null;

function Players({
  players,
  read,
  onRemoved,
}: {
  players: Player[] | null | undefined;
  read: () => Promise<boolean>;
  onRemoved: () => Promise<boolean>;
}) {
  const [edition, setEdition] = useState<Edition>("java");
  const [name, setName] = useState("");
  const [pending, setPending] = useState<PlayersPending>(null);
  const [said, setSaid] = useState("");
  // The line under the list is about the name typed: it is wrong, or the
  // server has no such player.
  const [invalid, setInvalid] = useState(false);
  const [asking, setAsking] = useState("");
  const field = useId();
  const saidId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const saidLine = useRef<HTMLParagraphElement>(null);
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useFocusNext();
  const adding = pending === "adding";
  const removing = typeof pending === "object" && pending ? pending.removing : "";
  const busy = pending !== null || undefined;

  const change = async (operation: "add" | "remove", p: Player) => {
    if (pending) return;
    setPending(operation === "add" ? "adding" : { removing: key(p) });
    setSaid("");
    const code = await changePlayer(operation, p);
    await Promise.all([read(), operation === "remove" ? onRemoved() : null]);
    setPending(null);
    setSaid(playerOutcome(operation, p, code));
    if (operation === "add") {
      setInvalid(code === "player_not_found" || code === "linked_account");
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
    const problem = nameProblem(edition, typed);
    if (!problem) return void change("add", { edition, name: typed });
    setInvalid(true);
    // Cleared first, so pressing Add player again says it again.
    setSaid("");
    requestAnimationFrame(() => setSaid(problem));
  };

  // A new name or edition is a new question, so what was wrong with the
  // last one goes.
  const settle = () => {
    if (!invalid) return;
    setInvalid(false);
    setSaid("");
  };

  const ask = (k: string) => {
    if (pending) return;
    setAsking(k);
    focusNext(() => question.current);
  };

  const keep = (k: string) => {
    if (pending) return;
    setAsking("");
    focusNext(() => removeButtons.current.get(k));
  };

  const retry = async () => {
    const read_ = await read();
    if (read_) focusNext(() => title.current);
    return read_;
  };

  return (
    <Section title="Players" lead="Who can join. Every world shares this one allowlist." titleRef={title}>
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
                  <Confirm
                    className="mcx-confirm"
                    question={`Remove ${p.name}?`}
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
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? saidId : undefined}
              onChange={(e) => {
                setName(e.target.value);
                settle();
              }}
            />
          </label>
          <button className="tactile tactile-small" type="submit" aria-disabled={busy} data-busy={adding || undefined}>
            {adding ? "Adding…" : "Add player"}
          </button>
        </form>
      )}
      <p ref={saidLine} id={saidId} className="mcx-said" role="status" tabIndex={-1}>
        {said}
      </p>
    </Section>
  );
}

// What the Operators section is sending: which world, which player and
// which way.
type OperatorPending = { world: string; key: string; operation: "add" | "remove" } | null;

// An operator's row, by its world and player.
const operatorRow = (w: World, p: Player) => `${w.id} ${key(p)}`;

function Operators({
  worlds,
  players,
  listed,
  read,
}: {
  worlds: World[];
  players: Player[];
  listed: WorldOperators[] | null | undefined;
  read: () => Promise<boolean>;
}) {
  const [pending, setPending] = useState<OperatorPending>(null);
  const [said, setSaid] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});
  // The row whose Remove is asking first: one question for the section.
  const [asking, setAsking] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const saidLine = useRef<HTMLParagraphElement>(null);
  const removeButtons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useFocusNext();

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
    !worlds.some((w) => listed?.find((l) => l.id === w.id)?.operators.some((p) => operatorRow(w, p) === asking));
  useEffect(() => {
    if (rowGone) setAsking("");
  }, [rowGone]);

  const change = async (world: World, operation: "add" | "remove", p: Player) => {
    if (pending) return;
    const pressed = document.activeElement;
    setPending({ world: world.id, key: key(p), operation });
    setSaid("");
    const code = await changeOperator(world.id, operation, p);
    await read();
    setPending(null);
    if (operation === "remove") setAsking("");
    setPicked((k) => ({ ...k, [world.id]: "" }));
    setSaid(operatorOutcome(operation, p, world.name, code));
    // A row or a menu that went took the pressed button with it, so focus
    // goes to what happened.
    focusNext(() => (pressed?.isConnected ? null : saidLine.current));
  };

  const retry = async () => {
    const read_ = await read();
    if (read_) focusNext(() => title.current);
    return read_;
  };

  return (
    <Section
      title="Operators"
      lead="An operator can change game rules, give items and stop the game from inside it. Only players on the allowlist can be one."
      titleRef={title}
    >
      {listed === undefined && <p className="mcx-quiet">Loading the operators…</p>}
      {listed === null && <Unread what="the operators" retry={retry} />}
      {listed &&
        worlds.map((w) => {
          const ops = listed.find((l) => l.id === w.id)?.operators ?? [];
          const offer = players.filter((p) => !ops.some((o) => samePlayer(o, p)));
          const choice = offer.find((p) => key(p) === picked[w.id]);
          const making = pending?.world === w.id && pending.operation === "add";
          return (
            <div key={w.id} className="mcx-world">
              <h3 className="mcx-world-name">{w.name}</h3>
              {ops.length === 0 ? (
                <p className="mcx-quiet">No operators.</p>
              ) : (
                <ul className="mcx-list" role="list">
                  {ops.map((p) => {
                    const row = operatorRow(w, p);
                    const leaving = pending?.world === w.id && pending.operation === "remove" && pending.key === key(p);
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
            </div>
          );
        })}
      <p ref={saidLine} className="mcx-said" role="status" tabIndex={-1}>
        {said}
      </p>
    </Section>
  );
}

// How many backups a world shows before "Show all".
const FIRST = 5;

function Backups({ worlds }: { worlds: World[] }) {
  return (
    <Section
      title="Backups"
      lead="Every stop saves a backup of the world. Restoring one replaces the world as it is now, and only works while the world is stopped."
    >
      {worlds.map((w) => (
        <WorldBackups key={w.id} world={w} />
      ))}
    </Section>
  );
}

function WorldBackups({ world }: { world: World }) {
  // "closed": not asked for yet, so a visit that never opens it asks nothing.
  const [archives, setArchives] = useState<Archive[] | null | "closed" | "loading">("closed");
  const [all, setAll] = useState(false);
  // The backup whose Restore is asking first, and the one on its way.
  const [asking, setAsking] = useState("");
  const [restoring, setRestoring] = useState("");
  const [said, setSaid] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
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
    return got !== null;
  };

  // Show backups stays in place, waiting, until the backups come.
  const open = () => {
    if (archives !== "closed") return;
    setArchives("loading");
    void read();
  };

  // The backups Show all brings in start at the first one it revealed.
  const showAll = () => {
    setAll(true);
    focusNext(() => list.current?.children[FIRST]?.querySelector("button"));
  };

  const ask = (name: string) => {
    if (restoring) return;
    setAsking(name);
    focusNext(() => question.current);
  };

  const keep = (name: string) => {
    if (restoring) return;
    setAsking("");
    focusNext(() => restoreButtons.current.get(name));
  };

  const restore = async (a: Archive) => {
    if (restoring) return;
    setRestoring(a.name);
    setSaid("");
    const code = await restoreArchive(world.id, a.name);
    setRestoring("");
    setAsking("");
    setSaid(restoreOutcome(world.name, code));
    // The question and its buttons are gone, so focus goes to what happened.
    focusNext(() => saidLine.current);
  };

  const shown = Array.isArray(archives) ? (all ? archives : archives.slice(0, FIRST)) : [];
  const busy = restoring !== "" || undefined;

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
                <Confirm
                  className="mcx-confirm"
                  question={`Replace ${world.name} with this backup? The world as it is now is replaced.`}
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
                  onClick={() => ask(a.name)}
                >
                  Restore<span className="visually-hidden"> the backup from {madeAt(a.made)}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {Array.isArray(archives) && archives.length > FIRST && !all && (
        <button className="quiet-button" type="button" onClick={showAll}>
          Show all {archives.length}
        </button>
      )}
      <p ref={saidLine} className="mcx-said" role="status" tabIndex={-1}>
        {said && (
          <>
            {said} <a href="/minecraft">Open the Launcher</a>
          </>
        )}
      </p>
    </div>
  );
}
