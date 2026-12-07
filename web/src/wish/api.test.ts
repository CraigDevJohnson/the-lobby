import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { loadFamily, loadShared, saveList, setPurchase, setReceived, setShare, setSharedPurchase, shareURL, tokenFrom, type ListInput } from "./api.ts";

const list: ListInput = {
  id: "11111111111111111111111111111111",
  kind: "personal",
  name: "Robin",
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
    share: { token, showNotes: true },
    received: [{ id: "3".repeat(32), title: "Already received" }],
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
  ]) {
    server(t, bad);
    const result = await setPurchase(list.id, wish.id, true);
    assert.equal(result.kind === "problem" && result.code, "unavailable");
    t.mock.restoreAll();
  }
});

test("share changes send the revision they were made against", async (t) => {
  const sent = server(t, { ...list, revision: 8, editable: true, share: { token, show_notes: true } });
  const result = await setShare({ ...list, revision: 7 }, "update", true);
  assert.deepEqual(sent, [{
    path: "/api/wish/share",
    method: "POST",
    credentials: "same-origin",
    body: { id: list.id, kind: "personal", revision: 7, action: "update", show_notes: true },
  }]);
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value.share, { token, showNotes: true });
});

test("receiving a wish uses the list revision and returns it without purchase information", async (t) => {
  const sent = server(t, {
    ...list, revision: 2, editable: true, wishes: [],
    received: [{ ...wish, notes: "Keep this", purchase: { purchased: true, can_undo: true } }],
  });
  const result = await setReceived(list, wish.id, "receive");
  assert.deepEqual(sent, [{
    path: "/api/wish/received", method: "POST", credentials: "same-origin",
    body: { id: list.id, kind: "personal", revision: 1, wish_id: wish.id, action: "receive" },
  }]);
  assert.equal(result.kind, "ok");
  assert.deepEqual(result.value.wishes, []);
  assert.equal(result.value.received[0].notes, "Keep this");
  assert.equal("purchase" in result.value.received[0], false);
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
