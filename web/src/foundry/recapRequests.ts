// The recap's requests (ADR 0023), kept apart from the status so that neither
// waits for the other. It holds the recap's state, sends one change at a time
// with the revision that the page last read, and reads the draft again after
// a conflict or a lost answer. recap.ts decides what each answer means.
import { latestRead, pageRead } from "../pageReads.ts";
import type { AdminGroup, Form as GroupForm } from "../recapGroup/group.ts";
import type { GroupRequests } from "../recapGroup/groupRequests.ts";
import { fetchJSON } from "./api.ts";
import {
  asStored,
  canPublish,
  canSaveGroup,
  canWithdraw,
  changing,
  isEmpty,
  manages,
  readChange,
  readDraft,
  readRecap,
  reduce,
  START,
  waitsToSave,
  type ChangeAnswer,
  type Draft,
  type DraftRead,
  type Event,
  type Outcome,
  type Part,
  type Recap,
  type RecapRead,
  type Send,
} from "./recap.ts";

const CHANGE_MS = 15_000;
// The pause in typing that saves the draft.
const PAUSE_MS = 800;

async function getRecap(signal: AbortSignal): Promise<RecapRead> {
  const res = await pageRead("/api/foundry/recap", { signal });
  return res ? readRecap(res.status, res.body) : { kind: "failed" };
}

async function getDraft(signal: AbortSignal): Promise<DraftRead> {
  const res = await pageRead("/api/foundry/recap/draft", { signal });
  return res ? readDraft(res.status, res.body) : { kind: "failed" };
}

async function sendChange(method: "PUT" | "POST", path: string, body: object, reread: AbortSignal): Promise<Outcome> {
  const res = await fetchJSON(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(CHANGE_MS),
  });
  const answer: ChangeAnswer = res ? readChange(res.status, res.body) : { kind: "unsure" };
  if (answer.kind !== "stale" && answer.kind !== "unsure") return answer;
  const read = await getDraft(reread);
  if (read.kind === "failed") return { kind: "unknown" };
  return read.kind === "draft" ? { kind: "reread", draft: read.draft } : read;
}

type GroupLink = Pick<GroupRequests<AdminGroup>, "read" | "save" | "forget" | "syncRevision">;

type ReadReason = "visit" | "refresh";

export function createRecapRequests(show: (recap: Recap) => void, group: GroupLink) {
  let recap = START;
  let settingsAllowed = false;
  // The newest read of the players' card, and the newest read of the draft or
  // change to it. An older answer that arrives late is dropped.
  const playersRequest = latestRead();
  const draftRequest = latestRead();
  let typedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const apply = (event: Event) => {
    const had = manages(recap);
    recap = reduce(recap, event);
    if (had && !manages(recap)) group.forget();
    show(recap);
  };

  const syncGroup = ({ card, standing, revision }: Draft, changedFrom?: number) => {
    if (manages(recap)) group.syncRevision({ revision, published: standing.kind === "published", draft: !isEmpty(card) }, changedFrom);
  };

  const readPlayers = async (reason: ReadReason): Promise<RecapRead | null> => {
    const signal = playersRequest.start();
    let read = await getRecap(signal);
    if (signal.aborted) return null;
    if (read.kind === "recap" && !settingsAllowed) read = { ...read, admin: false };
    if ((read.kind === "recap" && !read.writer) || (read.kind === "refused" && !changing(recap))) draftRequest.cancel();
    const had = manages(recap);
    apply({ type: "recap", read });
    if (read.kind === "recap" && read.admin && (reason === "visit" || !had) && recap.settings === "open") void group.read();
    return read;
  };

  const readWriter = async () => {
    // A change on its way brings the draft with its own answer.
    if (changing(recap)) return;
    const signal = draftRequest.start();
    const read = await getDraft(signal);
    if (signal.aborted) return;
    apply({ type: "draft", read });
    if (read.kind === "draft") syncGroup(read.draft);
    saveSoon();
  };

  const read = async (reason: ReadReason) => {
    const players = await readPlayers(reason);
    if (players?.kind === "recap" && players.writer) await readWriter();
  };

  const settled = (outcome: Outcome, changedFrom: number) => {
    if (outcome.kind === "done") syncGroup(outcome.draft, changedFrom);
    if (outcome.kind === "reread") syncGroup(outcome.draft);
    saveSoon();
    // Someone else changed the recap, or it isn't known who did. The draft
    // alone doesn't say what the card reads now.
    if (outcome.kind === "reread") void readPlayers("refresh");
  };

  const save = async (again = false) => {
    clearTimeout(timer);
    const { writer } = recap;
    if (writer.kind !== "open" || changing(recap)) return;
    const { revision } = writer.draft;
    const signal = draftRequest.start();
    apply({ type: "saving", again });
    const outcome = await sendChange("PUT", "/recap/draft", { revision, draft: asStored(writer.form) }, signal);
    if (signal.aborted) return;
    apply({ type: "saved", outcome });
    settled(outcome, revision);
  };

  function saveSoon() {
    clearTimeout(timer);
    if (waitsToSave(recap)) timer = setTimeout(() => void save(), Math.max(0, typedAt + PAUSE_MS - Date.now()));
  }

  const send = async (of: Send) => {
    const { writer } = recap;
    if (writer.kind !== "open" || changing(recap) || !(of === "publish" ? canPublish(writer) : canWithdraw(writer))) return;
    clearTimeout(timer);
    const { revision } = writer.draft;
    const signal = draftRequest.start();
    apply({ type: "sending", of });
    const outcome = await sendChange("POST", `/recap/${of}`, { revision }, signal);
    if (signal.aborted) return;
    // A read of the players' card from before this answer may hold the card
    // from before the change.
    playersRequest.cancel();
    apply({ type: "sent", of, outcome });
    settled(outcome, revision);
  };

  const saveGroup = async (form: GroupForm) => {
    if (!canSaveGroup(recap)) return;
    clearTimeout(timer);
    apply({ type: "group-saving" });
    await group.save(form);
    if (recap.settings !== "saving") return;
    apply({ type: "group-saved" });
    await read("refresh");
    saveSoon();
  };

  return {
    read() {
      settingsAllowed = true;
      return read("visit");
    },
    readPlayers: () => readPlayers("refresh"),
    saveGroup,
    async groupLost() {
      settingsAllowed = false;
      apply({ type: "group-lost" });
      await read("refresh");
      saveSoon();
    },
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
      if (recap.settings === "saving") return;
      apply({ type: "checking" });
      await readWriter();
    },
    ask: () => apply({ type: "ask" }),
    keepCard: () => apply({ type: "keep-card" }),
    publish: () => send("publish"),
    withdraw: () => send("withdraw"),
    stop() {
      clearTimeout(timer);
      playersRequest.cancel();
      draftRequest.cancel();
    },
  };
}

export type RecapRequests = ReturnType<typeof createRecapRequests>;
