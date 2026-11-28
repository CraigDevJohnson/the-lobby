import type { Budget, Priority, Wish } from "./api";

export type Tag = "priority" | "budget" | "occasion" | "category";
export type Browse = { sort: Tag | "saved"; filters: Partial<Record<Tag, string>> };
export type Choice = { value: string; label: string };

export const tags: readonly Tag[] = ["priority", "budget", "occasion", "category"];
export const tagNames: Record<Tag, string> = { priority: "Priority", budget: "Budget", occasion: "Occasion", category: "Category" };
export const savedOrder: Browse = { sort: "saved", filters: {} };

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

// A refresh can take away the last wish with a tag. A choice that no wish
// carries any more stops applying.
export function arrange(wishes: Wish[], wanted: Browse): { shown: Wish[]; applied: Browse } {
  const carried = (tag: Tag, value?: string) => choices(wishes, tag).some((choice) => value === undefined || choice.value === value);
  const filtered = tags.filter((tag) => wanted.filters[tag] !== undefined && carried(tag, wanted.filters[tag]));
  const applied: Browse = {
    sort: wanted.sort !== "saved" && carried(wanted.sort) ? wanted.sort : "saved",
    filters: Object.fromEntries(filtered.map((tag) => [tag, wanted.filters[tag]])),
  };
  const shown = wishes.filter((wish) => filtered.every((tag) => choiceOf(wish, tag)?.value === applied.filters[tag]));
  const first = applied.sort;
  if (first !== "saved") {
    const precedence = [first, ...tags.filter((tag) => tag !== first)];
    shown.sort((a, b) => {
      for (const tag of precedence) {
        const order = compare(tag, choiceOf(a, tag), choiceOf(b, tag));
        if (order !== 0) return order;
      }
      return 0;
    });
  }
  return { shown, applied };
}

export function inSavedOrder({ sort, filters }: Browse): boolean {
  return sort === "saved" && Object.keys(filters).length === 0;
}
