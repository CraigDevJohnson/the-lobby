import { limit, webLink } from "./api.ts";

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
  if (/[\\<>"\p{Cc}]/u.test(url) || !webLink(url) || new TextEncoder().encode(url).length > limit.url) return null;

  const words = (before + " " + after).replace(/\s+/g, " ").trim();
  return { title: fitTitle(words.replace(amazonSharePrefix, "").replace(separators, "")), url };
}
