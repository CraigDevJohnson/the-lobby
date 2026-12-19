export type TellTarget =
  | { kind: "world"; name?: string; address?: string }
  | { kind: "foundry"; address?: string };
export type TellChannel = "share" | "copy";
export type TellOutcome = { kind: "idle" } | { kind: "copied" } | { kind: "copy-failed"; message: string };
export type TellActionResult = { channel: TellChannel; outcome: TellOutcome };
export type TellEnv = {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
  writeClipboard?: (text: string) => Promise<void>;
};

export function browserEnv(): TellEnv {
  if (typeof navigator === "undefined") return {};
  const env: TellEnv = {};
  if (typeof navigator.share === "function") env.share = navigator.share.bind(navigator);
  if (typeof navigator.canShare === "function") env.canShare = navigator.canShare.bind(navigator);
  try {
    const clipboard = navigator.clipboard;
    if (typeof clipboard?.writeText === "function") env.writeClipboard = clipboard.writeText.bind(clipboard);
  } catch {
    // A browser that blocks access to the clipboard may still allow sharing.
  }
  return env;
}

export function tellPageUrl(origin: string, path: "/minecraft" | "/foundry"): string {
  try {
    return new URL(path, origin).href;
  } catch {
    return path;
  }
}

export function tellMessage(target: TellTarget, pageUrl: string, includeAddress: boolean): string {
  const subject = target.kind === "foundry" ? "The table" : (target.name?.trim() || "The Minecraft server");
  const line = `${subject} is up. Join from The Lobby: ${pageUrl}`;
  const address = target.address?.trim();
  return includeAddress && address ? `${line}\nAddress: ${address}` : line;
}

export function supportsWebShare(env: TellEnv): boolean {
  if (typeof env.share !== "function") return false;
  if (typeof env.canShare !== "function") return true;
  try {
    return env.canShare({ text: "a" }) === true;
  } catch {
    return false;
  }
}

export function isShareCancel(err: unknown): boolean {
  return typeof err === "object" && err !== null && "name" in err && err.name === "AbortError";
}

export function tellButtonLabel(channel: TellChannel, context?: string): { text: string; ariaLabel?: string } {
  const text = channel === "share" ? "Tell someone" : "Copy message";
  return { text, ariaLabel: context ? `${text}, ${context}` : undefined };
}

export function tellOutcomeText(outcome: TellOutcome): string {
  switch (outcome.kind) {
    case "idle":
      return "";
    case "copied":
      return "Message copied.";
    case "copy-failed":
      return "Copying didn’t work here. The message is selected below, so you can copy it yourself.";
  }
}

// The share sheet takes data, which is the message as text unless given. A copy
// is always the message.
export async function deliverTell(
  message: string,
  channel: TellChannel,
  env: TellEnv,
  data: ShareData = { text: message },
): Promise<TellActionResult> {
  if (channel === "share" && typeof env.share === "function") {
    try {
      await env.share(data);
      return { channel, outcome: { kind: "idle" } };
    } catch (err) {
      if (isShareCancel(err)) return { channel, outcome: { kind: "idle" } };
    }
  }
  if (typeof env.writeClipboard === "function") {
    try {
      await env.writeClipboard(message);
      return { channel: "copy", outcome: { kind: "copied" } };
    } catch {
      // A refused clipboard and a missing one both leave the message to copy by hand.
    }
  }
  return { channel: "copy", outcome: { kind: "copy-failed", message } };
}
