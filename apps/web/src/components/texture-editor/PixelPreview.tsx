import { type RefObject, useEffect, useRef } from "react";
import type { PixelBuffer } from "./pixelBuffer.js";

interface PixelPreviewProps {
  bufferRef: RefObject<PixelBuffer>;
  width: number;
  height: number;
  version: number;
}

const THUMB_BOX = 96;
const ACTUAL_SIZE_LIMIT = 128;

/** Live thumbnail rendered straight from the working pixel buffer (never a placeholder image). */
export function PixelPreview({ bufferRef, width, height, version }: PixelPreviewProps) {
  const thumbRef = useRef<HTMLCanvasElement>(null);
  const actualRef = useRef<HTMLCanvasElement>(null);
  const showActual = Math.max(width, height) <= ACTUAL_SIZE_LIMIT;

  useEffect(() => {
    void version; // explicit redraw trigger
    const buffer = bufferRef.current;
    const canvases = [thumbRef.current, showActual ? actualRef.current : null];
    for (const canvas of canvases) {
      if (!canvas) continue;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      const image = new ImageData(new Uint8ClampedArray(buffer.data), width, height);
      ctx.clearRect(0, 0, width, height);
      ctx.putImageData(image, 0, 0);
    }
  }, [bufferRef, width, height, version, showActual]);

  const scale = Math.min(THUMB_BOX / width, THUMB_BOX / height);
  const thumbWidth = Math.max(1, Math.round(width * scale));
  const thumbHeight = Math.max(1, Math.round(height * scale));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-medium text-zinc-300">实时预览</h3>
        <span className="text-[11px] text-zinc-500">实际尺寸 {width} × {height} px</span>
      </div>
      <div className="flex items-start gap-3">
        <div
          className="alpha-board grid size-28 shrink-0 place-items-center rounded-lg border border-zinc-700 p-2"
          title={`缩略预览 ${width} × ${height} px`}
        >
          <canvas
            ref={thumbRef}
            aria-label="实时缩略预览"
            className="block [image-rendering:pixelated]"
            style={{ width: thumbWidth, height: thumbHeight }}
          />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          {showActual ? (
            <div className="space-y-1">
              <span className="block text-[11px] text-zinc-500">1:1 实际大小</span>
              <div className="alpha-board max-h-36 max-w-full overflow-auto rounded-md border border-zinc-700 p-1">
                <canvas
                  ref={actualRef}
                  aria-label="实际尺寸预览"
                  className="block [image-rendering:pixelated]"
                  style={{ width, height }}
                />
              </div>
            </div>
          ) : (
            <p className="text-[11px] leading-5 text-zinc-500">
              贴图大于 {ACTUAL_SIZE_LIMIT} px，仅显示缩略预览。
            </p>
          )}
          <p className="text-[11px] leading-5 text-zinc-500">
            透明区域以棋盘格显示，绘制时会实时更新。
          </p>
        </div>
      </div>
    </div>
  );
}
