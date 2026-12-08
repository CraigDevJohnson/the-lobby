import { type ReactNode, useState } from "react";

// Each address gets an element of its own, and its own failure to load. A
// browser keeps showing an img's last picture until the next one has loaded.
export function WishImage({ src, fallback = null }: { src: string; fallback?: ReactNode }) {
  return <Picture key={src} src={src} fallback={fallback} />;
}

function Picture({ src, fallback }: { src: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return fallback;
  return (
    <img
      className="wish-thumb"
      src={src}
      alt=""
      width={72}
      height={72}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
