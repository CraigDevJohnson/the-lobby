import { useState } from "react";

// A wish's picture, loaded from the site it came from. A picture that fails
// to load shows nothing, so its wish reads as one without a picture. Key it
// by its address so a new address gets a fresh try.
export function WishImage({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      className="wish-thumb"
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
