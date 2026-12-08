import { type ClipboardEvent, type FormEvent, type KeyboardEvent, useEffect, useId, useRef } from "react";
import { budgets, isBudget, isPriority, limit, priorities, readQuantity, type ListInput, type Problem, type WishInput } from "./api";
import { budgetNames, choices, priorityNames } from "./browse";
import { has, placeWish, type Edit } from "./edit";
import { productFromPaste } from "./paste";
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
    case "wish":
      return placeWish(list, readWish(edit.wish.id, data));
    case "remove-wish":
      return { ...list, wishes: list.wishes.filter((item) => item.id !== edit.wish.id) };
  }
}

function titleOf(edit: Edit): string {
  switch (edit.kind) {
    case "list":
      if (edit.list.revision > 0) return "Rename list";
      return edit.list.kind === "personal" ? "Start your list" : "Add a managed list";
    case "notes":
      return edit.list.notes ? "Edit list notes" : "Add list notes";
    case "wish":
      return edit.wish.title ? "Edit wish" : "Add a wish";
    case "remove-list":
      return "Remove list?";
    case "remove-wish":
    case "remove-received":
      return "Remove wish?";
  }
}

function Suggestions({ id, list, tag, common }: { id: string; list: ListInput; tag: "occasion" | "category"; common: string[] }) {
  const used = choices(list.wishes, tag);
  const values = new Set([...used.map((choice) => choice.label), ...common.filter((name) => !used.some((choice) => choice.value === name.toLowerCase()))]);
  return <datalist id={id}>{[...values].map((value) => <option key={value} value={value} />)}</datalist>;
}

function TagFields({ list, wish }: { list: ListInput; wish: WishInput }) {
  const id = useId();
  return (
    <fieldset className="wish-tag-fields">
      <legend>Tags (optional)</legend>
      <label>
        Occasion
        <input name="occasion" type="text" maxLength={limit.tag} list={`${id}-occasion`} autoComplete="off" defaultValue={wish.occasion} />
      </label>
      <Suggestions id={`${id}-occasion`} list={list} tag="occasion" common={["Birthday", "Holiday"]} />
      <label>
        Priority
        <select name="priority" defaultValue={wish.priority ?? ""}>
          <option value="">No priority</option>
          {priorities.map((value) => <option key={value} value={value}>{priorityNames[value]}</option>)}
        </select>
      </label>
      <label>
        Category
        <input name="category" type="text" maxLength={limit.tag} list={`${id}-category`} autoComplete="off" defaultValue={wish.category} />
      </label>
      <Suggestions id={`${id}-category`} list={list} tag="category" common={["Books", "Games", "Experiences"]} />
      <label>
        Budget
        <select name="budget" defaultValue={wish.budget ?? ""}>
          <option value="">No budget</option>
          {budgets.map((value) => <option key={value} value={value}>{budgetNames[value]}</option>)}
        </select>
      </label>
    </fieldset>
  );
}

export function EditWishList({ edit, saving, problem, onSubmit, onCancel }: {
  edit: Edit;
  saving: boolean;
  problem: Problem | null;
  onSubmit: (form: FormData, another: boolean) => void;
  onCancel: () => void;
}) {
  const heading = useId();
  const notesHint = useId();
  const linkHint = useId();
  const first = useRef<HTMLInputElement>(null);
  const link = useRef<HTMLInputElement>(null);
  const listNotes = useRef<HTMLTextAreaElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    (first.current ?? listNotes.current ?? cancel.current)?.focus();
  }, []);
  useEffect(() => {
    if (problem) alert.current?.focus();
  }, [problem]);
  const removing = edit.kind === "remove-list" || edit.kind === "remove-wish" || edit.kind === "remove-received";
  const adding = edit.kind === "wish" && edit.wish.title === "";
  const roomForAnother = adding && edit.list.wishes.length + (has(edit.list, edit.wish.id) ? 0 : 1) < limit.wishes;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const submitter = event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null;
    onSubmit(new FormData(event.currentTarget), submitter instanceof HTMLButtonElement && submitter.value === "another");
  }

  function pasteProduct(event: ClipboardEvent<HTMLInputElement>) {
    const title = first.current;
    const url = link.current;
    const product = productFromPaste(event.clipboardData.getData("text/plain"));
    if (!title || !url || !product) return;
    event.preventDefault();
    url.value = product.url;
    if (!title.value.trim()) title.value = product.title;
    checkBlank(title);
  }

  function cancelRemoval(event: KeyboardEvent<HTMLFormElement>) {
    if (!removing || saving || event.key !== "Escape") return;
    event.preventDefault();
    onCancel();
  }

  return (
    <form className="wish-editor" aria-labelledby={heading} onSubmit={submit} onKeyDown={cancelRemoval}>
      <h3 id={heading}>{titleOf(edit)}</h3>
      <fieldset disabled={saving}>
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
                aria-describedby={notesHint}
              />
            </label>
            <p id={notesHint} className="wish-field-hint">
              Add sizes or gift preferences in up to {limit.notes} characters. Family with Wish Lists access
              can read them. A share link shows them only if you include them.
            </p>
          </>
        )}
        {edit.kind === "wish" && (
          <>
            <label>
              Wish title
              <input
                ref={first}
                name="title"
                type="text"
                required
                maxLength={limit.title}
                defaultValue={edit.wish.title}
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
              />
            </label>
            <label>
              Product link (optional)
              <input ref={link} name="url" type="url" maxLength={limit.url} defaultValue={edit.wish.url} onPaste={pasteProduct} aria-describedby={linkHint} />
            </label>
            <p id={linkHint} className="wish-field-hint">When you add or change a link, The Lobby looks on that page for a picture.</p>
            {edit.wish.image && (
              // A tick is for the picture it was made beside, so another picture starts without one.
              <div key={edit.wish.image} className="wish-picture">
                <WishImage src={edit.wish.image} fallback={<span>The picture didn’t load.</span>} />
                <label className="wish-check">
                  <input name="remove-image" type="checkbox" />
                  Remove this picture
                </label>
              </div>
            )}
            <label>
              Wish notes (optional)
              <textarea name="notes" rows={3} maxLength={limit.notes} defaultValue={edit.wish.notes} />
            </label>
            <TagFields list={edit.list} wish={edit.wish} />
          </>
        )}
        {edit.kind === "remove-list" && <p>Remove the list for {edit.list.name} and all its wishes?</p>}
        {edit.kind === "remove-wish" && <p>Remove “{edit.wish.title}” from this list?</p>}
        {edit.kind === "remove-received" && <p>Permanently remove “{edit.wish.title}” from Received?</p>}
        {problem && <p ref={alert} className="wish-problem" role="alert" tabIndex={-1}>{problem.message}</p>}
        <div className="wish-actions">
          <button className="tactile tactile-small" type="submit">
            {saving ? (removing ? "Removing…" : "Saving…") : removing ? "Remove" : "Save"}
          </button>
          {roomForAnother && <button className="quiet-button" type="submit" value="another">Save and add another</button>}
          <button ref={cancel} className="quiet-button" type="button" onClick={onCancel}>
            {edit.kind === "wish" && edit.added > 0 ? "Done adding" : "Cancel"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
