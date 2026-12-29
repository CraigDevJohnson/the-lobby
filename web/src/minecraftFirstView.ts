import { pageRead, type Reply } from "./pageReads.ts";

export type FirstReads = { me: Promise<Reply>; status: Promise<Reply>; stop: AbortController };
export type TakeFirst = () => FirstReads | undefined;

export function shareOpeningReads(page: EventTarget & { takeMinecraftReads?: TakeFirst }): TakeFirst {
  if (page.takeMinecraftReads) return page.takeMinecraftReads;
  const stop = new AbortController();
  const { signal } = stop;
  let reads: FirstReads | undefined = {
    me: pageRead("/api/me", { signal }),
    status: pageRead("/api/minecraft/server", { signal }),
    stop,
  };
  const take = () => {
    const first = reads;
    reads = undefined;
    delete page.takeMinecraftReads;
    page.removeEventListener("visibilitychange", discard);
    clearTimeout(timeout);
    return first;
  };
  const discard = () => take()?.stop.abort();
  const timeout = setTimeout(discard, 12_000);
  page.addEventListener("visibilitychange", discard);
  page.takeMinecraftReads = take;
  return take;
}
