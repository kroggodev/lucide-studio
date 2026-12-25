"use client";
import { useEffect, useRef, useState } from "react";
import { format } from "@/lib/format";

export const PREVIEW_MODES = [
  { id: "thin", label: "Thin", detail: "1 px", width: 1 },
  { id: "medium", label: "Medium", detail: "2 px", width: 2 },
  { id: "thick", label: "Thick", detail: "3 px", width: 3 },
  { id: "pixel", label: "Pixels", detail: "1:1 raster", width: 2 },
] as const;
export type PreviewMode = typeof PREVIEW_MODES[number]["id"];

export function PixelPreview({ value }: { value: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext("2d");
    if (!context) { setError(true); return; }
    const image = new Image();
    let cancelled = false;
    setError(false);
    try {
      const svg = format(value);
      const width = Number(svg.match(/width="(\d+)"/)?.[1] ?? 24);
      const height = Number(svg.match(/height="(\d+)"/)?.[1] ?? 24);
      if (![width, height].every((n) => n >= 1 && n <= 1024)) throw new Error();
      element.width = width;
      element.height = height;
      image.onload = () => {
        if (cancelled) return;
        context.clearRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
      };
      image.onerror = () => { if (!cancelled) setError(true); };
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/currentColor/g, "#000"))}`;
    } catch { setError(true); }
    return () => { cancelled = true; };
  }, [value]);

  return (
    <div className="flex min-h-[240px] aspect-square items-center justify-center rounded-lg border bg-muted/20 p-3">
      <canvas ref={canvas} aria-label="Pixelated icon preview" role="img"
        className="max-h-full max-w-full w-full h-full object-contain dark:invert"
        style={{ imageRendering: "pixelated" }} hidden={error} />
      {error && <p role="status" className="text-sm text-muted-foreground">Invalid SVG preview.</p>}
    </div>
  );
}
