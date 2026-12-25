// The recap's requests (ADR 0023), kept apart from the status so that neither
// waits for the other. It holds the recap's state, sends one change at a time
// with the revision that the page last read, and reads the draft again after
// a conflict or a lost answer. recap.ts decides what each answer means.
import { fetchJSON } from "./api.ts";
import {
  asStored,
  canPublish,
  canWithdraw,
  changing,
  readChange,
  readDraft,
  readRecap,
  reduce,
  START,
  waitsToSave,
  type ChangeAnswer,
  type DraftRead,
  type Event,
  type Outcome,
  type Part,
  type Recap,
  type RecapRead,
  type Send,
} from "./recap.ts";

const READ_MS = 12_000;
const CHANGE_MS = 15_000;
// The pause in typing that saves the draft.
const PAUSE_MS = 800;

const get = (path: string) => fetchJSON(path, { signal: AbortSignal.timeout(READ_MS) });

async function getRecap(): Promise<RecapRead> {
  const res = await get("/recap");
  return res ? readRecap(res.status, res.body) : { kind: "failed" };
}

async function getDraft(): Promise<DraftRead> {
  const res = await get("/recap/draft");
  return res ? readDraft(res.status, res.body) : { kind: "failed" };
}

async function sendChange(method: "PUT" | "POST", path: string, body: object): Promise<Outcome> {
  const res = await fetchJSON(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(CHANGE_MS),
  });
  const answer: ChangeAnswer = res ? readChange(res.status, res.body) : { kind: "unsure" };
  if (answer.kind !== "stale" && answer.kind !== "unsure") return answer;
  const read = await getDraft();
  if (read.kind === "failed") return { kind: "unknown" };
  return read.kind === "draft" ? { kind: "reread", draft: read.draft } : read;
}

export function createRecapRequests(show: (recap: Recap) => void) {
  let recap = START;
  // The newest read of the players' card, and the newest read of the draft or
  // change to it. An older answer that arrives late is dropped.
  let latest = 0;
  let turn = 0;
  let typedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const apply = (event: Event) => {
    recap = reduce(recap, event);
    show(recap);
  };

  const readPlayers = async (): Promise<RecapRead | null> => {
    const id = ++latest;
    const read = await getRecap();
    if (id !== latest) return null;
    apply({ type: "recap", read });
    return read;
  };

  const readWriter = async () => {
    // A change on its way brings the draft with its own answer.
    if (changing(recap)) return;
    const id = ++turn;
    const read = await getDraft();
    if (id !== turn) return;
    apply({ type: "draft", read });
    saveSoon();
  };

  const read = async () => {
    const players = await readPlayers();
    if (players?.kind === "recap" && players.writer) await readWriter();
  };

  const settled = (outcome: Outcome) => {
    saveSoon();
    // Someone else changed the recap, or it isn't known who did. The draft
    // alone doesn't say what the card reads now.
    if (outcome.kind === "reread") void readPlayers();
  };

  const save = async (again = false) => {
    clearTimeout(timer);
    const { writer } = recap;
    if (writer.kind !== "open" || changing(recap)) return;
    ++turn;
    apply({ type: "saving", again });
    const outcome = await sendChange("PUT", "/recap/draft", { revision: writer.draft.revision, draft: asStored(writer.form) });
    apply({ type: "saved", outcome });
    settled(outcome);
  };

  function saveSoon() {
    clearTimeout(timer);
    if (waitsToSave(recap)) timer = setTimeout(() => void save(), Math.max(0, typedAt + PAUSE_MS - Date.now()));
  }

  const send = async (of: Send) => {
    const { writer } = recap;
    if (writer.kind !== "open" || !(of === "publish" ? canPublish(writer) : canWithdraw(writer))) return;
    clearTimeout(timer);
    ++turn;
    apply({ type: "sending", of });
    const outcome = await sendChange("POST", `/recap/${of}`, { revision: writer.draft.revision });
    // A read of the players' card from before this answer may hold the card
    // from before the change.
    ++latest;
    apply({ type: "sent", of, outcome });
    settled(outcome);
  };

  return {
    read,
    edit(part: Part, value: string) {
      typedAt = Date.now();
      apply({ type: "edit", part, value });
      saveSoon();
    },
    saveAgain: () => save(true),
    useSaved: () => apply({ type: "use-saved" }),
    keepForm() {
      apply({ type: "keep-form" });
      saveSoon();
    },
    // For a draft that couldn't be loaded, and for a card that the page lost
    // track of.
    async check() {
      apply({ type: "checking" });
      await readWriter();
    },
    ask: () => apply({ type: "ask" }),
    keepCard: () => apply({ type: "keep-card" }),
    publish: () => send("publish"),
    withdraw: () => send("withdraw"),
    stop() {
      clearTimeout(timer);
      ++latest;
      ++turn;
    },
  };
}

export type RecapRequests = ReturnType<typeof createRecapRequests>;
