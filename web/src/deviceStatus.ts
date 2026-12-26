import { pageRead } from "./pageReads.ts";

export type Readiness =
  | { kind: "prerendered" }
  | { kind: "checking"; again: boolean }
  | { kind: "ready" | "not-configured" | "unknown" };

export function canDownload(state: Readiness) {
  return state.kind === "prerendered" || state.kind === "ready";
}

export async function checkReadiness(get: typeof fetch = fetch, timeoutMs = 10_000): Promise<Readiness> {
  const res = await pageRead("/api/devices/profiles", { get, timeoutMs });
  const data = res?.body as { code?: unknown; profiles?: unknown } | null;
  if (res?.status === 503 && data?.code === "not_configured") return { kind: "not-configured" };
  if (res?.status !== 200 || !Array.isArray(data?.profiles)) return { kind: "unknown" };
  const devices = data.profiles.map((p) => p?.device);
  return { kind: devices.includes("kids") && devices.includes("adult") ? "ready" : "unknown" };
}
