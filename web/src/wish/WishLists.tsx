import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { DeniedHelp } from "../DeniedHelp";
import { SignOut } from "../SignOut";
import { ToolFooter } from "../ToolChrome";
import {
  limit,
  loadEditors,
  loadFamily,
  moveWishToList,
  newID,
  noLongerEditor,
  removeList,
  saveList,
  saveProblem,
  setEditors,
  setHold,
  setPurchase,
  setReceived,
  setShare,
  type Answer,
  type Family,
  type ListKind,
  type MovedWish,
  type Problem,
  type HoldAction,
  type PurchaseChange,
  type ReceivedAction,
  type ShareAction,
  type ShareSettings,
  type Wish,
  type WishInput,
  type WishList,
} from "./api";
import { BlankTag, Presents } from "./art";
import { editorsLine, editorSpot, has, hasReceivedWish, isDraft, moveDestinations, moveWish, otherEditableLists, rebase, withSaved, type Edit, type OpenEdit } from "./edit";
import { applyEdit, EditWishList, type Intent } from "./EditWishList";
import { defaultGiftSearch, type GiftSearch } from "./find";
import { FindGift, showInListID } from "./FindGift";
import { ListEditors } from "./ListEditors";
import { addsWish, holdMove, purchaseMove, type RowOutcome } from "./motion";
import { usePresents, useViewRise } from "./Moves";
import { MoveWish } from "./MoveWish";
import { holdOutcome, isOwnPersonalList, purchaseOutcome, sortLists, type Outcome } from "./purchases";
import { ShareWishList } from "./ShareWishList";
import { refreshedVisit, returningVisit } from "./storeVisit";
import { ExternalWishLists } from "./StoreLogo";
import { activeListFull, wishHeadingID, ListName, ListNotes, ReceivedWishes, WishCollection, type Slot } from "./WishCollection";
import { WhoseWish } from "./WhoseWish";
import { YourPurchases } from "./YourPurchases";
import { Identity } from "../Identity";

// What the page shows: the check of access, the family's lists, or why they
// can't show. lost is the site's answer that access is gone, kept while an
// open draft stays on the board, which then shows the draft alone.
type View = { kind: "checking" } | { kind: "ok"; value: Family; lost?: Problem } | Problem;
type Panel = OpenEdit | { kind: "share"; id: string } | { kind: "editors"; id: string } | { kind: "move"; listID: string; wishID: string };
type FamilyView = "purchases" | "find";
type Target = { kind: "default" } | { kind: "list"; id: string; foundWishID?: string } | { kind: FamilyView };
const familyViewNames: Record<FamilyView, string> = { purchases: "Your purchases", find: "Find a gift" };

const receivedProblems: Record<string, string> = {
  conflict: "This list changed. Check the latest list, then try again.",
  received_full: "Received is full. Put back or remove a received wish to make room.",
  list_full: activeListFull,
  not_editable: noLongerEditor,
};

function accessLost(problem: Problem) {
  return problem.code === "signed_out" || problem.code === "no_access";
}

// Said in an open draft whose save or check found the session gone, in place
// of the page that asks to sign in, so the draft stays on screen.
const draftAccessMessages: Record<string, string> = {
  signed_out: "You’re signed out. Your draft is still here: sign in again in another tab, then save.",
  no_access: "You no longer have access to Wish Lists. Your draft is still here: copy anything you want to keep.",
};

function WishProblem({ problem, reload }: { problem: Problem; reload: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const signedOut = problem.code === "signed_out";
  const denied = problem.code === "no_access";
  const unchecked = problem.code === "access_unavailable";
  const failed = !signedOut && !denied && !unchecked;
  const title = signedOut ? "Sign in to use Wish Lists."
    : denied ? "You don’t have access to this Cabinet."
    : unchecked ? "We couldn’t check your access."
    : "We couldn’t load the wish lists.";

  return (
    <section className="wish-panel wish-message" aria-labelledby="wish-problem-heading">
      <h2 id="wish-problem-heading" ref={heading} tabIndex={-1}>{title}</h2>
      {signedOut && <p>Wish Lists are for signed-in Members.</p>}
      {unchecked && <p>This doesn’t mean your access has changed.</p>}
      {signedOut && <a className="tactile tactile-small" href="/signin?next=/wish">Sign in</a>}
      {failed && <p>The lists are unchanged.</p>}
      {denied && <DeniedHelp />}
      {(unchecked || failed) && <button className="tactile tactile-small" type="button" onClick={reload}>Retry</button>}
    </section>
  );
}

// PickerEntry is one entry in the family picker: a person's list, or Your
// purchases. The chosen one fills navy, and a tick draws on in a slot every
// entry keeps, so names never shift when the choice changes.
function PickerEntry({ chosen, disabled, onChoose, children }: {
  chosen: boolean;
  disabled: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="wish-person wish-tag-shape" aria-pressed={chosen} aria-controls="wish-detail" disabled={disabled} onClick={onChoose}>
      <svg className="wish-person-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <path d="M7 16.5l6 6L25 10" pathLength={1} />
      </svg>
      <span className="wish-person-label">{children}</span>
    </button>
  );
}

// The directory follows the page down only while all of it fits in the
// window, so no name is ever out of reach and it never scrolls on its own.
function useStickyWhileItFits(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const check = () => {
      const margin = 2 * parseFloat(getComputedStyle(document.documentElement).fontSize);
      el.toggleAttribute("data-fits", el.offsetHeight + margin <= window.innerHeight);
    };
    const seen = new ResizeObserver(check);
    seen.observe(el);
    window.addEventListener("resize", check);
    return () => {
      seen.disconnect();
      window.removeEventListener("resize", check);
    };
  }, [ref]);
}

export function WishLists() {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [request, setRequest] = useState(0);
  const reload = useCallback(() => {
    setView({ kind: "checking" });
    setRequest((id) => id + 1);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void loadFamily(controller.signal).then((answer) => {
      if (!controller.signal.aborted) setView(answer);
    });
    return () => controller.abort();
  }, [request]);
  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (event.persisted) reload();
    }
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [reload]);
  const onLost = useCallback((lost: Problem | null) => {
    setView((was) => was.kind === "ok" && (was.lost ?? null) !== lost ? { ...was, lost: lost ?? undefined } : was);
  }, []);
  // The header follows the problem shown, and an open draft's once access is lost.
  const problem = view.kind === "problem" ? view : view.kind === "ok" ? view.lost : undefined;
  // Sign out is there from the start, so the header doesn't shift when the
  // first answer lands; only a signed-out answer takes it away.
  const signedOut = problem?.code === "signed_out";
  const { presentsRef, hopPresents } = usePresents(view.kind === "ok");

  return (
    <div className="page wish-page">
      {view.kind === "ok" && !view.lost && (
        // Past the header and the family picker, to the list itself. Focus
        // moves without a fragment in the address.
        <a
          className="wish-skip"
          href="#wish-detail-heading"
          onClick={(event) => {
            event.preventDefault();
            document.getElementById("wish-detail-heading")?.focus();
          }}
        >
          Skip to the list
        </a>
      )}
      <header className="page-header">
        <div className="page-header-inner">
          <Identity member={!signedOut} />
          {!signedOut && (
            <nav className="wish-header-nav" aria-label="Account and Cabinets">
              <a className="page-back" href="/vip">Back to Cabinets</a>
              <SignOut />
            </nav>
          )}
        </div>
      </header>
      <main className="wish-main" aria-busy={view.kind === "checking" ? true : undefined}>
        <div className="wish-opening">
          <h1>Wish Lists</h1>
          <Presents ref={presentsRef} />
        </div>
        <noscript><p>Turn on JavaScript to open Wish Lists.</p></noscript>
        {view.kind === "checking" && (
          <p className="lobby-status" role="status">
            <span className="lobby-status-dots" aria-hidden="true"><span /><span /><span /></span>
            Checking your access…
          </p>
        )}
        {view.kind === "problem" && <WishProblem problem={view} reload={reload} />}
        {view.kind === "ok" && <FamilyLists initial={view.value} lost={view.lost ?? null} onLost={onLost} onProblem={setView} onNewWish={hopPresents} />}
      </main>
      <ToolFooter />
    </div>
  );
}

function FamilyLists({ initial, lost, onLost, onProblem, onNewWish }: {
  initial: Family;
  // The site's answer that access is gone. The board then shows an open draft
  // and nothing of the family's, until a later check finds access again.
  lost: Problem | null;
  onLost: (lost: Problem | null) => void;
  // Replaces the board with the page that says why it can't show.
  onProblem: (problem: Problem) => void;
  onNewWish: () => void;
}) {
  const [family, setFamily] = useState(initial);
  const [returned, setReturned] = useState<string | null>(null);
  const [target, setTarget] = useState<Target>({ kind: "default" });
  const [giftSearch, setGiftSearch] = useState<GiftSearch>(defaultGiftSearch);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [status, setStatus] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const pickerToggle = useRef<HTMLButtonElement>(null);
  // The id of the control that opened the panel, set until the panel closes.
  const opener = useRef<string | null>(null);
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const actionAlert = useRef<HTMLParagraphElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const directory = useRef<HTMLElement>(null);
  const sorted = sortLists(family.lists);
  const personal = sorted.find(isOwnPersonalList);
  const familyView: FamilyView | null = target.kind === "purchases" || target.kind === "find" ? target.kind : null;
  const list = familyView
    ? undefined
    : (target.kind === "list" ? sorted.find((entry) => entry.id === target.id) : undefined) ?? personal ?? sorted[0];
  const foundWishID = target.kind === "list" && target.id === list?.id ? target.foundWishID : undefined;
  const edit = panel && panel.kind !== "share" && panel.kind !== "editors" && panel.kind !== "move" ? panel : null;
  const otherLists = list ? otherEditableLists(list, sorted) : [];
  const canMove = otherLists.length > 0;
  const moving = panel?.kind === "move" && list?.id === panel.listID && canMove
    ? list.wishes.find((wish) => wish.id === panel.wishID) : undefined;
  const sharing = panel?.kind === "share" && list?.id === panel.id && list.editable;
  const choosing = panel?.kind === "editors" && list?.id === panel.id && family.canManage;
  // List settings are open for one list. Showing another, by whatever way,
  // closes them, so a return to the first finds them closed too.
  if (settingsFor !== null && settingsFor !== list?.id) setSettingsFor(null);
  const settingsOpen = settingsFor === list?.id;
  const open = edit !== null || sharing || choosing || panel?.kind === "move";
  const editing = edit !== null;
  const drafting = edit !== null && isDraft(edit);
  const spot = edit ? editorSpot(edit, list) : "top";
  useViewRise(view, familyView ?? list?.id ?? "none");
  useStickyWhileItFits(directory);

  useLayoutEffect(() => {
    if (panel?.kind !== "move" || moving || busy || lost) return;
    setPanel(null);
    setProblem(canMove
      ? { kind: "problem", code: "conflict", message: "That wish is no longer on this list." }
      : { kind: "problem", code: "not_editable", message: "You can no longer move a wish between these lists." });
  }, [panel, moving, canMove, busy, lost]);

  useLayoutEffect(() => {
    const barred = (panel?.kind === "share" && !sharing) || (panel?.kind === "editors" && !choosing);
    if (!barred || busy || lost) return;
    setPanel(null);
    setProblem({ kind: "problem", code: "not_editable", message: "You can no longer edit that list." });
  }, [panel, sharing, choosing, busy, lost]);

  useEffect(() => {
    if (!open && problem) actionAlert.current?.focus();
  }, [open, problem]);

  // After access is lost, nothing but a real draft shows. Without one, as when
  // the draft closes or none was open, the page asks the reader to sign in or
  // says access is gone, before anything else is drawn.
  useLayoutEffect(() => {
    if (lost && !drafting) onProblem(lost);
  }, [lost, drafting, onProblem]);

  // Once a closed panel has left the page, focus it took with it goes back to
  // what opened the panel, or to the list's heading when that is gone. The
  // openers leave the page while a panel is open, so the opener is found again
  // by id. The board has already put focus on a wish if the panel stood in
  // that wish's place.
  useLayoutEffect(() => {
    if (open || opener.current === null) return;
    const id = opener.current;
    opener.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    (document.getElementById(id) ?? detailTitle.current)?.focus();
  }, [open]);

  // A return to the tab, while nothing is being saved, checks access again
  // and reads the lists. The check lasts as long as the board, not the panel
  // open when it began, and its answer meets whatever is on screen when it
  // lands: a problem other than access replaces the board only without a form.
  const checked = useEffectEvent((answer: Answer<Family>, began: number, visit: string | null) => {
    if (answer.kind === "ok") {
      setReturned(refreshedVisit(visit, document.visibilityState));
      setFamily(answer.value);
      found(began);
    } else if (accessLost(answer)) {
      lose(answer);
    } else if (!editing) {
      onProblem(answer);
    }
  });
  // What the site was asked since the board loaded. Lists read before a later
  // save or read are older than what is on screen, so they are read again,
  // once nothing is being saved. That access is gone is never too old to say.
  const asked = useRef(0);
  // Only an answer asked for after access was found gone can say it is back.
  const denied = useRef(0);
  function lose(problem: Problem) {
    denied.current = asked.current;
    onLost(problem);
  }
  function found(began: number) {
    if (began > denied.current) onLost(null);
  }
  const checking = useRef<AbortController | null>(null);
  const owed = useRef(false);
  const check = useEffectEvent(() => {
    if (busy) {
      owed.current = true;
      return;
    }
    owed.current = false;
    checking.current?.abort();
    const pending = new AbortController();
    checking.current = pending;
    const visit = returningVisit();
    const began = ++asked.current;
    void loadFamily(pending.signal).then((answer) => {
      if (pending.signal.aborted) return;
      if (began === asked.current || (answer.kind === "problem" && accessLost(answer))) checked(answer, began, visit);
      else if (answer.kind === "ok") check();
    });
  });
  useEffect(() => {
    if (!busy && owed.current) check();
  }, [busy]);
  useEffect(() => {
    function refreshOnReturn() {
      setReturned(null);
      if (document.visibilityState === "visible") check();
    }
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      document.removeEventListener("visibilitychange", refreshOnReturn);
      checking.current?.abort();
    };
  }, []);

  // On a phone the picker folds away behind its toggle once a choice is
  // made, so focus goes to the toggle, which now names the choice.
  function choose(next: Target, focusID?: string) {
    setTarget(next);
    setStatus("");
    setProblem(null);
    setPickerOpen(false);
    if (focusID) {
      requestAnimationFrame(() => { (document.getElementById(focusID) ?? detailTitle.current)?.focus(); });
    } else if (pickerToggle.current?.getClientRects().length) {
      requestAnimationFrame(() => pickerToggle.current?.focus());
    }
  }

  function begin(next: Panel) {
    if (busy) return;
    opener.current = document.activeElement?.id ?? "";
    setStatus("");
    setProblem(null);
    setPanel(next);
  }

  function start(kind: ListKind) {
    begin({ kind: "list", list: { id: newID(), kind, name: "", notes: "", links: [], revision: 0, wishes: [] } });
  }

  function close() {
    setPanel(null);
    setProblem(null);
  }

  function replace(saved: WishList | MovedWish) {
    const updates = "source" in saved ? [saved.source, saved.destination] : [saved];
    setFamily((current) => ({ ...current, lists: withSaved(current.lists, updates) }));
  }

  async function refresh(): Promise<Answer<Family>> {
    const began = ++asked.current;
    const answer = await loadFamily();
    if (answer.kind === "ok") {
      setFamily(answer.value);
      found(began);
    } else if (accessLost(answer)) lose(answer);
    return answer;
  }

  async function send<Saved extends WishList | MovedWish>(request: () => Promise<Answer<Saved>>): Promise<Answer<Saved>> {
    setBusy(true);
    setProblem(null);
    asked.current += 1;
    const answer = await request();
    if (answer.kind === "ok") replace(answer.value);
    else if (accessLost(answer)) lose(answer);
    else await refresh();
    setBusy(false);
    return answer;
  }

  async function change(request: () => Promise<Answer<WishList | MovedWish>>): Promise<Problem | null> {
    const answer = await send(request);
    return answer.kind === "ok" ? null : answer;
  }

  async function purchase(target: WishList, wish: Wish, asked: PurchaseChange): Promise<RowOutcome> {
    const answer = await send(() => setPurchase(target.id, wish.id, asked));
    if (answer.kind === "problem") return purchaseOutcome(wish, asked, answer);
    return { ...purchaseOutcome(wish, asked, null), move: purchaseMove(wish, answer.value.wishes) };
  }

  async function hold(target: WishList, wish: Wish, action: HoldAction): Promise<RowOutcome> {
    const answer = await send(() => setHold(target.id, wish.id, action));
    if (answer.kind === "problem") return holdOutcome(wish, action, answer);
    return { ...holdOutcome(wish, action, null), move: holdMove(wish, answer.value.wishes) };
  }

  async function move(target: WishList, wish: Wish, toIndex: number): Promise<Outcome> {
    const next = moveWish(target, wish.id, toIndex);
    if (!next) return { ok: true, message: "" };
    const refused = await change(() => saveList(next));
    if (!refused) {
      return { ok: true, message: `Moved ${wish.title} to ${toIndex + 1} of ${next.wishes.length}.` };
    }
    return {
      ok: false,
      message: refused.code === "conflict"
        ? "This list changed, so the move wasn’t saved. Check the latest order, then try again."
        : refused.code === "not_editable" ? noLongerEditor : "We couldn’t save the order. Try again.",
    };
  }

  async function moveToList(source: WishList, wish: Wish, destination: WishList) {
    const refused = await change(() => moveWishToList(source, destination, wish.id));
    if (!refused) {
      const name = destination.kind === "personal" ? "your list" : `${destination.name}’s managed list`;
      setStatus(`Moved “${wish.title}” to ${name}.`);
      close();
    }
    return refused;
  }

  async function readEditors(target: WishList, signal: AbortSignal) {
    const answer = await loadEditors(target.id, signal);
    if (answer.kind === "problem" && accessLost(answer) && !signal.aborted) lose(answer);
    return answer;
  }

  async function saveEditors(target: WishList, revision: number, emails: string[]) {
    const refused = await change(() => setEditors(target.id, revision, emails));
    if (!refused) {
      setStatus("Editors saved.");
      close();
    }
    return refused;
  }

  async function changeReceived(target: WishList, wish: WishInput, action: Exclude<ReceivedAction, "remove">) {
    if (busy) return;
    setStatus("");
    const refused = await change(() => setReceived(target, wish.id, action));
    if (refused) {
      setProblem({ ...refused, message: receivedProblems[refused.code] ?? "We couldn’t move the wish. Try again." });
      return;
    }
    setStatus(action === "receive" ? `Moved “${wish.title}” to Received.` : `Put “${wish.title}” back on the list.`);
    detailTitle.current?.focus();
  }

  async function recover(stale: Edit) {
    const answer = await refresh();
    if (answer.kind === "ok") settle(stale, answer.value.lists);
    else if (!accessLost(answer)) {
      setProblem({ kind: "problem", code: "conflict", message: "This list changed, and we couldn’t load the saved version. Your draft is still here. Try again." });
    }
  }

  function settle(stale: Edit, lists: WishList[]) {
    const next = rebase(stale, lists);
    if (next.kind === "done") {
      setStatus(next.message);
      close();
      return;
    }
    // A removal asked about in its wish's form goes back to that form, still asking.
    const retry = next.edit;
    if (retry.kind !== "remove-wish") setPanel(retry);
    else if (edit?.kind === "wish") setPanel({ ...edit, list: retry.list });
    setProblem({ kind: "problem", code: "conflict", message: next.message });
  }

  async function submit(data: FormData, intent: Intent) {
    if (!edit || busy) return;
    const action: Edit = edit.kind === "wish" && edit.removing ? { kind: "remove-wish", list: edit.list, wish: edit.wish } : edit;
    if (action.kind === "wish" && hasReceivedWish(list, action.wish.id)) {
      settle(action, family.lists);
      return;
    }
    const next = action.kind === "remove-list" || action.kind === "remove-received" ? null : applyEdit(action, data);
    if (next && next.wishes.length > limit.wishes) {
      setProblem({ kind: "problem", code: "full", message: `This list already has ${limit.wishes} active wishes. Copy anything you want to keep, then cancel to make room.` });
      return;
    }
    setBusy(true);
    setProblem(null);
    setStatus("");
    const began = ++asked.current;
    const answer = await (action.kind === "remove-received"
      ? setReceived(action.list, action.wish.id, "remove")
      : next ? saveList(next) : removeList(action.list));

    if (answer.kind === "problem") {
      if (accessLost(answer)) lose(answer);
      else if (answer.code === "conflict") await recover(action);
      else {
        // The draft stays, and the list behind it loses its controls.
        if (answer.code === "not_editable") await refresh();
        setProblem(saveProblem(answer));
      }
      setBusy(false);
      return;
    }
    setBusy(false);
    found(began);
    const saved = answer.value;
    if (saved === true) {
      setFamily((current) => ({ ...current, lists: current.lists.filter((entry) => entry.id !== action.list.id) }));
      setTarget({ kind: "default" });
      setStatus("List removed.");
      close();
      return;
    }
    replace(saved);
    if (action.kind === "wish" && addsWish(action.list.wishes, saved.wishes, action.wish.id)) onNewWish();
    setTarget({ kind: "list", id: saved.id });
    if (action.kind === "wish" && intent === "another") {
      const title = saved.wishes.find((wish) => wish.id === action.wish.id)?.title ?? "Wish";
      setStatus(`Saved “${title}”. This list has ${saved.wishes.length} of ${limit.wishes} wishes.`);
      if (saved.wishes.length < limit.wishes) {
        setPanel({ kind: "wish", list: saved, wish: { id: newID(), title: "" }, added: action.added + 1 });
        return;
      }
    } else if (action.kind === "notes") {
      setStatus("List notes saved.");
    } else if (action.kind === "links") {
      setStatus(saved.links.length === 0 ? "External wish lists removed." : saved.links.length === 1 ? "External wish list saved." : "External wish lists saved.");
    } else {
      const removedWish = action.kind === "remove-wish" || action.kind === "remove-received";
      setStatus(removedWish ? "Wish removed." : action.kind === "wish" ? "Wish saved." : "List saved.");
    }
    close();
  }

  const creating = edit?.kind === "list" && edit.list.revision === 0;
  const lostMessage = useMemo(() => lost && { ...lost, message: draftAccessMessages[lost.code] }, [lost]);
  // A saved wish's form can ask about removing it, but not while access is
  // lost: the removal couldn't be made, and the draft is all the page shows.
  const editor = edit && (
    <EditWishList
      key={edit.kind === "wish" ? edit.wish.id : edit.kind}
      edit={edit}
      saving={busy}
      problem={lostMessage ?? problem}
      onSubmit={(data, intent) => void submit(data, intent)}
      onCancel={close}
      onRemoveStep={edit.kind === "wish" && has(edit.list, edit.wish.id) && !lost ? (removing) => {
        setPanel({ ...edit, removing });
        setProblem(null);
      } : undefined}
    />
  );
  const slot: Slot | undefined = edit && "wish" in edit && spot !== "top" ? {
    id: edit.wish.id,
    node: editor,
    opener: spot === "received" ? "remove-received" : "edit",
  } : undefined;
  const moveSlot: Slot | undefined = list && moving ? {
    id: moving.id,
    opener: "move",
    node: (
      <MoveWish
        source={list}
        wish={moving}
        destinations={moveDestinations(moving, otherLists)}
        saving={busy}
        onMove={(to) => moveToList(list, moving, to)}
        onCancel={close}
      />
    ),
  } : undefined;
  return (
    <div className="wish-layout">
      <section ref={directory} className="wish-panel wish-directory" aria-labelledby="wish-family-heading" hidden={lost !== null}>
        <h2 id="wish-family-heading">Family lists</h2>
        <button
          ref={pickerToggle}
          type="button"
          className="wish-picker-toggle"
          aria-expanded={pickerOpen}
          aria-controls="wish-picker"
          onClick={() => setPickerOpen((was) => !was)}
        >
          <span className="wish-picker-choice">
            {familyView ? familyViewNames[familyView] : list ? <ListName list={list} /> : "No lists yet"}
          </span>
          <span className="wish-picker-change">Change list</span>
          <svg className="wish-picker-chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M6 9.5l6 6 6-6" />
          </svg>
        </button>
        <div id="wish-picker" className="wish-picker" data-open={pickerOpen || undefined}>
          {sorted.some((entry) => entry.kind === "managed") && (
            <p className="wish-picker-note">A managed list is kept for someone who doesn’t sign in.</p>
          )}
          {sorted.length > 0 && (
            <ul className="wish-people">
              {sorted.map((entry) => (
                <li key={entry.id}>
                  <PickerEntry
                    chosen={entry.id === list?.id && !creating}
                    disabled={open || busy}
                    onChoose={() => choose({ kind: "list", id: entry.id })}
                  >
                    <ListName list={entry} />
                  </PickerEntry>
                </li>
              ))}
            </ul>
          )}
          <div className="wish-directory-views">
            <PickerEntry
              chosen={familyView === "purchases" && !creating}
              disabled={open || busy}
              onChoose={() => choose({ kind: "purchases" })}
            >
              <span>Your purchases</span>
            </PickerEntry>
            <PickerEntry
              chosen={familyView === "find" && !creating}
              disabled={open || busy}
              onChoose={() => choose({ kind: "find" })}
            >
              <span>Find a gift</span>
            </PickerEntry>
          </div>
        </div>
        <div className="wish-directory-actions">
          {!lost && family.game && <WhoseWish lists={family.lists} disabled={open || busy} />}
          {!personal && sorted.length > 0 && <button id="start-list" className="quiet-button" type="button" disabled={open} onClick={() => start("personal")}>Start your list</button>}
          {family.canManage && <button id="add-managed-list" className="quiet-button" type="button" disabled={open} onClick={() => start("managed")}>Add a managed list</button>}
        </div>
      </section>
      <section id="wish-detail" className="wish-panel wish-detail" aria-labelledby="wish-detail-heading">
        <div className="wish-detail-header">
          <h2 id="wish-detail-heading" ref={detailTitle} tabIndex={-1}>
            {lost ? "Your draft" : creating ? "Wishes" : familyView ? familyViewNames[familyView] : list ? `${list.name}’s list` : "Wishes"}
          </h2>
          {list && foundWishID && !open && !lost && (
            <div className="wish-actions">
              <button
                className="quiet-button"
                type="button"
                disabled={busy}
                onClick={() => choose({ kind: "find" }, showInListID(list.id, foundWishID))}
              >
                Back to Find a gift
              </button>
            </div>
          )}
          {list?.editable && !open && (
            <div className="wish-actions">
              {list.wishes.length < limit.wishes && (
                <button
                  id={`add-wish-${list.id}`}
                  className="tactile tactile-small"
                  type="button"
                  onClick={() => begin({ kind: "wish", list, wish: { id: newID(), title: "" }, added: 0 })}
                >
                  Add a wish
                </button>
              )}
              <button id={`share-${list.id}`} className="quiet-button" type="button" onClick={() => begin({ kind: "share", id: list.id })}>
                {list.share ? "Manage sharing" : "Share"}
              </button>
              <button
                className="quiet-button"
                type="button"
                aria-expanded={settingsOpen}
                aria-controls="wish-list-settings"
                onClick={() => setSettingsFor(settingsOpen ? null : list.id)}
              >
                List settings
              </button>
            </div>
          )}
          {list?.editors && !creating && !lost && <p className="wish-edited-by">{editorsLine(list.editors, family.canManage)}</p>}
          {list?.editable && !open && (
            <div id="wish-list-settings" className="wish-actions wish-list-settings" hidden={!settingsOpen}>
              <button id={`notes-${list.id}`} className="quiet-button" type="button" onClick={() => begin({ kind: "notes", list })}>
                {list.notes ? "Edit list notes" : "Add list notes"}
              </button>
              <button id={`links-${list.id}`} className="quiet-button" type="button" onClick={() => begin({ kind: "links", list })}>
                {list.links.length > 0 ? "Edit external lists" : "Add external list"}
              </button>
              <button id={`rename-${list.id}`} className="quiet-button" type="button" onClick={() => begin({ kind: "list", list })}>Rename</button>
              {list.kind === "managed" && family.canManage && (
                <button id={`editors-${list.id}`} className="quiet-button" type="button" onClick={() => begin({ kind: "editors", id: list.id })}>Editors</button>
              )}
              {(list.kind === "personal" || family.canManage) && (
                <button id={`remove-list-${list.id}`} className="quiet-button" type="button" onClick={() => begin({ kind: "remove-list", list })}>Remove list</button>
              )}
            </div>
          )}
        </div>
        <p className="wish-status" role="status">{!lost && status}</p>
        {!open && problem && <p ref={actionAlert} className="wish-status wish-problem" role="alert" tabIndex={-1}>{problem.message}</p>}
        {spot === "top" && editor}
        {list && sharing && (
          <ShareWishList
            list={list}
            busy={busy}
            onChange={(action: ShareAction, settings: ShareSettings) => change(() => setShare(list, action, settings))}
            onClose={close}
          />
        )}
        {list && choosing && (
          <ListEditors
            list={list}
            saving={busy}
            onLoad={(signal) => readEditors(list, signal)}
            onSave={(revision, emails) => saveEditors(list, revision, emails)}
            onCancel={close}
          />
        )}
        <div ref={view}>
          {!familyView && !list && !edit && (
            <div className="wish-start">
              <BlankTag />
              <p className="wish-empty">No lists yet. Start your list to add a gift idea.</p>
              <button className="tactile tactile-hero" type="button" onClick={() => start("personal")}>Start your list</button>
            </div>
          )}
          {familyView === "purchases" && !creating && (
            <YourPurchases
              lists={sorted}
              busy={busy}
              onPurchase={(targetList, wish, asked) => purchase(targetList, wish, asked)}
              onHold={(targetList, wish, action) => hold(targetList, wish, action)}
              onOpenList={(id) => choose({ kind: "list", id }, "wish-detail-heading")}
              onDone={(message) => {
                setStatus(message);
                if (message) requestAnimationFrame(() => { if (document.activeElement === document.body) detailTitle.current?.focus(); });
              }}
            />
          )}
          {familyView === "find" && !creating && (
            <FindGift
              lists={family.lists}
              giftSearch={giftSearch}
              onChange={setGiftSearch}
              onShow={(id, wishID) => choose({ kind: "list", id, foundWishID: wishID }, wishHeadingID(wishID))}
            />
          )}
          {/* While access is lost the board keeps only the row of a draft opened there. */}
          {list && !creating && (
            <>
              {!lost && <ExternalWishLists links={list.links} />}
              {!lost && <ListNotes notes={list.notes} />}
              {list.wishes.length === 0 && list.links.length === 0 && !open && (
                <>
                  <BlankTag />
                  <p className="wish-empty">{list.received.length > 0 ? "This list has no active wishes." : "This list has no wishes yet."}</p>
                </>
              )}
              {list.editable && list.wishes.length >= limit.wishes && !open && (
                <p className="wish-empty">This list has {limit.wishes} active wishes. Mark one received or remove one to add another.</p>
              )}
              <WishCollection
                key={`${list.id}-${personal?.id ?? ""}`}
                wishes={lost ? [] : list.wishes}
                quiet={lost !== null}
                busy={busy}
                board
                foundWishID={foundWishID}
                returned={returned}
                onPurchase={open || isOwnPersonalList(list) ? undefined : (wish, asked) => purchase(list, wish, asked)}
                onHold={open || isOwnPersonalList(list) ? undefined : (wish, action) => hold(list, wish, action)}
                editing={list.editable && !open ? {
                  revision: list.revision,
                  onMove: (wish, toIndex) => move(list, wish, toIndex),
                  onEdit: (wish) => begin({ kind: "wish", list, wish, added: 0 }),
                  onReceive: (wish) => void changeReceived(list, wish, "receive"),
                  onMoveToList: canMove ? (wish) => begin({ kind: "move", listID: list.id, wishID: wish.id }) : undefined,
                } : undefined}
                slot={moveSlot ?? (spot === "wishes" ? slot : undefined)}
              />
              {list.editable && !lost && (
                <ReceivedWishes
                  key={`received-${list.id}`}
                  wishes={list.received}
                  busy={busy}
                  editing={open ? undefined : {
                    onRestore: list.wishes.length < limit.wishes ? (wish) => void changeReceived(list, wish, "restore") : undefined,
                    onRemove: (wish) => begin({ kind: "remove-received", list, wish }),
                  }}
                  slot={spot === "received" ? slot : undefined}
                />
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
