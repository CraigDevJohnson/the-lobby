import { addMissingScheme, limit, webLink } from "./api.ts";

const brackets: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const wrappers: Record<string, string> = { ...brackets, "<": ">", '"': '"', "'": "'", "“": "”", "‘": "’" };
const amazonSharePrefix = /^check this out at amazon(?:\.[a-z]+)+\b/i;
const separators = /^[\s\-–—:|•·,;]+|[\s\-–—:|•·,;]+$/g;

function trimLink(token: string): string {
  const depth: Record<string, number> = { ")": 0, "]": 0, "}": 0 };
  let end = 0;
  for (let i = 0; i < token.length; i++) {
    const char = token[i];
    if (char in brackets) depth[brackets[char]]++;
    if (char in depth) {
      if (depth[char] === 0) continue;
      depth[char]--;
    }
    if (!/[.,;:!?'’"”>…]/u.test(char)) end = i + 1;
  }
  return token.slice(0, end);
}

// One the site would keep as a wish's Product link.
function usableLink(url: string): boolean {
  return !/[\\<>"\p{Cc}]/u.test(url) && webLink(url) && new TextEncoder().encode(url).length <= limit.url;
}

function fitTitle(title: string): string {
  if (title.length <= limit.title) return title;
  const space = title.lastIndexOf(" ", limit.title);
  // An input's maxLength counts UTF-16 units.
  return title.slice(0, space > 0 ? space : limit.title).replace(/[\uD800-\uDBFF]$/, "");
}

export function productFromPaste(text: string): { title: string; url: string } | null {
  const links = text.matchAll(/https?:\/\/[^/?#\s]\S*/gi);
  const match = links.next().value;
  if (!match || !links.next().done || text.trim() === match[0]) return null;

  const token = match[0];
  let before = text.slice(0, match.index);
  const after = text.slice(match.index + token.length);
  const closing = wrappers[before.slice(-1)];
  const unpunctuated = token.replace(/[.,;:!?…]+$/u, "");
  let url = trimLink(token);
  if (closing && unpunctuated.endsWith(closing) && url.length < unpunctuated.length) {
    before = before.slice(0, -1);
    url = unpunctuated.slice(0, -1);
  }
  if (!usableLink(url)) return null;

  const words = (before + " " + after).replace(/\s+/g, " ").trim();
  return { title: fitTitle(words.replace(amazonSharePrefix, "").replace(separators, "")), url };
}

export type ProductFields = { title: string; url: string };

// What a paste into the wish form's Wish title or Product link leaves in the
// two fields, or null to paste as usual. Share text splits into its name and
// its link. A bare link pasted into the title belongs in an empty Product link,
// read as share text's link is and as a link field takes it: without the
// sentence's punctuation, and with https:// when it was typed without.
export function pasteIntoWish(text: string, into: "title" | "url", fields: ProductFields): ProductFields | null {
  const product = productFromPaste(text);
  if (product) return { title: fields.title.trim() ? fields.title : product.title, url: product.url };
  if (into !== "title" || fields.url.trim()) return null;
  const typed = trimLink(text.trim());
  // A name with a dot in it, such as Node.js, is a title. Without a scheme,
  // only www. or a path says the words are an address.
  const link = /^https?:\/\//i.test(typed) ? typed : /^www\.|\//i.test(typed) ? addMissingScheme(typed) : "";
  if (/^https?:\/\/\S+$/i.test(link) && usableLink(link)) return { title: fields.title, url: link };
  return null;
}
