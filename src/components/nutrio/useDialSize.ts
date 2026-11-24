"use client";

import { type RefObject, useEffect, useState } from "react";

/** Width of the dial box inside `tile`, kept up to date; null until measured. The end labels need it (dial-logic `showEndLabels`). */
export function useDialSize(tile: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => {
    const box = tile.current?.querySelector(".nt-dial-box");
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect.width));
    observer.observe(box);
    return () => observer.disconnect();
  }, [tile]);
  return size;
}
