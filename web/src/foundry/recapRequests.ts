// The recap's requests (ADR 0023), kept apart from the status so that neither
// waits for the other. It holds the recap's state, sends one change at a time
// with the revision that the page last read, and reads the draft again after
// a conflict or a lost answer. recap.ts decides what each answer means. A
// Foundry Admin's page has the group's settings too, which are part of the
// same record and have requests of their own (recapGroup/groupRequests.ts).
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

type GroupLink = Pick<GroupRequests<AdminGroup>, "read" | "save" | "forget" | "heard">;

export function createRecapRequests(show: (recap: Recap) => void, group: GroupLink) {
  let recap = START;
  // Whether the recap's answer may open the group's settings. It may not until
  // the page knows whose answer it is, nor once the group's own route has
  // refused them, until the next visit.
  let admits = false;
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

  // tell keeps the group's settings at the draft's revision. from is the one
  // that this page's own change was made over.
  const tell = ({ card, standing, revision }: Draft, from?: number) => {
    if (manages(recap)) group.heard({ revision, published: standing.kind === "published", draft: !isEmpty(card) }, from);
  };

  // A visit reads the group again as well as the card. Any other read of the
  // card asks for the group only when its answer opens the settings.
  const readPlayers = async (visit = false): Promise<RecapRead | null> => {
    const signal = playersRequest.start();
    let read = await getRecap(signal);
    if (signal.aborted) return null;
    if (read.kind === "recap" && !admits) read = { ...read, admin: false };
    if ((read.kind === "recap" && !read.writer) || (read.kind === "refused" && !changing(recap))) draftRequest.cancel();
    const had = manages(recap);
    apply({ type: "recap", read });
    if (read.kind === "recap" && read.admin && (visit || !had) && recap.settings === "open") void group.read();
    return read;
  };

  const readWriter = async () => {
    // A change on its way brings the draft with its own answer.
    if (changing(recap)) return;
    const signal = draftRequest.start();
    const read = await getDraft(signal);
    if (signal.aborted) return;
    apply({ type: "draft", read });
    if (read.kind === "draft") tell(read.draft);
    saveSoon();
  };

  const read = async (visit: boolean) => {
    const players = await readPlayers(visit);
    if (players?.kind === "recap" && players.writer) await readWriter();
  };

  const settled = (outcome: Outcome, from: number) => {
    if (outcome.kind === "done") tell(outcome.draft, from);
    if (outcome.kind === "reread") tell(outcome.draft);
    saveSoon();
    // Someone else changed the recap, or it isn't known who did. The draft
    // alone doesn't say what the card reads now.
    if (outcome.kind === "reread") void readPlayers();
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

  // The group's save can take the card down and delete the draft, so both are
  // read again after it, whatever came of it.
  const saveGroup = async (form: GroupForm) => {
    if (!canSaveGroup(recap)) return;
    clearTimeout(timer);
    apply({ type: "group-saving" });
    await group.save(form);
    if (recap.settings !== "saving") return;
    apply({ type: "group-saved" });
    await read(false);
    saveSoon();
  };

  return {
    // For a page that knows who it is for.
    read() {
      admits = true;
      return read(true);
    },
    // For one that doesn't. The writer's part and the settings need an owner.
    readPlayers: () => readPlayers(),
    saveGroup,
    // The group's route refused this Member, who may still be the writer.
    async groupLost() {
      admits = false;
      apply({ type: "group-lost" });
      await read(false);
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
