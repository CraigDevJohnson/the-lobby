"use strict";

// Turns the browser's accessibility tree into the snapshot the skill prints,
// and finds nodes in it by the handles the commands take: role, name and text.

// Pieces of text layout that repeat what their parent already says.
const DROPPED = new Set(["InlineTextBox", "LineBreak", "ListMarker"]);

// Wrappers that say nothing by themselves. Their children take their place,
// unless the page gave the wrapper a name.
const WRAPPERS = new Set([
  "generic",
  "none",
  "presentation",
  "MenuListPopup",
  "LabelText",
  "strong",
  "emphasis",
  "mark",
  "code",
  "time",
  "subscript",
  "superscript",
  "insertion",
  "deletion",
]);

// Roles whose text is what the person typed or chose, shown after the colon.
const VALUED = new Set(["textbox", "searchbox", "spinbutton", "slider", "combobox"]);

// Collapses whitespace. The snapshot shows text this way.
function clean(text) {
  return String(text ?? "")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// What two pieces of text are compared as: typographic quotes and the
// ellipsis count as their plain forms, so a handle can be typed on any keyboard.
function plain(text) {
  return clean(text)
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...");
}

function same(a, b) {
  return plain(a) === plain(b);
}

function statesOf(ax) {
  const props = {};
  for (const p of ax.properties || []) props[p.name] = p.value ? p.value.value : undefined;
  const on = (v) => v === true || v === "true";
  const off = (v) => v === false || v === "false";
  const states = [];
  if (props.level !== undefined && ax.role && ax.role.value === "heading") states.push(`level=${props.level}`);
  if (on(props.checked)) states.push("checked");
  else if (props.checked === "mixed") states.push("mixed");
  else if (off(props.checked)) states.push("unchecked");
  if (on(props.pressed)) states.push("pressed");
  if (on(props.selected)) states.push("selected");
  if (on(props.expanded)) states.push("expanded");
  else if (off(props.expanded)) states.push("collapsed");
  if (on(props.disabled)) states.push("disabled");
  if (on(props.required)) states.push("required");
  if (props.invalid !== undefined && !off(props.invalid)) states.push("invalid");
  if (on(props.busy)) states.push("busy");
  if (on(props.focused)) states.push("focused");
  return { states, url: props.url };
}

// buildTree returns the page as { role: "page", name: <title>, children }.
// Each node has role, name, states, children, and where they apply url, value
// and backendId (the browser's handle for the element behind the node).
function buildTree(axNodes, origin) {
  const byId = new Map(axNodes.map((n) => [n.nodeId, n]));
  const convert = (ax) => {
    const role = ax.role ? ax.role.value : "";
    if (DROPPED.has(role)) return [];
    if (role === "StaticText") {
      const text = clean(ax.name && ax.name.value);
      return text ? [{ role: "text", name: text, states: [], children: [] }] : [];
    }
    const children = (ax.childIds || []).flatMap((id) => (byId.has(id) ? convert(byId.get(id)) : []));
    const name = clean(ax.name && ax.name.value);
    if (ax.ignored || (WRAPPERS.has(role) && !name)) return children;
    const { states, url } = statesOf(ax);
    const node = { role, name, states, children, backendId: ax.backendDOMNodeId };
    if (url) node.url = url.startsWith(origin + "/") || url === origin ? url.slice(origin.length) || "/" : url;
    if (VALUED.has(role)) node.value = clean(ax.value && ax.value.value);
    return [node];
  };
  const top = axNodes.find((n) => !n.parentId) || axNodes[0];
  if (!top) return { role: "page", name: "", states: [], children: [] };
  const children = (top.childIds || []).flatMap((id) => (byId.has(id) ? convert(byId.get(id)) : []));
  return { role: "page", name: clean(top.name && top.name.value), states: [], children };
}

// The text a person reads in a node: its text pieces in order. Two pieces get
// a space between them unless punctuation says they belong together.
function textOf(node) {
  const pieces = [];
  const collect = (n) => (n.role === "text" ? pieces.push(n.name) : n.children.forEach(collect));
  collect(node);
  let text = "";
  for (const piece of pieces) {
    const glue = text === "" || /^[,.;:!?)\]…]/.test(piece) || /[(\[]$/.test(text) ? "" : " ";
    text += glue + piece;
  }
  return clean(text);
}

const HIDDEN_STATES = new Set(["unchecked"]);

function label(node) {
  let line = node.role;
  if (node.name) line += ` "${node.name}"`;
  for (const state of node.states) if (!HIDDEN_STATES.has(state)) line += ` [${state}]`;
  if (node.url) line += ` -> ${node.url}`;
  return line;
}

// render prints the tree, one node a line, children indented under parents.
function render(tree) {
  const lines = [];
  const walk = (node, depth) => {
    const pad = "  ".repeat(depth);
    if (node.role === "text") {
      lines.push(`${pad}- text: ${node.name}`);
      return;
    }
    const head = `${pad}- ${label(node)}`;
    if (node.value !== undefined) {
      lines.push(node.value ? `${head}: ${node.value}` : head);
      for (const child of node.children) if (child.role !== "text") walk(child, depth + 1);
      return;
    }
    if (node.children.length === 0) {
      lines.push(head);
      return;
    }
    if (node.children.every((child) => child.role === "text")) {
      const text = textOf(node);
      lines.push(plain(text).replace(/ /g, "") === plain(node.name).replace(/ /g, "") ? head : `${head}: ${text}`);
      return;
    }
    lines.push(`${head}:`);
    for (const child of node.children) walk(child, depth + 1);
  };
  for (const child of tree.children) walk(child, 0);
  return lines.join("\n");
}

function descendants(node) {
  const all = [];
  const walk = (n) => {
    for (const child of n.children) {
      all.push(child);
      walk(child);
    }
  };
  walk(node);
  return all;
}

// name must be the node's whole name. text may be any part of its name or of
// the text inside it.
function matches(node, { role, name, text }) {
  if (node.role !== role) return false;
  if (name !== undefined && !same(node.name, name)) return false;
  if (text !== undefined && !plain(textOf(node)).includes(plain(text)) && !plain(node.name).includes(plain(text))) return false;
  return true;
}

// parseWithin reads --in: a role, or role=name.
function parseWithin(within) {
  const at = within.indexOf("=");
  return at < 0 ? { role: within } : { role: within.slice(0, at), name: within.slice(at + 1) };
}

// find returns the nodes a query names. query has role, name, text and within.
// Without a role, a text query asks whether the page (or the part named by
// within) shows that text anywhere, and the answer is that part or nothing.
function find(tree, query) {
  let scope = tree;
  if (query.within) {
    const want = parseWithin(query.within);
    const hits = descendants(tree).filter((n) => matches(n, want));
    if (hits.length !== 1) {
      throw new Error(`--in ${query.within} names ${hits.length} parts of the page; it must name exactly one`);
    }
    scope = hits[0];
  }
  if (!query.role) {
    if (query.text === undefined) return [];
    return plain(textOf(scope)).includes(plain(query.text)) ? [scope] : [];
  }
  return descendants(scope).filter((n) => matches(n, query));
}

// describe says a query in words, for messages.
function describe(query) {
  let words = query.role || "text";
  if (query.name !== undefined) words += ` "${query.name}"`;
  if (query.text !== undefined) words += query.role ? ` containing "${query.text}"` : ` "${query.text}"`;
  if (query.within) words += ` in ${query.within}`;
  return words;
}

// hasState checks one --state word against a node.
function hasState(node, state) {
  if (state === "enabled") return !node.states.includes("disabled");
  return node.states.includes(state);
}

module.exports = { buildTree, render, find, describe, textOf, label, same, plain, hasState };
