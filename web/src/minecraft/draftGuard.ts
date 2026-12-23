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

// watchSignOut calls stale when the question, or a yes that hasn't left the
// page, no longer stands: the admin goes on editing, the last draft goes, or
// the browser's history brings the page back.
export function watchSignOut(stale: () => void): () => void {
  const withdraw = () => {
    signOut = "guarded";
    stale();
  };
  released.add(withdraw);
  window.addEventListener("input", withdraw);
  window.addEventListener("pageshow", withdraw);
  return () => {
    released.delete(withdraw);
    window.removeEventListener("input", withdraw);
    window.removeEventListener("pageshow", withdraw);
  };
}
