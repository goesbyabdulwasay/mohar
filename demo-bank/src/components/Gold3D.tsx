"use client";

import { useEffect, useRef } from "react";
import type { GoldScene } from "@/lib/gold3d";

/**
 * A three.js gold scene (lib/gold3d.ts) on a canvas. three.js is imported only in the browser,
 * after the page has rendered, so server rendering and first paint never wait for it. Without
 * WebGL the canvas simply stays empty: every figure the scene stands for is printed beside it.
 */
export function Gold3D({
  scene,
  label,
  balanced,
  className,
}: {
  scene: GoldScene;
  /** What the picture shows, for screen readers. Without one the canvas is hidden from them. */
  label?: string;
  balanced?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    // A canvas hidden by CSS (the contour lines on a phone) never starts: no GPU, no battery.
    if (!ref.current || ref.current.getClientRects().length === 0) return;
    import("@/lib/gold3d")
      .then(({ mount }) => {
        if (!cancelled && ref.current) stop = mount(ref.current, scene, { balanced });
      })
      .catch(() => {
        // No WebGL (or the chunk failed to load): leave the canvas empty.
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [scene, balanced]);
  return (
    <canvas
      ref={ref}
      className={className}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}
