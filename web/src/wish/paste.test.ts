import assert from "node:assert/strict";
import test from "node:test";
import { limit } from "./api.ts";
import { pasteIntoWish, productFromPaste as read } from "./paste.ts";

test("Amazon's share text splits into the product's name and its link", () => {
  assert.deepEqual(read("Check this out at Amazon.com - Kids' Wooden Train Set, 52 Pieces https://a.co/d/0aB1cD2"), {
    title: "Kids' Wooden Train Set, 52 Pieces",
    url: "https://a.co/d/0aB1cD2",
  });
  assert.deepEqual(read("Check this out at Amazon.co.uk - Puzzle\nhttps://a.co/d/xyz"), { title: "Puzzle", url: "https://a.co/d/xyz" });
});

test("a name on one line and its link on the next split apart", () => {
  assert.deepEqual(read("  Trail Running Shoes:\r\nhttps://shop.example/shoes  "), { title: "Trail Running Shoes", url: "https://shop.example/shoes" });
});

test("share text with only a link leaves the title empty", () => {
  assert.deepEqual(read("Check this out at Amazon.com https://a.co/d/xyz"), { title: "", url: "https://a.co/d/xyz" });
});

test("a wrapper around the address belongs to neither field", () => {
  for (const [open, close] of [["<", ">"], ['"', '"'], ["“", "”"], ["'", "'"], ["‘", "’"], ["(", ")"], ["[", "]"]]) {
    assert.deepEqual(read(`Try ${open}https://shop.example/set_(blue)?q=Wow!${close}, for Robin`), {
      title: "Try for Robin", url: "https://shop.example/set_(blue)?q=Wow!",
    });
  }
});

test("sentence punctuation comes off the link and everything inside it stays", () => {
  for (const [text, url] of [
    ["Look at this: https://shop.example/p/caf%C3%A9?size=m&color=red#reviews.", "https://shop.example/p/caf%C3%A9?size=m&color=red#reviews"],
    ["Is this it? https://shop.example/über/ü?q=a+b!", "https://shop.example/über/ü?q=a+b"],
    ["Wiki (https://en.wikipedia.org/wiki/Train_(toy)).", "https://en.wikipedia.org/wiki/Train_(toy)"],
    ["Set https://shop.example/list?ids=[1,2]&x={y}, ok", "https://shop.example/list?ids=[1,2]&x={y}"],
    ["Quote 'https://shop.example/a'…", "https://shop.example/a"],
    ["Gift HTTPS://Shop.Example:8443/a;b=c/d.html", "HTTPS://Shop.Example:8443/a;b=c/d.html"],
  ]) {
    assert.equal(read(text)?.url, url, text);
  }
  assert.equal(read("Wiki (https://en.wikipedia.org/wiki/Train_(toy)).")?.title, "Wiki");
});

test("text that is not one link among other words is left for an ordinary paste", () => {
  for (const text of [
    "",
    "Wooden train set",
    "a.co/d/xyz and www.example.com",
    "https://a.co/d/xyz",
    "https://shop.example/search?q=Wow!",
    "https://shop.example/chapter/1.",
    "  https://a.co/d/xyz\n",
    "Compare https://a.example/1 with https://b.example/2",
    "Mine https://user:pw@shop.example/x",
    "Odd https://shop.example\\@evil.example/",
    "Broken https://",
    "Broken https://.",
    "Missing host https:///products/123",
    "ftp://shop.example/x is not a web link",
  ]) {
    assert.equal(read(text), null, JSON.stringify(text));
  }
});

test("a long name is cut at a word to fit the title field, never inside a character", () => {
  const words = "Deluxe Wooden Train Set with Bridge, Tunnel and Magnetic Cars for Toddlers and Kids Ages 3 and Up, Compatible with Major Brands";
  const title = read(`Check this out at Amazon.com - ${words} https://a.co/d/xyz`)?.title ?? "";
  assert.ok(title.length <= limit.title);
  assert.ok(words.startsWith(title) && words[title.length] === " ", title);

  const word = "🚂".repeat(70);
  const engines = read(`${word} https://a.co/d/xyz`)?.title ?? "";
  assert.equal(engines, "🚂".repeat(limit.title / 2));
  const odd = read(`x${word} https://a.co/d/xyz`)?.title ?? "";
  assert.equal(odd, `x${"🚂".repeat(limit.title / 2 - 1)}`);
});

test("a link over the size limit is never cut short", () => {
  const base = "https://shop.example/";
  const longest = base + "a".repeat(limit.url - base.length);
  assert.equal(read(`Gift ${longest}.`)?.url, longest);
  assert.equal(read(`Gift ${longest}b`), null);
  assert.equal(read(`Gift ${longest.slice(0, -1)}ü`), null, "the server counts the link in bytes");
});

const empty = { title: "", url: "" };

test("share text pasted into either field fills the link and an empty title", () => {
  const share = "Check this out at Amazon.com - Puzzle https://a.co/d/xyz";
  for (const into of ["title", "url"] as const) {
    assert.deepEqual(pasteIntoWish(share, into, empty), { title: "Puzzle", url: "https://a.co/d/xyz" });
    assert.deepEqual(pasteIntoWish(share, into, { title: "For Robin", url: "https://old.example/" }), { title: "For Robin", url: "https://a.co/d/xyz" });
  }
});

test("a bare link pasted into the title goes to an empty Product link and the title stays", () => {
  assert.deepEqual(pasteIntoWish("https://shop.example/kite", "title", empty), { title: "", url: "https://shop.example/kite" });
  assert.deepEqual(pasteIntoWish("  https://shop.example/kite\n", "title", { title: "A kite", url: " " }), { title: "A kite", url: "https://shop.example/kite" });
});

test("an address typed without its scheme, pasted into the title, goes to an empty Product link with https://", () => {
  assert.deepEqual(pasteIntoWish("shop.example/thing", "title", empty), { title: "", url: "https://shop.example/thing" });
  assert.deepEqual(pasteIntoWish(" www.shop.example:8443/kite?size=m \n", "title", { title: "A kite", url: "" }), {
    title: "A kite", url: "https://www.shop.example:8443/kite?size=m",
  });
});

test("a name with a dot in it, pasted into the title, stays a title", () => {
  for (const text of ["Node.js", "LEGO.com", "A.B", "Dr. Seuss", "3.5mm cable"]) {
    assert.equal(pasteIntoWish(text, "title", empty), null, text);
  }
  assert.deepEqual(pasteIntoWish("www.lego.example", "title", empty), { title: "", url: "https://www.lego.example" });
});

test("sentence punctuation comes off a bare link pasted into the title, as it does in share text", () => {
  for (const [text, url] of [
    ["https://shop.example/kite.", "https://shop.example/kite"],
    ["shop.example/kite.", "https://shop.example/kite"],
    ["https://shop.example/search?q=Wow!", "https://shop.example/search?q=Wow"],
    ["https://en.wikipedia.org/wiki/Train_(toy)).", "https://en.wikipedia.org/wiki/Train_(toy)"],
    ["https://shop.example/a…", "https://shop.example/a"],
  ]) {
    assert.deepEqual(pasteIntoWish(text, "title", empty), { title: "", url }, text);
  }
});

test("a bare link pastes as usual into the Product link, or into the title when a link is there already", () => {
  for (const text of ["https://shop.example/kite", "shop.example/kite", "https://shop.example/kite."]) {
    assert.equal(pasteIntoWish(text, "url", empty), null, text);
    assert.equal(pasteIntoWish(text, "title", { title: "", url: "https://shop.example/old" }), null, text);
  }
});

test("a title that is not a usable link pastes as usual", () => {
  const longest = "https://shop.example/" + "a".repeat(limit.url);
  for (const text of ["A red kite", "A kite.", "kite", "v2.0", "shop example/kite", "ftp://shop.example/kite", "https://user:pw@shop.example/x", longest, "shop.example/" + "a".repeat(limit.url), "https://shop.example\\@evil.example/"]) {
    assert.equal(pasteIntoWish(text, "title", empty), null, text.slice(0, 40));
  }
});
