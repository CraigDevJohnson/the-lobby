import { useState } from "react";

export function WishImage({ src }: { src: string }) {
  const [failedSrc, setFailedSrc] = useState("");
  if (failedSrc === src) return null;
  return (
    <img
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
