export interface PixelBuffer {
  width: number;
  height: number;
  /** RGBA bytes, length = width * height * 4. */
  data: Uint8ClampedArray;
}

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface PixelPoint {
  x: number;
  y: number;
}

export const MAX_TEXTURE_DIMENSION = 512;
export const TEXTURE_SIZE_OPTIONS = [16, 32, 64, 128, 256, 512] as const;
export const DEFAULT_TEXTURE_SIZE = 16;

export const TRANSPARENT: Rgba = { r: 0, g: 0, b: 0, a: 0 };

export function createPixelBuffer(width: number, height: number): PixelBuffer {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

export function clonePixelBuffer(buffer: PixelBuffer): PixelBuffer {
  return { width: buffer.width, height: buffer.height, data: new Uint8ClampedArray(buffer.data) };
}

export function pixelBuffersEqual(a: PixelBuffer, b: PixelBuffer): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  const left = a.data;
  const right = b.data;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

export function isPixelBufferEmpty(buffer: PixelBuffer): boolean {
  const data = buffer.data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 0) return false;
  }
  return true;
}

/** Parses `#rgb` / `#rrggbb` (with or without leading #). Returns lowercase `#rrggbb`. */
export function normalizeHexColor(input: string): string | undefined {
  let value = input.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(value)) {
    value = value
      .split("")
      .map((char) => char + char)
      .join("");
  }
  if (!/^[0-9a-f]{6}$/.test(value)) return undefined;
  return `#${value}`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | undefined {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return undefined;
  return {
    r: Number.parseInt(normalized.slice(1, 3), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    b: Number.parseInt(normalized.slice(5, 7), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
  return `#${[r, g, b].map((value) => clamp(value).toString(16).padStart(2, "0")).join("")}`;
}

export function toRgba(hex: string, alpha: number): Rgba {
  const rgb = hexToRgb(hex) ?? { r: 0, g: 0, b: 0 };
  return { ...rgb, a: Math.max(0, Math.min(255, Math.round(alpha))) };
}

export function getPixel(buffer: PixelBuffer, x: number, y: number): Rgba {
  if (x < 0 || y < 0 || x >= buffer.width || y >= buffer.height) return { ...TRANSPARENT };
  const index = (y * buffer.width + x) * 4;
  const { data } = buffer;
  return { r: data[index] ?? 0, g: data[index + 1] ?? 0, b: data[index + 2] ?? 0, a: data[index + 3] ?? 0 };
}

/** Writes a pixel without blending (pixel-art style overwrite). Returns true when inside bounds. */
export function setPixel(buffer: PixelBuffer, x: number, y: number, rgba: Rgba): boolean {
  if (x < 0 || y < 0 || x >= buffer.width || y >= buffer.height) return false;
  const index = (y * buffer.width + x) * 4;
  const { data } = buffer;
  data[index] = rgba.r;
  data[index + 1] = rgba.g;
  data[index + 2] = rgba.b;
  data[index + 3] = rgba.a;
  return true;
}

/** Paints a 1px line between two pixels using Bresenham's algorithm. */
export function paintLine(buffer: PixelBuffer, from: PixelPoint, to: PixelPoint, rgba: Rgba): void {
  let x0 = from.x;
  let y0 = from.y;
  const x1 = to.x;
  const y1 = to.y;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let error = dx + dy;
  // Guard against pathological coordinates far outside the canvas.
  const limit = Math.max(buffer.width, buffer.height) * 4 + 16;
  let steps = 0;
  while (steps < limit) {
    setPixel(buffer, x0, y0, rgba);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * error;
    if (e2 >= dy) {
      error += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      error += dx;
      y0 += sy;
    }
    steps += 1;
  }
}

function sameRgba(buffer: PixelBuffer, index: number, rgba: Rgba): boolean {
  const { data } = buffer;
  return (
    data[index] === rgba.r &&
    data[index + 1] === rgba.g &&
    data[index + 2] === rgba.b &&
    data[index + 3] === rgba.a
  );
}

function samePixel(buffer: PixelBuffer, index: number, target: [number, number, number, number]): boolean {
  const { data } = buffer;
  return (
    data[index] === target[0] &&
    data[index + 1] === target[1] &&
    data[index + 2] === target[2] &&
    data[index + 3] === target[3]
  );
}

/**
 * 4-connected flood fill. Matches the exact RGBA value of the clicked pixel (including fully
 * transparent pixels), so transparent regions and color borders are handled precisely.
 */
export function floodFill(buffer: PixelBuffer, x: number, y: number, rgba: Rgba): boolean {
  if (x < 0 || y < 0 || x >= buffer.width || y >= buffer.height) return false;
  const { width, height, data } = buffer;
  const startIndex = (y * width + x) * 4;
  if (sameRgba(buffer, startIndex, rgba)) return false;
  const target: [number, number, number, number] = [
    data[startIndex] ?? 0,
    data[startIndex + 1] ?? 0,
    data[startIndex + 2] ?? 0,
    data[startIndex + 3] ?? 0,
  ];
  const stack = new Int32Array(width * height);
  const visited = new Uint8Array(width * height);
  let top = 0;
  const startPixel = y * width + x;
  visited[startPixel] = 1;
  stack[top++] = startPixel;
  const tryPush = (neighbor: number) => {
    if (visited[neighbor] || !samePixel(buffer, neighbor * 4, target)) return;
    visited[neighbor] = 1;
    stack[top++] = neighbor;
  };
  while (top > 0) {
    const pixel = stack[--top] ?? 0;
    const index = pixel * 4;
    if (!samePixel(buffer, index, target)) continue;
    data[index] = rgba.r;
    data[index + 1] = rgba.g;
    data[index + 2] = rgba.b;
    data[index + 3] = rgba.a;
    const px = pixel % width;
    const py = (pixel - px) / width;
    if (px > 0) tryPush(pixel - 1);
    if (px < width - 1) tryPush(pixel + 1);
    if (py > 0) tryPush(pixel - width);
    if (py < height - 1) tryPush(pixel + width);
  }
  return true;
}

/** Resizes the canvas keeping existing pixels anchored at the top-left (crop or transparent pad). */
export function resizePixelBuffer(buffer: PixelBuffer, width: number, height: number): PixelBuffer {
  const next = createPixelBuffer(width, height);
  const copyWidth = Math.min(buffer.width, width);
  const copyHeight = Math.min(buffer.height, height);
  for (let y = 0; y < copyHeight; y += 1) {
    const from = y * buffer.width * 4;
    const to = y * width * 4;
    next.data.set(buffer.data.subarray(from, from + copyWidth * 4), to);
  }
  return next;
}
