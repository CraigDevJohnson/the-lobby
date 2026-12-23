let drafts = 0;
let signOut: "guarded" | "confirmed" | "submitted" = "guarded";
const released = new Set<() => void>();

const beforeUnload = (e: BeforeUnloadEvent) => {
  if (signOut !== "submitted") e.preventDefault();
  signOut = "guarded";
};

export function holdDraft(): () => void {
  if (drafts++ === 0) window.addEventListener("beforeunload", beforeUnload);
  return () => {
    if (--drafts > 0) return;
    window.removeEventListener("beforeunload", beforeUnload);
    signOut = "guarded";
    for (const stale of released) stale();
  };
}

export function beginSignOut(): boolean {
  if (!drafts) return true;
  if (signOut !== "confirmed") return false;
  signOut = "submitted";
  return true;
}

export function confirmSignOut() {
  if (drafts) signOut = "confirmed";
}

// Chromium reports Stop as navigateerror on the current page.
export function watchSignOut(stale: () => void): () => void {
  const withdraw = () => {
    signOut = "guarded";
    stale();
  };
  released.add(withdraw);
  window.addEventListener("input", withdraw);
  window.addEventListener("pageshow", withdraw);
  window.navigation?.addEventListener("navigateerror", withdraw);
  return () => {
    released.delete(withdraw);
    window.removeEventListener("input", withdraw);
    window.removeEventListener("pageshow", withdraw);
    window.navigation?.removeEventListener("navigateerror", withdraw);
  };
}
