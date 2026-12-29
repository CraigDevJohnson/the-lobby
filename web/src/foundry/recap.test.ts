import assert from "node:assert/strict";
import { test } from "node:test";
import { draftOf, EMPTY_CARD, NOT_PUBLISHED, PUBLISHED, SESSION_11, SESSION_12, wire, WITHDRAWN } from "./recap.fixtures.ts";
import {
  asStored,
  canPublish,
  canSaveGroup,
  canWithdraw,
  changing,
  charactersLeft,
  formOf,
  localDay,
  manages,
  noticeWords,
  offersPublish,
  publishLabel,
  readChange,
  readDraft,
  readRecap,
  reduce,
  saveLine,
  sessionLine,
  standingLines,
  standingWords,
  START,
  typed,
  unsaved,
  waitsToSave,
  type Desk,
  type Draft,
  type Event,
  type Notice,
  type Recap,
} from "./recap.ts";

// ---- the site's answers ----

const refusal = (code: string) => ({ code, message: "Not for the page to show." });

test("the recap's answer holds a whole card, no card, or an error", () => {
  assert.deepEqual(readRecap(200, { recap: SESSION_11 }), { kind: "recap", card: SESSION_11, writer: false, admin: false });
  assert.deepEqual(readRecap(200, { recap: null }), { kind: "recap", card: null, writer: false, admin: false });
  assert.deepEqual(readRecap(200, { recap: null, writer: true }), { kind: "recap", card: null, writer: true, admin: false });
  assert.deepEqual(readRecap(200, { recap: null, writer: true, admin: true }), { kind: "recap", card: null, writer: true, admin: true });
  // Only the site's own true opens anything.
  assert.deepEqual(readRecap(200, { recap: null, writer: 1, admin: "true" }), { kind: "recap", card: null, writer: false, admin: false });

  const unreadable = [
    null,
    "<html>",
    [],
    {},
    { recap: "text" },
    { recap: { ...SESSION_11, objective: "" } },
    { recap: { ...SESSION_11, session: null } },
    { recap: { ...SESSION_11, session: "11" } },
    { recap: { ...SESSION_11, played_on: "2026-02-30" } },
    { recap: { ...SESSION_11, open_question: undefined } },
  ];
  for (const body of unreadable) assert.deepEqual(readRecap(200, body), { kind: "failed" }, JSON.stringify(body));
  for (const status of [404, 500, 502, 503]) assert.deepEqual(readRecap(status, refusal("unavailable")), { kind: "failed" });
});

test("an answer about access is never a failure to load the recap", () => {
  assert.deepEqual(readRecap(401, refusal("signed_out")), { kind: "refused" });
  assert.deepEqual(readRecap(403, null), { kind: "refused" });
  assert.deepEqual(readRecap(403, refusal("no_access")), { kind: "recap", card: null, writer: false, admin: false });
});

test("the draft's answer needs every part, a standing and a revision", () => {
  for (const draft of [
    draftOf(EMPTY_CARD, 1),
    draftOf(SESSION_11, 4, PUBLISHED),
    draftOf(SESSION_12, 5, PUBLISHED, true),
    draftOf(SESSION_12, 6, WITHDRAWN),
  ]) {
    assert.deepEqual(readDraft(200, wire(draft)), { kind: "draft", draft });
  }
  const whole = wire(draftOf(SESSION_11, 4, PUBLISHED));
  for (const body of [
    null,
    { ...whole, draft: null },
    { ...whole, standing: { kind: "published", at: null } },
    { ...whole, standing: { kind: "archived", at: null } },
    { ...whole, changed: undefined },
    { ...whole, revision: "4" },
    { ...whole, revision: undefined },
  ]) {
    assert.deepEqual(readDraft(200, body), { kind: "failed" }, JSON.stringify(body));
  }
  assert.deepEqual(readDraft(503, refusal("unavailable")), { kind: "failed" });
  assert.deepEqual(readDraft(403, refusal("no_access")), { kind: "ended" });
});

test("a change is done, refused, stale, or unsure when the site may have taken it", () => {
  const draft = draftOf(SESSION_12, 7);
  assert.deepEqual(readChange(200, wire(draft)), { kind: "done", draft });
  assert.deepEqual(readChange(200, null), { kind: "unsure" });
  assert.deepEqual(readChange(409, refusal("conflict")), { kind: "stale" });
  assert.deepEqual(readChange(409, refusal("not_published")), { kind: "stale" });
  assert.deepEqual(readChange(403, refusal("no_access")), { kind: "ended" });
  assert.deepEqual(readChange(400, { ...refusal("incomplete"), missing: ["open_question", "session", "group"] }), {
    kind: "incomplete",
    missing: ["session", "open_question"],
  });
  for (const [status, code] of [[400, "bad_request"], [401, "signed_out"], [403, "cross_site"], [415, "bad_request"], [503, "access_unavailable"]] as const) {
    assert.deepEqual(readChange(status, refusal(code)), { kind: "failed" }, code);
  }
  assert.deepEqual(readChange(503, refusal("unavailable")), { kind: "unsure" });
  assert.deepEqual(readChange(502, null), { kind: "unsure" });
});

// ---- the form ----

test("the form's words compare as the site stores them", () => {
  assert.deepEqual(asStored(formOf(SESSION_11)), SESSION_11);
  assert.deepEqual(asStored(formOf(EMPTY_CARD)), EMPTY_CARD);
  const messy = { ...formOf(SESSION_11), objective: "\n  Reach the\u00a0Hollow \t Bell.\u0085 " };
  assert.equal(asStored(messy).objective, "Reach the Hollow Bell.");
  // 240 code points, whole ones, and no space left at the cut.
  assert.equal(asStored({ ...messy, objective: "🔔".repeat(300) }).objective, "🔔".repeat(240));
  assert.equal(asStored({ ...messy, objective: `${"a".repeat(239)} bell` }).objective, "a".repeat(239));
  assert.equal(asStored({ ...messy, played_on: "2026-02-30" }).played_on, "");
  assert.equal(asStored({ ...messy, session: "0" }).session, null);
});

test("the session field takes a number of up to three digits", () => {
  assert.equal(typed("session", "Session 12"), "12");
  assert.equal(typed("session", "0012"), "12");
  assert.equal(typed("session", "12345"), "123");
  assert.equal(typed("objective", " 12 bells "), " 12 bells ");
});

test("a text says how many characters are left from 40 down", () => {
  assert.equal(charactersLeft("a".repeat(199)), "");
  assert.equal(charactersLeft("a".repeat(200)), "40 characters left");
  assert.equal(charactersLeft("a".repeat(239)), "1 character left");
  assert.equal(charactersLeft("a".repeat(240)), "0 characters left");
});

// ---- words ----

test("the session line says which session and how old it is", () => {
  const line = (today: string, played_on = SESSION_11.played_on, session: number | null = 11) =>
    sessionLine({ ...SESSION_11, played_on, session }, today);
  assert.equal(line("2026-12-24"), "Session 11 · played Sat, Dec 12 · 12 days ago");
  assert.equal(line("2026-12-12"), "Session 11 · played Sat, Dec 12 · today");
  assert.equal(line("2026-12-13"), "Session 11 · played Sat, Dec 12 · yesterday");
  assert.equal(line("2026-12-25"), "Session 11 · played Sat, Dec 12 · 13 days ago");
  assert.equal(line("2026-12-26"), "Session 11 · played Sat, Dec 12 · 2 weeks ago");
  assert.equal(line("2027-02-09"), "Session 11 · played Sat, Dec 12, 2026 · 8 weeks ago");
  assert.equal(line("2027-02-10"), "Session 11 · played Sat, Dec 12, 2026 · 2 months ago");
  assert.equal(line("2026-12-11"), "Session 11 · played Sat, Dec 12");
  assert.equal(line("2026-12-24", ""), "Session 11 · date not set");
  assert.equal(line("2026-12-24", "", null), "Session not set · date not set");
});

test("today is the calendar day where the Member is", () => {
  assert.equal(localDay(new Date(2026, 11, 5, 23, 59)), "2026-12-05");
  assert.equal(localDay(new Date(2027, 0, 1, 0, 0)), "2027-01-01");
});

test("the standing line says what the group sees", () => {
  const clock = () => "at 7:42 PM";
  const says = (draft: Draft) => standingWords(draft, clock);
  assert.equal(says(draftOf(SESSION_11, 1)), "Not published. Your group sees no recap.");
  assert.equal(says(draftOf(SESSION_11, 1, PUBLISHED)), "Published at 7:42 PM. Your group sees exactly this.");
  assert.equal(
    says(draftOf(SESSION_12, 1, PUBLISHED, true)),
    "Published at 7:42 PM. Your group still sees that card, without the changes in your draft.",
  );
  assert.equal(
    says(draftOf(SESSION_11, 1, WITHDRAWN)),
    "Withdrawn at 7:42 PM. Your group sees no recap. Only your draft is kept, and publishing sends it as the preview shows.",
  );
});

test("a withdrawn card with no draft says nothing of a draft that is kept", () => {
  const says = (draft: Draft) => standingWords(draft, () => "at 7:42 PM");
  // A writer named after the card came down starts here. The site deleted the
  // draft of the writer before them.
  assert.equal(says(draftOf(EMPTY_CARD, 1, WITHDRAWN)), "Withdrawn at 7:42 PM. Your group sees no recap.");
  assert.equal(
    says(draftOf({ ...EMPTY_CARD, objective: "Find who holds the second key." }, 2, WITHDRAWN)),
    "Withdrawn at 7:42 PM. Your group sees no recap. Only your draft is kept, and publishing sends it as the preview shows.",
  );
});

test("the writer reads what the last change came to before where the card stands", () => {
  const clock = () => "at 7:42 PM";
  const says = (draft: Draft, step: Desk["step"]) => standingLines({ ...deskOf(WRITER), draft, step }, clock);
  const live = draftOf(SESSION_12, 3, PUBLISHED, true);
  const missing: Notice = { kind: "incomplete", missing: ["objective"] };
  assert.deepEqual(says(live, { kind: "idle", notice: missing }), [
    "Not published. Still to fill in: current objective.",
    "Published at 7:42 PM. Your group still sees that card, without the changes in your draft.",
  ]);
  assert.deepEqual(says(draftOf(SESSION_12, 3), { kind: "idle", notice: missing }), ["Not published. Still to fill in: current objective."]);
  assert.deepEqual(says(live, { kind: "lost", checking: false }), [
    "We couldn’t tell whether that worked. Check the recap before you try again.",
  ]);
});

test("Publish names what it sends", () => {
  assert.equal(publishLabel(draftOf(EMPTY_CARD, 1)), "Publish");
  assert.equal(publishLabel(draftOf(SESSION_12, 1)), "Publish session 12");
  assert.equal(publishLabel(draftOf(SESSION_12, 1, WITHDRAWN)), "Publish session 12");
  assert.equal(publishLabel(draftOf(SESSION_12, 1, PUBLISHED, true)), "Publish these changes");
});

// ---- the writer's part ----

const run = (recap: Recap, ...events: Event[]) => events.reduce(reduce, recap);
const read = (draft: Draft): Event => ({ type: "draft", read: { kind: "draft", draft } });
const type = (objective: string): Event => ({ type: "edit", part: "objective", value: objective });
const SAVING: Event = { type: "saving", again: false };
const saved = (draft: Draft): Event => ({ type: "saved", outcome: { kind: "done", draft } });
const deskOf = ({ writer }: Recap): Desk => {
  assert.equal(writer.kind, "open");
  return writer as Desk;
};

const WRITER = run(
  START,
  { type: "recap", read: { kind: "recap", card: null, writer: true, admin: false } },
  read(draftOf(SESSION_12, 3)),
);
const PUBLISHED_WRITER = run(
  START,
  { type: "recap", read: { kind: "recap", card: SESSION_12, writer: true, admin: false } },
  read(draftOf(SESSION_12, 3, PUBLISHED)),
);
const with12 = (objective: string) => ({ ...SESSION_12, objective });

test("a newer answer replaces the card, and a failure leaves one on screen", () => {
  const card: Event = { type: "recap", read: { kind: "recap", card: SESSION_11, writer: false, admin: false } };
  const failed: Event = { type: "recap", read: { kind: "failed" } };
  assert.deepEqual(run(START, failed).players, { kind: "failed" });
  assert.deepEqual(run(START, failed, card).players, { kind: "card", card: SESSION_11 });
  assert.deepEqual(run(START, card, failed).players, { kind: "card", card: SESSION_11 });
  assert.deepEqual(run(START, card, { type: "recap", read: { kind: "refused" } }).players, { kind: "none" });
  assert.deepEqual(run(START, card, { type: "recap", read: { kind: "recap", card: null, writer: false, admin: false } }).players, { kind: "none" });
});

test("typing is saved, and the preview's draft moves only with the site's answer", () => {
  const typing = run(WRITER, type("Find the chapel."));
  assert.equal(saveLine(deskOf(typing).save), "Saving…");
  assert.ok(waitsToSave(typing) && unsaved(typing) && !changing(typing));
  assert.equal(deskOf(typing).draft.card.objective, SESSION_12.objective);

  const sending = run(typing, SAVING);
  assert.ok(changing(sending) && unsaved(sending) && !waitsToSave(sending));

  const done = run(sending, saved(draftOf(with12("Find the chapel."), 4)));
  assert.equal(done.said, "Draft saved.");
  assert.equal(saveLine(deskOf(done).save), "Draft saved.");
  assert.equal(deskOf(done).draft.card.objective, "Find the chapel.");
  assert.equal(deskOf(done).draft.revision, 4);
  assert.ok(!unsaved(done));
});

test("words typed during a save wait for the next one", () => {
  const done = run(WRITER, type("Find"), SAVING, type("Find the chapel."), saved(draftOf(with12("Find"), 4)));
  assert.equal(deskOf(done).form.objective, "Find the chapel.");
  assert.ok(waitsToSave(done) && unsaved(done));
  assert.ok(!canPublish(deskOf(done)));
  // The site's tidying is not typed back into the field.
  const tidied = run(WRITER, type("Find the "), SAVING, saved(draftOf(with12("Find the"), 4)));
  assert.equal(deskOf(tidied).form.objective, "Find the ");
  assert.ok(!unsaved(tidied));
});

test("Publish waits for the last save, and Withdraw only for one on its way", () => {
  assert.ok(canPublish(deskOf(WRITER)));
  assert.ok(!canWithdraw(deskOf(WRITER)));

  const same = deskOf(PUBLISHED_WRITER);
  assert.ok(!offersPublish(same) && canWithdraw(same));

  const typing = run(PUBLISHED_WRITER, type("Find the chapel."));
  assert.ok(offersPublish(deskOf(typing)) && !canPublish(deskOf(typing)) && canWithdraw(deskOf(typing)));
  const sending = run(typing, SAVING);
  assert.ok(!canPublish(deskOf(sending)) && !canWithdraw(deskOf(sending)));
  const done = run(sending, saved(draftOf(with12("Find the chapel."), 4, PUBLISHED, true)));
  assert.ok(canPublish(deskOf(done)) && canWithdraw(deskOf(done)));
  assert.deepEqual(done.players, { kind: "card", card: SESSION_12 });
});

test("a failed save keeps the words, and the next keystroke tries again", () => {
  const failed = run(WRITER, type("Find the chapel."), SAVING, { type: "saved", outcome: { kind: "failed" } });
  assert.equal(deskOf(failed).form.objective, "Find the chapel.");
  assert.equal(failed.said, "We couldn’t save your draft. Your words are still here.");
  assert.ok(unsaved(failed) && !waitsToSave(failed) && !canPublish(deskOf(failed)));
  assert.ok(waitsToSave(run(failed, type("Find the drowned chapel."))));

  // Try again keeps the line on screen, and is said again if it fails again.
  const again = run(failed, { type: "saving", again: true });
  assert.equal(saveLine(deskOf(again).save), "We couldn’t save your draft. Your words are still here.");
  assert.equal(again.said, "");
  assert.deepEqual(run(WRITER, type("Find"), SAVING, { type: "saved", outcome: { kind: "unknown" } }).writer, {
    ...deskOf(WRITER),
    form: { ...formOf(SESSION_12), objective: "Find" },
    save: { kind: "failed" },
  });
});

test("after a lost answer the draft read again says whether the save landed", () => {
  const sending = run(WRITER, type("Find  the chapel."), SAVING);
  const reread = (draft: Draft) => run(sending, { type: "saved", outcome: { kind: "reread", draft } });

  const landed = reread(draftOf(with12("Find the chapel."), 4));
  assert.deepEqual(deskOf(landed).save, { kind: "kept", saved: true });

  const not = reread(draftOf(SESSION_12, 3));
  assert.deepEqual(deskOf(not).save, { kind: "failed" });

  // Something else about the recap changed, such as its group. Nobody else
  // touched the words, so there is nothing to ask.
  const moved = reread(draftOf(SESSION_12, 4));
  assert.ok(waitsToSave(moved));
  assert.equal(deskOf(moved).draft.revision, 4);
});

test("other words saved elsewhere are the writer's choice, and either choice ends it", () => {
  const theirs = draftOf(with12("Ask the ferryman."), 5);
  const conflict = run(WRITER, type("Find the chapel."), SAVING, { type: "saved", outcome: { kind: "reread", draft: theirs } });
  assert.equal(deskOf(conflict).save.kind, "conflict");
  assert.equal(conflict.said, saveLine({ kind: "conflict" }));
  assert.equal(deskOf(conflict).form.objective, "Find the chapel.");
  assert.equal(deskOf(conflict).draft, theirs);
  assert.ok(!waitsToSave(conflict) && !canPublish(deskOf(conflict)) && unsaved(conflict));
  assert.equal(deskOf(run(conflict, type("Find the drowned chapel."))).save.kind, "conflict");

  const used = run(conflict, { type: "use-saved" });
  assert.deepEqual(deskOf(used).form, formOf(theirs.card));
  assert.ok(!unsaved(used) && canPublish(deskOf(used)));

  const kept = run(conflict, { type: "keep-form" });
  assert.ok(waitsToSave(kept));
  assert.equal(deskOf(kept).form.objective, "Find the chapel.");
  assert.equal(deskOf(kept).draft.revision, 5);

  assert.ok(!unsaved(run(conflict, type("Ask the ferryman."))));
});

test("a draft read again fills a form with nothing unsaved and never one with", () => {
  const theirs = draftOf(with12("Ask the ferryman."), 5);
  assert.equal(deskOf(run(WRITER, read(theirs))).form.objective, "Ask the ferryman.");
  const typing = run(WRITER, type("Find the chapel."));
  assert.equal(deskOf(run(typing, read(theirs))).save.kind, "conflict");
  assert.equal(deskOf(run(typing, read(theirs))).form.objective, "Find the chapel.");
  assert.equal(deskOf(run(typing, read(draftOf(SESSION_12, 4)))).save.kind, "unsaved");
  assert.equal(deskOf(run(typing, read(draftOf(with12("Find the chapel."), 4)))).save.kind, "kept");
});

test("a publish shows players the draft, and a withdrawal takes it away", () => {
  const publishing = run(WRITER, { type: "sending", of: "publish" });
  assert.ok(changing(publishing) && !canPublish(deskOf(publishing)));
  const published = run(publishing, { type: "sent", of: "publish", outcome: { kind: "done", draft: draftOf(SESSION_12, 4, PUBLISHED) } });
  assert.deepEqual(published.players, { kind: "card", card: SESSION_12 });

  const asked = run(published, { type: "ask" });
  assert.equal(deskOf(asked).step.kind, "asking");
  assert.equal(deskOf(run(asked, { type: "keep-card" })).step.kind, "idle");
  const withdrawn = run(asked, { type: "sending", of: "withdraw" }, {
    type: "sent",
    of: "withdraw",
    outcome: { kind: "done", draft: draftOf(SESSION_12, 5, WITHDRAWN) },
  });
  assert.deepEqual(withdrawn.players, { kind: "none" });
  assert.deepEqual(deskOf(withdrawn).step, { kind: "idle" });
});

test("a withdrawal leaves words that couldn't be saved in the form", () => {
  const failed = run(PUBLISHED_WRITER, type("Find the chapel."), SAVING, { type: "saved", outcome: { kind: "failed" } });
  const withdrawn = run(failed, { type: "ask" }, { type: "sending", of: "withdraw" }, {
    type: "sent",
    of: "withdraw",
    outcome: { kind: "done", draft: draftOf(SESSION_12, 4, WITHDRAWN) },
  });
  assert.equal(deskOf(withdrawn).form.objective, "Find the chapel.");
  assert.ok(unsaved(withdrawn));
});

const notice = (recap: Recap) => {
  const { step } = deskOf(recap);
  return step.kind === "idle" && step.notice ? noticeWords(step.notice) : step.kind;
};

test("an incomplete publish names the parts in the form's words until they are filled in", () => {
  const card = { ...SESSION_12, played_on: "", open_question: "" };
  const refused = run(WRITER, read(draftOf(card, 4)), { type: "sending", of: "publish" }, {
    type: "sent",
    of: "publish",
    outcome: { kind: "incomplete", missing: ["played_on", "open_question"] },
  });
  assert.equal(notice(refused), "Not published. Still to fill in: date played, open question.");
  const dated = { ...card, played_on: "2026-12-19" };
  const one = run(refused, { type: "edit", part: "played_on", value: "2026-12-19" }, SAVING, saved(draftOf(dated, 5)));
  assert.equal(notice(one), "Not published. Still to fill in: open question.");
  const both = { ...dated, open_question: "Who drew the map?" };
  const none = run(one, { type: "edit", part: "open_question", value: both.open_question }, SAVING, saved(draftOf(both, 6)));
  assert.equal(notice(none), "idle");
});

test("a lost publish or withdrawal is settled by where the card stands", () => {
  const after = (from: Recap, of: "publish" | "withdraw", draft: Draft) =>
    run(from, { type: "sending", of }, { type: "sent", of, outcome: { kind: "reread", draft } });
  assert.equal(notice(after(WRITER, "publish", draftOf(SESSION_12, 4, PUBLISHED))), "idle");
  assert.equal(notice(after(WRITER, "publish", draftOf(SESSION_12, 4))), "That didn’t work. Nothing was published.");
  assert.match(notice(after(WRITER, "publish", draftOf(SESSION_11, 4))), /changed somewhere else.* Read the preview/);
  assert.equal(notice(after(PUBLISHED_WRITER, "withdraw", draftOf(SESSION_12, 4, WITHDRAWN))), "idle");
  assert.equal(notice(after(PUBLISHED_WRITER, "withdraw", draftOf(SESSION_12, 3, PUBLISHED))), "That didn’t work. Nothing was withdrawn.");
});

test("until the page knows where the card stands it offers no change", () => {
  const lost = run(PUBLISHED_WRITER, { type: "sending", of: "withdraw" }, { type: "sent", of: "withdraw", outcome: { kind: "unknown" } });
  assert.deepEqual(deskOf(lost).step, { kind: "lost", checking: false });
  assert.ok(!canPublish(deskOf(lost)) && !canWithdraw(deskOf(lost)));
  const checking = run(lost, { type: "checking" });
  assert.deepEqual(deskOf(checking).step, { kind: "lost", checking: true });
  assert.deepEqual(deskOf(run(checking, { type: "draft", read: { kind: "failed" } })).step, { kind: "lost", checking: false });
  const known = run(checking, read(draftOf(SESSION_12, 4, WITHDRAWN)));
  assert.deepEqual(deskOf(known).step, { kind: "idle" });
  assert.deepEqual(known.players, { kind: "none" });
});

test("a Member who is no longer the writer loses that part, and hears it once", () => {
  const endings: Event[] = [
    { type: "recap", read: { kind: "recap", card: SESSION_12, writer: false, admin: false } },
    { type: "draft", read: { kind: "ended" } },
  ];
  for (const event of endings) {
    const over = run(PUBLISHED_WRITER, event);
    assert.deepEqual(over.writer, { kind: "ended", unsaved: false });
    assert.equal(over.said, "This page can no longer write the recap.");
    assert.deepEqual(over.players, { kind: "card", card: SESSION_12 });
    assert.deepEqual(run(over, event), over);
  }
  const typing = run(PUBLISHED_WRITER, type("Find the chapel."), SAVING, { type: "saved", outcome: { kind: "ended" } });
  assert.deepEqual(typing.writer, { kind: "ended", unsaved: true });
  assert.equal(typing.said, "This page can no longer write the recap. The changes you hadn’t saved are gone.");
  assert.deepEqual(typing.players, { kind: "card", card: SESSION_12 });
  // A Member who never was the writer hears nothing.
  assert.equal(run(START, ...endings).said, "");
});

test("a draft that couldn't be loaded can be asked for again", () => {
  const unread = run(START, { type: "recap", read: { kind: "recap", card: null, writer: true, admin: false } }, { type: "draft", read: { kind: "failed" } });
  assert.deepEqual(unread.writer, { kind: "unread", checking: false });
  assert.deepEqual(run(unread, { type: "checking" }).writer, { kind: "unread", checking: true });
  assert.equal(run(unread, { type: "checking" }, { type: "draft", read: { kind: "failed" } }).said, "We couldn’t load your draft just now.");
  assert.equal(deskOf(run(unread, { type: "checking" }, read(draftOf(SESSION_12, 3, NOT_PUBLISHED)))).draft.revision, 3);
});

// ---- the group's settings ----

const recapFor = (writer: boolean, admin: boolean): Event => ({ type: "recap", read: { kind: "recap", card: SESSION_12, writer, admin } });
const ADMIN = run(START, recapFor(true, true), read(draftOf(SESSION_12, 3, PUBLISHED)));

test("only the recap's answer to a Foundry Admin opens the settings", () => {
  assert.equal(START.settings, "none");
  assert.equal(PUBLISHED_WRITER.settings, "none");
  assert.ok(!manages(PUBLISHED_WRITER) && !canSaveGroup(PUBLISHED_WRITER));
  assert.equal(ADMIN.settings, "open");
  assert.ok(manages(ADMIN) && canSaveGroup(ADMIN));
  // The draft couldn't be loaded, and the settings don't need it.
  assert.ok(canSaveGroup(run(START, recapFor(true, true), { type: "draft", read: { kind: "failed" } })));
  // A read that failed says nothing about who this is.
  assert.equal(run(ADMIN, { type: "recap", read: { kind: "failed" } }).settings, "open");
  assert.equal(run(ADMIN, { type: "recap", read: { kind: "refused" } }).settings, "none");
});

test("a writer who is no longer a Foundry Admin keeps their part and loses the settings", () => {
  const typing = run(ADMIN, type("Find the chapel."));
  for (const event of [recapFor(true, false), { type: "group-lost" } as const]) {
    const over = run(typing, event);
    assert.equal(over.settings, "ended");
    assert.equal(over.said, "This page can no longer change the group.");
    assert.equal(over.writer, typing.writer);
    assert.equal(run(over, event).said, over.said);
    assert.deepEqual(run(over, recapFor(true, true)).settings, "open");
  }
});

test("a Member who loses both parts hears of both", () => {
  for (const event of [recapFor(false, false), { type: "draft", read: { kind: "ended" } } as const]) {
    const over = run(ADMIN, event);
    assert.deepEqual([over.writer.kind, over.settings], ["ended", "ended"]);
    assert.equal(over.said, "This page can no longer write the recap. This page can no longer change the group.");
  }
});

test("one change to the recap's record goes at a time, whichever part it is from", () => {
  const typing = run(ADMIN, type("Find the chapel."));
  assert.ok(!canSaveGroup(typing));
  assert.ok(!canSaveGroup(run(typing, SAVING)));
  assert.ok(!canSaveGroup(run(ADMIN, { type: "sending", of: "withdraw" })));

  const saving = run(ADMIN, { type: "group-saving" });
  assert.ok(manages(saving) && changing(saving) && !canSaveGroup(saving));
  const meanwhile = run(saving, type("Find the chapel."));
  assert.ok(!waitsToSave(meanwhile) && unsaved(meanwhile));
  assert.ok(waitsToSave(run(meanwhile, { type: "group-saved" })));
  // The answer to a read on its way leaves the save as it is.
  assert.equal(run(saving, recapFor(true, true)).settings, "saving");
});
