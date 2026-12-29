import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ToolFooter } from "../ToolChrome";
import { loadShared, setSharedPurchase, tokenFrom, type Answer, type Problem, type PurchaseChange, type SharedList, type Wish } from "./api";
import { BlankTag, Presents } from "./art";
import { purchaseMove, type RowOutcome } from "./motion";
import { usePresents } from "./Moves";
import { ExternalWishLists } from "./StoreLogo";
import { purchaseOutcome } from "./purchases";
import { refreshedVisit, returningVisit } from "./storeVisit";
import { ListNotes, WishCollection } from "./WishCollection";

type View = { kind: "checking" } | Answer<SharedList>;

const inactive: Problem = { kind: "problem", code: "not_found", message: "" };

function Checking() {
  return (
    <p className="lobby-status" role="status">
      <span className="lobby-status-dots" aria-hidden="true"><span /><span /><span /></span>
      Opening the list…
    </p>
  );
}

function SharedProblem({ problem, retry }: { problem: Problem; retry?: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const gone = problem.code === "not_found";
  return (
    <section className="wish-panel wish-message" aria-labelledby="wish-problem-heading">
      <h2 id="wish-problem-heading" ref={heading} tabIndex={-1}>
        {gone ? "This link isn’t active." : "We couldn’t open this list."}
      </h2>
      {gone && <p>Ask the person who shared it for a new link.</p>}
      {!gone && retry && <button className="tactile tactile-small" type="button" onClick={retry}>Retry</button>}
    </section>
  );
}

export function SharedWishList() {
  const [token, setToken] = useState<string | null>();
  const [opening, setOpening] = useState(true);
  const [name, setName] = useState<string | null>(null);
  const checking = token === undefined || (token !== null && opening);
  const { presentsRef } = usePresents(name !== null);
  useEffect(() => {
    const read = () => setToken(tokenFrom(window.location.hash));
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  return (
    <div className="page wish-page">
      <header className="page-header">
        <div className="page-header-inner">
          <a className="identity identity-compact" href="/">The Lobby</a>
        </div>
      </header>
      <main className="wish-main wish-shared" aria-busy={checking ? true : undefined}>
        <div className="wish-opening">
          <h1 id="wish-shared-heading">{name ? `${name}’s wish list` : "Shared wish list"}</h1>
          <Presents ref={presentsRef} />
        </div>
        <noscript><p>Turn on JavaScript to open this list.</p></noscript>
        {token === undefined && <Checking />}
        {token === null && <SharedProblem problem={inactive} />}
        {token && <OpenList key={token} token={token} onChecking={setOpening} onName={setName} />}
      </main>
      <ToolFooter />
    </div>
  );
}

function OpenList({ token, onChecking, onName }: {
  token: string;
  onChecking: (checking: boolean) => void;
  onName: (name: string | null) => void;
}) {
  const [view, setView] = useState<View>({ kind: "checking" });
  const [check, setCheck] = useState<{ visit: string | null }>({ visit: null });
  const [returned, setReturned] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const current = useRef(0);
  const purchasing = useRef<Promise<unknown>>(Promise.resolve());
  const place = useRef<{ focused: string; top: number } | null>(null);
  const checking = view.kind === "checking";
  const name = view.kind === "ok" ? view.value.name : null;
  useLayoutEffect(() => { onChecking(checking); }, [checking, onChecking]);
  useLayoutEffect(() => {
    onName(name);
    return () => onName(null);
  }, [name, onName]);

  // A page leaving, or one kept for Back, takes the list off first, so the
  // marks on it are never shown again before a check.
  const drop = useCallback(() => {
    place.current ??= { focused: document.activeElement?.id ?? "", top: window.scrollY };
    current.current += 1;
    flushSync(() => setView({ kind: "checking" }));
  }, []);
  const recheck = useCallback(() => {
    drop();
    setCheck({ visit: null });
  }, [drop]);
  // A return to the tab, or a purchase the site refused, checks again behind
  // the list, which stays in place, and purchases wait until the answer
  // replaces it.
  const refresh = useCallback((visit: string | null = null) => {
    current.current += 1;
    setRefreshing(true);
    setCheck({ visit });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const started = current.current;
    void purchasing.current
      .then(() => loadShared(token, controller.signal))
      .then((answer) => {
        if (controller.signal.aborted || started !== current.current) return;
        setView(answer);
        setReturned(answer.kind === "ok" ? refreshedVisit(check.visit, document.visibilityState) : null);
        setRefreshing(false);
      });
    return () => controller.abort();
  }, [check, token]);

  useEffect(() => {
    function onShow(event: PageTransitionEvent) {
      if (event.persisted) recheck();
    }
    function onReturn() {
      setReturned(null);
      if (document.visibilityState === "visible") refresh(returningVisit());
    }
    window.addEventListener("pagehide", drop);
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("pagehide", drop);
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [drop, recheck, refresh]);

  useLayoutEffect(() => {
    if (view.kind === "checking") return;
    const back = place.current;
    place.current = null;
    if (!back || view.kind !== "ok") return;
    if (back.focused && document.activeElement === document.body) {
      document.getElementById(back.focused)?.focus({ preventScroll: true });
    }
    window.scrollTo(0, back.top);
  }, [view]);

  async function purchase(wish: Wish, change: PurchaseChange): Promise<RowOutcome> {
    const started = current.current;
    const sending = setSharedPurchase(token, wish.id, change);
    purchasing.current = sending;
    const answer = await sending;
    const latest = started === current.current;
    if (latest) {
      if (answer.kind === "ok") setView(answer);
      else refresh();
    }
    return {
      ...purchaseOutcome(wish, change, answer.kind === "ok" ? null : answer),
      move: latest && answer.kind === "ok" ? purchaseMove(wish, answer.value.wishes) : undefined,
    };
  }

  if (view.kind === "problem") return <SharedProblem problem={view} retry={recheck} />;
  const list = view.kind === "ok" ? view.value : null;
  const hidden = list !== null && list.wishes.length > 0 && list.wishes.every((wish) => !wish.purchase);
  return (
    <>
      {!list && <Checking />}
      <section className="wish-panel wish-detail" aria-labelledby="wish-shared-heading" aria-busy={refreshing || undefined} hidden={!list}>
        {list && (
          <>
            <ExternalWishLists links={list.links} />
            <ListNotes notes={list.notes} headingLevel="h2" />
            {list.wishes.length === 0 && list.links.length === 0 && (
              <>
                <BlankTag />
                <p className="wish-empty">This list has no wishes yet.</p>
              </>
            )}
            {hidden && <p className="wish-hint">This is your list, so purchase marks are hidden.</p>}
            {list.wishes.length > 0 && !hidden && (
              <p className="wish-hint">
                Mark what you buy so other shoppers know how many are left. They see the total without your name.
                You can change your own purchases from this browser.
              </p>
            )}
          </>
        )}
        <WishCollection wishes={list?.wishes ?? null} busy={refreshing} returned={returned} headingLevel="h2" onPurchase={purchase} />
      </section>
    </>
  );
}
