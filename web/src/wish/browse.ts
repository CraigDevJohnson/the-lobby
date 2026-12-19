import type { Budget, Priority, Wish } from "./api";

export type Tag = "priority" | "budget" | "occasion" | "category";
export type PurchaseFilter = "any" | "available" | "purchased" | "yours";
export type Sort = "saved" | "newest" | Tag;
export type WishFilters<T extends Tag = Tag> = { purchase: PurchaseFilter; query: string; filters: Partial<Record<T, string>> };
export type Browse = WishFilters & { sort: Sort };
export type Choice = { value: string; label: string };

export const tags: readonly Tag[] = ["priority", "budget", "occasion", "category"];
export const tagNames: Record<Tag, string> = { priority: "Priority", budget: "Budget", occasion: "Occasion", category: "Category" };
export const sortNames: Record<Sort, string> = { saved: "Saved order", newest: "Newest first", ...tagNames };
export const purchaseFilters: readonly PurchaseFilter[] = ["any", "available", "purchased", "yours"];
export const purchaseFilterNames: Record<PurchaseFilter, string> = { any: "Any", available: "Available", purchased: "Purchased", yours: "Marked by you" };
export const savedOrder: Browse = { sort: "saved", purchase: "any", query: "", filters: {} };

// Available is a unit neither bought nor on hold.
const purchaseShows: Record<PurchaseFilter, (wish: Wish) => boolean> = {
  any: () => true,
  available: ({ purchase, quantity = 1 }) => purchase !== undefined && purchase.total + (purchase.held ?? 0) < quantity,
  purchased: ({ purchase }) => Boolean(purchase?.purchased),
  yours: ({ purchase }) => (purchase?.yours ?? 0) > 0,
};

// Each table lists its values in sort order.
export const priorityNames: Record<Priority, string> = { high: "High", normal: "Normal", low: "Low" };
export const budgetNames: Record<Budget, string> = {
  "under-25": "Under $25",
  "25-49": "$25 to $49",
  "50-99": "$50 to $99",
  "100-plus": "$100 or more",
};
const ranks: Partial<Record<Tag, string[]>> = { priority: Object.keys(priorityNames), budget: Object.keys(budgetNames) };

function choiceOf(wish: Wish, tag: Tag): Choice | null {
  switch (tag) {
    case "priority":
      return wish.priority ? { value: wish.priority, label: priorityNames[wish.priority] } : null;
    case "budget":
      return wish.budget ? { value: wish.budget, label: budgetNames[wish.budget] } : null;
    case "occasion":
    case "category": {
      const label = wish[tag]?.trim();
      return label ? { value: label.toLowerCase(), label } : null;
    }
  }
}

function compare(tag: Tag, a: Choice | null, b: Choice | null): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  const order = ranks[tag];
  return order ? order.indexOf(a.value) - order.indexOf(b.value) : a.value.localeCompare(b.value);
}

export function choices(wishes: Wish[], tag: Tag): Choice[] {
  const found = new Map<string, Choice>();
  for (const wish of wishes) {
    const choice = choiceOf(wish, tag);
    if (choice && !found.has(choice.value)) found.set(choice.value, choice);
  }
  return [...found.values()].sort((a, b) => compare(tag, a, b));
}

export function hasPurchaseInfo(wish: Wish): boolean {
  return wish.purchase !== undefined;
}

export function hasPurchaseState(wishes: readonly Wish[]): boolean {
  return wishes.some(hasPurchaseInfo);
}

// The line beside Search: how many wishes show, of how many when a search or
// filter hides some, and where purchase marks show, how many of those are
// still available, as the Available filter counts them.
export function wishCount(wishes: readonly Wish[], shown: readonly Wish[]): string {
  const total = wishes.length === 1 ? "1 wish" : `${wishes.length} wishes`;
  const count = shown.length < wishes.length ? `Showing ${shown.length} of ${total}` : total;
  if (!hasPurchaseState(wishes)) return `${count}.`;
  return `${count}, ${shown.filter((wish) => purchaseShows.available(wish)).length} still available.`;
}

export function linkHost(url: string | undefined): string {
  return url ? new URL(url).hostname : "";
}

export function shownTags(wish: Wish): { tag: Tag; text: string }[] {
  return tags.flatMap((tag) => {
    const choice = choiceOf(wish, tag);
    return choice ? [{ tag, text: tag === "priority" ? `${choice.label} priority` : choice.label }] : [];
  });
}

function searchFields(wish: Wish): string[] {
  return [wish.title, ...shownTags(wish).map(({ text }) => text), linkHost(wish.url), wish.notes ?? ""].map((field) => field.toLowerCase());
}

function newestFirstUndatedLast(a: Wish, b: Wish): number {
  if (!a.addedAt || !b.addedAt) return Number(!a.addedAt) - Number(!b.addedAt);
  return b.addedAt.getTime() - a.addedAt.getTime();
}

export function sorts(wishes: Wish[]): Sort[] {
  const offered: Sort[] = ["saved"];
  if (wishes.length > 1 && wishes.some((wish) => wish.addedAt)) offered.push("newest");
  return [...offered, ...tags.filter((tag) => choices(wishes, tag).length > 0)];
}

function stillApplies(wishes: Wish[], wanted: Browse): Browse {
  if (wishes.length === 0) return savedOrder;
  const carried = (tag: Tag, value?: string) => choices(wishes, tag).some((choice) => value === undefined || choice.value === value);
  const filtered = tags.filter((tag) => wanted.filters[tag] !== undefined && carried(tag, wanted.filters[tag]));
  return {
    sort: sorts(wishes).includes(wanted.sort) ? wanted.sort : "saved",
    purchase: hasPurchaseState(wishes) ? wanted.purchase : "any",
    query: wanted.query,
    filters: Object.fromEntries(filtered.map((tag) => [tag, wanted.filters[tag]])),
  };
}

// The wishes shown, in the order shown, and every wish in that order, those
// the search and filters hide included. A sort keeps ties in the saved order,
// so the wishes shown keep the order they have among all of them.
export function arrange(wishes: Wish[], wanted: Browse): { shown: Wish[]; ordered: Wish[]; applied: Browse } {
  const applied = stillApplies(wishes, wanted);
  const ordered = [...wishes];
  const first = applied.sort;
  if (first === "newest") {
    ordered.sort(newestFirstUndatedLast);
  } else if (first !== "saved") {
    const precedence = [first, ...tags.filter((tag) => tag !== first)];
    ordered.sort((a, b) => {
      for (const tag of precedence) {
        const order = compare(tag, choiceOf(a, tag), choiceOf(b, tag));
        if (order !== 0) return order;
      }
      return 0;
    });
  }
  return { shown: ordered.filter(matchesWish(applied)), ordered, applied };
}

export function matchesWish({ purchase, query, filters }: WishFilters): (wish: Wish) => boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = tags.filter((tag) => filters[tag] !== undefined);
  return (wish) => {
    if (!purchaseShows[purchase](wish)) return false;
    if (filtered.some((tag) => choiceOf(wish, tag)?.value !== filters[tag])) return false;
    if (words.length === 0) return true;
    const fields = searchFields(wish);
    return words.every((word) => fields.some((field) => field.includes(word)));
  };
}

// The wish that takes focus when the editor in a wish's place closes, of
// those shown now: that wish while it is still shown, or else the nearest
// wish after its place, then the nearest before it. Its place is in before,
// the order the list had with the wishes a search or filter hid, since the
// change can bring those back, as removing the only wish with the tag a
// filter chose does. Then the first wish shown. Null when none is shown.
export function focusAfterEdit(id: string, before: readonly Wish[], after: readonly Wish[]): string | null {
  const shown = new Set(after.map((wish) => wish.id));
  if (shown.has(id)) return id;
  const at = before.findIndex((wish) => wish.id === id);
  const nearest = at < 0 ? before : [...before.slice(at + 1), ...before.slice(0, at).reverse()];
  return nearest.find((wish) => shown.has(wish.id))?.id ?? after[0]?.id ?? null;
}

export function inSavedOrder({ sort, purchase, query, filters }: Browse): boolean {
  return sort === "saved" && purchase === "any" && query.trim() === "" && Object.keys(filters).length === 0;
}
