import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { loadFamily, loadShared, saveList, setPurchase, setShare, setSharedPurchase, shareURL, tokenFrom, type ListInput } from "./api.ts";

const list: ListInput = {
  id: "11111111111111111111111111111111",
  kind: "personal",
  name: "Robin",
  notes: "",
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
    wishes: [{ ...wish, occasion: " Birthday ", priority: "high" as const, category: " Books", budget: "25-49" as const, purchase: "yours" as const }],
  };
  await saveList(shopped);
  assert.deepEqual(sent[0].body, {
    ...list,
    wishes: [{ ...wish, occasion: "Birthday", priority: "high", category: "Books", budget: "25-49" }],
  });
});

test("a missing or unusable link leaves the wish available to read", async (t) => {
  server(t, { lists: [{ ...list, editable: true, wishes: [{ ...wish, url: "", notes: "A small one" }] }], can_manage: false });
  const result = await loadFamily();
  assert.equal(result.kind, "ok");
  assert.equal(result.value.lists[0].wishes[0].title, "Watercolor set");
  assert.equal(result.value.lists[0].wishes[0].notes, "A small one");
  assert.equal(result.value.lists[0].wishes[0].url, undefined);
});

test("a purchase mark reads as available, the shopper's own, or someone else's, and a recipient gets none", async (t) => {
  const purchases = [
    { purchased: false, can_undo: false },
    { purchased: true, can_undo: true },
    { purchased: true, can_undo: false },
    undefined,
  ];
  server(t, { name: "Robin", wishes: purchases.map((purchase, i) => ({ id: String(i).repeat(32), title: "A wish", purchase })) });
  const result = await loadShared(token);
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value.wishes.map((item) => item.purchase), ["available", "yours", "taken", undefined]);
});

test("an answer with an unreadable purchase mark or share link is refused", async (t) => {
  for (const bad of [
    { ...list, editable: true, wishes: [{ ...wish, purchase: { purchased: true } }] },
    { ...list, editable: true, share: { token: "short", show_notes: false } },
    { ...list, editable: true, share: { token, show_notes: false, show_list_notes: "yes" } },
    { ...list, editable: true, notes: 7 },
  ]) {
    server(t, bad);
    const result = await setPurchase(list.id, wish.id, true);
    assert.equal(result.kind === "problem" && result.code, "unavailable");
    t.mock.restoreAll();
  }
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

test("a share link without a list notes setting keeps list notes hidden", async (t) => {
  server(t, { ...list, editable: true, share: { token, show_notes: true } });
  const result = await setPurchase(list.id, wish.id, true);
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value.share, { token, showNotes: true, showListNotes: false });
});

test("a shared list's token travels in the request body and never in its address", async (t) => {
  const sent = server(t, { name: "Robin", wishes: [] });
  await loadShared(token);
  await setSharedPurchase(token, wish.id, false);
  assert.deepEqual(sent, [
    { path: "/api/wish/shared", method: "POST", credentials: "same-origin", body: { token } },
    { path: "/api/wish/shared/purchase", method: "POST", credentials: "same-origin", body: { token, wish_id: wish.id, purchased: false } },
  ]);
});

test("a refusal keeps its code", async (t) => {
  server(t, { code: "already_purchased", message: "taken" }, 409);
  const result = await setSharedPurchase(token, wish.id, true);
  assert.equal(result.kind === "problem" && result.code, "already_purchased");
});

test("a share link keeps its token in the fragment and reads back from it", () => {
  const url = new URL(shareURL("https://lobby.example", token));
  assert.equal(url.pathname + url.search, "/wish/shared");
  assert.equal(tokenFrom(url.hash), token);
  for (const hash of ["", "#", "#short", `#${token}0`, `#${token.toUpperCase()}`, `#token=${token}`]) assert.equal(tokenFrom(hash), null);
});
