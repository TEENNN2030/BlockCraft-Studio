import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type PixelBuffer,
  type Rgba,
  TRANSPARENT,
  clonePixelBuffer,
  floodFill,
  getPixel,
  paintLine,
  setPixel,
} from "./pixelBuffer.js";
import { TOOL_LABELS, type ToolId } from "./tools.js";
import {
  type ViewState,
  type ViewportSize,
  clampPan,
  clampZoom,
  computeFitView,
  resetView,
  screenToPixel,
  zoomStepView,
  zoomViewAt,
} from "./viewTransform.js";

interface PixelCanvasProps {
  bufferRef: RefObject<PixelBuffer>;
  width: number;
  height: number;
  /** Bumped whenever pixel data changes so the canvas redraws. */
  version: number;
  tool: ToolId;
  color: Rgba;
  grid: boolean;
  onSample: (rgba: Rgba) => void;
  /** Called during a continuous stroke so previews update live. */
  onChange: () => void;
  /** Called once a stroke / fill has finished, with the snapshot from before it started. */
  onCommit: (before: PixelBuffer) => void;
}

interface Point {
  x: number;
  y: number;
}

type Gesture =
  | { kind: "stroke"; pointerId: number; last: Point; before: PixelBuffer; erase: boolean }
  | { kind: "pan"; pointerId: number; startX: number; startY: number; panX: number; panY: number }
  | {
      kind: "pinch";
      startDist: number;
      startZoom: number;
      imageX: number;
      imageY: number;
    };

function rgbaCss(color: Rgba): string {
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${(color.a / 255).toFixed(3)})`;
}

function makeCheckerPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const tile = document.createElement("canvas");
  tile.width = 16;
  tile.height = 16;
  const tctx = tile.getContext("2d");
  if (!tctx) return null;
  tctx.fillStyle = "#303037";
  tctx.fillRect(0, 0, 16, 16);
  tctx.fillStyle = "#25252a";
  tctx.fillRect(0, 0, 8, 8);
  tctx.fillRect(8, 8, 8, 8);
  return ctx.createPattern(tile, "repeat");
}

export function PixelCanvas({
  bufferRef,
  width,
  height,
  version,
  tool,
  color,
  grid,
  onSample,
  onChange,
  onCommit,
}: PixelCanvasProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bufferCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageDataRef = useRef<ImageData | null>(null);

  const propsRef = useRef({
    bufferRef,
    width,
    height,
    tool,
    color,
    grid,
    onSample,
    onChange,
    onCommit,
  });
  propsRef.current = { bufferRef, width, height, tool, color, grid, onSample, onChange, onCommit };

  const [view, setViewState] = useState<ViewState>({ zoom: 1, panX: 0, panY: 0 });
  const viewRef = useRef(view);
  const setView = useCallback((next: ViewState) => {
    viewRef.current = next;
    setViewState(next);
  }, []);
  const [viewport, setViewport] = useState<ViewportSize>({ width: 0, height: 0 });
  const [hover, setHoverState] = useState<Point | null>(null);
  const hoverRef = useRef<Point | null>(null);
  const setHoverPoint = useCallback((point: Point | null) => {
    const previous = hoverRef.current;
    if (previous?.x === point?.x && previous?.y === point?.y) return;
    hoverRef.current = point;
    setHoverState(point);
  }, []);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const spaceRef = useRef(false);
  const touchedRef = useRef(false);
  const dimsKeyRef = useRef("");
  const gestureRef = useRef<Gesture | null>(null);
  const pointersRef = useRef<Map<number, Point>>(new Map());

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const viewportEl = viewportRef.current;
    if (!canvas || !viewportEl) return;
    const cssWidth = viewportEl.clientWidth;
    const cssHeight = viewportEl.clientHeight;
    if (cssWidth <= 0 || cssHeight <= 0) return;
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
    const targetWidth = Math.round(cssWidth * dpr);
    const targetHeight = Math.round(cssHeight * dpr);
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#0b0b0e";
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    const current = propsRef.current;
    const buffer = current.bufferRef.current;
    if (!buffer) return;
    const imageWidth = current.width;
    const imageHeight = current.height;
    const { zoom, panX, panY } = viewRef.current;
    const drawWidth = imageWidth * zoom;
    const drawHeight = imageHeight * zoom;

    if (panX < cssWidth && panY < cssHeight && panX + drawWidth > 0 && panY + drawHeight > 0) {
      // Checkerboard transparency background, clipped to the image rectangle.
      ctx.save();
      ctx.beginPath();
      ctx.rect(panX, panY, drawWidth, drawHeight);
      ctx.clip();
      ctx.fillStyle = makeCheckerPattern(ctx) ?? "#25252a";
      ctx.fillRect(panX, panY, drawWidth, drawHeight);

      // Upload the pixel buffer into a native-resolution offscreen canvas, then scale with
      // nearest-neighbour sampling so pixels stay crisp at any zoom.
      let bufferCanvas = bufferCanvasRef.current;
      if (!bufferCanvas) {
        bufferCanvas = document.createElement("canvas");
        bufferCanvasRef.current = bufferCanvas;
      }
      if (bufferCanvas.width !== imageWidth || bufferCanvas.height !== imageHeight) {
        bufferCanvas.width = imageWidth;
        bufferCanvas.height = imageHeight;
      }
      const bufferCtx = bufferCanvas.getContext("2d");
      if (bufferCtx) {
        if (
          !imageDataRef.current ||
          imageDataRef.current.width !== imageWidth ||
          imageDataRef.current.height !== imageHeight
        ) {
          imageDataRef.current = new ImageData(imageWidth, imageHeight);
        }
        imageDataRef.current.data.set(buffer.data);
        bufferCtx.putImageData(imageDataRef.current, 0, 0);
        ctx.drawImage(
          bufferCanvas,
          0,
          0,
          imageWidth,
          imageHeight,
          panX,
          panY,
          drawWidth,
          drawHeight,
        );
      }

      // Pixel grid, only when individual pixels are large enough to read.
      if (current.grid && zoom >= 4) {
        ctx.fillStyle = "rgba(255, 255, 255, 0.13)";
        const startX = Math.max(0, Math.floor(-panX / zoom));
        const endX = Math.min(imageWidth, Math.ceil((cssWidth - panX) / zoom));
        for (let x = startX; x <= endX; x += 1) {
          const px = Math.round(panX + x * zoom);
          ctx.fillRect(px, panY, 1, drawHeight);
        }
        const startY = Math.max(0, Math.floor(-panY / zoom));
        const endY = Math.min(imageHeight, Math.ceil((cssHeight - panY) / zoom));
        for (let y = startY; y <= endY; y += 1) {
          const py = Math.round(panY + y * zoom);
          ctx.fillRect(panX, py, drawWidth, 1);
        }
      }
      ctx.restore();

      // Crisp outline around the image.
      ctx.strokeStyle = "rgba(255, 255, 255, 0.32)";
      ctx.lineWidth = 1;
      ctx.strokeRect(
        Math.round(panX) + 0.5,
        Math.round(panY) + 0.5,
        Math.max(0, Math.round(drawWidth) - 1),
        Math.max(0, Math.round(drawHeight) - 1),
      );

      // Hovered pixel indicator.
      const hovered = hoverRef.current;
      if (
        hovered &&
        hovered.x >= 0 &&
        hovered.y >= 0 &&
        hovered.x < imageWidth &&
        hovered.y < imageHeight
      ) {
        const hx = panX + hovered.x * zoom;
        const hy = panY + hovered.y * zoom;
        ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
        ctx.fillRect(hx, hy, zoom, zoom);
        ctx.strokeStyle = current.tool === "erase" ? "#fca5a5" : "#ffffff";
        ctx.lineWidth = 1;
        ctx.strokeRect(
          Math.round(hx) + 0.5,
          Math.round(hy) + 0.5,
          Math.max(0, Math.round(zoom) - 1),
          Math.max(0, Math.round(zoom) - 1),
        );
      }
    }
  }, []);

  // Keep the view fitted until the user manually zooms or pans; resizing the window never
  // changes the real pixel buffer dimensions.
  useEffect(() => {
    const dimsKey = `${width}x${height}`;
    if (dimsKeyRef.current !== dimsKey) {
      dimsKeyRef.current = dimsKey;
      touchedRef.current = false;
    }
    if (viewport.width <= 0 || viewport.height <= 0) return;
    if (!touchedRef.current) {
      const next = computeFitView(viewport, width, height);
      const current = viewRef.current;
      if (next.zoom !== current.zoom || next.panX !== current.panX || next.panY !== current.panY) {
        setView(next);
      }
      return;
    }
    const clamped = clampPan(viewRef.current, viewport, width, height);
    const current = viewRef.current;
    if (clamped.panX !== current.panX || clamped.panY !== current.panY) setView(clamped);
  }, [width, height, viewport, setView]);

  // Observe viewport size changes.
  useEffect(() => {
    const viewportEl = viewportRef.current;
    if (!viewportEl) return;
    const update = () => {
      const next = { width: viewportEl.clientWidth, height: viewportEl.clientHeight };
      setViewport((previous) =>
        previous.width === next.width && previous.height === next.height ? previous : next,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewportEl);
    return () => observer.disconnect();
  }, []);

  // Redraw whenever pixels, view, hover or grid settings change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: draw reads the latest state from refs; these values are explicit redraw triggers.
  useEffect(() => {
    draw();
  }, [version, width, height, grid, tool, view, hover, viewport, draw]);

  // Track held Space for temporary pan mode; prevent it from activating focused buttons.
  useEffect(() => {
    function isTypingTarget(target: EventTarget | null): boolean {
      return (
        target instanceof HTMLElement &&
        Boolean(target.closest("input, textarea, select, [contenteditable=true]"))
      );
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.code !== "Space" || isTypingTarget(event.target)) return;
      event.preventDefault();
      if (!spaceRef.current) {
        spaceRef.current = true;
        setSpaceHeld(true);
      }
    }
    function onKeyUp(event: KeyboardEvent) {
      if (event.code !== "Space") return;
      spaceRef.current = false;
      setSpaceHeld(false);
    }
    function onBlur() {
      spaceRef.current = false;
      setSpaceHeld(false);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // Wheel zoom anchored at the cursor. Registered natively so preventDefault works.
  useEffect(() => {
    const viewportEl = viewportRef.current;
    if (!viewportEl) return;
    function onWheel(event: WheelEvent) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const current = propsRef.current;
      const view = viewRef.current;
      const delta =
        event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * 400 : event.deltaY;
      const clampedDelta = Math.max(-300, Math.min(300, delta));
      const nextZoom = clampZoom(view.zoom * Math.exp(-clampedDelta * 0.0015));
      const next = zoomViewAt(
        view,
        event.clientX - rect.left,
        event.clientY - rect.top,
        nextZoom,
        { width: rect.width, height: rect.height },
        current.width,
        current.height,
      );
      touchedRef.current = true;
      setView(next);
    }
    viewportEl.addEventListener("wheel", onWheel, { passive: false });
    return () => viewportEl.removeEventListener("wheel", onWheel);
  }, [setView]);

  function updateHover(clientX: number, clientY: number) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const current = propsRef.current;
    const location = screenToPixel(
      clientX,
      clientY,
      rect.left,
      rect.top,
      viewRef.current,
      current.width,
      current.height,
    );
    setHoverPoint(location.inside ? { x: location.x, y: location.y } : null);
  }

  function finishStroke() {
    const gesture = gestureRef.current;
    if (!gesture || gesture.kind !== "stroke") return;
    gestureRef.current = null;
    propsRef.current.onCommit(gesture.before);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const current = propsRef.current;
    if (event.pointerType === "mouse" && event.button === 1) event.preventDefault();
    canvas.focus({ preventScroll: true });
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture can fail for synthetic events; drawing still works without it.
    }

    // Two fingers start a pinch-zoom / two-finger pan gesture.
    if (pointersRef.current.size === 2) {
      if (gestureRef.current?.kind === "stroke") finishStroke();
      gestureRef.current = null;
      const points = Array.from(pointersRef.current.values());
      const first = points[0];
      const second = points[1];
      if (!first || !second) return;
      const rect = canvas.getBoundingClientRect();
      const view = viewRef.current;
      const midX = (first.x + second.x) / 2 - rect.left;
      const midY = (first.y + second.y) / 2 - rect.top;
      const startDist = Math.hypot(first.x - second.x, first.y - second.y) || 1;
      gestureRef.current = {
        kind: "pinch",
        startDist,
        startZoom: view.zoom,
        imageX: (midX - view.panX) / view.zoom,
        imageY: (midY - view.panY) / view.zoom,
      };
      touchedRef.current = true;
      setHoverPoint(null);
      return;
    }
    if (pointersRef.current.size > 2 || gestureRef.current) return;

    // Middle mouse button or held Space starts panning.
    if (event.button === 1 || spaceRef.current) {
      const view = viewRef.current;
      gestureRef.current = {
        kind: "pan",
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        panX: view.panX,
        panY: view.panY,
      };
      touchedRef.current = true;
      setHoverPoint(null);
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0 && event.button !== 2) return;

    const rect = canvas.getBoundingClientRect();
    const location = screenToPixel(
      event.clientX,
      event.clientY,
      rect.left,
      rect.top,
      viewRef.current,
      current.width,
      current.height,
    );
    if (!location.inside) return;

    const effectiveTool: ToolId = event.button === 2 ? "erase" : current.tool;
    if (effectiveTool === "sample") {
      current.onSample(getPixel(current.bufferRef.current, location.x, location.y));
      return;
    }
    if (effectiveTool === "fill") {
      const before = clonePixelBuffer(current.bufferRef.current);
      if (floodFill(current.bufferRef.current, location.x, location.y, current.color)) {
        current.onCommit(before);
      }
      return;
    }

    const before = clonePixelBuffer(current.bufferRef.current);
    const paint = effectiveTool === "erase" ? TRANSPARENT : current.color;
    setPixel(current.bufferRef.current, location.x, location.y, paint);
    gestureRef.current = {
      kind: "stroke",
      pointerId: event.pointerId,
      last: { x: location.x, y: location.y },
      before,
      erase: effectiveTool === "erase",
    };
    current.onChange();
    if (event.pointerType !== "touch") updateHover(event.clientX, event.clientY);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (pointersRef.current.has(event.pointerId)) {
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    const gesture = gestureRef.current;
    const rect = canvas.getBoundingClientRect();
    const current = propsRef.current;
    const view = viewRef.current;

    if (gesture?.kind === "pinch") {
      if (pointersRef.current.size < 2) return;
      const points = Array.from(pointersRef.current.values());
      const first = points[0];
      const second = points[1];
      if (!first || !second) return;
      const dist = Math.hypot(first.x - second.x, first.y - second.y) || 1;
      const zoom = clampZoom(gesture.startZoom * (dist / gesture.startDist));
      const midX = (first.x + second.x) / 2 - rect.left;
      const midY = (first.y + second.y) / 2 - rect.top;
      const next = clampPan(
        {
          zoom,
          panX: midX - gesture.imageX * zoom,
          panY: midY - gesture.imageY * zoom,
        },
        { width: rect.width, height: rect.height },
        current.width,
        current.height,
      );
      setView(next);
      return;
    }
    if (gesture?.kind === "pan") {
      if (gesture.pointerId !== event.pointerId) return;
      const next = clampPan(
        {
          zoom: view.zoom,
          panX: gesture.panX + (event.clientX - gesture.startX),
          panY: gesture.panY + (event.clientY - gesture.startY),
        },
        { width: rect.width, height: rect.height },
        current.width,
        current.height,
      );
      setView(next);
      return;
    }
    if (gesture?.kind === "stroke") {
      if (gesture.pointerId !== event.pointerId) return;
      const location = screenToPixel(
        event.clientX,
        event.clientY,
        rect.left,
        rect.top,
        view,
        current.width,
        current.height,
      );
      if (location.x === gesture.last.x && location.y === gesture.last.y) return;
      paintLine(
        current.bufferRef.current,
        gesture.last,
        { x: location.x, y: location.y },
        gesture.erase ? TRANSPARENT : current.color,
      );
      gesture.last = { x: location.x, y: location.y };
      current.onChange();
      return;
    }
    if (event.pointerType !== "touch") updateHover(event.clientX, event.clientY);
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    pointersRef.current.delete(event.pointerId);
    const gesture = gestureRef.current;
    if (gesture?.kind === "pinch") {
      if (pointersRef.current.size < 2) gestureRef.current = null;
    } else if (gesture?.kind === "pan" && gesture.pointerId === event.pointerId) {
      gestureRef.current = null;
    } else if (gesture?.kind === "stroke" && gesture.pointerId === event.pointerId) {
      finishStroke();
      if (event.pointerType === "touch") setHoverPoint(null);
      else updateHover(event.clientX, event.clientY);
    }
    if (event.pointerType === "touch" && pointersRef.current.size === 0) setHoverPoint(null);
    if (canvas?.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }

  function viewportRect() {
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    return { width: rect?.width ?? viewport.width, height: rect?.height ?? viewport.height };
  }

  function zoomBy(factor: number) {
    const current = propsRef.current;
    const rect = viewportRect();
    touchedRef.current = true;
    setView(zoomStepView(viewRef.current, factor, rect, current.width, current.height));
  }

  function fitToViewport() {
    const current = propsRef.current;
    const rect = viewportRect();
    touchedRef.current = false;
    setView(computeFitView(rect, current.width, current.height));
  }

  function resetToActualSize() {
    const current = propsRef.current;
    const rect = viewportRect();
    touchedRef.current = true;
    setView(resetView(rect, current.width, current.height));
  }

  const cursorClass = spaceHeld
    ? "cursor-grab active:cursor-grabbing"
    : tool === "fill"
      ? "cursor-cell"
      : tool === "sample"
        ? "cursor-copy"
        : "cursor-crosshair";

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={viewportRef}
        className="relative min-h-0 flex-1 touch-none overflow-hidden bg-[#0b0b0e]"
      >
        <canvas
          ref={canvasRef}
          tabIndex={0}
          aria-label="像素画布"
          data-zoom={view.zoom}
          data-pan-x={Math.round(view.panX)}
          data-pan-y={Math.round(view.panY)}
          className={`absolute inset-0 size-full touch-none select-none outline-none ${cursorClass}`}
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onPointerLeave={(event) => {
            if (!gestureRef.current && event.pointerType !== "touch") setHoverPoint(null);
          }}
        />
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-400">
        <span className="flex items-center gap-1.5">
          <span
            className="alpha-board size-3.5 shrink-0 rounded border border-zinc-600"
            style={{ backgroundColor: rgbaCss(color) }}
          />
          <span className="text-zinc-300">{TOOL_LABELS[tool]}</span>
        </span>
        <span className="min-w-20 tabular-nums" data-coordinates>
          {hover ? `X ${hover.x} · Y ${hover.y}` : "X — · Y —"}
        </span>
        <span className="ml-auto flex items-center gap-0.5">
          <button
            type="button"
            aria-label="缩小"
            title="缩小"
            className="action min-h-8 px-1.5"
            onClick={() => zoomBy(1 / 1.5)}
          >
            <ZoomOut size={15} />
          </button>
          <span
            aria-label="缩放比例"
            className="w-14 text-center tabular-nums text-zinc-200"
            data-zoom
          >
            {Math.round(view.zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="放大"
            title="放大"
            className="action min-h-8 px-1.5"
            onClick={() => zoomBy(1.5)}
          >
            <ZoomIn size={15} />
          </button>
          <button
            type="button"
            aria-label="适应画布"
            title="适应画布"
            className="action min-h-8 gap-1 px-2 text-xs"
            onClick={fitToViewport}
          >
            <Maximize2 size={14} />
            <span className="hidden sm:inline">适应</span>
          </button>
          <button
            type="button"
            aria-label="重置视图"
            title="重置视图（100%）"
            className="action min-h-8 gap-1 px-2 text-xs"
            onClick={resetToActualSize}
          >
            <RotateCcw size={14} />
            <span className="hidden sm:inline">100%</span>
          </button>
        </span>
        <span className="tabular-nums" data-canvas-size>
          {width} × {height} px
        </span>
      </div>
    </div>
  );
}
