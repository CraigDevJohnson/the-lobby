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
export type Wish = WishInput & { purchase?: Purchase };

type ListDetails = {
  id: string;
  kind: ListKind;
  name: string;
  revision: number;
};

export type Share = { token: string; showNotes: boolean };
export type ShareAction = "enable" | "update" | "replace" | "revoke";
export type ReceivedAction = "receive" | "restore" | "remove";
export type ListInput = ListDetails & { wishes: WishInput[] };
export type WishList = ListDetails & { wishes: Wish[]; received: WishInput[]; editable: boolean; share?: Share };
export type SharedList = { name: string; wishes: Wish[] };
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

function webLink(value: unknown): value is string {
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

function parseWishInput(value: Record<string, unknown>): WishInput | null {
  const { id, title, url, notes, occasion, priority, category, budget } = value;
  if (!opaqueID(id) || typeof title !== "string") return null;
  if (!optionalText(notes) || !optionalText(occasion) || !optionalText(category)) return null;
  return {
    id,
    title,
    url: webLink(url) ? url : undefined,
    notes,
    occasion: occasion || undefined,
    priority: isPriority(priority) ? priority : undefined,
    category: category || undefined,
    budget: isBudget(budget) ? budget : undefined,
  };
}

function parseWish(value: Record<string, unknown>): Wish | null {
  const item = parseWishInput(value);
  const purchase = value.purchase === undefined ? undefined : parsePurchase(value.purchase);
  return item && purchase !== null ? { ...item, purchase } : null;
}

function parseWishes<T extends WishInput>(value: unknown, parse: (value: Record<string, unknown>) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const wishes = value.map((item: unknown) => record(item) ? parse(item) : null).filter((wish) => wish !== null);
  return wishes.length === value.length ? wishes : null;
}

function parseShare(value: unknown): Share | null {
  if (!record(value) || !shareToken(value.token) || typeof value.show_notes !== "boolean") return null;
  return { token: value.token, showNotes: value.show_notes };
}

function parseList(value: unknown): WishList | null {
  if (!record(value)) return null;
  const { id, kind, name, revision, editable } = value;
  if (!opaqueID(id) || (kind !== "personal" && kind !== "managed") || typeof name !== "string") return null;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1 || typeof editable !== "boolean") return null;
  const wishes = parseWishes(value.wishes, parseWish);
  const received = editable && value.received !== undefined ? parseWishes(value.received, parseWishInput) : [];
  const share = value.share === undefined ? undefined : parseShare(value.share);
  if (wishes === null || received === null || share === null) return null;
  return { id, kind, name, revision, editable, wishes, received, share };
}

function parseFamily(value: unknown): Family | null {
  if (!record(value) || !Array.isArray(value.lists) || typeof value.can_manage !== "boolean") return null;
  const lists = value.lists.map(parseList);
  if (lists.some((list) => list === null)) return null;
  return { lists: lists.filter((list) => list !== null), canManage: value.can_manage };
}

function parseShared(value: unknown): SharedList | null {
  if (!record(value) || typeof value.name !== "string") return null;
  const wishes = parseWishes(value.wishes, parseWish);
  return wishes && { name: value.name, wishes };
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

export function saveList({ id, kind, name, revision, wishes }: ListInput) {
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
  return request("/api/wish/lists", json("PUT", { id, kind, name, revision, wishes: items }), parseList);
}

export function removeList({ id, kind, revision }: ListDetails) {
  return request("/api/wish/lists", json("DELETE", { id, kind, revision }), (value): true | null => value === undefined ? true : null);
}

export function setShare({ id, kind, revision }: ListDetails, action: ShareAction, showNotes: boolean) {
  return request("/api/wish/share", json("POST", { id, kind, revision, action, show_notes: showNotes }), parseList);
}

export function setReceived({ id, kind, revision }: ListDetails, wishID: string, action: ReceivedAction) {
  return request("/api/wish/received", json("POST", { id, kind, revision, wish_id: wishID, action }), parseList);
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
