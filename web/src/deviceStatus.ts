export type Readiness =
  | { kind: "prerendered" }
  | { kind: "checking"; again: boolean }
  | { kind: "ready" | "not-configured" | "unknown" };

export function canDownload(state: Readiness) {
  return state.kind === "prerendered" || state.kind === "ready";
}

export async function checkReadiness(get: typeof fetch = fetch, timeoutMs = 10_000): Promise<Readiness> {
  try {
    const res = await get("/api/devices/profiles", {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = (await res.json()) as { code?: unknown; profiles?: unknown } | null;
    if (res.status === 503 && data?.code === "not_configured") return { kind: "not-configured" };
    if (res.status !== 200 || !Array.isArray(data?.profiles)) return { kind: "unknown" };
    const devices = data.profiles.map((p) => p?.device);
    return { kind: devices.includes("kids") && devices.includes("adult") ? "ready" : "unknown" };
  } catch {
    return { kind: "unknown" };
  }
}
