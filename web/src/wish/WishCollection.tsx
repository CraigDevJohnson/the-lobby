import { type MouseEvent, type ReactNode, type Ref, type RefObject, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { shortDate } from "../shortDate";
import { newID, type HoldAction, type Purchase, type PurchaseChange, type Wish, type WishInput, type WishList } from "./api";
import {
  arrange,
  choices,
  focusAfterEdit,
  hasPurchaseState,
  inSavedOrder,
  linkHost,
  purchaseFilterNames,
  purchaseFilters,
  savedOrder,
  shownTags,
  sortNames,
  sorts,
  tagNames,
  tags,
  wishCount,
  type Browse,
  type Tag,
} from "./browse";
import { HeldString } from "./art";
import { rowMove, type RowOutcome, type RowCue, type RowMove } from "./motion";
import { MovingRows, useOneShot, useRowMove } from "./Moves";
import { canChangePurchase, canHold, holdEnd, isOwnPersonalList, unitsLeft, type Outcome } from "./purchases";
import { forgetVisit, markOne, remaining, rememberVisit, returnedFromStore, type StoreVisit } from "./storeVisit";
import { WishImage } from "./WishImage";

export type Failed = { id: string; message: string };

const problemID = (wishID: string) => `problem-${wishID}`;

// useFocusProblem moves focus to a refused change's problem once a commit
// shows it, when the refusal took the pressed control away and left focus on
// nothing. A control that is still there, or was put back, keeps focus.
export function useFocusProblem(failed: Failed | null) {
  const shown = useRef<Failed | null>(null);
  useEffect(() => {
    if (!failed || shown.current === failed) return;
    const line = document.getElementById(problemID(failed.id));
    if (!line) return;
    shown.current = failed;
    if (document.activeElement === document.body) line.focus();
  });
}

export function ProblemLine({ id, message, ref }: { id: string; message: string; ref?: Ref<HTMLParagraphElement> }) {
  return <p ref={ref} id={problemID(id)} className="wish-problem" role="alert" tabIndex={-1}>{message}</p>;
}

export const activeListFull = "The active list is full. Make room before putting a wish back.";

export const wishHeadingID = (wishID: string) => `wish-heading-${wishID}`;

function PurchaseSummary({ wish, move }: { wish: Wish; move?: RowMove }) {
  const mark = useRowMove(move);
  const quantity = wish.quantity ?? 1;
  const { purchase } = wish;
  if (purchase?.purchased) {
    return (
      <>
        <p ref={mark} className="wish-purchased">Purchased</p>
        {quantity > 1 && <p>Quantity: {quantity}</p>}
        {quantity > 1 && purchase.yours > 0 && <p>You marked {purchase.yours}.</p>}
      </>
    );
  }
  if (quantity === 1 && !purchase?.held) return null;
  if (!purchase) return <p>Quantity: {quantity}</p>;
  return (
    <>
      {quantity > 1 && <p>{purchase.total} of {quantity} purchased{purchase.yours > 0 && `, ${purchase.yours} by you`}</p>}
      <HoldSummary purchase={purchase} quantity={quantity} ref={mark} />
    </>
  );
}

// Held units are told apart from purchased ones, and who holds them is never
// said: only the end of the reader's own hold.
function HoldSummary({ purchase, quantity, ref }: { purchase: Purchase; quantity: number; ref: Ref<HTMLParagraphElement> }) {
  const { held = 0, holdEnds } = purchase;
  if (held === 0) return null;
  const others = held - (holdEnds ? 1 : 0);
  return (
    <p ref={ref} className="wish-held">
      <HeldString />
      {holdEnds ? (
        <>Held for you until <span className="wish-deadline"><time dateTime={holdEnds.toISOString()}>{holdEnd(holdEnds)}</time>.</span></>
      ) : quantity === 1 ? "On hold for now." : `${held} on hold for now.`}
      {holdEnds && others > 0 && ` ${others} more on hold.`}
    </p>
  );
}

// A share link's page has no heading between its own and the list's, so its
// list notes and wishes are headed a level higher than on the family board.
type HeadingLevel = "h2" | "h3";

export function ListName({ list }: { list: WishList }) {
  return (
    <>
      <span>{list.name}</span>
      {isOwnPersonalList(list) && <small>Your list</small>}
      {list.kind === "managed" && <small>Managed list</small>}
    </>
  );
}

const notesLines = 4;

// On a phone, notes longer than four lines are cut to four, with Show all to
// read the rest, so they don't push the wishes out of the first view. They
// are measured when their box changes size, and show whole until measured.
export function ListNotes({ notes, headingLevel: Heading = "h3" }: { notes: string; headingLevel?: HeadingLevel }) {
  const heading = useId();
  const id = useId();
  const words = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const el = words.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // scrollHeight is the whole text's height whether or not it is cut.
    const seen = new ResizeObserver(() => {
      setLong(el.scrollHeight > notesLines * parseFloat(getComputedStyle(el).lineHeight) + 1);
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [notes]);
  if (!notes) return null;
  return (
    <section className="wish-list-notes" aria-labelledby={heading}>
      <Heading id={heading}>List notes</Heading>
      <p ref={words} id={id} data-open={open || undefined}>{notes}</p>
      {long && (
        <button className="wish-notes-more" type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((was) => !was)}>
          {open ? "Show less" : "Show all"}<span className="visually-hidden"> list notes</span>
        </button>
      )}
    </section>
  );
}

function WishTags({ wish }: { wish: Wish }) {
  const shown = shownTags(wish);
  if (shown.length === 0) return null;
  return (
    <ul className="wish-tags" aria-label="Tags">
      {shown.map(({ tag, text }) => (
        <li key={tag}>
          {tag !== "priority" && <span className="visually-hidden">{tagNames[tag]}: </span>}{text}
        </li>
      ))}
    </ul>
  );
}

// Render only where canChangePurchase says the wish has a control. A hold is
// offered only where onHold is, which is where the list is known.
export function PurchaseControl({ wish, pending, onPurchase, onHold }: {
  wish: Wish;
  pending: boolean;
  onPurchase: (change: PurchaseChange) => void;
  onHold?: (action: HoldAction) => void;
}) {
  const { purchase } = wish;
  const quantity = wish.quantity ?? 1;
  if (!purchase) return null;
  if (quantity === 1) {
    const mine = purchase.yours > 0;
    return (
      <>
        {(mine || unitsLeft(wish) > 0) && (
          <button
            id={`purchase-${wish.id}`}
            className="quiet-button"
            type="button"
            aria-disabled={pending || undefined}
            onClick={() => onPurchase({ purchased: !mine })}
          >
            {mine ? "Undo purchased" : "Mark purchased"}<span className="visually-hidden">: {wish.title}</span>
          </button>
        )}
        <HoldControl wish={wish} pending={pending} onHold={onHold} />
      </>
    );
  }
  return (
    <>
      <PurchaseCount wish={wish} purchase={purchase} pending={pending} onPurchase={onPurchase} />
      <HoldControl wish={wish} pending={pending} onHold={onHold} />
    </>
  );
}

function HoldControl({ wish, pending, onHold }: { wish: Wish; pending: boolean; onHold?: (action: HoldAction) => void }) {
  const holder = wish.purchase?.holdEnds !== undefined;
  if (!onHold || !holder && !canHold(wish)) return null;
  return (
    <button
      id={`hold-${wish.id}`}
      className="quiet-button"
      type="button"
      aria-disabled={pending || undefined}
      onClick={() => onHold(holder ? "release" : "reserve")}
    >
      {holder ? "Release hold" : "Hold for 24 hours"}<span className="visually-hidden">: {wish.title}</span>
    </button>
  );
}

function PurchaseCount({ wish, purchase, pending, onPurchase }: {
  wish: Wish;
  purchase: Purchase;
  pending: boolean;
  onPurchase: (change: PurchaseChange) => void;
}) {
  const { yours } = purchase;
  const most = yours + unitsLeft(wish);
  const [picked, setPicked] = useState({ yours, most, count: yours || 1 });
  const count = picked.yours === yours && picked.most === most ? picked.count : yours || 1;
  // The button stays, and does nothing until the count changes, so a save
  // leaves focus on it.
  const unchanged = yours > 0 && count === yours;
  return (
    <>
      <label className="wish-count">
        <span>How many you bought<span className="visually-hidden"> of {wish.title}</span></span>
        <select
          id={`purchase-count-${wish.id}`}
          value={count}
          onChange={(event) => setPicked({ yours, most, count: Number(event.target.value) })}
        >
          {Array.from({ length: most }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <button
        id={`purchase-${wish.id}`}
        className="quiet-button"
        type="button"
        aria-disabled={pending || unchanged || undefined}
        onClick={() => { if (!unchanged) onPurchase({ quantity: count }); }}
      >
        {yours === 0 ? "Mark purchased" : "Save count"}<span className="visually-hidden">: {wish.title}</span>
      </button>
      {yours > 0 && (
        <button
          id={`purchase-undo-${wish.id}`}
          className="quiet-button"
          type="button"
          aria-disabled={pending || undefined}
          onClick={() => onPurchase({ quantity: 0 })}
        >
          Undo purchased<span className="visually-hidden">: {wish.title}</span>
        </button>
      )}
    </>
  );
}

// Search stays in view, with the count of what it shows on the same line,
// and the rest folds away only when there is a rest.
function BrowseControls({ wishes, shown, browse, search, onChange }: {
  wishes: Wish[];
  shown: Wish[];
  browse: Browse;
  search: RefObject<HTMLInputElement | null>;
  onChange: (browse: Browse) => void;
}) {
  const searchID = useId();
  if (wishes.length === 0) return null;
  const offered = sorts(wishes);
  const available = tags.map((tag) => ({ tag, options: choices(wishes, tag) })).filter(({ options }) => options.length > 0);
  const purchases = hasPurchaseState(wishes);

  function filter(tag: Tag, value: string) {
    const { [tag]: _, ...others } = browse.filters;
    onChange({ ...browse, filters: value ? { ...others, [tag]: value } : others });
  }

  return (
    <div className="wish-browse">
      <div className="wish-search">
        <label htmlFor={searchID}>Search</label>
        <p className="wish-browse-count" role="status">{wishCount(wishes, shown)}</p>
        <input id={searchID} ref={search} type="search" value={browse.query} autoComplete="off" onChange={(event) => onChange({ ...browse, query: event.target.value })} />
      </div>
      {(purchases || offered.length > 1) && (
        <details>
          <summary>Filter and sort</summary>
          <div className="wish-browse-fields">
            {purchases && (
              <label>
                Purchase status
                <select
                  value={browse.purchase}
                  onChange={(event) => onChange({ ...browse, purchase: purchaseFilters.find((item) => item === event.target.value) ?? "any" })}
                >
                  {purchaseFilters.map((value) => <option key={value} value={value}>{purchaseFilterNames[value]}</option>)}
                </select>
              </label>
            )}
            {offered.length > 1 && (
              <label>
                Sort by
                <select
                  value={browse.sort}
                  onChange={(event) => onChange({ ...browse, sort: offered.find((sort) => sort === event.target.value) ?? "saved" })}
                >
                  {offered.map((sort) => <option key={sort} value={sort}>{sortNames[sort]}</option>)}
                </select>
              </label>
            )}
            {available.map(({ tag, options }) => (
              <label key={tag}>
                {tagNames[tag]}
                <select value={browse.filters[tag] ?? ""} onChange={(event) => filter(tag, event.target.value)}>
                  <option value="">Any</option>
                  {options.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            ))}
          </div>
        </details>
      )}
      {!inSavedOrder(browse) && (
        <div className="wish-actions">
          <button className="quiet-button" type="button" onClick={() => { onChange(savedOrder); search.current?.focus(); }}>
            Clear filters and sort
          </button>
        </div>
      )}
    </div>
  );
}

// Actions is left out when the wish has none, so no empty row of controls is drawn.
export function WishItem({ wish, received = false, move, added, problem, problemRef, headingLevel: Heading = "h3", focusableHeadingID, productLinkID = `link-${wish.id}`, onStore, actions }: {
  wish: Wish;
  received?: boolean;
  move?: RowMove;
  added?: Date;
  problem?: string;
  problemRef?: Ref<HTMLParagraphElement>;
  headingLevel?: HeadingLevel | "h4";
  focusableHeadingID?: string;
  productLinkID?: string;
  onStore?: () => void;
  actions?: ReactNode;
}) {
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (!event.defaultPrevented && !event.altKey && (event.button === 0 || event.button === 1)) onStore?.();
  }
  return (
    <li className={received ? "wish-item" : "wish-item wish-gift-tag wish-tag-shape"}>
      {wish.image && <WishImage src={wish.image} />}
      <div className="wish-item-copy">
        <Heading id={focusableHeadingID} className={focusableHeadingID ? "wish-found-heading" : undefined} tabIndex={focusableHeadingID ? -1 : undefined}>
          {wish.title}
        </Heading>
        <PurchaseSummary wish={wish} move={move} />
        <WishTags wish={wish} />
        {added && (
          <p className="wish-added">
            Added <time dateTime={added.toISOString()}>{shortDate(added, new Date())}</time>
          </p>
        )}
        {wish.notes && <p>{wish.notes}</p>}
        {wish.url && (
          <a
            id={productLinkID}
            href={wish.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onStore && follow}
            onAuxClick={onStore && follow}
          >
            {linkHost(wish.url)}
            <span className="visually-hidden"> (for {wish.title}, opens in a new tab)</span>
            <svg className="wish-newtab" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
              <path d="M14 8H9a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-5M19 6h7v7M26 6 15 17" />
            </svg>
          </a>
        )}
        {problem && <ProblemLine ref={problemRef} id={wish.id} message={problem} />}
      </div>
      {actions && <div className="wish-actions">{actions}</div>}
    </li>
  );
}

export type Editing = {
  revision: number;
  onMove: (wish: Wish, toIndex: number) => Promise<Outcome>;
  onEdit: (wish: Wish) => void;
  onReceive: (wish: Wish) => void;
  onMoveToList?: (wish: Wish) => void;
};

type WishAction = "edit" | "move" | "remove-received";
export type Slot = { id: string; node: ReactNode; opener: WishAction };

const actionID = (action: WishAction, id: string) => `${action}-${id}`;

function slotRow(slot: Slot) {
  return <li key={slot.id} className="wish-item-editor">{slot.node}</li>;
}

function useFocusAfterEditor(slot: Slot | undefined, ordered: Wish[], shown: Wish[], search: RefObject<HTMLInputElement | null>) {
  const open = useRef<{ id: string; ordered: Wish[]; opener: WishAction } | null>(null);
  useLayoutEffect(() => {
    if (slot) {
      open.current = { id: slot.id, ordered, opener: slot.opener };
      return;
    }
    const was = open.current;
    open.current = null;
    if (!was || (document.activeElement && document.activeElement !== document.body)) return;
    const next = focusAfterEdit(was.id, was.ordered, shown);
    (next ? document.getElementById(actionID(was.opener, next)) : search.current)?.focus();
  });
}

function MoveToPosition({ wish, count, index, locked, onMove, onCancel }: {
  wish: Wish;
  count: number;
  index: number;
  locked: boolean;
  onMove: (toIndex: number) => void;
  onCancel: () => void;
}) {
  const [toIndex, setToIndex] = useState(index);
  const unchanged = toIndex === index;
  return (
    <span
      className="wish-place"
      role="group"
      aria-label={`Move ${wish.title}`}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || locked) return;
        event.preventDefault();
        onCancel();
      }}
    >
      <label>
        <span>Position<span className="visually-hidden"> for {wish.title}</span></span>
        <select autoFocus value={toIndex} disabled={locked} onChange={(event) => setToIndex(Number(event.target.value))}>
          {Array.from({ length: count }, (_, i) => (
            <option key={i} value={i}>{i + 1}</option>
          ))}
        </select>
      </label>
      <button className="quiet-button" type="button" aria-disabled={locked || unchanged || undefined} onClick={() => { if (!locked && !unchanged) onMove(toIndex); }}>
        Move<span className="visually-hidden">: {wish.title}</span>
      </button>
      <button className="quiet-button" type="button" aria-disabled={locked || undefined} onClick={() => { if (!locked) onCancel(); }}>
        Cancel<span className="visually-hidden">: {wish.title}</span>
      </button>
    </span>
  );
}

export function ReceivedWishes({ wishes, busy, editing, slot }: {
  wishes: WishInput[];
  busy: boolean;
  editing?: {
    onRestore?: (wish: WishInput) => void;
    onRemove: (wish: WishInput) => void;
  };
  slot?: Slot;
}) {
  if (wishes.length === 0) return null;
  const restore = editing?.onRestore;
  return (
    <details className="wish-received">
      <summary>Received <span className="wish-summary-count">({wishes.length})</span></summary>
      {editing && !restore && <p className="wish-hint">{activeListFull}</p>}
      <ul className="wish-items">
        {wishes.map((wish) => slot?.id === wish.id ? slotRow(slot) : (
          <WishItem
            key={wish.id}
            wish={wish}
            received
            actions={editing && (
              <>
                {restore && (
                  <button className="quiet-button" type="button" aria-disabled={busy || undefined} aria-label={`Put back on list: ${wish.title}`} onClick={() => restore(wish)}>
                    Put back on list
                  </button>
                )}
                <button
                  id={actionID("remove-received", wish.id)}
                  className="quiet-button"
                  type="button"
                  aria-disabled={busy || undefined}
                  aria-label={`Remove ${wish.title} from Received`}
                  onClick={() => editing.onRemove(wish)}
                >
                  Remove
                </button>
              </>
            )}
          />
        ))}
      </ul>
    </details>
  );
}

// Null wishes show nothing and keep the reader's browsing choices for when
// the list comes back. The family board opts into rows that move as the
// search, filters, sort or saved order change; on a share link they stay still.
//
// An editor reorders in a mode of its own, where each wish offers only its
// moves. The mode is offered while the list is in its saved order.
export function WishCollection({ wishes, quiet = false, busy = false, board = false, headingLevel, foundWishID, returned, onPurchase, onHold, editing, slot }: {
  wishes: Wish[] | null;
  // Says nothing of the last change or refusal, which name wishes the reader
  // may no longer see.
  quiet?: boolean;
  busy?: boolean;
  board?: boolean;
  headingLevel?: HeadingLevel;
  foundWishID?: string;
  returned: string | null;
  onPurchase?: (wish: Wish, change: PurchaseChange) => Promise<RowOutcome>;
  // Offered where onPurchase is, and only on a list the page knows by its ID.
  onHold?: (wish: Wish, action: HoldAction) => Promise<RowOutcome>;
  editing?: Editing;
  slot?: Slot;
}) {
  const [listInstanceID] = useState(newID);
  const [visit, setVisit] = useState<StoreVisit | null>(null);
  const question = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!visit) {
      forgetVisit();
      return;
    }
    const leave = () => forgetVisit(visit);
    window.addEventListener("pagehide", leave);
    const timer = setTimeout(() => {
      if (question.current?.contains(document.activeElement)) {
        document.getElementById(`link-${visit.wishID}`)?.focus({ preventScroll: true });
      }
      setVisit(null);
    }, remaining(visit));
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [visit]);
  const [browse, setBrowse] = useState(savedOrder);
  const [reorder, setReorder] = useState<"off" | "on" | { id: string; revision: number }>("off");
  const [pending, setPending] = useState("");
  const [done, setDone] = useState("");
  const [failed, setFailed] = useState<Failed | null>(null);
  const [cue, setCue] = useOneShot<RowCue>();
  const search = useRef<HTMLInputElement>(null);
  const focusAfterChange = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = focusAfterChange.current;
    if (!id) return;
    focusAfterChange.current = null;
    if (document.activeElement === document.body) (document.getElementById(id) ?? search.current)?.focus();
  });
  // A refusal's message takes focus, as a form's does. It is drawn in its
  // wish's row, or above the list while a search or filter hides that row, so
  // when the list read again behind it moves it, focus it held goes with it.
  const refusalFocus = useRef(false);
  const refusal = useCallback((node: HTMLParagraphElement) => {
    if (refusalFocus.current) node.focus();
    return () => { refusalFocus.current = document.activeElement === node; };
  }, []);
  if (wishes?.length === 0 && !inSavedOrder(browse)) setBrowse(savedOrder);
  const orderable = editing !== undefined && (wishes?.length ?? 0) > 1;
  if (reorder !== "off" && !orderable) setReorder("off");

  const { shown, ordered, applied } = arrange(wishes ?? [], browse);
  useFocusAfterEditor(slot, ordered, shown, search);
  const visited = visit && wishes?.find((wish) => wish.id === visit.wishID);
  if (visit && (!visited || !markOne(visited) || !onPurchase)) setVisit(null);
  if (!wishes) return null;
  const movable = orderable && inSavedOrder(applied);
  const ordering = reorder !== "off" && movable;
  const picker = typeof reorder === "object" && reorder.revision === editing?.revision ? reorder.id : null;
  // One change at a time across every row, so a sibling row can't race it.
  const locked = busy || pending !== "";

  async function act(wish: Wish, send: () => Promise<RowOutcome>, focusId: string) {
    if (locked) return;
    setPending(wish.id);
    setDone("");
    setFailed(null);
    const outcome = await send();
    if (outcome.ok) focusAfterChange.current = focusId;
    setPending("");
    if (!outcome.ok) {
      refusalFocus.current = true;
      setFailed({ id: wish.id, message: outcome.message });
      return;
    }
    setDone(outcome.message);
    if (outcome.move) setCue({ listKey: listInstanceID, wishID: wish.id, move: outcome.move });
  }

  function purchaseControls(wish: Wish, buy: NonNullable<typeof onPurchase>) {
    const ask = visit?.wishID === wish.id && returnedFromStore(visit, returned);
    const one = markOne(wish);
    function send(change: PurchaseChange) {
      if (locked) return;
      if (visit?.wishID === wish.id) setVisit(null);
      if (ask) focusAfterChange.current = `purchase-${wish.id}`;
      void act(wish, () => buy(wish, change), `purchase-${wish.id}`);
    }
    function sendHold(action: HoldAction) {
      if (!locked && onHold) void act(wish, () => onHold(wish, action), `hold-${wish.id}`);
    }
    const control = <PurchaseControl wish={wish} pending={locked} onPurchase={send} onHold={onHold && sendHold} />;
    if (!one) return control;
    return (
      <div className="wish-store">
        {(!ask || (wish.quantity ?? 1) > 1) && <div className="wish-actions" inert={ask}>{control}</div>}
        {ask && (
          <div className="wish-reminder" ref={question} role="group" aria-label={`Did you buy it? ${wish.title}`}>
            <strong>Did you buy it?</strong>
            <button className="quiet-button" type="button" aria-disabled={locked || undefined} onClick={() => send(one)}>
              {"quantity" in one ? "Mark one purchased" : "Mark purchased"}<span className="visually-hidden">: {wish.title}</span>
            </button>
            <button className="quiet-button" type="button" aria-disabled={locked || undefined} onClick={() => {
              if (locked) return;
              focusAfterChange.current = `link-${wish.id}`;
              setVisit(null);
            }}>
              Not yet<span className="visually-hidden">: {wish.title}</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  function actionsFor(wish: Wish, index: number): ReactNode {
    if (ordering && editing) {
      const move = (toIndex: number, focusId: string) => {
        if (toIndex < 0 || toIndex >= shown.length || toIndex === index) return;
        void act(wish, () => editing.onMove(wish, toIndex), focusId);
      };
      if (picker === wish.id) {
        return (
          <MoveToPosition
            wish={wish}
            count={shown.length}
            index={index}
            locked={locked}
            onMove={(toIndex) => move(toIndex, `move-to-${wish.id}`)}
            onCancel={() => {
              focusAfterChange.current = `move-to-${wish.id}`;
              setReorder("on");
            }}
          />
        );
      }
      return (
        <span className="wish-moves">
          <button
            id={`move-up-${wish.id}`}
            className="quiet-button wish-move"
            type="button"
            aria-label={`Move ${wish.title} up`}
            aria-disabled={locked || index === 0 || undefined}
            onClick={() => move(index - 1, `move-up-${wish.id}`)}
          >
            <span aria-hidden="true">↑</span>
          </button>
          <button
            id={`move-down-${wish.id}`}
            className="quiet-button wish-move"
            type="button"
            aria-label={`Move ${wish.title} down`}
            aria-disabled={locked || index === shown.length - 1 || undefined}
            onClick={() => move(index + 1, `move-down-${wish.id}`)}
          >
            <span aria-hidden="true">↓</span>
          </button>
          <button
            id={`move-to-${wish.id}`}
            className="quiet-button"
            type="button"
            aria-disabled={locked || undefined}
            onClick={() => { if (!locked) setReorder({ id: wish.id, revision: editing.revision }); }}
          >
            Move to position<span className="visually-hidden">: {wish.title}</span>
          </button>
        </span>
      );
    }
    const purchasable = onPurchase && canChangePurchase(wish);
    if (!purchasable && !editing) return undefined;
    return (
      <>
        {purchasable && purchaseControls(wish, onPurchase)}
        {editing && (
          <>
            <button
              id={actionID("edit", wish.id)}
              className="quiet-button"
              type="button"
              aria-disabled={locked || undefined}
              aria-label={`Edit ${wish.title}`}
              onClick={() => { if (!locked) editing.onEdit(wish); }}
            >
              Edit
            </button>
            {editing.onMoveToList && (
              <button
                id={actionID("move", wish.id)}
                className="quiet-button"
                type="button"
                aria-disabled={locked || undefined}
                aria-label={`Move to list: ${wish.title}`}
                onClick={() => { if (!locked) editing.onMoveToList?.(wish); }}
              >
                Move to list
              </button>
            )}
            <button className="quiet-button" type="button" aria-disabled={locked || undefined} aria-label={`Mark received: ${wish.title}`} onClick={() => { if (!locked) editing.onReceive(wish); }}>
              Mark received
            </button>
          </>
        )}
      </>
    );
  }

  const rows = shown.map((wish, index) => slot?.id === wish.id ? slotRow(slot) : (
    <WishItem
      key={wish.id}
      wish={wish}
      move={rowMove(cue, listInstanceID, wish.id)}
      added={wish.addedAt}
      problem={failed?.id === wish.id ? failed.message : ""}
      problemRef={refusal}
      headingLevel={headingLevel}
      focusableHeadingID={wish.id === foundWishID ? wishHeadingID(wish.id) : undefined}
      onStore={onPurchase && !ordering ? () => setVisit(rememberVisit(listInstanceID, wish)) : undefined}
      actions={actionsFor(wish, index)}
    />
  ));
  // A wish a search hides, or one gone from the list since, keeps its editor at the top.
  const slotFirst = slot && !shown.some((wish) => wish.id === slot.id);
  if (slotFirst) rows.unshift(slotRow(slot));

  return (
    <>
      <p className="visually-hidden" role="status">{!quiet && done}</p>
      {!ordering && <BrowseControls wishes={wishes} shown={shown} browse={applied} search={search} onChange={setBrowse} />}
      {orderable && !movable && <p className="wish-hint">Clear filters and sort to change the saved order.</p>}
      {movable && (
        <div className="wish-actions wish-reorder">
          <button className="quiet-button" type="button" onClick={() => setReorder(ordering ? "off" : "on")}>
            {ordering ? "Done reordering" : "Reorder"}
          </button>
        </div>
      )}
      {failed && !quiet && !shown.some((wish) => wish.id === failed.id) && (
        <ProblemLine ref={refusal} id={failed.id} message={failed.message} />
      )}
      {shown.length === 0 && wishes.length > 0 && <p className="wish-empty">No wishes match these filters.</p>}
      {board ? <MovingRows ids={[...(slotFirst ? [slot.id] : []), ...shown.map((wish) => wish.id)]}>{rows}</MovingRows>
        : rows.length > 0 && <ul className="wish-items">{rows}</ul>}
    </>
  );
}
