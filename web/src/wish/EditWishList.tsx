import { type ClipboardEvent, type FormEvent, type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Confirm } from "../Confirm";
import { addMissingScheme, budgets, isBudget, isPriority, limit, newID, normalizeLinks, priorities, readQuantity, webLink, type ListInput, type Problem, type WishInput } from "./api";
import { budgetNames, choices, priorityNames } from "./browse";
import { has, isRemoval, placeWish, removalWords, type Edit, type OpenEdit } from "./edit";
import { pasteIntoWish, productFromPaste } from "./paste";
import { WishImage } from "./WishImage";

function text(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value.trim() : "";
}

// Required lets spaces through, and the site would refuse a blank name or title.
const blankMessages: Record<string, string> = {
  name: "Enter the name your family will see.",
  title: "Enter a wish title.",
};

function checkBlank(input: HTMLInputElement) {
  const blank = input.value !== "" && input.value.trim() === "";
  input.setCustomValidity(blank ? blankMessages[input.name] ?? "" : "");
}

const utf8 = new TextEncoder();
const notALink = "Enter a web address starting with https:// or http://.";

// The scheme goes on when a link field is left and again on save, and
// a link is judged as it will be saved, so shop.example/x never reads as wrong.
function addScheme(input: HTMLInputElement) {
  const link = addMissingScheme(input.value);
  if (link !== input.value) input.value = link;
}

// The fields are text, not url, so a link without its scheme reaches the
// save, which adds it, instead of being stopped by the browser.
const linkField = { type: "text", inputMode: "url", autoCapitalize: "none", autoCorrect: "off", spellCheck: false } as const;

function checkProductLink(input: HTMLInputElement): boolean {
  const link = addMissingScheme(input.value).trim();
  input.setCustomValidity(link && !webLink(link) ? notALink
    : utf8.encode(link).length > limit.url ? "Keep the Product link to 2,048 bytes or fewer."
    : "");
  return input.validity.valid;
}

function validateLinks(form: HTMLFormElement | null): boolean {
  const inputs = form ? [...form.querySelectorAll<HTMLInputElement>('input[name="link"]')] : [];
  let valid = true;
  for (const input of inputs) {
    const link = addMissingScheme(input.value).trim();
    const message = link && !webLink(link) ? notALink
      : utf8.encode(link).length > limit.linksBytes ? "Keep each external wish list link to 1,024 bytes or fewer."
      : "";
    input.setCustomValidity(message);
    if (message) valid = false;
  }
  if (valid && utf8.encode(normalizeLinks(inputs.map((input) => addMissingScheme(input.value))).join("")).length > limit.linksBytes) {
    const last = inputs.filter((input) => input.value.trim()).at(-1) ?? inputs[0];
    last?.setCustomValidity("Your external wish list links can hold 1,024 bytes together. Shorten or remove one.");
    return false;
  }
  return valid;
}

function readWish(id: string, data: FormData): WishInput {
  const priority = data.get("priority");
  const budget = data.get("budget");
  return {
    id,
    title: text(data, "title"),
    url: text(data, "url"),
    notes: text(data, "notes"),
    occasion: text(data, "occasion"),
    priority: isPriority(priority) ? priority : undefined,
    category: text(data, "category"),
    budget: isBudget(budget) ? budget : undefined,
    quantity: readQuantity(data.get("quantity")),
    removeImage: data.has("remove-image"),
  };
}

export function applyEdit(edit: Exclude<Edit, { kind: "remove-list" | "remove-received" }>, data: FormData): ListInput {
  const { list } = edit;
  switch (edit.kind) {
    case "list":
      return { ...list, name: text(data, "name") };
    case "notes":
      return { ...list, notes: text(data, "notes") };
    case "links":
      return { ...list, links: normalizeLinks(data.getAll("link").filter((value) => typeof value === "string")) };
    case "wish":
      return placeWish(list, readWish(edit.wish.id, data));
    case "remove-wish":
      return { ...list, wishes: list.wishes.filter((item) => item.id !== edit.wish.id) };
  }
}

function titleOf(edit: OpenEdit): string {
  switch (edit.kind) {
    case "list":
      if (edit.list.revision > 0) return "Rename list";
      return edit.list.kind === "personal" ? "Start your list" : "Add a managed list";
    case "notes":
      return edit.list.notes ? "Edit list notes" : "Add list notes";
    case "links":
      return edit.list.links.length > 0 ? "Edit external wish lists" : "Add external wish list";
    case "wish":
      return edit.wish.title ? "Edit wish" : "Add a wish";
    case "remove-list":
      return "Remove list?";
    case "remove-received":
      return "Remove wish?";
  }
}

function Suggestions({ id, list, tag, common }: { id: string; list: ListInput; tag: "occasion" | "category"; common: string[] }) {
  const used = choices(list.wishes, tag);
  const values = new Set([...used.map((choice) => choice.label), ...common.filter((name) => !used.some((choice) => choice.value === name.toLowerCase()))]);
  return <datalist id={id}>{[...values].map((value) => <option key={value} value={value} />)}</datalist>;
}

// Closed for a wish with no tags, so adding one stays short; open for one with tags.
function TagFields({ list, wish, saving }: { list: ListInput; wish: WishInput; saving: boolean }) {
  const id = useId();
  const [tagged] = useState(() => Boolean(wish.occasion?.trim() || wish.priority || wish.category?.trim() || wish.budget));
  const [priority, setPriority] = useState<string>(wish.priority ?? "");
  const [budget, setBudget] = useState<string>(wish.budget ?? "");
  return (
    <details className="wish-tag-details" open={tagged}>
      <summary aria-disabled={saving || undefined} onClick={(event) => { if (saving) event.preventDefault(); }}>Tags (optional)</summary>
      <fieldset className="wish-tag-fields" aria-label="Tags">
        <label>
          Occasion
          <input name="occasion" type="text" maxLength={limit.tag} list={`${id}-occasion`} autoComplete="off" defaultValue={wish.occasion} readOnly={saving} />
        </label>
        <Suggestions id={`${id}-occasion`} list={list} tag="occasion" common={["Birthday", "Holiday"]} />
        <label>
          Priority
          <select name="priority" value={priority} aria-disabled={saving || undefined} onChange={(event) => { if (!saving) setPriority(event.target.value); }}>
            <option value="">No priority</option>
            {priorities.map((value) => <option key={value} value={value}>{priorityNames[value]}</option>)}
          </select>
        </label>
        <label>
          Category
          <input name="category" type="text" maxLength={limit.tag} list={`${id}-category`} autoComplete="off" defaultValue={wish.category} readOnly={saving} />
        </label>
        <Suggestions id={`${id}-category`} list={list} tag="category" common={["Books", "Games", "Experiences"]} />
        <label>
          Budget
          <select name="budget" value={budget} aria-disabled={saving || undefined} onChange={(event) => { if (!saving) setBudget(event.target.value); }}>
            <option value="">No budget</option>
            {budgets.map((value) => <option key={value} value={value}>{budgetNames[value]}</option>)}
          </select>
        </label>
      </fieldset>
    </details>
  );
}

type LinkRow = { key: string; defaultValue: string };
type LinkFocus = { kind: "row"; key: string } | { kind: "add" };

function ExternalListFields({ list, first, hint, saving }: {
  list: ListInput;
  first: RefObject<HTMLInputElement | null>;
  hint: string;
  saving: boolean;
}) {
  const [rows, setRows] = useState<LinkRow[]>(() =>
    (list.links.length > 0 ? list.links : [""]).map((defaultValue) => ({ key: newID(), defaultValue })));
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const add = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<LinkFocus | null>(null);
  const field = useId();
  const removable = rows.length > 1 || list.links.length > 0;

  useEffect(() => {
    const next = focusNext.current;
    focusNext.current = null;
    if (next?.kind === "add") add.current?.focus();
    else if (next) inputs.current.get(next.key)?.focus();
    const form = add.current?.form ?? inputs.current.values().next().value?.form ?? null;
    validateLinks(form);
  }, [rows]);

  function addRow() {
    if (saving) return;
    const row = { key: newID(), defaultValue: "" };
    focusNext.current = { kind: "row", key: row.key };
    setRows([...rows, row]);
  }

  function removeRow(index: number) {
    if (saving) return;
    const next = rows.filter((_, i) => i !== index);
    focusNext.current = next.length === 0 ? { kind: "add" } : { kind: "row", key: next[Math.min(index, next.length - 1)].key };
    setRows(next);
  }

  function pasteLink(event: ClipboardEvent<HTMLInputElement>) {
    const product = productFromPaste(event.clipboardData.getData("text/plain"));
    if (saving || !product) return;
    event.preventDefault();
    event.currentTarget.value = product.url;
    validateLinks(event.currentTarget.form);
  }

  return (
    <>
      {rows.map((row, index) => (
        <div key={row.key} className="wish-link-row">
          <label htmlFor={`${field}-${row.key}`}>
            {rows.length > 1 ? `External wish list link ${index + 1}` : "External wish list link"}
          </label>
          <input
            id={`${field}-${row.key}`}
            ref={(node) => {
              if (index === 0) first.current = node;
              if (node) inputs.current.set(row.key, node);
              else inputs.current.delete(row.key);
            }}
            name="link"
            {...linkField}
            maxLength={limit.linksBytes}
            defaultValue={row.defaultValue}
            readOnly={saving}
            aria-describedby={hint}
            onPaste={pasteLink}
            onInput={(event) => validateLinks(event.currentTarget.form)}
            onBlur={(event) => {
              addScheme(event.currentTarget);
              validateLinks(event.currentTarget.form);
            }}
          />
          {removable && (
            <button
              className="quiet-button"
              type="button"
              aria-disabled={saving || undefined}
              aria-label={rows.length > 1 ? `Remove external wish list link ${index + 1}` : "Remove external wish list link"}
              onClick={() => removeRow(index)}
            >
              Remove
            </button>
          )}
        </div>
      ))}
      <p id={hint} className="wish-field-hint">
        Paste a link to an Amazon wish list or another store’s list so you don’t have to add those wishes twice.
        Viewers see only the store’s logo linked to your list.
      </p>
      {rows.length === 0 && <p className="wish-field-hint">Save to remove external wish lists from this list, or add a link.</p>}
      {rows.length < limit.links && (
        <button ref={add} className="quiet-button wish-link-add" type="button" aria-disabled={saving || undefined} onClick={addRow}>
          {rows.length === 0 ? "Add a link" : "Add another link"}
        </button>
      )}
    </>
  );
}

// Save, or Save and add another. On a form asking about its wish's removal,
// the one submit is Remove, and the page reads that from the edit.
export type Intent = "save" | "another";

export function EditWishList({ edit, saving, problem, onSubmit, onCancel, onRemoveStep }: {
  edit: OpenEdit;
  saving: boolean;
  problem: Problem | null;
  onSubmit: (form: FormData, intent: Intent) => void;
  onCancel: () => void;
  // Offered on a saved wish: the form asks whether to remove it as a step of
  // its own, with the draft kept out of sight, and Cancel there comes back to
  // the draft as it was left. Called with the step to show on each move
  // between the two, which the page keeps in the edit as removing.
  onRemoveStep?: (removing: boolean) => void;
}) {
  const heading = useId();
  const notesHint = useId();
  const linkHint = useId();
  const linksHint = useId();
  const first = useRef<HTMLInputElement>(null);
  const link = useRef<HTMLInputElement>(null);
  const listNotes = useRef<HTMLTextAreaElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const removeWish = useRef<HTMLButtonElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const asking = edit.kind === "wish" && edit.removing === true;
  const removing = asking || isRemoval(edit);
  // Where focus starts in the step shown: a draft's first field, or the safe
  // answer when the form asks about a removal, which can't be undone.
  function focusStart() {
    (removing ? cancel.current : first.current ?? listNotes.current ?? cancel.current)?.focus();
  }
  useEffect(() => {
    focusStart();
  }, []);
  // A message takes focus. One that goes while it has it, as a lost sign-in's
  // does once a check finds access again, leaves focus where the step starts.
  useEffect(() => {
    if (problem) alert.current?.focus();
    else if (document.activeElement === document.body) focusStart();
  }, [problem]);

  // A removal asks first and has nothing to fill in, so it is a question
  // with its two answers, not a form. The safe answer takes focus.
  if (isRemoval(edit)) {
    // Escape gives the safe answer from the error line too; inside the
    // question, the question answers it first.
    const keepOnEscape = (event: KeyboardEvent<HTMLElement>) => {
      if (saving || event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onCancel();
    };
    return (
      <div className="wish-editor wish-removal" onKeyDown={keepOnEscape}>
        <h3>{titleOf(edit)}</h3>
        {problem && <p ref={alert} className="wish-problem" role="alert" tabIndex={-1}>{problem.message}</p>}
        <Confirm
          {...removalWords(edit)}
          waiting="Removing…"
          pending={saving}
          onKeep={onCancel}
          onConfirm={() => onSubmit(new FormData(), "save")}
          keepRef={cancel}
        />
      </div>
    );
  }

  const adding = edit.kind === "wish" && edit.wish.title === "";
  const roomForAnother = adding && edit.list.wishes.length + (has(edit.list, edit.wish.id) ? 0 : 1) < limit.wishes;

  function ask(next: boolean) {
    flushSync(() => onRemoveStep?.(next));
    (next ? cancel : removeWish).current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    for (const input of form.querySelectorAll<HTMLInputElement>('input[name="url"], input[name="link"]')) addScheme(input);
    const linksValid = edit.kind === "links" ? validateLinks(form) : !link.current || checkProductLink(link.current);
    if (!linksValid) {
      form.reportValidity();
      return;
    }
    const submitter = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
    onSubmit(new FormData(form), submitter instanceof HTMLButtonElement && submitter.value === "another" ? "another" : "save");
  }

  function pasteProduct(event: ClipboardEvent<HTMLInputElement>) {
    const title = first.current;
    const url = link.current;
    if (saving || !title || !url) return;
    const into = event.currentTarget === url ? "url" : "title";
    const fields = pasteIntoWish(event.clipboardData.getData("text/plain"), into, { title: title.value, url: url.value });
    if (!fields) return;
    event.preventDefault();
    if (title.value !== fields.title) title.value = fields.title;
    url.value = fields.url;
    checkBlank(title);
    checkProductLink(url);
  }

  // Escape on the step that asks about a wish's removal goes back to the
  // draft. Inside the question, the question answers it first.
  function cancelRemoval(event: KeyboardEvent<HTMLFormElement>) {
    if (!asking || saving || event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    ask(false);
  }

  return (
    <form className="wish-editor" aria-labelledby={heading} onSubmit={submit} onKeyDown={cancelRemoval}>
      <h3 id={heading}>{asking ? "Remove wish?" : titleOf(edit)}</h3>
      <fieldset>
        {edit.kind === "list" && (
          <label>
            Name your family will see
            <input
              ref={first}
              name="name"
              type="text"
              required
              maxLength={limit.name}
              defaultValue={edit.list.name}
              readOnly={saving}
              onInput={(event) => checkBlank(event.currentTarget)}
            />
          </label>
        )}
        {edit.kind === "notes" && (
          <>
            <label>
              List notes (optional)
              <textarea
                ref={listNotes}
                name="notes"
                rows={4}
                onInput={({ currentTarget }) => {
                  const tooLong = [...currentTarget.value.trim()].length > limit.notes;
                  currentTarget.setCustomValidity(tooLong ? `Use at most ${limit.notes} characters for list notes.` : "");
                }}
                defaultValue={edit.list.notes}
                readOnly={saving}
                aria-describedby={notesHint}
              />
            </label>
            <p id={notesHint} className="wish-field-hint">
              Add sizes or gift preferences in up to {limit.notes} characters. Family with Wish Lists access
              can read them. A share link shows them only if you include them.
            </p>
          </>
        )}
        {edit.kind === "links" && <ExternalListFields list={edit.list} first={first} hint={linksHint} saving={saving} />}
        {edit.kind === "wish" && (
          <div className="wish-editor-fields" hidden={asking}>
            <label>
              Wish title
              <input
                ref={first}
                name="title"
                type="text"
                required
                maxLength={limit.title}
                defaultValue={edit.wish.title}
                readOnly={saving}
                onInput={(event) => checkBlank(event.currentTarget)}
                onPaste={pasteProduct}
              />
            </label>
            <label>
              Quantity
              <input
                name="quantity"
                type="number"
                inputMode="numeric"
                min={1}
                max={limit.quantity}
                step={1}
                defaultValue={edit.wish.quantity ?? 1}
                readOnly={saving}
              />
            </label>
            <label>
              Product link (optional)
              <input
                ref={link}
                name="url"
                {...linkField}
                maxLength={limit.url}
                defaultValue={edit.wish.url}
                readOnly={saving}
                aria-describedby={linkHint}
                onPaste={pasteProduct}
                onInput={(event) => checkProductLink(event.currentTarget)}
                onBlur={(event) => {
                  addScheme(event.currentTarget);
                  checkProductLink(event.currentTarget);
                }}
              />
            </label>
            <p id={linkHint} className="wish-field-hint">When you add or change a link, The Lobby looks on that page for a picture.</p>
            {edit.wish.image && (
              // A tick is for the picture it was made beside, so another picture starts without one.
              <div key={edit.wish.image} className="wish-picture">
                <WishImage src={edit.wish.image} fallback={<span>The picture didn’t load.</span>} />
                <label className="wish-check">
                  <input name="remove-image" type="checkbox" aria-disabled={saving || undefined} onClick={(event) => { if (saving) event.preventDefault(); }} />
                  Remove this picture
                </label>
              </div>
            )}
            <label>
              Wish notes (optional)
              <textarea name="notes" rows={3} maxLength={limit.notes} defaultValue={edit.wish.notes} readOnly={saving} />
            </label>
            <TagFields list={edit.list} wish={edit.wish} saving={saving} />
          </div>
        )}
        {problem && <p ref={alert} className="wish-problem" role="alert" tabIndex={-1}>{problem.message}</p>}
        {!asking && (
          <div className="wish-actions">
            <button className="tactile tactile-small" type="submit" aria-disabled={saving || undefined}>
              {saving ? "Saving…" : "Save"}
            </button>
            {roomForAnother && <button className="quiet-button" type="submit" value="another" aria-disabled={saving || undefined}>Save and add another</button>}
            <button ref={cancel} className="quiet-button" type="button" aria-disabled={saving || undefined} onClick={() => { if (!saving) onCancel(); }}>
              {edit.kind === "wish" && edit.added > 0 ? "Done adding" : "Cancel"}
            </button>
          </div>
        )}
        {onRemoveStep && !asking && (
          <button ref={removeWish} className="quiet-button wish-remove-wish" type="button" aria-disabled={saving || undefined} onClick={() => { if (!saving) ask(true); }}>
            Remove this wish
          </button>
        )}
      </fieldset>
      {asking && (
        <Confirm
          {...removalWords({ kind: "remove-wish", list: edit.list, wish: edit.wish })}
          waiting="Removing…"
          pending={saving}
          onKeep={() => ask(false)}
          onConfirm={() => onSubmit(new FormData(), "save")}
          keepRef={cancel}
        />
      )}
    </form>
  );
}
