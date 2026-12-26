import { pageRead, type Read } from "../pageReads.ts";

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
  // How many the recipient asks for. A wish without one asks for one.
  quantity?: number;
  readonly image?: string;
  removeImage?: boolean;
};

// How many of a wish shoppers have marked purchased in all, and how many of
// those are the reader's. Purchased says every one asked for is marked. Held
// is how many of the rest are on hold now, by anyone, and holdEnds when the
// reader's own hold ends. Both are left out when there is no hold.
export type Purchase = { purchased: boolean; total: number; yours: number; held?: number; holdEnds?: Date };
export type Wish = WishInput & { purchase?: Purchase; addedAt?: Date };
// A purchase change is purchased, for a wish asking for one, or how many of
// it the shopper bought, none to undo.
export type PurchaseChange = { purchased: boolean } | { quantity: number };
export type HoldAction = "reserve" | "release";

type ListDetails = {
  id: string;
  kind: ListKind;
  name: string;
  revision: number;
};

export type ShareSettings = { showNotes: boolean; showListNotes: boolean };
export type Share = ShareSettings & { token: string };
export type ShareAction = "enable" | "update" | "replace" | "revoke";
export type ReceivedAction = "receive" | "restore" | "remove";
export type ListInput = ListDetails & { notes: string; links: string[]; wishes: WishInput[] };
// Who else edits a managed list besides Craig and the reader: the names of
// their own wish lists, and how many have no list to be named by.
export type Editors = { names: string[]; unnamed: number };
// editors is there for someone who can edit a managed list, once the family's
// lists or a change to the editors has said who they are.
export type WishList = ListDetails & { notes: string; links: string[]; wishes: Wish[]; received: WishInput[]; editable: boolean; share?: Share; editors?: Editors };
// Someone Craig can choose as an editor of one managed list. name is their
// own wish list's.
export type Candidate = { email: string; name?: string; assigned: boolean };
export type Candidates = { revision: number; members: Candidate[] };
export type SharedList = { name: string; notes: string; links: string[]; wishes: Wish[] };
export type MovedWish = { source: WishList; destination: WishList };
export type Family = { lists: WishList[]; canManage: boolean; game: boolean };
export type Problem = { kind: "problem"; code: string; message: string };
export type Answer<T> = { kind: "ok"; value: T } | Problem;

export const limit = {
  name: 80,
  title: 120,
  notes: 500,
  url: 2048,
  tag: 40,
  wishes: 50,
  quantity: 10,
  links: 4,
  linksBytes: 1024,
  editors: 10,
};

const unavailable: Problem = {
  kind: "problem",
  code: "unavailable",
  message: "We couldn’t reach Wish Lists. Try again.",
};

export const noLongerEditor = "You can’t edit this list anymore.";

const saveProblems: Record<string, string> = {
  not_editable: noLongerEditor,
  unavailable: "Wish Lists aren’t available right now. Try again in a moment.",
};

// The site's own messages are lowercase fragments with straight apostrophes,
// so a save problem is turned into a sentence before the editor sees it.
export function saveProblem(problem: Problem): Problem {
  const known = saveProblems[problem.code];
  if (known) return { ...problem, message: known };
  const text = problem.message.trim().replaceAll("'", "’");
  if (!text) return { ...problem, message: "We couldn’t save that. Try again." };
  const sentence = text[0].toUpperCase() + text.slice(1);
  return { ...problem, message: /[.!?]$/.test(sentence) ? sentence : `${sentence}.` };
}

export function newID(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

export function isPriority(value: unknown): value is Priority {
  return priorities.some((priority) => priority === value);
}

export function isBudget(value: unknown): value is Budget {
  return budgets.some((budget) => budget === value);
}

// An empty Quantity uses one. Zero asks the site to return a validation error.
export function readQuantity(value: unknown): number {
  if (value === null || (typeof value === "string" && value.trim() === "")) return 1;
  const quantity = typeof value === "string" && /^\s*\d+\s*$/.test(value) ? Number(value) : 0;
  return quantity >= 1 && quantity <= limit.quantity ? quantity : 0;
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

// A host with at least one dot and a top-level name that starts with a letter,
// then an optional port and path: www.shop.example/x or shop.example/x.
const schemeless = /^(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}[\p{L}\p{N}-]*(?::\d{1,5})?(?:[/?#]\S*)?$/u;

// People type a store's address the way they read it. The site still refuses
// any link that is not a web address, so this only adds the scheme it lacks.
export function addMissingScheme(value: string): string {
  const link = value.trim();
  return schemeless.test(link) ? `https://${link}` : value;
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= limit.quantity;
}

function pictureLink(value: unknown): value is string {
  return webLink(value) && new URL(value).protocol === "https:";
}

function parseDate(value: unknown): Date | undefined {
  if (typeof value !== "string") return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function parseHeld({ held, hold_ends }: Record<string, unknown>): Pick<Purchase, "held" | "holdEnds"> | null {
  if (held === undefined) return hold_ends === undefined ? {} : null;
  if (!count(held) || held < 1) return null;
  if (hold_ends === undefined) return { held };
  const holdEnds = parseDate(hold_ends);
  return holdEnds ? { held, holdEnds } : null;
}

function parsePurchase(value: unknown): Purchase | null {
  if (!record(value) || typeof value.purchased !== "boolean" || typeof value.can_undo !== "boolean") return null;
  const { purchased, can_undo, total, yours } = value;
  const held = parseHeld(value);
  if (!held) return null;
  if (total === undefined && yours === undefined) {
    if (can_undo && !purchased) return null;
    return { purchased, total: Number(purchased), yours: Number(can_undo), ...held };
  }
  if (!count(total) || !count(yours) || can_undo !== (yours > 0) || yours > total) return null;
  return { purchased, total, yours, ...held };
}

function parseWishInput(value: Record<string, unknown>): WishInput | null {
  const { id, title, url, notes, occasion, priority, category, budget, image } = value;
  if (!opaqueID(id) || typeof title !== "string") return null;
  if (!optionalText(notes) || !optionalText(occasion) || !optionalText(category)) return null;
  const quantity = value.quantity ?? 1;
  if (!count(quantity) || quantity < 1) return null;
  return {
    id,
    title,
    url: webLink(url) ? url : undefined,
    notes,
    occasion: occasion || undefined,
    priority: isPriority(priority) ? priority : undefined,
    category: category || undefined,
    budget: isBudget(budget) ? budget : undefined,
    quantity,
    image: pictureLink(image) ? image : undefined,
  };
}

function parseWish(value: Record<string, unknown>): Wish | null {
  const item = parseWishInput(value);
  const purchase = value.purchase === undefined ? undefined : parsePurchase(value.purchase);
  return item && purchase !== null ? { ...item, purchase, addedAt: parseDate(value.added_at) } : null;
}

function parseWishes<T extends WishInput>(value: unknown, parse: (value: Record<string, unknown>) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const wishes = value.map((item: unknown) => record(item) ? parse(item) : null).filter((wish) => wish !== null);
  return wishes.length === value.length ? wishes : null;
}

function parseLinks(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((link) => typeof link === "string")) return null;
  return value.filter(webLink);
}

export function normalizeLinks(links: readonly string[]): string[] {
  return [...new Set(links.map((link) => link.trim()).filter(Boolean))];
}

function parseShare(value: unknown): Share | null {
  if (!record(value) || !shareToken(value.token) || typeof value.show_notes !== "boolean") return null;
  const { show_list_notes: listNotes = false } = value;
  if (typeof listNotes !== "boolean") return null;
  return { token: value.token, showNotes: value.show_notes, showListNotes: listNotes };
}

function revisionNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function parseEditors(value: unknown): Editors | null {
  if (!record(value) || !Array.isArray(value.names) || !value.names.every((name) => typeof name === "string")) return null;
  const { names, unnamed = 0 } = value;
  return count(unnamed) ? { names, unnamed } : null;
}

function parseCandidate(value: unknown): Candidate | null {
  if (!record(value) || typeof value.email !== "string" || !optionalText(value.name) || typeof value.assigned !== "boolean") return null;
  return { email: value.email, name: value.name, assigned: value.assigned };
}

function parseCandidates(value: unknown): Candidates | null {
  if (!record(value) || !revisionNumber(value.revision) || !Array.isArray(value.members)) return null;
  const members = value.members.map(parseCandidate).filter((member) => member !== null);
  return members.length === value.members.length ? { revision: value.revision, members } : null;
}

function parseList(value: unknown): WishList | null {
  if (!record(value)) return null;
  const { id, kind, name, notes, revision, editable } = value;
  if (!opaqueID(id) || (kind !== "personal" && kind !== "managed") || typeof name !== "string" || !optionalText(notes)) return null;
  if (!revisionNumber(revision) || typeof editable !== "boolean") return null;
  const wishes = parseWishes(value.wishes, parseWish);
  const received = editable && value.received !== undefined ? parseWishes(value.received, parseWishInput) : [];
  const share = value.share === undefined ? undefined : parseShare(value.share);
  const links = parseLinks(value.links);
  const editors = editable && kind === "managed" && value.editors !== undefined ? parseEditors(value.editors) : undefined;
  if (wishes === null || received === null || share === null || links === null || editors === null) return null;
  return { id, kind, name, notes: notes ?? "", links, revision, editable, wishes, received, share, editors };
}

function parseFamily(value: unknown): Family | null {
  if (!record(value) || !Array.isArray(value.lists) || typeof value.can_manage !== "boolean") return null;
  const lists = value.lists.map(parseList);
  if (lists.some((list) => list === null)) return null;
  return { lists: lists.filter((list) => list !== null), canManage: value.can_manage, game: value.game === true };
}

function parseShared(value: unknown): SharedList | null {
  if (!record(value) || typeof value.name !== "string" || !optionalText(value.notes)) return null;
  const wishes = parseWishes(value.wishes, parseWish);
  const links = parseLinks(value.links);
  return wishes && links && { name: value.name, notes: value.notes ?? "", links, wishes };
}

function answer<T>(ok: boolean, value: unknown, parse: (value: unknown) => T | null): Answer<T> {
  if (ok) {
    const parsed = parse(value);
    return parsed === null ? unavailable : { kind: "ok", value: parsed };
  }
  if (record(value) && typeof value.code === "string" && typeof value.message === "string") {
    return { kind: "problem", code: value.code, message: value.message };
  }
  return unavailable;
}

async function load<T>(target: Read, signal: AbortSignal | undefined, parse: (value: unknown) => T | null): Promise<Answer<T>> {
  const reply = await pageRead(target, { signal });
  return reply ? answer(reply.status === 200, reply.body, parse) : unavailable;
}

async function request<T>(path: string, options: RequestInit, parse: (value: unknown) => T | null): Promise<Answer<T>> {
  try {
    const response = await fetch(path, { credentials: "same-origin", cache: "no-store", ...options });
    const value: unknown = response.status === 204 ? undefined : await response.json();
    return answer(response.ok, value, parse);
  } catch {
    return unavailable;
  }
}

function json(method: "POST" | "PUT" | "DELETE", body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

function trimmed(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

export function loadFamily(signal?: AbortSignal) {
  return load("/api/wish", signal, parseFamily);
}

export function saveList({ id, kind, name, notes, links, revision, wishes }: ListInput) {
  const items = wishes.map((wish) => ({
    id: wish.id,
    title: wish.title.trim(),
    url: trimmed(wish.url),
    notes: trimmed(wish.notes),
    occasion: trimmed(wish.occasion),
    priority: wish.priority,
    category: trimmed(wish.category),
    budget: wish.budget,
    quantity: wish.quantity,
    remove_image: wish.removeImage || undefined,
  }));
  return request("/api/wish/lists", json("PUT", { id, kind, name, notes: notes.trim(), links: normalizeLinks(links), revision, wishes: items }), parseList);
}

export function removeList({ id, kind, revision }: ListDetails) {
  return request("/api/wish/lists", json("DELETE", { id, kind, revision }), (value): true | null => value === undefined ? true : null);
}

export function setShare({ id, kind, revision }: ListDetails, action: ShareAction, { showNotes, showListNotes }: ShareSettings) {
  return request("/api/wish/share", json("POST", { id, kind, revision, action, show_notes: showNotes, show_list_notes: showListNotes }), parseList);
}

export function setReceived({ id, kind, revision }: ListDetails, wishID: string, action: ReceivedAction) {
  return request("/api/wish/received", json("POST", { id, kind, revision, wish_id: wishID, action }), parseList);
}

function saved({ id, kind, revision }: ListDetails) {
  return { id, kind, revision };
}

export function moveWishToList(from: ListDetails, to: ListDetails, wishID: string) {
  const body = { source: saved(from), destination: saved(to), wish_id: wishID };
  return request("/api/wish/move", json("POST", body), (value): MovedWish | null => {
    if (!record(value)) return null;
    const source = parseList(value.source);
    const destination = parseList(value.destination);
    if (!source || !destination || source.id !== from.id || destination.id !== to.id) return null;
    return { source, destination };
  });
}

export function loadEditors(listID: string, signal?: AbortSignal) {
  return load(`/api/wish/editors?id=${listID}`, signal, parseCandidates);
}

export function setEditors(listID: string, revision: number, emails: string[]) {
  return request("/api/wish/editors", json("POST", { id: listID, revision, emails }), parseList);
}

export function setPurchase(listID: string, wishID: string, change: PurchaseChange) {
  return request("/api/wish/purchase", json("POST", { id: listID, wish_id: wishID, ...change }), parseList);
}

export function setHold(listID: string, wishID: string, action: HoldAction) {
  return request("/api/wish/hold", json("POST", { id: listID, wish_id: wishID, action }), parseList);
}

export function loadShared(token: string, signal?: AbortSignal) {
  return load({ sharedList: token }, signal, parseShared);
}

export function setSharedPurchase(token: string, wishID: string, change: PurchaseChange) {
  return request("/api/wish/shared/purchase", json("POST", { token, wish_id: wishID, ...change }), parseShared);
}

// The token stays in the fragment, which browsers leave out of requests.
export function shareURL(origin: string, token: string): string {
  return `${origin}/wish/shared#${token}`;
}

export function tokenFrom(hash: string): string | null {
  const token = hash.replace(/^#/, "");
  return shareToken(token) ? token : null;
}
