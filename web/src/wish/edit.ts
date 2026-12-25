import { limit, type Editors, type ListInput, type WishInput, type WishList } from "./api.ts";

// removing marks a saved wish's form that is asking whether to remove the
// wish, as a step over the draft, which stays in the form out of sight.
export type Edit =
  | { kind: "list"; list: ListInput }
  | { kind: "notes"; list: ListInput }
  | { kind: "links"; list: ListInput }
  | { kind: "wish"; list: ListInput; wish: WishInput; added: number; removing?: boolean }
  | { kind: "remove-list"; list: ListInput }
  | { kind: "remove-wish"; list: ListInput; wish: WishInput }
  | { kind: "remove-received"; list: ListInput; wish: WishInput };

// An editor the page shows. A wish's removal is never one of its own: the
// wish's form asks about it as a step over the draft.
export type OpenEdit = Exclude<Edit, { kind: "remove-wish" }>;

// A draft is an open form with fields the Member could have typed in. A
// removal the page asks about is not one, however the form came to ask.
export function isDraft(edit: OpenEdit): boolean {
  switch (edit.kind) {
    case "wish":
      return !edit.removing;
    case "remove-list":
    case "remove-received":
      return false;
    default:
      return true;
  }
}

export type Removal = Extract<Edit, { kind: "remove-list" | "remove-wish" | "remove-received" }>;

export function isRemoval(edit: Edit): edit is Removal {
  return edit.kind === "remove-list" || edit.kind === "remove-wish" || edit.kind === "remove-received";
}

// What a removal asks before anything is sent, and its two answers. None of
// them can be put back, and the question says so.
export function removalWords(edit: Removal): { question: string; keep: string; confirm: string } {
  switch (edit.kind) {
    case "remove-list":
      return {
        question: `Remove the list for ${edit.list.name} and all its wishes? This can’t be undone.`,
        keep: "Keep the list",
        confirm: "Remove list",
      };
    case "remove-wish":
      return {
        question: `Remove “${edit.wish.title}” from this list? This can’t be undone.`,
        keep: "Keep the wish",
        confirm: "Remove wish",
      };
    case "remove-received":
      return {
        question: `Remove “${edit.wish.title}” from Received? This can’t be undone.`,
        keep: "Keep the wish",
        confirm: "Remove wish",
      };
  }
}

export type Rebase =
  | { kind: "retry"; edit: Edit; message: string }
  | { kind: "done"; message: string };

export function has(list: ListInput, id: string): boolean {
  return list.wishes.some((wish) => wish.id === id);
}

export function hasReceivedWish(list: WishList | undefined, id: string): boolean {
  return list?.received.some((wish) => wish.id === id) ?? false;
}

const receivedDraftMessage = "This wish moved to Received. Copy any changes you want to keep, then cancel and put the wish back on the list.";

// Where an open editor sits in the list shown. A removal from Received takes
// its wish's row while Received holds the wish. A wish's form stays among its
// list's wishes while that list is shown: in the wish's row, or above the rows
// when a search hides it or the wish has gone, so the form and what was typed
// in it stay put. Anything else, and an editor whose list isn't the one shown,
// sits at the top of the list.
export type EditorSpot = "top" | "wishes" | "received";

export function editorSpot(edit: OpenEdit, shown: WishList | undefined): EditorSpot {
  if (shown?.id !== edit.list.id) return "top";
  switch (edit.kind) {
    case "wish":
      return edit.wish.title ? "wishes" : "top";
    case "remove-received":
      return hasReceivedWish(shown, edit.wish.id) ? "received" : "top";
    default:
      return "top";
  }
}

export function placeWish(list: ListInput, wish: WishInput): ListInput {
  const wishes = has(list, wish.id)
    ? list.wishes.map((item) => item.id === wish.id ? wish : item)
    : [...list.wishes, wish];
  return { ...list, wishes };
}

export function moveWish(list: ListInput, id: string, toIndex: number): ListInput | null {
  const fromIndex = list.wishes.findIndex((wish) => wish.id === id);
  if (fromIndex < 0 || fromIndex === toIndex || !Number.isInteger(toIndex) || toIndex < 0 || toIndex >= list.wishes.length) return null;
  const wishes = [...list.wishes];
  const [moved] = wishes.splice(fromIndex, 1);
  wishes.splice(toIndex, 0, moved);
  return { ...list, wishes };
}

export type MoveDestination = { list: WishList; unavailable?: "Full" | "Already on this list" | "In Received" };
export type MoveChoice = { id: string; revision: number; sourceRevision: number };

export function otherEditableLists(source: WishList, lists: readonly WishList[]): WishList[] {
  return source.editable ? lists.filter((list) => list.editable && list.id !== source.id) : [];
}

export function moveDestinations(wish: WishInput, lists: readonly WishList[]): MoveDestination[] {
  return lists.map((list) => ({
    list,
    unavailable: has(list, wish.id) ? "Already on this list"
      : hasReceivedWish(list, wish.id) ? "In Received"
      : list.wishes.length >= limit.wishes ? "Full" : undefined,
  }));
}

export function selectedDestination(source: WishList, options: MoveDestination[], choice: MoveChoice | null): WishList | undefined {
  if (!choice || choice.sourceRevision !== source.revision) return undefined;
  return options.find(({ list, unavailable }) => !unavailable && list.id === choice.id && list.revision === choice.revision)?.list;
}

export function moveSharing(wish: WishInput, from: WishList, to: WishList): string {
  if (!to.share) return from.share ? "The wish will no longer appear on this list’s share link." : "";
  const notes = !wish.notes ? "" : to.share.showNotes ? " and its notes" : " without its notes";
  return `Anyone with the link to ${to.name}’s list will see this wish${notes}.`;
}

// The lists with the saved ones in place of those the page had. Only a change
// to a list's editors says who they are, so after any other the page keeps the
// names it has, unless the reader has stopped being one of them.
export function withSaved(lists: readonly WishList[], saved: readonly WishList[]): WishList[] {
  const had = new Map(lists.map((list) => [list.id, list]));
  for (const list of saved) {
    const kept = list.editable ? had.get(list.id)?.editors : undefined;
    had.set(list.id, { ...list, editors: list.editors ?? kept });
  }
  return [...had.values()];
}

const inWords = new Intl.ListFormat("en-US", { type: "conjunction" });

// Who else edits a managed list, for the line in its header, or nothing when
// nobody does. Craig edits every managed list, so any other editor reads that
// name first.
export function editorsLine({ names, unnamed }: Editors, canManage: boolean): string {
  const others = canManage ? [...names] : ["Craig", ...names];
  if (unnamed > 0) others.push(`${unnamed} other ${unnamed === 1 ? "person" : "people"}`);
  return others.length > 0 ? `Also edited by ${inWords.format(others)}` : "";
}

function sameLinks(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((link, i) => link === b[i]);
}

// Carries an open edit onto the saved version of its list after a conflict,
// so saving again keeps what the other editor changed.
export function rebase(edit: Edit, lists: WishList[]): Rebase {
  const saved = lists.find((list) => list.id === edit.list.id);
  if (!saved) {
    if (edit.kind === "remove-list") return { kind: "done", message: "That list was already removed." };
    if (edit.kind === "remove-received") return { kind: "done", message: "That wish is no longer in Received." };
    const message = edit.list.revision === 0
      ? "This list already exists. Cancel to see it."
      : "This list was removed. Copy anything you want to keep, then cancel.";
    const draft = edit.kind === "wish" ? { ...edit, wish: { ...edit.wish, image: undefined } } : edit;
    return { kind: "retry", edit: draft, message };
  }
  switch (edit.kind) {
    case "list":
      return { kind: "retry", edit: { ...edit, list: saved }, message: "This list changed, and your new name isn’t saved yet. Save again to use it." };
    case "notes":
      return {
        kind: "retry",
        edit: { ...edit, list: saved },
        message: saved.notes === edit.list.notes
          ? "This list changed, and your list notes aren’t saved yet. Save again to use them."
          : "These list notes changed since you started. Save again to replace them with yours, or cancel to see the saved notes.",
      };
    case "links":
      return {
        kind: "retry",
        edit: { ...edit, list: saved },
        message: sameLinks(saved.links, edit.list.links)
          ? "This list changed, and your external wish lists aren’t saved yet. Save again to use them."
          : "These external wish lists changed since you started. Save again to replace them with yours, or cancel to see the saved ones.",
      };
    case "wish": {
      const image = [...saved.wishes, ...saved.received].find((wish) => wish.id === edit.wish.id)?.image;
      const draft = { ...edit, list: saved, wish: { ...edit.wish, image } };
      if (hasReceivedWish(saved, edit.wish.id)) {
        return { kind: "retry", edit: draft, message: receivedDraftMessage };
      }
      const before = has(edit.list, edit.wish.id);
      const after = has(saved, edit.wish.id);
      const message = before && !after
        ? "This wish was removed from the list. Save again to add it back, or cancel."
        : !before && after
          ? "This wish is already on the list. Save again to use the details here, or cancel."
          : "This list changed, and your draft isn’t saved yet. Check the latest list, then save again.";
      return { kind: "retry", edit: draft, message };
    }
    case "remove-wish":
      if (hasReceivedWish(saved, edit.wish.id)) {
        return { kind: "done", message: "This wish moved to Received. Open Received to remove it permanently." };
      }
      return has(saved, edit.wish.id)
        ? { kind: "retry", edit: { ...edit, list: saved }, message: "This list changed. Check the latest list, then remove the wish again." }
        : { kind: "done", message: "That wish was already removed." };
    case "remove-received":
      return hasReceivedWish(saved, edit.wish.id)
        ? { kind: "retry", edit: { ...edit, list: saved }, message: "This list changed. Check the latest list, then remove the wish again." }
        : { kind: "done", message: "That wish is no longer in Received." };
    case "remove-list":
      return { kind: "retry", edit: { ...edit, list: saved }, message: "This list changed. Check the latest list, then remove it again." };
  }
}
