// What Lobby Admin shows, and what a read of the Members that failed does to
// it (#509).
import { listFailedNote, type Roster, type Waiting } from "./members.ts";

// A read that failed: the site couldn't check the person's access, or
// couldn't give the list. retrying: Retry's read is on its way. retried: the
// last Retry came back with the same problem.
export type Trouble = { kind: "access-failed" | "unavailable"; retrying: boolean; retried?: boolean };

// Trouble before any list takes the whole page. A list already on screen
// stays under it, with every change held until a read works.
export type View =
  | { kind: "checking" }
  | { kind: "signed-out" }
  | { kind: "denied" }
  | Trouble
  | { kind: "roster"; roster: Roster; trouble?: Trouble };

export const troubleOf = (v: View): Trouble | undefined =>
  v.kind === "roster" ? v.trouble : v.kind === "access-failed" || v.kind === "unavailable" ? v : undefined;

// isStale says whether v is a list that may be out of date: one a later read
// failed over.
export const isStale = (v: View) => v.kind === "roster" && !!v.trouble;

// shownOver is what a change said (s) as the page shows it over v. What was
// said after a read that failed (waits) may speak of the list as read again,
// so it waits for a list that was.
export const shownOver = <T extends { waits?: boolean }>(v: View, s: T | null): T | null => (s?.waits && isStale(v) ? null : s);

// troubled is v saying t: over its list, or in the page's place without one.
export const troubled = (v: View, t: Trouble): View => (v.kind === "roster" ? { ...v, trouble: t } : t);

// failed is v after a read came back as kind. The same problem again keeps
// what a Retry said about it.
export function failed(v: View, kind: Trouble["kind"]): View {
  const was = troubleOf(v);
  return troubled(v, { kind, retrying: false, retried: was?.kind === kind && was.retried });
}

// What every control waits for while the list on screen may be out of date.
export const STALE: Waiting = { kind: "stale" };

// troubleWords is what the page says of a read that failed. listed: a list is
// on screen under it. unsure names a change in doubt (doubtNote), or is "".
export function troubleWords(kind: Trouble["kind"], listed: boolean, unsure: string): { title: string; detail: string } {
  const access = kind === "access-failed";
  const same = `This doesn’t mean your access has changed.${unsure && ` ${unsure}`}`;
  if (!listed) {
    return access
      ? { title: "We couldn’t check your access.", detail: same }
      : { title: "We can’t load the Members right now.", detail: listFailedNote(unsure) };
  }
  const why = access ? "We couldn’t check your access" : "We couldn’t read the Members again";
  return {
    title: "This list may be out of date.",
    detail: `${why}, so changes wait until Retry works. ${access ? same : listFailedNote(unsure)}`,
  };
}

// What a Retry says when it came back with the same problem.
export const stillWords = (kind: Trouble["kind"]) =>
  kind === "access-failed" ? "Checked just now. We still couldn’t check your access." : "Checked just now. We still can’t load the Members.";

// Said aloud when a Retry over a list worked and no change was in doubt. The
// notice going is all there is to see.
export const READ_AGAIN = "Checked just now. The list shows what the site has.";
