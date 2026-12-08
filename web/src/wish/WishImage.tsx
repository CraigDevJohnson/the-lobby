import { type ReactNode, useState } from "react";

export function WishImage({ src, fallback = null }: { src: string; fallback?: ReactNode }) {
  const [failedSrc, setFailedSrc] = useState("");
  if (failedSrc === src) return fallback;
  return (
    // A browser keeps showing an img's last picture until the next one has
    // loaded, so each address gets an element of its own.
    <img
      key={src}
      className="wish-thumb"
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
    />
  );
}
