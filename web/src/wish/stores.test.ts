import assert from "node:assert/strict";
import test from "node:test";
import { storeForLink, type KnownStoreId } from "./stores.ts";

function known(url: string): KnownStoreId | undefined {
  const store = storeForLink(url);
  return store.kind === "known" ? store.id : undefined;
}

test("each known store is found at its own addresses and subdomains", () => {
  const cases: [string, KnownStoreId][] = [
    ["https://www.amazon.com/hz/wishlist/ls/EXAMPLE123", "amazon"],
    ["https://smile.amazon.com/hz/wishlist/ls/EXAMPLE123", "amazon"],
    ["https://www.amazon.co.uk/hz/wishlist/ls/EXAMPLE123", "amazon"],
    ["https://www.amazon.com.au/hz/wishlist/ls/EXAMPLE123", "amazon"],
    ["https://www.amazon.de/hz/wishlist/ls/EXAMPLE123", "amazon"],
    ["https://www.amazon.co.jp/hz/wishlist/ls/EXAMPLE123", "amazon"],
    ["https://a.co/d/EXAMPLE", "amazon"],
    ["https://amzn.to/EXAMPLE", "amazon"],
    ["https://www.amzn.com/EXAMPLE", "amazon"],
    ["https://amzn.eu/d/EXAMPLE", "amazon"],
    ["https://WWW.AMAZON.COM./hz/wishlist/ls/EXAMPLE123", "amazon"],
    ["https://www.target.com/gift-registry/list/EXAMPLE", "target"],
    ["https://www.walmart.com/lists/view-wish-list-items?id=EXAMPLE", "walmart"],
    ["https://www.walmart.ca/en/lists/EXAMPLE", "walmart"],
    ["https://www.etsy.com/people/EXAMPLE/favorites", "etsy"],
    ["https://store.steampowered.com/wishlist/id/EXAMPLE", "steam"],
    ["https://steamcommunity.com/id/EXAMPLE/wishlist", "steam"],
    ["https://s.team/a/EXAMPLE", "steam"],
    ["https://www.lego.com/en-us/wishlist/EXAMPLE", "lego"],
    ["https://www.bestbuy.com/profile/ss/wishlists/EXAMPLE", "best-buy"],
    ["https://www.bestbuy.ca/en-ca/wishlist/EXAMPLE", "best-buy"],
    ["https://bookshop.org/wishlists/EXAMPLE", "bookshop"],
    ["https://www.barnesandnoble.com/account/wishlist/EXAMPLE", "barnes-and-noble"],
    ["https://bn.com/w/EXAMPLE", "barnes-and-noble"],
    ["https://www.rei.com/lists/EXAMPLE", "rei"],
    ["https://www.ikea.com/us/en/favourites/EXAMPLE", "ikea"],
    ["https://www.apple.com/shop/favorites", "apple"],
    ["https://www.nintendo.com/us/wishlist/", "nintendo"],
    ["https://www.nintendo.co.uk/wishlist", "nintendo"],
    ["https://www.babylist.com/list/EXAMPLE", "babylist"],
    ["https://www.ebay.com/mye/myebay/watchlist", "ebay"],
    ["https://www.ebay.co.uk/mye/myebay/watchlist", "ebay"],
    ["https://www.ebay.de/mye/myebay/watchlist", "ebay"],
  ];
  for (const [url, id] of cases) assert.equal(known(url), id, url);
});

test("a known store names itself", () => {
  assert.deepEqual(storeForLink("https://www.amazon.com/hz/wishlist/ls/EXAMPLE123"), { kind: "known", id: "amazon", name: "Amazon" });
  assert.deepEqual(storeForLink("https://bn.com/w/EXAMPLE"), { kind: "known", id: "barnes-and-noble", name: "Barnes & Noble" });
  assert.deepEqual(storeForLink("https://www.ebay.com/"), { kind: "known", id: "ebay", name: "eBay" });
});

test("a store's name inside another address is not that store", () => {
  for (const url of [
    "https://notamazon.com/list",
    "https://amazon.com.evil.example/list",
    "https://www.amazon.example/list",
    "https://amazon-wishlists.example/list",
    "https://eviltarget.com/list",
    "https://target.com.example/list",
    "https://mytarget.com/list",
    "https://nota.co/list",
    "https://rei.com.example/list",
    "https://ikea.example/list",
    "https://myebay.com/list",
    "https://notnintendo.com/list",
    "https://steam.example/list",
    "https://shop.example/amazon.com",
    "https://shop.example/?u=https://www.amazon.com/",
  ]) {
    assert.equal(storeForLink(url).kind, "website", url);
  }
});

test("a store's name on a domain the store does not use is not that store", () => {
  for (const url of [
    "https://www.amazon.xyz/hz/wishlist/ls/EXAMPLE123",
    "https://amazon.biz/list",
    "https://www.amazon.co.zz/list",
    "https://amazon.com.zz/list",
    "https://www.ebay.app/list",
    "https://ebay.co.zz/list",
    "https://www.nintendo.top/list",
  ]) {
    assert.equal(storeForLink(url).kind, "website", url);
  }
});

test("another website shows its address, with one leading common subdomain left out of its label", () => {
  const cases: [string, string, string][] = [
    ["https://lists.shop.example/two", "lists.shop.example", "shop.example"],
    ["https://www.example.com/list", "example.com", "example.com"],
    ["https://registry.wedding.test/abc", "registry.wedding.test", "wedding.test"],
    ["https://m.gifts.example/list", "m.gifts.example", "gifts.example"],
    ["https://wishlist.toys.example.co.uk/x", "wishlist.toys.example.co.uk", "toys.example.co.uk"],
    ["https://store.example/list", "store.example", "store.example"],
    ["https://shop.com/list", "shop.com", "shop.com"],
    ["https://www.www.example.com/list", "www.example.com", "www.example.com"],
    ["https://gifts.example.test/list", "gifts.example.test", "gifts.example.test"],
    ["http://localhost:8080/list", "localhost", "localhost"],
  ];
  for (const [url, name, shortHost] of cases) assert.deepEqual(storeForLink(url), { kind: "website", name, shortHost }, url);
});

test("an address that does not parse is a website without a name of its own", () => {
  assert.deepEqual(storeForLink("not a link"), { kind: "website", name: "Website", shortHost: "Website" });
});
