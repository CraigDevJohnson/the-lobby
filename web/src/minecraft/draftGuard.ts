let drafts = 0;
let signOutConfirmed = false;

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
  };
}

export function maySignOut(): boolean {
  if (drafts === 0) return true;
  // Sign out ends the Access session before the browser fires beforeunload.
  signOutConfirmed = window.confirm("You have unsaved goal changes. Sign out and discard them?");
  return signOutConfirmed;
}
