import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { addMissingScheme, loadEditors, loadFamily, loadShared, moveWishToList, normalizeLinks, readQuantity, saveList, saveProblem, setEditors, setHold, setPurchase, setReceived, setShare, setSharedPurchase, shareURL, tokenFrom, type ListInput, type Problem } from "./api.ts";

const list: ListInput = {
  id: "11111111111111111111111111111111",
  kind: "personal",
  name: "Robin",
  notes: "",
  links: [],
  revision: 1,
  wishes: [{ id: "22222222222222222222222222222222", title: "Watercolor set" }],
};
const wish = list.wishes[0];
const token = "ab".repeat(32);

function server(t: TestContext, answer: unknown, status = 200) {
  const sent: { path: string; method?: string; credentials?: string; body: unknown }[] = [];
  t.mock.method(globalThis, "fetch", async (path: string, { method, credentials, body }: RequestInit) => {
    sent.push({ path, method, credentials, body: typeof body === "string" ? JSON.parse(body) : undefined });
    return Response.json(answer, { status });
  });
  return sent;
}

test("saving a wish omits blank optional fields from the request", async (t) => {
  const sent = server(t, { ...list, editable: true, revision: 2 });
  const result = await saveList({ ...list, wishes: [{ ...wish, url: "", notes: "", occasion: "  ", category: "" }] });
  assert.equal(result.kind, "ok");
  assert.deepEqual(sent, [{ path: "/api/wish/lists", method: "PUT", credentials: "same-origin", body: list }]);
});

test("saving trims tags and sends only what an editor can change", async (t) => {
  const sent = server(t, { ...list, editable: true, revision: 2 });
  const shopped = {
    ...list,
    editable: true,
    share: { token, showNotes: true, showListNotes: false },
    received: [{ id: "3".repeat(32), title: "Already received" }],
    wishes: [{ ...wish, occasion: " Birthday ", priority: "high" as const, category: " Books", budget: "25-49" as const, purchase: { purchased: true, total: 1, yours: 1 }, addedAt: new Date(Date.UTC(2026, 11, 7, 20, 38, 18)) }],
  };
  await saveList(shopped);
  assert.deepEqual(sent[0].body, {
    ...list,
    wishes: [{ ...wish, occasion: "Birthday", priority: "high", category: "Books", budget: "25-49" }],
  });
});

test("the page offers Whose wish? only when the site says so", async (t) => {
  for (const [answer, shown] of [[{ game: true }, true], [{ game: false }, false], [{}, false]] as const) {
    server(t, { lists: [], can_manage: false, ...answer });
    const result = await loadFamily();
    assert.equal(result.kind, "ok");
    assert.equal(result.value.game, shown);
  }
});

test("a missing or unusable link leaves the wish available to read", async (t) => {
  server(t, { lists: [{ ...list, editable: true, wishes: [{ ...wish, url: "", notes: "A small one" }] }], can_manage: false });
  const result = await loadFamily();
  assert.equal(result.kind, "ok");
  assert.equal(result.value.lists[0].wishes[0].title, "Watercolor set");
  assert.equal(result.value.lists[0].wishes[0].notes, "A small one");
  assert.equal(result.value.lists[0].wishes[0].url, undefined);
});

test("a wish keeps its picture only when it is an https address with no user info", async (t) => {
  const pictures = [
    "https://images.shop.example/kite.jpg",
    "http://images.shop.example/kite.jpg",
    "https://someone:secret@images.shop.example/kite.jpg",
    "javascript:alert(1)",
    "//images.shop.example/kite.jpg",
    "",
    42,
    undefined,
  ];
  server(t, { name: "Robin", wishes: pictures.map((image, i) => ({ id: String(i).repeat(32), title: "A wish", image })) });
  const result = await loadShared(token);
  assert.equal(result.kind, "ok");
  assert.deepEqual(
    result.value.wishes.map((item) => item.image),
    ["https://images.shop.example/kite.jpg", undefined, undefined, undefined, undefined, undefined, undefined, undefined],
  );
});

test("saving never sends a picture, and asks to remove one only when the editor did", async (t) => {
  const sent = server(t, { ...list, editable: true, revision: 2 });
  const image = "https://images.shop.example/kite.jpg";
  const other = { id: "33333333333333333333333333333333", title: "Kite" };
  await saveList({ ...list, wishes: [{ ...wish, image, removeImage: true }, { ...other, image, removeImage: false }] });
  assert.deepEqual(sent[0].body, { ...list, wishes: [{ ...wish, remove_image: true }, other] });
});

test("when a wish was added reads as a date, for the family and through a link, and not for a received wish", async (t) => {
  const added = { ...wish, added_at: "2026-12-07T20:38:18Z" };
  const when = Date.UTC(2026, 11, 7, 20, 38, 18);
  server(t, { lists: [{ ...list, editable: true, wishes: [added], received: [{ ...added, id: "3".repeat(32) }] }], can_manage: false });
  const family = await loadFamily();
  assert.equal(family.kind === "ok" && family.value.lists[0].wishes[0].addedAt?.getTime(), when);
  assert.equal(family.kind === "ok" && "addedAt" in family.value.lists[0].received[0], false);
  t.mock.restoreAll();
  server(t, { name: "Robin", wishes: [added] });
  const shared = await loadShared(token);
  assert.equal(shared.kind === "ok" && shared.value.wishes[0].addedAt?.getTime(), when);
});

test("a missing or unusable added date leaves the wish available to read, undated", async (t) => {
  for (const addedAt of [undefined, null, "", "not a date", 1765139898]) {
    server(t, { name: "Robin", wishes: [{ ...wish, quantity: 3, added_at: addedAt }] });
    const result = await loadShared(token);
    assert.equal(result.kind, "ok", String(addedAt));
    assert.equal(result.kind === "ok" && result.value.wishes[0].title, "Watercolor set");
    assert.equal(result.kind === "ok" && result.value.wishes[0].quantity, 3);
    assert.equal(result.kind === "ok" && result.value.wishes[0].addedAt, undefined, String(addedAt));
    t.mock.restoreAll();
  }
});

test("a wish's purchases read as the total and the shopper's own, and a recipient gets none", async (t) => {
  const wishes = [
    { quantity: undefined, purchase: { purchased: false, can_undo: false, total: 0, yours: 0 } },
    { quantity: undefined, purchase: { purchased: true, can_undo: true, total: 1, yours: 1 } },
    { quantity: 3, purchase: { purchased: false, can_undo: true, total: 2, yours: 1 } },
    { quantity: 2, purchase: { purchased: true, can_undo: false, total: 3, yours: 0 } },
    { quantity: 4, purchase: undefined },
    { quantity: undefined, purchase: { purchased: true, can_undo: true } },
    { quantity: undefined, purchase: { purchased: false, can_undo: false } },
  ];
  server(t, { name: "Robin", wishes: wishes.map((item, i) => ({ id: String(i).repeat(32), title: "A wish", ...item })) });
  const result = await loadShared(token);
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value.wishes.map(({ quantity, purchase }) => ({ quantity, purchase })), [
    { quantity: 1, purchase: { purchased: false, total: 0, yours: 0 } },
    { quantity: 1, purchase: { purchased: true, total: 1, yours: 1 } },
    { quantity: 3, purchase: { purchased: false, total: 2, yours: 1 } },
    { quantity: 2, purchase: { purchased: true, total: 3, yours: 0 } },
    { quantity: 4, purchase: undefined },
    { quantity: 1, purchase: { purchased: true, total: 1, yours: 1 } },
    { quantity: 1, purchase: { purchased: false, total: 0, yours: 0 } },
  ]);
});

test("an answer with an unreadable quantity, purchase mark or share link is refused", async (t) => {
  for (const bad of [
    { ...list, editable: true, wishes: [{ ...wish, purchase: { purchased: true, can_undo: true, total: 1 } }] },
    { ...list, editable: true, wishes: [{ ...wish, purchase: { purchased: false, can_undo: true } }] },
    { ...list, editable: true, wishes: [{ ...wish, purchase: { purchased: true, can_undo: false, total: 1, yours: 1 } }] },
    { ...list, editable: true, wishes: [{ ...wish, purchase: { purchased: false, can_undo: true, total: 1, yours: 2 } }] },
    { ...list, editable: true, wishes: [{ ...wish, purchase: { purchased: false, can_undo: false, total: -1, yours: 0 } }] },
    { ...list, editable: true, wishes: [{ ...wish, purchase: { purchased: true, can_undo: false, total: 11, yours: 0 } }] },
    { ...list, editable: true, wishes: [{ ...wish, quantity: 0 }] },
    { ...list, editable: true, wishes: [{ ...wish, quantity: 11 }] },
    { ...list, editable: true, wishes: [{ ...wish, quantity: 1.5 }] },
    { ...list, editable: true, wishes: [{ ...wish, quantity: "3" }] },
    { ...list, editable: true, share: { token: "short", show_notes: false } },
    { ...list, editable: true, share: { token, show_notes: false, show_list_notes: "yes" } },
    { ...list, editable: true, notes: 7 },
  ]) {
    server(t, bad);
    const result = await setPurchase(list.id, wish.id, { purchased: true });
    assert.equal(result.kind === "problem" && result.code, "unavailable");
    t.mock.restoreAll();
  }
});

test("a quantity of one is sent when the editor chooses it", async (t) => {
  const sent = server(t, { ...list, editable: true, revision: 2 });
  await saveList({ ...list, wishes: [{ ...wish, quantity: 1 }, { id: "3".repeat(32), title: "Socks", quantity: 3 }] });
  assert.deepEqual(sent[0].body, { ...list, wishes: [{ ...wish, quantity: 1 }, { id: "3".repeat(32), title: "Socks", quantity: 3 }] });
});

test("a purchase sends either purchased or the shopper's count", async (t) => {
  const sent = server(t, { ...list, editable: true });
  await setPurchase(list.id, wish.id, { purchased: true });
  await setPurchase(list.id, wish.id, { quantity: 2 });
  await setPurchase(list.id, wish.id, { quantity: 0 });
  assert.deepEqual(sent.map(({ body }) => body), [
    { id: list.id, wish_id: wish.id, purchased: true },
    { id: list.id, wish_id: wish.id, quantity: 2 },
    { id: list.id, wish_id: wish.id, quantity: 0 },
  ]);
});

test("share changes send the revision they were made against and both notes settings", async (t) => {
  const sent = server(t, { ...list, revision: 8, editable: true, share: { token, show_notes: true, show_list_notes: false } });
  const result = await setShare({ ...list, revision: 7 }, "update", { showNotes: true, showListNotes: false });
  assert.deepEqual(sent, [{
    path: "/api/wish/share",
    method: "POST",
    credentials: "same-origin",
    body: { id: list.id, kind: "personal", revision: 7, action: "update", show_notes: true, show_list_notes: false },
  }]);
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value.share, { token, showNotes: true, showListNotes: false });
});

test("list notes are sent with every save, trimmed, and as empty text to clear them", async (t) => {
  const sent = server(t, { ...list, editable: true, revision: 2 });
  await saveList({ ...list, notes: "  Shirt M\nShoes 7 \n" });
  await saveList({ ...list, notes: "   " });
  assert.deepEqual(sent.map(({ body }) => (body as { notes: unknown }).notes), ["Shirt M\nShoes 7", ""]);
});

test("list notes read back as text, and as none when an answer leaves them out", async (t) => {
  const { wishes, ...rest } = list;
  server(t, { lists: [{ ...rest, notes: undefined, editable: true, wishes }, { ...list, id: "3".repeat(32), notes: "Size 2T", editable: false }], can_manage: false });
  const family = await loadFamily();
  assert.equal(family.kind, "ok");
  assert.deepEqual(family.value.lists.map((entry) => entry.notes), ["", "Size 2T"]);
  t.mock.restoreAll();
  server(t, { name: "Robin", notes: "Size 2T", wishes: [] });
  const shared = await loadShared(token);
  assert.equal(shared.kind === "ok" && shared.value.notes, "Size 2T");
  t.mock.restoreAll();
  server(t, { name: "Robin", wishes: [] });
  const hidden = await loadShared(token);
  assert.equal(hidden.kind === "ok" && hidden.value.notes, "");
});

test("external wish lists are sent with every save, trimmed, without blanks or repeats", async (t) => {
  const sent = server(t, { ...list, editable: true, revision: 2 });
  await saveList({ ...list, links: [" https://www.amazon.com/hz/wishlist/ls/EXAMPLE123\n", "", "  ", "https://lists.shop.example/two", "https://www.amazon.com/hz/wishlist/ls/EXAMPLE123"] });
  await saveList({ ...list, links: [] });
  assert.deepEqual(sent.map(({ body }) => (body as { links: unknown }).links), [
    ["https://www.amazon.com/hz/wishlist/ls/EXAMPLE123", "https://lists.shop.example/two"],
    [],
  ]);
});

test("a web address typed without its scheme gains https://", () => {
  for (const [typed, link] of [
    ["www.shop.example/x", "https://www.shop.example/x"],
    ["shop.example/x", "https://shop.example/x"],
    ["  shop.example/gifts?for=robin#top ", "https://shop.example/gifts?for=robin#top"],
    ["Shop.Example", "https://Shop.Example"],
    ["lists.shop.example:8443/two", "https://lists.shop.example:8443/two"],
    ["über.example/spielzeug", "https://über.example/spielzeug"],
  ]) {
    assert.equal(addMissingScheme(typed), link, typed);
  }
});

test("anything that is not a web address missing its scheme comes back as it was", () => {
  for (const typed of [
    "",
    "   ",
    "https://shop.example/x",
    "HTTP://shop.example/x",
    "ftp://shop.example/x",
    "mailto:robin@shop.example",
    "robin@shop.example",
    "//shop.example/x",
    "a wooden train",
    "shop example/x",
    "localhost/x",
    "3.14",
    "e.g.",
    "shop.example.",
  ]) {
    assert.equal(addMissingScheme(typed), typed, JSON.stringify(typed));
  }
});

test("normalizing links keeps the first of each in order", () => {
  assert.deepEqual(normalizeLinks(["b ", "a", " b", "", "c"]), ["b", "a", "c"]);
  assert.deepEqual(normalizeLinks([]), []);
});

test("external wish lists read back for the family and through a link, and as none when an answer leaves them out", async (t) => {
  const links = ["https://www.amazon.com/hz/wishlist/ls/EXAMPLE123", "https://lists.shop.example/two"];
  const { links: _, ...without } = list;
  server(t, { lists: [{ ...without, editable: true }, { ...list, id: "3".repeat(32), links, editable: false }], can_manage: false });
  const family = await loadFamily();
  assert.equal(family.kind, "ok");
  assert.deepEqual(family.value.lists.map((entry) => entry.links), [[], links]);
  t.mock.restoreAll();
  server(t, { name: "Robin", links, wishes: [] });
  const shared = await loadShared(token);
  assert.deepEqual(shared.kind === "ok" && shared.value.links, links);
  t.mock.restoreAll();
  server(t, { name: "Robin", wishes: [] });
  const none = await loadShared(token);
  assert.deepEqual(none.kind === "ok" && none.value.links, []);
});

test("an external wish list that isn't a web address is left out", async (t) => {
  server(t, { name: "Robin", links: ["javascript:alert(1)", "https://someone:secret@shop.example/list", "www.amazon.com", "https://lists.shop.example/two"], wishes: [] });
  const shared = await loadShared(token);
  assert.deepEqual(shared.kind === "ok" && shared.value.links, ["https://lists.shop.example/two"]);
});

test("an answer whose external wish lists aren't a list of text is refused", async (t) => {
  for (const links of ["https://lists.shop.example/two", [7], [null], { url: "https://lists.shop.example/two" }, null]) {
    server(t, { lists: [{ ...list, editable: true, links }], can_manage: false });
    const family = await loadFamily();
    assert.equal(family.kind === "problem" && family.code, "unavailable", JSON.stringify(links));
    t.mock.restoreAll();
    server(t, { name: "Robin", links, wishes: [] });
    const shared = await loadShared(token);
    assert.equal(shared.kind === "problem" && shared.code, "unavailable", JSON.stringify(links));
    t.mock.restoreAll();
  }
});

test("a share link without a list notes setting keeps list notes hidden", async (t) => {
  server(t, { ...list, editable: true, share: { token, show_notes: true } });
  const result = await setPurchase(list.id, wish.id, { purchased: true });
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value.share, { token, showNotes: true, showListNotes: false });
});

test("receiving a wish keeps list notes and the desired quantity but drops purchase information", async (t) => {
  const sent = server(t, {
    ...list, notes: "Size M", revision: 2, editable: true, wishes: [],
    received: [{ ...wish, notes: "Keep this", quantity: 3, purchase: { purchased: false, can_undo: true, total: 2, yours: 1 } }],
  });
  const result = await setReceived(list, wish.id, "receive");
  assert.deepEqual(sent, [{
    path: "/api/wish/received", method: "POST", credentials: "same-origin",
    body: { id: list.id, kind: "personal", revision: 1, wish_id: wish.id, action: "receive" },
  }]);
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value.wishes, []);
  assert.equal(result.value.notes, "Size M");
  assert.equal(result.value.received[0].notes, "Keep this");
  assert.equal(result.value.received[0].quantity, 3);
  assert.equal("purchase" in result.value.received[0], false);
});

test("a move sends both saved lists and the wish, and reads both lists back from one answer", async (t) => {
  const managed = { ...list, id: "3".repeat(32), kind: "managed" as const, name: "Sam", revision: 4, notes: "Size 2T", wishes: [] };
  const moved = { ...wish, notes: "A small one", quantity: 2, purchase: { purchased: false, can_undo: false, total: 0, yours: 0 } };
  const sent = server(t, {
    source: { ...list, revision: 2, editable: true, wishes: [] },
    destination: { ...managed, revision: 5, editable: true, wishes: [moved] },
  });
  const source = { ...list, editable: true, received: [] };
  const result = await moveWishToList(source, managed, wish.id);
  assert.deepEqual(sent, [{
    path: "/api/wish/move", method: "POST", credentials: "same-origin",
    body: {
      source: { id: list.id, kind: "personal", revision: 1 },
      destination: { id: managed.id, kind: "managed", revision: 4 },
      wish_id: wish.id,
    },
  }]);
  assert.equal(result.kind, "ok");
  assert.deepEqual([result.value.source.revision, result.value.source.wishes], [2, []]);
  assert.equal(result.value.destination.revision, 5);
  assert.equal(result.value.destination.notes, "Size 2T");
  assert.deepEqual(result.value.destination.wishes.map(({ id, notes, quantity }) => ({ id, notes, quantity })), [{ id: wish.id, notes: "A small one", quantity: 2 }]);
});

test("a move's answer missing either list is refused, and a refused move keeps its code", async (t) => {
  const answered = { ...list, revision: 2, editable: true };
  const target = { ...list, id: "3".repeat(32), kind: "managed" as const };
  for (const answer of [
    { source: answered },
    { destination: answered },
    { source: answered, destination: answered },
    { source: answered, destination: { ...answered, id: "4".repeat(32) } },
    { source: answered, destination: { name: "Sam" } },
    answered,
  ]) {
    t.mock.restoreAll();
    server(t, answer);
    assert.equal((await moveWishToList(list, target, wish.id)).kind, "problem", JSON.stringify(Object.keys(answer)));
  }
  for (const code of ["list_full", "wish_on_list", "conflict"]) {
    t.mock.restoreAll();
    server(t, { code, message: "No." }, 409);
    const result = await moveWishToList(list, target, wish.id);
    assert.equal(result.kind === "problem" && result.code, code);
  }
});

test("the family view only reads received wishes for editors", async (t) => {
  server(t, { can_manage: false, lists: [
    { ...list, editable: true },
    { ...list, id: "3".repeat(32), editable: false, received: [wish] },
  ] });
  const result = await loadFamily();
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value.lists.map((item) => item.received), [[], []]);
});

test("a shared list's token travels in the request body and never in its address", async (t) => {
  const sent = server(t, { name: "Robin", wishes: [] });
  await loadShared(token);
  await setSharedPurchase(token, wish.id, { purchased: false });
  assert.deepEqual(sent, [
    { path: "/api/wish/shared", method: "POST", credentials: "same-origin", body: { token } },
    { path: "/api/wish/shared/purchase", method: "POST", credentials: "same-origin", body: { token, wish_id: wish.id, purchased: false } },
  ]);
});

test("a refusal keeps its code", async (t) => {
  server(t, { code: "already_purchased", message: "taken" }, 409);
  const result = await setSharedPurchase(token, wish.id, { purchased: true });
  assert.equal(result.kind === "problem" && result.code, "already_purchased");
});

test("an unreachable site says so in a sentence", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  const result = await saveList(list);
  assert.deepEqual(result, { kind: "problem", code: "unavailable", message: "We couldn’t reach Wish Lists. Try again." });
});

test("a save problem reads as a sentence", () => {
  const said = (code: string, message: string) => saveProblem({ kind: "problem", code, message } satisfies Problem).message;
  assert.equal(said("not_editable", "you can't change this list"), "You can’t edit this list anymore.");
  assert.equal(said("unavailable", "the change couldn't be made"), "Wish Lists aren’t available right now. Try again in a moment.");
  assert.equal(said("bad_request", "give each wish a title of at most 120 characters"), "Give each wish a title of at most 120 characters.");
  assert.equal(said("bad_request", "a wish's notes hold at most 500 characters"), "A wish’s notes hold at most 500 characters.");
  assert.equal(said("full", "This list already has 50 active wishes."), "This list already has 50 active wishes.");
  assert.equal(said("bad_request", "  "), "We couldn’t save that. Try again.");
  assert.equal(saveProblem({ kind: "problem", code: "cross_site", message: "x" }).code, "cross_site");
});

test("a share link keeps its token in the fragment and reads back from it", () => {
  const url = new URL(shareURL("https://lobby.example", token));
  assert.equal(url.pathname + url.search, "/wish/shared");
  assert.equal(tokenFrom(url.hash), token);
  for (const hash of ["", "#", "#short", `#${token}0`, `#${token.toUpperCase()}`, `#token=${token}`]) assert.equal(tokenFrom(hash), null);
});

test("quantity defaults to one and accepts whole numbers from one to ten", () => {
  for (const [entered, quantity] of [[null, 1], ["", 1], ["1", 1], ["10", 10], [" 3 ", 3], ["03", 3]] as const) assert.equal(readQuantity(entered), quantity);
  for (const entered of ["0", "11", "1.5", "-2", "1e1", "three"]) assert.equal(readQuantity(entered), 0, entered);
});

test("a wish's holds read as how many units are held and when the reader's own hold ends", async (t) => {
  const ends = "2026-12-11T09:00:00Z";
  const wishes = [
    { quantity: undefined, purchase: { purchased: false, can_undo: false, total: 0, yours: 0, held: 1 } },
    { quantity: 3, purchase: { purchased: false, can_undo: true, total: 1, yours: 1, held: 2, hold_ends: ends } },
    { quantity: undefined, purchase: { purchased: false, can_undo: false } },
  ];
  server(t, { name: "Robin", wishes: wishes.map((item, i) => ({ id: String(i).repeat(32), title: "A wish", ...item })) });
  const result = await loadShared(token);
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value.wishes.map(({ quantity, purchase }) => ({ quantity, purchase })), [
    { quantity: 1, purchase: { purchased: false, total: 0, yours: 0, held: 1 } },
    { quantity: 3, purchase: { purchased: false, total: 1, yours: 1, held: 2, holdEnds: new Date(ends) } },
    { quantity: 1, purchase: { purchased: false, total: 0, yours: 0 } },
  ]);
});

test("an answer with an unreadable hold is refused", async (t) => {
  const marks = { purchased: false, can_undo: false, total: 0, yours: 0 };
  for (const bad of [
    { ...marks, held: 0 },
    { ...marks, held: 11 },
    { ...marks, held: 1.5 },
    { ...marks, held: "1" },
    { ...marks, hold_ends: "2026-12-11T09:00:00Z" },
    { ...marks, held: 1, hold_ends: "soon" },
    { ...marks, held: 1, hold_ends: 1765443600 },
  ]) {
    server(t, { ...list, editable: true, wishes: [{ ...wish, purchase: bad }] });
    const result = await setPurchase(list.id, wish.id, { purchased: true });
    assert.equal(result.kind === "problem" && result.code, "unavailable", JSON.stringify(bad));
    t.mock.restoreAll();
  }
});

test("a hold sends the list, the wish and whether to reserve or release", async (t) => {
  const sent = server(t, { ...list, editable: true });
  await setHold(list.id, wish.id, "reserve");
  await setHold(list.id, wish.id, "release");
  assert.deepEqual(sent.map(({ path, method, credentials, body }) => ({ path, method, credentials, body })), [
    { path: "/api/wish/hold", method: "POST", credentials: "same-origin", body: { id: list.id, wish_id: wish.id, action: "reserve" } },
    { path: "/api/wish/hold", method: "POST", credentials: "same-origin", body: { id: list.id, wish_id: wish.id, action: "release" } },
  ]);
});

test("a managed list's editors read as names and how many have none, for its editors alone", async (t) => {
  const managed = { ...list, kind: "managed", editable: true };
  server(t, {
    lists: [
      { ...managed, editors: { names: ["Mom", "Grandma"], unnamed: 1 } },
      { ...managed, id: "3".repeat(32), editors: { names: [] } },
      { ...managed, id: "4".repeat(32), editable: false, editors: { names: ["Mom"] } },
      { ...managed, id: "5".repeat(32), kind: "personal", editors: { names: ["Mom"] } },
    ],
    can_manage: false,
  });
  const result = await loadFamily();
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value.lists.map((each) => each.editors), [{ names: ["Mom", "Grandma"], unnamed: 1 }, { names: [], unnamed: 0 }, undefined, undefined]);
});

test("an answer with unreadable editors is refused", async (t) => {
  for (const editors of [null, "Mom", {}, { names: "Mom" }, { names: [1] }, { names: ["Mom"], unnamed: -1 }, { names: ["Mom"], unnamed: "1" }]) {
    server(t, { lists: [{ ...list, kind: "managed", editable: true, editors }], can_manage: true });
    assert.equal((await loadFamily()).kind, "problem", JSON.stringify(editors));
    t.mock.restoreAll();
  }
});

test("who can edit one list is asked by its id and reads back with the revision to save at", async (t) => {
  const members = [{ email: "mom@example.test", name: "Mom", assigned: true }, { email: "aunt@example.test", assigned: false }];
  const sent = server(t, { revision: 4, members });
  const result = await loadEditors(list.id);
  assert.deepEqual(sent.map(({ path, method }) => ({ path, method })), [{ path: `/api/wish/editors?id=${list.id}`, method: undefined }]);
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value, { revision: 4, members: [members[0], { ...members[1], name: undefined }] });
});

test("an answer about who can edit that can't be read is refused", async (t) => {
  const member = { email: "mom@example.test", assigned: true };
  for (const answer of [null, {}, { members: [member] }, { revision: 0, members: [member] }, { revision: 1, members: member }, { revision: 1, members: [member, { email: "aunt@example.test" }] }, { revision: 1, members: [{ assigned: true }] }]) {
    server(t, answer);
    assert.equal((await loadEditors(list.id)).kind, "problem", JSON.stringify(answer));
    t.mock.restoreAll();
  }
});

test("a change to the editors sends all of them at the revision read, and none to clear them", async (t) => {
  const sent = server(t, { ...list, kind: "managed", editable: true, revision: 5, editors: { names: ["Mom"] } });
  const result = await setEditors(list.id, 4, ["mom@example.test"]);
  assert.equal(result.kind === "ok" && result.value.revision, 5);
  assert.deepEqual(result.kind === "ok" && result.value.editors, { names: ["Mom"], unnamed: 0 });
  await setEditors(list.id, 5, []);
  assert.deepEqual(sent, [["mom@example.test"], []].map((emails, i) => ({
    path: "/api/wish/editors", method: "POST", credentials: "same-origin", body: { id: list.id, revision: 4 + i, emails },
  })));
});
