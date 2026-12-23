let drafts = 0;
let signOutConfirmed = false;
const released = new Set<() => void>();

const beforeUnload = (e: BeforeUnloadEvent) => {
  if (signOutConfirmed) signOutConfirmed = false;
  else e.preventDefault();
};

export function holdDraft(): () => void {
  if (drafts++ === 0) window.addEventListener("beforeunload", beforeUnload);
  return () => {
    if (--drafts > 0) return;
    window.removeEventListener("beforeunload", beforeUnload);
    signOutConfirmed = false;
    for (const stale of released) stale();
  };
}

export function maySignOut(): boolean {
  return drafts === 0 || signOutConfirmed;
}

// The yes covers the sign-out sent with it, and the one leave that follows.
export function confirmSignOut() {
  signOutConfirmed = true;
}

// watchSignOut calls stale when the question, or a yes that hasn't left the
// page, no longer stands: the admin goes on editing, the last draft goes, or
// the browser's history brings the page back.
export function watchSignOut(stale: () => void): () => void {
  const withdraw = () => {
    signOutConfirmed = false;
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
