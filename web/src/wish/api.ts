export type ListKind = "personal" | "managed";

export const priorities = ["high", "normal", "low"] as const;
export const budgets = ["under-25", "25-49", "50-99", "100-plus"] as const;
export type Priority = (typeof priorities)[number];
export type Budget = (typeof budgets)[number];

export type WishInput = {
  id: string;
  title: string;
  url?: string;
  notes?: string;
  occasion?: string;
  priority?: Priority;
  category?: string;
  budget?: Budget;
};

export type Purchase = "available" | "yours" | "taken";
// A wish without a purchase state is on the reader's own list.
export type Wish = WishInput & { purchase?: Purchase };

type ListDetails = {
  id: string;
  kind: ListKind;
  name: string;
  revision: number;
};

export type ShareSettings = { showNotes: boolean; showListNotes: boolean };
export type Share = ShareSettings & { token: string };
export type ShareAction = "enable" | "update" | "replace" | "revoke";
export type ListInput = ListDetails & { notes: string; wishes: WishInput[] };
export type WishList = ListDetails & { notes: string; wishes: Wish[]; editable: boolean; share?: Share };
export type SharedList = { name: string; notes: string; wishes: Wish[] };
export type Family = { lists: WishList[]; canManage: boolean };
export type Problem = { kind: "problem"; code: string; message: string };
export type Answer<T> = { kind: "ok"; value: T } | Problem;

export const limit = {
  name: 80,
  title: 120,
  notes: 500,
  url: 2048,
  tag: 40,
  wishes: 50,
};

const unavailable: Problem = {
  kind: "problem",
  code: "unavailable",
  message: "We couldn't reach Wish Lists. Try again.",
};

export function newID(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

export function isPriority(value: unknown): value is Priority {
  return priorities.some((priority) => priority === value);
}

export function isBudget(value: unknown): value is Budget {
  return budgets.some((budget) => budget === value);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown): value is string | undefined {
  return value === undefined || typeof value === "string";
}

function opaqueID(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
}

function shareToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

export function webLink(value: unknown): value is string {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

function parsePurchase(value: unknown): Purchase | null {
  if (!record(value) || typeof value.purchased !== "boolean" || typeof value.can_undo !== "boolean") return null;
  if (!value.purchased) return "available";
  return value.can_undo ? "yours" : "taken";
}

function parseWish(value: unknown): Wish | null {
  if (!record(value)) return null;
  const { id, title, url, notes, occasion, priority, category, budget } = value;
  if (!opaqueID(id) || typeof title !== "string") return null;
  if (!optionalText(notes) || !optionalText(occasion) || !optionalText(category)) return null;
  const purchase = value.purchase === undefined ? undefined : parsePurchase(value.purchase);
  if (purchase === null) return null;
  return {
    id,
    title,
    url: webLink(url) ? url : undefined,
    notes,
    occasion: occasion || undefined,
    priority: isPriority(priority) ? priority : undefined,
    category: category || undefined,
    budget: isBudget(budget) ? budget : undefined,
    purchase,
  };
}

function parseWishes(value: unknown): Wish[] | null {
  if (!Array.isArray(value)) return null;
  const wishes = value.map(parseWish).filter((wish) => wish !== null);
  return wishes.length === value.length ? wishes : null;
}

function parseShare(value: unknown): Share | null {
  if (!record(value) || !shareToken(value.token) || typeof value.show_notes !== "boolean") return null;
  const { show_list_notes: listNotes = false } = value;
  if (typeof listNotes !== "boolean") return null;
  return { token: value.token, showNotes: value.show_notes, showListNotes: listNotes };
}

function parseList(value: unknown): WishList | null {
  if (!record(value)) return null;
  const { id, kind, name, notes, revision, editable } = value;
  if (!opaqueID(id) || (kind !== "personal" && kind !== "managed") || typeof name !== "string" || !optionalText(notes)) return null;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) return null;
  const wishes = parseWishes(value.wishes);
  const share = value.share === undefined ? undefined : parseShare(value.share);
  if (typeof editable !== "boolean" || wishes === null || share === null) return null;
  return { id, kind, name, notes: notes ?? "", revision, editable, wishes, share };
}

function parseFamily(value: unknown): Family | null {
  if (!record(value) || !Array.isArray(value.lists) || typeof value.can_manage !== "boolean") return null;
  const lists = value.lists.map(parseList);
  if (lists.some((list) => list === null)) return null;
  return { lists: lists.filter((list) => list !== null), canManage: value.can_manage };
}

function parseShared(value: unknown): SharedList | null {
  if (!record(value) || typeof value.name !== "string" || !optionalText(value.notes)) return null;
  const wishes = parseWishes(value.wishes);
  return wishes && { name: value.name, notes: value.notes ?? "", wishes };
}

async function request<T>(path: string, options: RequestInit, parse: (value: unknown) => T | null): Promise<Answer<T>> {
  try {
    const response = await fetch(path, { credentials: "same-origin", cache: "no-store", ...options });
    const value: unknown = response.status === 204 ? undefined : await response.json();
    if (response.ok) {
      const parsed = parse(value);
      return parsed === null ? unavailable : { kind: "ok", value: parsed };
    }
    if (record(value) && typeof value.code === "string" && typeof value.message === "string") {
      return { kind: "problem", code: value.code, message: value.message };
    }
  } catch {
    return unavailable;
  }
  return unavailable;
}

function json(method: "POST" | "PUT" | "DELETE", body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function trimmed(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

export function loadFamily(signal?: AbortSignal) {
  return request("/api/wish", { signal }, parseFamily);
}

export function saveList({ id, kind, name, notes, revision, wishes }: ListInput) {
  const items = wishes.map((wish): WishInput => ({
    id: wish.id,
    title: wish.title.trim(),
    url: trimmed(wish.url),
    notes: trimmed(wish.notes),
    occasion: trimmed(wish.occasion),
    priority: wish.priority,
    category: trimmed(wish.category),
    budget: wish.budget,
  }));
  return request("/api/wish/lists", json("PUT", { id, kind, name, notes: notes.trim(), revision, wishes: items }), parseList);
}

export function removeList({ id, kind, revision }: ListDetails) {
  return request("/api/wish/lists", json("DELETE", { id, kind, revision }), (value): true | null => value === undefined ? true : null);
}

export function setShare({ id, kind, revision }: ListDetails, action: ShareAction, { showNotes, showListNotes }: ShareSettings) {
  return request("/api/wish/share", json("POST", { id, kind, revision, action, show_notes: showNotes, show_list_notes: showListNotes }), parseList);
}

export function setPurchase(listID: string, wishID: string, purchased: boolean) {
  return request("/api/wish/purchase", json("POST", { id: listID, wish_id: wishID, purchased }), parseList);
}

export function loadShared(token: string, signal?: AbortSignal) {
  return request("/api/wish/shared", { ...json("POST", { token }), signal }, parseShared);
}

export function setSharedPurchase(token: string, wishID: string, purchased: boolean) {
  return request("/api/wish/shared/purchase", json("POST", { token, wish_id: wishID, purchased }), parseShared);
}

// The token stays in the fragment, which browsers leave out of requests.
export function shareURL(origin: string, token: string): string {
  return `${origin}/wish/shared#${token}`;
}

export function tokenFrom(hash: string): string | null {
  const token = hash.replace(/^#/, "");
  return shareToken(token) ? token : null;
}
