import { useEffect, useState } from "react";

type AdminFile = typeof import("./Admin");

declare global {
  interface Window {
    recoverMinecraftAdmin?: () => Promise<AdminFile>;
  }
}

async function afterFirstFiles() {
  if (document.readyState !== "complete") {
    await new Promise<void>((done) => window.addEventListener("load", () => done(), { once: true }));
  }
}

async function openAdmin(): Promise<AdminFile> {
  await afterFirstFiles();
  try {
    const file = await import("./Admin");
    if (typeof file.AdminSession === "function") return file;
  } catch {
    // A refused import is cached in Safari. Retry through the page's file recovery.
  }
  const recovered = await window.recoverMinecraftAdmin?.();
  if (!recovered?.AdminSession) throw new Error("the Admin file has no view");
  return recovered;
}

export function useAdminFile(wanted: boolean) {
  const [file, setFile] = useState<AdminFile | "refused">();
  useEffect(() => {
    if (!wanted || file) return;
    let current = true;
    const timer = window.setTimeout(() => setFile("refused"), 9_000);
    openAdmin().then(
      (loaded) => { if (current) setFile(loaded); },
      () => { if (current) setFile("refused"); },
    );
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [wanted, file]);
  return file;
}
