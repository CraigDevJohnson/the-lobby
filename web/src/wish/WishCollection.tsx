import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { shortDate } from "../shortDate";
import type { Problem, Purchase, PurchaseChange, Wish, WishInput } from "./api";
import {
  arrange,
  choices,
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
  type Browse,
  type Tag,
} from "./browse";
import { MovingRows } from "./Moves";
import { canChangePurchase } from "./purchases";
import { WishImage } from "./WishImage";

export type Outcome = { ok: boolean; message: string };

export const activeListFull = "The active list is full. Make room before putting a wish back.";

const purchaseProblems: Record<string, string> = {
  already_purchased: "Someone already marked this wish purchased.",
  not_buyer: "Only the shopper who marked this wish can undo it.",
  not_shopper: "Purchase marks are hidden on your own list.",
  not_found: "This wish is no longer on the list.",
  conflict: "The list changed before we could save that. Try again.",
};

const countProblems: Record<string, string> = {
  already_purchased: "Other shoppers already marked some of these. Check how many are left, then try again.",
  not_buyer: "Only the shoppers who marked these can undo them.",
};

export function purchaseOutcome(wish: Wish, change: PurchaseChange, problem: Problem | null): Outcome {
  if (problem) {
    const message = ((wish.quantity ?? 1) > 1 && countProblems[problem.code]) || purchaseProblems[problem.code];
    return { ok: false, message: message ?? "We couldn’t save that. Check the wish, then try again." };
  }
  if ("purchased" in change) {
    return { ok: true, message: change.purchased ? `Marked ${wish.title} purchased.` : `${wish.title} is no longer marked purchased.` };
  }
  return {
    ok: true,
    message: change.quantity > 0 ? `You marked ${change.quantity} of ${wish.title} purchased.` : `You no longer have ${wish.title} marked purchased.`,
  };
}

function PurchaseSummary({ wish }: { wish: Wish }) {
  const quantity = wish.quantity ?? 1;
  const { purchase } = wish;
  if (purchase?.purchased) {
    return (
      <>
        <p className="wish-purchased">Purchased</p>
        {quantity > 1 && <p>Quantity: {quantity}</p>}
        {quantity > 1 && purchase.yours > 0 && <p>You marked {purchase.yours}.</p>}
      </>
    );
  }
  if (quantity === 1) return null;
  if (!purchase) return <p>Quantity: {quantity}</p>;
  return <p>{purchase.total} of {quantity} purchased{purchase.yours > 0 && `, ${purchase.yours} by you`}</p>;
}

const notesLines = 4;

// On a phone, notes longer than four lines are cut to four, with Show all to
// read the rest, so they don't push the wishes out of the first view. They
// are measured when their box changes size, and show whole until measured.
export function ListNotes({ notes }: { notes: string }) {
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
      <h3 id={heading}>List notes</h3>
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

// Render only where canChangePurchase says the wish has a control.
export function PurchaseControl({ wish, pending, onPurchase }: { wish: Wish; pending: boolean; onPurchase: (change: PurchaseChange) => void }) {
  const { purchase } = wish;
  const quantity = wish.quantity ?? 1;
  if (!purchase) return null;
  if (quantity === 1) {
    return (
      <button
        id={`purchase-${wish.id}`}
        className="quiet-button"
        type="button"
        aria-disabled={pending || undefined}
        onClick={() => onPurchase({ purchased: purchase.yours === 0 })}
      >
        {purchase.yours > 0 ? "Undo purchased" : "Mark purchased"}<span className="visually-hidden">: {wish.title}</span>
      </button>
    );
  }
  return <PurchaseCount wish={wish} purchase={purchase} quantity={quantity} pending={pending} onPurchase={onPurchase} />;
}

function PurchaseCount({ wish, purchase, quantity, pending, onPurchase }: {
  wish: Wish;
  purchase: Purchase;
  quantity: number;
  pending: boolean;
  onPurchase: (change: PurchaseChange) => void;
}) {
  const { yours } = purchase;
  const most = yours + Math.max(0, quantity - purchase.total);
  const [picked, setPicked] = useState({ yours, most, count: yours || 1 });
  const count = picked.yours === yours && picked.most === most ? picked.count : yours || 1;
  return (
    <>
      {(yours === 0 || most > 1) && (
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
            aria-disabled={pending || undefined}
            onClick={() => onPurchase({ quantity: count })}
          >
            {yours === 0 ? "Mark purchased" : "Save count"}<span className="visually-hidden">: {wish.title}</span>
          </button>
        </>
      )}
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

function BrowseControls({ wishes, shown, browse, board, onChange }: {
  wishes: Wish[];
  shown: number;
  browse: Browse;
  board: boolean;
  onChange: (browse: Browse) => void;
}) {
  const summary = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const searchID = useId();
  if (wishes.length === 0) return null;
  const offered = sorts(wishes);
  const available = tags.map((tag) => ({ tag, options: choices(wishes, tag) })).filter(({ options }) => options.length > 0);
  const purchases = hasPurchaseState(wishes);
  const count = shown < wishes.length ? `Showing ${shown} of ${wishes.length} wishes.` : "";

  function filter(tag: Tag, value: string) {
    const { [tag]: _, ...others } = browse.filters;
    onChange({ ...browse, filters: value ? { ...others, [tag]: value } : others });
  }

  const query = <input id={board ? searchID : undefined} ref={search} type="search" value={browse.query} autoComplete="off" onChange={(event) => onChange({ ...browse, query: event.target.value })} />;
  const refinements = (
    <>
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
    </>
  );
  const clear = !inSavedOrder(browse) && (
    <button className="quiet-button" type="button" onClick={() => { onChange(savedOrder); (board ? search : summary).current?.focus(); }}>
      Clear filters and sort
    </button>
  );

  // The family board keeps Search in view, with the count of what it shows
  // on the same line, and folds the rest away only when there is a rest.
  if (board) {
    return (
      <div className="wish-browse">
        <div className="wish-search">
          <label htmlFor={searchID}>Search</label>
          <p className="wish-browse-count" role="status">{count}</p>
          {query}
        </div>
        {(purchases || offered.length > 1) && (
          <details>
            <summary>Filter and sort</summary>
            <div className="wish-browse-fields">{refinements}</div>
          </details>
        )}
        {clear && <div className="wish-actions">{clear}</div>}
      </div>
    );
  }

  return (
    <div className="wish-browse">
      <details>
        <summary ref={summary}>Filter and sort</summary>
        <div className="wish-browse-fields">
          <label>
            Search
            {query}
          </label>
          {refinements}
        </div>
      </details>
      <div className="wish-actions">
        <p className="wish-browse-count" role="status">{count}</p>
        {clear}
      </div>
    </div>
  );
}

// Actions is left out when the wish has none, so no empty row of controls is drawn.
export function WishItem({ wish, added, problem, headingLevel: Heading = "h3", actions }: {
  wish: Wish;
  added?: Date;
  problem?: string;
  headingLevel?: "h3" | "h4";
  actions?: ReactNode;
}) {
  return (
    <li className="wish-item">
      {wish.image && <WishImage src={wish.image} />}
      <div className="wish-item-copy">
        <Heading>{wish.title}</Heading>
        <PurchaseSummary wish={wish} />
        <WishTags wish={wish} />
        {added && (
          <p className="wish-added">
            Added <time dateTime={added.toISOString()}>{shortDate(added, new Date())}</time>
          </p>
        )}
        {wish.notes && <p>{wish.notes}</p>}
        {wish.url && (
          <a id={`link-${wish.id}`} href={wish.url} target="_blank" rel="noopener noreferrer">
            {linkHost(wish.url)}
            <span className="visually-hidden"> (for {wish.title}, opens in a new tab)</span>
            <svg className="wish-newtab" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
              <path d="M14 8H9a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-5M19 6h7v7M26 6 15 17" />
            </svg>
          </a>
        )}
        {problem && <p className="wish-problem" role="alert">{problem}</p>}
      </div>
      {actions && <div className="wish-actions">{actions}</div>}
    </li>
  );
}

export type Editing = {
  onMove: (wish: Wish, by: -1 | 1) => Promise<Outcome>;
  onEdit: (wish: Wish) => void;
  onReceive: (wish: Wish) => void;
};

// An editor opened from a wish takes that wish's place in its list.
export type Slot = { id: string; node: ReactNode };

function slotRow(slot: Slot) {
  return <li key={slot.id} className="wish-item-editor">{slot.node}</li>;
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
      <summary>Received</summary>
      {editing && !restore && <p className="wish-hint">{activeListFull}</p>}
      <ul className="wish-items">
        {slot && !wishes.some((wish) => wish.id === slot.id) && slotRow(slot)}
        {wishes.map((wish) => slot?.id === wish.id ? slotRow(slot) : (
          <WishItem
            key={wish.id}
            wish={wish}
            actions={editing && (
              <>
                {restore && (
                  <button className="quiet-button" type="button" aria-disabled={busy || undefined} aria-label={`Put back on list: ${wish.title}`} onClick={() => restore(wish)}>
                    Put back on list
                  </button>
                )}
                <button
                  id={`remove-received-${wish.id}`}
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
// the list comes back. The family board opts into a Search kept in view and
// rows that move as the search, filters, sort or saved order change; a share
// link keeps everything under Filter and sort, and its rows stay still.
//
// An editor reorders in a mode of its own, where each wish offers only its
// moves. The mode is offered while the list is in its saved order.
export function WishCollection({ wishes, busy = false, board = false, onPurchase, editing, slot }: {
  wishes: Wish[] | null;
  busy?: boolean;
  board?: boolean;
  onPurchase?: (wish: Wish, change: PurchaseChange) => Promise<Outcome>;
  editing?: Editing;
  slot?: Slot;
}) {
  const [browse, setBrowse] = useState(savedOrder);
  const [reordering, setReordering] = useState(false);
  const [pending, setPending] = useState("");
  const [done, setDone] = useState("");
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null);
  if (!wishes) return null;
  if (wishes.length === 0 && !inSavedOrder(browse)) setBrowse(savedOrder);
  const orderable = editing !== undefined && wishes.length > 1;
  if (reordering && !orderable) setReordering(false);

  const { shown, applied } = arrange(wishes, browse);
  const movable = orderable && inSavedOrder(applied);
  const ordering = reordering && movable;
  // One change at a time across every row, so a sibling row can't race it.
  const locked = busy || pending !== "";

  async function act(wish: Wish, send: () => Promise<Outcome>) {
    if (locked) return;
    setPending(wish.id);
    setDone("");
    setFailed(null);
    const outcome = await send();
    setPending("");
    if (outcome.ok) setDone(outcome.message);
    else setFailed({ id: wish.id, message: outcome.message });
  }

  function actionsFor(wish: Wish, index: number): ReactNode {
    if (ordering && editing) {
      return (
        <span className="wish-moves">
          <button
            className="quiet-button wish-move"
            type="button"
            aria-label={`Move ${wish.title} up`}
            aria-disabled={locked || index === 0 || undefined}
            onClick={() => { if (index > 0) void act(wish, () => editing.onMove(wish, -1)); }}
          >
            <span aria-hidden="true">↑</span>
          </button>
          <button
            className="quiet-button wish-move"
            type="button"
            aria-label={`Move ${wish.title} down`}
            aria-disabled={locked || index === shown.length - 1 || undefined}
            onClick={() => { if (index < shown.length - 1) void act(wish, () => editing.onMove(wish, 1)); }}
          >
            <span aria-hidden="true">↓</span>
          </button>
        </span>
      );
    }
    const purchasable = onPurchase && canChangePurchase(wish);
    if (!purchasable && !editing) return undefined;
    return (
      <>
        {purchasable && (
          <PurchaseControl
            wish={wish}
            pending={locked}
            onPurchase={(change) => void act(wish, () => onPurchase(wish, change))}
          />
        )}
        {editing && (
          <>
            <button
              id={`edit-${wish.id}`}
              className="quiet-button"
              type="button"
              aria-disabled={locked || undefined}
              aria-label={`Edit ${wish.title}`}
              onClick={() => { if (!locked) editing.onEdit(wish); }}
            >
              Edit
            </button>
            <button className="quiet-button" type="button" aria-disabled={locked || undefined} aria-label={`Mark received: ${wish.title}`} onClick={() => { if (!locked) editing.onReceive(wish); }}>
              Mark received
            </button>
          </>
        )}
      </>
    );
  }

  const rows = shown.map((wish, index) => slot?.id === wish.id ? slotRow(slot) : (
    <WishItem key={wish.id} wish={wish} added={wish.addedAt} problem={failed?.id === wish.id ? failed.message : ""} actions={actionsFor(wish, index)} />
  ));
  // A wish a search hides, or one gone from the list since, keeps its editor at the top.
  const slotFirst = slot && !shown.some((wish) => wish.id === slot.id);
  if (slotFirst) rows.unshift(slotRow(slot));

  return (
    <>
      <p className="visually-hidden" role="status">{done}</p>
      {!ordering && <BrowseControls wishes={wishes} shown={shown.length} browse={applied} board={board} onChange={setBrowse} />}
      {orderable && !movable && <p className="wish-hint">Clear filters and sort to change the saved order.</p>}
      {movable && (
        <div className="wish-actions wish-reorder">
          <button className="quiet-button" type="button" onClick={() => setReordering(!ordering)}>
            {ordering ? "Done reordering" : "Reorder"}
          </button>
        </div>
      )}
      {failed && !shown.some((wish) => wish.id === failed.id) && <p className="wish-problem" role="alert">{failed.message}</p>}
      {shown.length === 0 && wishes.length > 0 && <p className="wish-empty">No wishes match these filters.</p>}
      {board ? <MovingRows ids={[...(slotFirst ? [slot.id] : []), ...shown.map((wish) => wish.id)]}>{rows}</MovingRows>
        : rows.length > 0 && <ul className="wish-items">{rows}</ul>}
    </>
  );
}
