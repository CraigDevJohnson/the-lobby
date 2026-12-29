import { useEffect, useState } from "react";
import { latestRead } from "./pageReads.ts";

export function useLatestRead() {
  const [request] = useState(latestRead);
  useEffect(() => request.cancel, [request]);
  return request;
}
