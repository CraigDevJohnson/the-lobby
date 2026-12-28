import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { act, createElement } from "react";
import { runnerImport } from "vite";

// As much of a document as React needs to draw the page in. Node has none.
class FakeNode extends EventTarget {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  style = { setProperty() {} };
  namespaceURI = "http://www.w3.org/1999/xhtml";
  nodeType: number;
  nodeName: string;
  nodeValue: string;
  constructor(nodeType: number, nodeName: string, nodeValue = "") {
    super();
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.nodeValue = nodeValue;
  }
  get tagName() {
    return this.nodeName;
  }
  get ownerDocument() {
    return document;
  }
  get textContent(): string {
    return this.nodeValue + this.childNodes.map((child) => child.textContent).join("");
  }
  set textContent(text: string) {
    this.childNodes = text ? [new FakeNode(3, "#text", text)] : [];
  }
  setAttribute() {}
  removeAttribute() {}
  querySelector() {
    return null;
  }
  closest() {
    return null;
  }
  insertBefore(child: FakeNode, before: FakeNode | null) {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, child);
  }
  appendChild(child: FakeNode) {
    this.insertBefore(child, null);
  }
  removeChild(child: FakeNode) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    child.parentNode = null;
  }
}

// Opens the page the site sends at /vip, with what /api/me answers there.
// loads is every address the page tried to load, which a real browser would
// have asked the site for.
async function openVipLobby(t: TestContext, address: string, me: () => Response) {
  let at = new URL(address, "https://lobby.test");
  const loads: string[] = [];
  const load = (to: unknown) => void loads.push(String(to));
  const location = {
    get href() {
      return at.href;
    },
    set href(to) {
      load(to);
    },
    get pathname() {
      return at.pathname;
    },
    get search() {
      return at.search;
    },
    get hash() {
      return at.hash;
    },
    assign: load,
    replace: load,
    reload: () => load(at),
  };
  const body = new FakeNode(1, "BODY");
  const page = Object.assign(new FakeNode(9, "#document"), {
    body,
    activeElement: body,
    title: "",
    createElement: (name: string) => new FakeNode(1, name.toUpperCase()),
    createElementNS: (_: string, name: string) => new FakeNode(1, name),
    createTextNode: (text: string) => new FakeNode(3, "#text", text),
  });
  const view = Object.defineProperty(
    Object.assign(new EventTarget(), {
      document: page,
      HTMLIFrameElement: class {},
      history: { replaceState: (_state: unknown, _title: string, to: string) => void (at = new URL(to, at)) },
    }),
    "location",
    { get: () => location, set: load },
  );
  const real = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, { window: view, document: page, IS_REACT_ACT_ENVIRONMENT: true });
  const asked: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string) => {
    asked.push(path);
    return path === "/api/me" ? me() : Response.json({ lines: {} });
  });

  const { module } = await runnerImport<typeof import("./App.tsx")>(import.meta.dirname + "/App.tsx");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(body as unknown as Element);
  t.after(async () => {
    await act(async () => root.unmount());
    Object.assign(globalThis, real);
  });
  await act(async () => root.render(createElement(module.App)));
  await act(async () => new Promise((done) => setTimeout(done)));
  return { address: at.href.slice(at.origin.length), title: page.title, text: body.textContent, asked, loads };
}

const visitor = () => Response.json({ role: "visitor" });

test("a Visitor's answer shows the Landing page in place at /lobby, and loads no page", async (t) => {
  const { address, title, text, asked, loads } = await openVipLobby(t, "/vip", visitor);
  assert.equal(address, "/lobby");
  assert.equal(title, "Welcome to The Lobby");
  assert.match(text, /Welcome to The Lobby.*Access is by invitation/);
  assert.doesNotMatch(text, /Checking your access|Your Cabinets/);
  assert.deepEqual(asked, ["/api/me"]);
  assert.deepEqual(loads, []);
});

for (const [query, says] of [
  ["signin=failed", "Sign-in didn’t finish."],
  ["signin=unavailable", "Sign-in isn’t available right now."],
  ["signin=not-invited", "That address hasn’t been invited to The Lobby."],
  ["signin=not-invited&as=j%E2%80%A6%40example.test", "j…@example.test hasn’t been invited to The Lobby."],
]) {
  test(`a Visitor's answer at /vip?${query} says so, and only the notice leaves the address`, async (t) => {
    const { address, text, loads } = await openVipLobby(t, `/vip?from=mail&${query}#top`, visitor);
    assert.ok(text.includes(says), text);
    assert.equal(address, "/lobby?from=mail#top");
    assert.deepEqual(loads, []);
  });
}

test("a Member's answer keeps The VIP Lobby at /vip", async (t) => {
  const member = { role: "member", email: "member@example.test", tools: ["wish"] };
  const { address, title, text, loads } = await openVipLobby(t, "/vip", () => Response.json(member));
  assert.match(text, /Your Cabinets.*Wish Lists/);
  assert.equal(address, "/vip");
  assert.equal(title, "The VIP Lobby · The Lobby");
  assert.deepEqual(loads, []);
});

test("a check that failed says nothing about who is asking, so the address stays /vip", async (t) => {
  const refused = () => Response.json({ error: "access could not be checked" }, { status: 503 });
  const { address, text, loads } = await openVipLobby(t, "/vip", refused);
  assert.match(text, /Your access couldn’t be checked just now\./);
  assert.equal(address, "/vip");
  assert.deepEqual(loads, []);
});
