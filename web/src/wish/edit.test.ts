import assert from "node:assert/strict";
import test from "node:test";
import { limit, type ListInput, type Wish, type WishInput, type WishList } from "./api.ts";
import { editorsLine, editorSpot, isDraft, isRemoval, moveDestinations, moveSharing, moveWish, otherEditableLists, placeWish, rebase, removalWords, selectedDestination, withSaved, type Edit } from "./edit.ts";

const amazon = "https://www.amazon.com/hz/wishlist/ls/EXAMPLE123";
const a: WishInput = { id: "a".repeat(32), title: "A" };
const b: WishInput = { id: "b".repeat(32), title: "B" };
const c: WishInput = { id: "c".repeat(32), title: "C" };
const newWish = "d".repeat(32);
const list = (revision: number, ...wishes: WishInput[]): WishList => ({ id: "1".repeat(32), kind: "managed", name: "Robin", notes: "Size 2T", links: [amazon], revision, editable: true, wishes, received: [] });
const titles = ({ wishes }: ListInput) => wishes.map((wish) => wish.title).join(" ");

function movedList(saved: ListInput, id: string, toIndex: number) {
  const result = moveWish(saved, id, toIndex);
  assert.ok(result);
  return result;
}

test("a wish moves to the place asked for and the others keep their order", () => {
  const saved = list(1, a, b, c);
  assert.equal(titles(movedList(saved, c.id, 1)), "A C B");
  assert.equal(titles(movedList(saved, a.id, 1)), "B A C");
  assert.equal(titles(movedList(saved, c.id, 0)), "C A B");
  assert.equal(titles(movedList(saved, a.id, 2)), "B C A");
  assert.equal(titles(saved), "A B C");
});

test("the last of 50 wishes moves first in one copy that keeps every wish, its marks and the revision", () => {
  const wishes: Wish[] = Array.from({ length: 50 }, (_, i) => ({
    id: i.toString(16).padStart(32, "0"),
    title: `W${i + 1}`,
    purchase: i % 7 === 0 ? { purchased: true, total: 1, yours: 0 } : undefined,
  }));
  const saved = list(7, ...wishes);
  const moved = movedList(saved, wishes[49].id, 0);
  assert.deepEqual(moved.wishes, [wishes[49], ...wishes.slice(0, 49)]);
  assert.equal(moved.revision, 7);
  assert.deepEqual(saved.wishes, wishes);
});

test("a move that would change nothing gives no list to save", () => {
  const saved = list(1, a, b, c);
  assert.equal(moveWish(saved, b.id, 1), null);
  assert.equal(moveWish(saved, newWish, 0), null);
  for (const to of [-1, 3, 1.5, Number.NaN]) assert.equal(moveWish(saved, a.id, to), null);
});

test("a move offers only other editable lists, including full lists and duplicate wishes as unavailable", () => {
  const source = list(1, a);
  const personal = { ...list(1), kind: "personal" as const, id: "2" };
  const managed = { ...list(1), id: "3" };
  const readOnly = { ...list(1), id: "4", editable: false };
  const full = { ...list(1), id: "5", wishes: Array.from({ length: limit.wishes }, (_, i) => ({ ...b, id: String(i) })) };
  const active = { ...list(1, a), id: "6" };
  const received = { ...list(1), id: "7", received: [a] };
  const lists = [source, personal, managed, readOnly, full, active, received];
  assert.deepEqual(moveDestinations(a, otherEditableLists(source, lists)).map(({ list, unavailable }) => [list.id, unavailable]), [
    ["2", undefined], ["3", undefined], ["5", "Full"], ["6", "Already on this list"], ["7", "In Received"],
  ]);
  assert.deepEqual(otherEditableLists(readOnly, lists), []);
  assert.deepEqual(otherEditableLists(source, [readOnly, source]), []);
});

test("a move requires a choice at the versions the editor saw, even with only one destination", () => {
  const source = list(1, a);
  const to = { ...list(3), id: "2" };
  const options = moveDestinations(a, [to]);
  const choice = { id: to.id, revision: to.revision, sourceRevision: source.revision };
  assert.equal(selectedDestination(source, options, null), undefined);
  assert.equal(selectedDestination(source, options, choice), to);
  assert.equal(selectedDestination(list(2, a), options, choice), undefined);
  const renamed = { ...to, revision: 4, name: "Alex" };
  assert.equal(selectedDestination(source, moveDestinations(a, [renamed]), choice), undefined);
  assert.equal(selectedDestination(source, [{ list: to, unavailable: "Full" }], choice), undefined);
  assert.equal(selectedDestination(source, [{ list: { ...to, id: "3" } }], choice), undefined);
  assert.equal(selectedDestination(source, [], choice), undefined);
});

test("the destination link follows its own wish notes setting", () => {
  const wish = { ...a, notes: "Blue" };
  const from = list(1, wish);
  const to = list(2);
  const share = { token: "ab".repeat(32), showNotes: false, showListNotes: true };
  assert.equal(moveSharing(wish, from, to), "");
  assert.match(moveSharing(wish, { ...from, share }, to), /no longer appear/);
  assert.match(moveSharing(wish, from, { ...to, share }), /without its notes/);
  assert.match(moveSharing(wish, from, { ...to, share: { ...share, showNotes: true } }), /and its notes/);
  assert.doesNotMatch(moveSharing(a, from, { ...to, share }), /notes/);
});

test("an edited wish keeps its place and a new one goes last", () => {
  assert.equal(titles(placeWish(list(1, a, b), { ...a, title: "A2" })), "A2 B");
  assert.equal(titles(placeWish(list(1, a, b), c)), "A B C");
});

test("after a conflict an added wish lands on the saved list, keeping what the other editor saved", () => {
  const next = rebase({ kind: "wish", list: list(1, a), wish: c, added: 1 }, [list(2, b, a)]);
  assert.equal(next.kind, "retry");
  assert.equal(next.edit.kind === "wish" && next.edit.added, 1);
  const retried = placeWish(next.edit.list, { ...c, title: "Draft" });
  assert.equal(retried.revision, 2);
  assert.equal(titles(retried), "B A Draft");
});

test("retrying an add whose save did land changes that wish instead of adding it twice", () => {
  const next = rebase({ kind: "wish", list: list(1, a), wish: c, added: 0 }, [list(2, a, c)]);
  assert.equal(next.kind, "retry");
  assert.equal(titles(placeWish(next.edit.list, { ...c, title: "Draft" })), "A Draft");
});

test("after a conflict a wish's draft keeps what was typed and shows the picture the saved wish has now", () => {
  const kite = "https://images.example/kite.jpg";
  const book = "https://images.example/book.jpg";
  const mine: WishInput = { ...a, url: "https://shop.example/mine", notes: "Mine", occasion: "Birthday", priority: "high", category: "Games", budget: "25-49", quantity: 3 };
  const theirs: WishInput = { ...a, title: "Theirs", url: "https://shop.example/theirs", notes: "Theirs", occasion: "Christmas", priority: "low", category: "Books", budget: "100-plus", quantity: 2 };
  const other: WishInput = { ...b, image: "https://images.example/other.jpg" };
  const elsewhere: WishList = { ...list(5, other), id: "2".repeat(32) };
  const draftAfter = (wish: WishInput, ...saved: WishList[]) => {
    const next = rebase({ kind: "wish", list: list(1, wish), wish, added: 0 }, [elsewhere, ...saved]);
    if (next.kind !== "retry" || next.edit.kind !== "wish") return undefined;
    const { image, ...typed } = next.edit.wish;
    return { typed, image };
  };
  assert.deepEqual(draftAfter({ ...mine, image: kite }, list(2, other, { ...theirs, image: book })), { typed: mine, image: book });
  assert.deepEqual(draftAfter({ ...mine, image: kite }, list(2, other, theirs)), { typed: mine, image: undefined });
  assert.deepEqual(draftAfter(mine, list(2, other, { ...theirs, image: kite })), { typed: mine, image: kite });
  assert.deepEqual(draftAfter({ ...mine, image: kite }, list(2, other)), { typed: mine, image: undefined });
  assert.deepEqual(draftAfter({ ...mine, image: kite }, { ...list(2, other), received: [{ ...theirs, image: book }] }), { typed: mine, image: book });
  assert.deepEqual(draftAfter({ ...mine, image: kite }, { ...list(2, other), received: [theirs] }), { typed: mine, image: undefined });
  assert.deepEqual(draftAfter({ ...mine, image: kite }), { typed: mine, image: undefined });
});

test("a draft survives its wish or its list being removed", () => {
  const edit = { kind: "wish", list: list(1, a, b), wish: b, added: 0 } as const;
  const noWish = rebase(edit, [list(2, a)]);
  assert.equal(noWish.kind, "retry");
  assert.equal(titles(placeWish(noWish.edit.list, { ...b, title: "Draft" })), "A Draft");
  const noList = rebase(edit, []);
  assert.equal(noList.kind, "retry");
});

test("moving, adding and changing wishes keep the list notes", () => {
  const saved = list(1, a, b);
  for (const next of [movedList(saved, b.id, 0), placeWish(saved, c), placeWish(saved, { ...a, title: "A2" })]) {
    assert.equal(next.notes, "Size 2T");
  }
});

test("after a conflict list notes go onto the saved list and say whether the saved notes changed", () => {
  const same = rebase({ kind: "notes", list: list(1, a) }, [list(2, b, a)]);
  assert.equal(same.kind, "retry");
  assert.equal(same.edit.kind === "notes" && titles(same.edit.list), "B A");
  assert.match(same.message, /aren’t saved yet/);
  const changed = rebase({ kind: "notes", list: list(1, a) }, [{ ...list(2, a), notes: "Size 3T" }]);
  assert.equal(changed.kind === "retry" && changed.edit.list.revision, 2);
  assert.match(changed.message, /changed since you started/);
  assert.equal(rebase({ kind: "notes", list: list(1, a) }, []).kind, "retry");
});

test("moving, adding and changing wishes keep the external wish lists", () => {
  const saved = list(1, a, b);
  for (const next of [movedList(saved, b.id, 0), placeWish(saved, c), placeWish(saved, { ...a, title: "A2" })]) {
    assert.deepEqual(next.links, [amazon]);
  }
});

test("after a conflict external wish lists go onto the saved list and say whether the saved ones changed", () => {
  const same = rebase({ kind: "links", list: list(1, a) }, [list(2, b, a)]);
  assert.equal(same.kind, "retry");
  assert.equal(same.edit.kind === "links" && titles(same.edit.list), "B A");
  assert.equal(same.edit.list.revision, 2);
  assert.match(same.message, /external wish lists aren’t saved yet/);
  const store = "https://lists.shop.example/two";
  const changed = rebase({ kind: "links", list: list(1, a) }, [{ ...list(2, a), links: [amazon, store] }]);
  assert.equal(changed.kind === "retry" && changed.edit.list.revision, 2);
  assert.deepEqual(changed.kind === "retry" && changed.edit.list.links, [amazon, store]);
  assert.match(changed.message, /changed since you started/);
  const cleared = rebase({ kind: "links", list: list(1, a) }, [{ ...list(2, a), links: [] }]);
  assert.match(cleared.message, /changed since you started/);
  assert.equal(rebase({ kind: "links", list: list(1, a) }, []).kind, "retry");
});

test("a rename keeps the saved wishes", () => {
  const next = rebase({ kind: "list", list: list(1, a) }, [list(2, b, a)]);
  assert.equal(next.kind, "retry");
  assert.equal(titles(next.edit.list), "B A");
});

test("a removal asks again on the saved list and is done once there is nothing left to remove", () => {
  assert.equal(rebase({ kind: "remove-wish", list: list(1, a, b), wish: b }, [list(2, b)]).kind, "retry");
  assert.equal(rebase({ kind: "remove-wish", list: list(1, a, b), wish: b }, [list(2, a)]).kind, "done");
  assert.equal(rebase({ kind: "remove-list", list: list(1, a) }, [list(2, a)]).kind, "retry");
  assert.equal(rebase({ kind: "remove-list", list: list(1, a) }, []).kind, "done");
});

test("removing a received wish after a conflict only removes it from Received", () => {
  const archived = { ...list(1, a), received: [b] };
  const edit = { kind: "remove-received", list: archived, wish: b } as const;
  const stillReceived = rebase(edit, [{ ...archived, revision: 2 }]);
  assert.equal(stillReceived.kind, "retry");
  assert.equal(stillReceived.edit.list.revision, 2);
  assert.equal(rebase(edit, [list(2, a, b)]).kind, "done");
});

test("a wish moved to Received while an active removal was open requires a new confirmation", () => {
  const edit = { kind: "remove-wish", list: list(1, a, b), wish: b } as const;
  const next = rebase(edit, [{ ...list(2, a), received: [b] }]);
  assert.equal(next.kind, "done");
  assert.match(next.message, /moved to Received/);
});

test("an edit to a wish moved to Received keeps the draft and directs the editor to restore it", () => {
  const edit = { kind: "wish", list: list(1, a, b), wish: b, added: 0 } as const;
  const next = rebase(edit, [{ ...list(2, a), received: [b] }]);
  assert.equal(next.kind, "retry");
  assert.match(next.message, /moved to Received.*put the wish back/);
  assert.equal(next.edit.kind === "wish" && next.edit.wish.id, b.id);
});

test("an editor opened from a wish sits in its row while the list shown holds that wish", () => {
  const shown = { ...list(1, a, b), received: [c] };
  assert.equal(editorSpot({ kind: "wish", list: shown, wish: a, added: 0 }, shown), "wishes");
  assert.equal(editorSpot({ kind: "remove-received", list: shown, wish: c }, shown), "received");
});

test("a wish's form stays with the wishes of the list shown when its wish has gone from them", () => {
  const editing = list(1, a, b);
  assert.equal(editorSpot({ kind: "wish", list: editing, wish: a, added: 0 }, list(2, b)), "wishes");
  assert.equal(editorSpot({ kind: "wish", list: editing, wish: a, added: 0 }, { ...list(2, b), received: [a] }), "wishes");
});

test("a removal from Received moves to the top once Received no longer holds its wish", () => {
  const editing = { ...list(1, a), received: [c] };
  assert.equal(editorSpot({ kind: "remove-received", list: editing, wish: c }, list(2, a)), "top");
  assert.equal(editorSpot({ kind: "remove-received", list: editing, wish: c }, list(2, a, c)), "top");
});

test("an editor whose list isn't the one shown, or that changes the whole list or adds a wish, sits at the top", () => {
  const editing = list(1, a);
  const other = { ...list(1, a), id: "2".repeat(32) };
  assert.equal(editorSpot({ kind: "wish", list: editing, wish: a, added: 0 }, other), "top");
  assert.equal(editorSpot({ kind: "wish", list: editing, wish: a, added: 0 }, undefined), "top");
  assert.equal(editorSpot({ kind: "wish", list: editing, wish: { id: c.id, title: "" }, added: 0 }, editing), "top");
  for (const kind of ["list", "notes", "links", "remove-list"] as const) {
    assert.equal(editorSpot({ kind, list: editing }, editing), "top", kind);
  }
});

test("a form with fields is a draft, and a removal the page asks about is not, however the form came to ask", () => {
  const saved = { ...list(1, a, b), received: [c] };
  for (const kind of ["list", "notes", "links"] as const) {
    assert.equal(isDraft({ kind, list: saved }), true, kind);
  }
  assert.equal(isDraft({ kind: "wish", list: saved, wish: { id: newWish, title: "" }, added: 0 }), true);
  assert.equal(isDraft({ kind: "wish", list: saved, wish: a, added: 0 }), true);
  assert.equal(isDraft({ kind: "wish", list: saved, wish: { ...a, title: "Typed" }, added: 0, removing: true }), false);
  assert.equal(isDraft({ kind: "wish", list: saved, wish: a, added: 0, removing: false }), true);
  assert.equal(isDraft({ kind: "remove-list", list: saved }), false);
  assert.equal(isDraft({ kind: "remove-received", list: saved, wish: c }), false);
});

test("every removal says it can’t be undone, names what goes and offers to keep it", () => {
  const removals: Edit[] = [
    { kind: "remove-list", list: list(1, a) },
    { kind: "remove-wish", list: list(1, a), wish: a },
    { kind: "remove-received", list: list(1), wish: a },
  ];
  for (const edit of removals) {
    assert.ok(isRemoval(edit));
    const words = removalWords(edit);
    assert.match(words.question, /This can’t be undone\.$/);
    assert.match(words.question, edit.kind === "remove-list" ? /Robin/ : /“A”/);
    assert.match(words.keep, /^Keep /);
    assert.match(words.confirm, /^Remove /);
  }
  assert.equal(isRemoval({ kind: "notes", list: list(1) }), false);
});

test("a managed list's header names its other editors, Craig first for anyone else", () => {
  const line = (canManage: boolean, unnamed: number, ...names: string[]) => editorsLine({ names, unnamed }, canManage);
  assert.equal(line(true, 0), "");
  assert.equal(line(true, 0, "Mom"), "Also edited by Mom");
  assert.equal(line(true, 0, "Mom", "Grandma"), "Also edited by Mom and Grandma");
  assert.equal(line(true, 1), "Also edited by 1 other person");
  assert.equal(line(false, 0), "Also edited by Craig");
  assert.equal(line(false, 0, "Grandma"), "Also edited by Craig and Grandma");
  assert.equal(line(false, 2, "Grandma"), "Also edited by Craig, Grandma, and 2 other people");
});

test("a saved list keeps the editors the page had until an answer names others", () => {
  const other = { ...list(1, a), id: "2".repeat(32) };
  const mom = { names: ["Mom"], unnamed: 0 };
  const lists = [{ ...list(3, a), editors: mom }, other];
  const after = (...saved: WishList[]) => withSaved(lists, saved);

  const moved = after(list(4), { ...other, revision: 2, wishes: [a, b] });
  assert.deepEqual(moved.map(({ revision, wishes, editors }) => ({ revision, titles: titles({ ...other, wishes }), editors })), [
    { revision: 4, titles: "", editors: mom },
    { revision: 2, titles: "A B", editors: undefined },
  ]);
  assert.deepEqual(after({ ...list(4, a), editors: { names: [], unnamed: 0 } })[0].editors, { names: [], unnamed: 0 });
  assert.equal(after({ ...list(4, a), editable: false })[0].editors, undefined);
  assert.equal(after({ ...list(1), id: "3".repeat(32) }).length, 3);
});
