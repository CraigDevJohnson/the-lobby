import type { PurchaseChange, Wish } from "./api";
import { unitsLeft } from "./purchases.ts";

const key = "wish-store-visit";
const lifetime = 2 * 60 * 60 * 1000;

export type StoreVisit = { scope: string; wishID: string; opened: number };

export function markOne(wish: Wish): PurchaseChange | null {
  const { purchase, quantity = 1, url } = wish;
  if (!url || !purchase || unitsLeft(wish) < 1) return null;
  return quantity === 1 ? { purchased: true } : { quantity: purchase.yours + 1 };
}

export function rememberVisit(scope: string, wish: Wish): StoreVisit | null {
  try {
    if (!markOne(wish)) {
      sessionStorage.removeItem(key);
      return null;
    }
    const visit = { scope, wishID: wish.id, opened: Date.now() };
    sessionStorage.setItem(key, JSON.stringify(visit));
    return visit;
  } catch {
    return null;
  }
}

export function returningVisit(): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function refreshedVisit(visit: string | null, visibility: DocumentVisibilityState): string | null {
  return visibility === "visible" && visit && visit === returningVisit() ? visit : null;
}

export function forgetVisit(visit?: StoreVisit) {
  try {
    if (!visit || returningVisit() === JSON.stringify(visit)) sessionStorage.removeItem(key);
  } catch {
    return;
  }
}

export function remaining(visit: StoreVisit): number {
  const age = Date.now() - visit.opened;
  return age < 0 ? 0 : Math.max(0, lifetime - age);
}

export function returnedFromStore(visit: StoreVisit, returned: string | null): boolean {
  return remaining(visit) > 0 && returned === JSON.stringify(visit);
}
