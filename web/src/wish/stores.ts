export type KnownStoreId =
  | "amazon"
  | "target"
  | "walmart"
  | "etsy"
  | "steam"
  | "lego"
  | "best-buy"
  | "bookshop"
  | "barnes-and-noble"
  | "rei"
  | "ikea"
  | "apple"
  | "nintendo"
  | "babylist"
  | "ebay";

export type StoreBrand =
  | { kind: "known"; id: KnownStoreId; name: string }
  | { kind: "website"; name: string; shortHost: string };

type Store = { id: KnownStoreId; name: string; domains: readonly string[] };

const countrySites = (brand: string, endings: readonly string[]) => endings.map((ending) => `${brand}.${ending}`);

const stores: readonly Store[] = [
  {
    id: "amazon",
    name: "Amazon",
    domains: [
      "a.co", "amzn.to", "amzn.com", "amzn.eu",
      ...countrySites("amazon", [
        "com", "ca", "com.mx", "com.br", "co.uk", "ie", "de", "fr", "it", "es", "nl", "be", "com.be", "se", "pl",
        "com.tr", "ae", "sa", "eg", "in", "co.jp", "sg", "com.au", "cn",
      ]),
    ],
  },
  { id: "target", name: "Target", domains: ["target.com"] },
  { id: "walmart", name: "Walmart", domains: ["walmart.com", "walmart.ca"] },
  { id: "etsy", name: "Etsy", domains: ["etsy.com"] },
  { id: "steam", name: "Steam", domains: ["steampowered.com", "steamcommunity.com", "s.team"] },
  { id: "lego", name: "LEGO", domains: ["lego.com"] },
  { id: "best-buy", name: "Best Buy", domains: ["bestbuy.com", "bestbuy.ca"] },
  { id: "bookshop", name: "Bookshop.org", domains: ["bookshop.org"] },
  { id: "barnes-and-noble", name: "Barnes & Noble", domains: ["barnesandnoble.com", "bn.com"] },
  { id: "rei", name: "REI", domains: ["rei.com"] },
  { id: "ikea", name: "IKEA", domains: ["ikea.com"] },
  { id: "apple", name: "Apple", domains: ["apple.com"] },
  {
    id: "nintendo",
    name: "Nintendo",
    domains: countrySites("nintendo", [
      "com", "co.uk", "de", "fr", "it", "es", "nl", "be", "at", "ch", "pt", "co.jp", "com.au", "co.nz", "com.hk", "co.kr",
    ]),
  },
  { id: "babylist", name: "Babylist", domains: ["babylist.com"] },
  {
    id: "ebay",
    name: "eBay",
    domains: [
      "ebay.us",
      ...countrySites("ebay", [
        "com", "ca", "co.uk", "ie", "de", "at", "ch", "fr", "be", "it", "es", "nl", "pl", "com.au", "com.sg",
        "com.my", "ph", "com.hk",
      ]),
    ],
  },
];

const commonSubdomain = /^(?:www|m|shop|store|lists|wishlist|registry)\./;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return "";
  }
}

function onDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function storeForLink(url: string): StoreBrand {
  const host = hostOf(url);
  const store = stores.find(({ domains }) => domains.some((domain) => onDomain(host, domain)));
  if (store) return { kind: "known", id: store.id, name: store.name };
  if (!host) return { kind: "website", name: "Website", shortHost: "Website" };
  const shorter = host.replace(commonSubdomain, "");
  return { kind: "website", name: host.replace(/^www\./, ""), shortHost: shorter.includes(".") ? shorter : host };
}
