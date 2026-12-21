import { describe, expect, it } from "vitest";
import {
  DEFAULT_TEXTURE_SIZE,
  MAX_TEXTURE_DIMENSION,
  TEXTURE_SIZE_OPTIONS,
  TRANSPARENT,
  clonePixelBuffer,
  createPixelBuffer,
  floodFill,
  getPixel,
  hexToRgb,
  isPixelBufferEmpty,
  normalizeHexColor,
  paintLine,
  pixelBuffersEqual,
  resizePixelBuffer,
  rgbToHex,
  setPixel,
  toRgba,
} from "../src/components/texture-editor/pixelBuffer.js";

const RED = toRgba("#ff0000", 255);
const BLUE = toRgba("#0000ff", 255);

describe("pixel buffer basics", () => {
  it("exposes the supported size limits", () => {
    expect(MAX_TEXTURE_DIMENSION).toBe(512);
    expect(DEFAULT_TEXTURE_SIZE).toBe(16);
    expect(TEXTURE_SIZE_OPTIONS).toContain(512);
  });

  it("creates, clones and compares buffers", () => {
    const buffer = createPixelBuffer(4, 3);
    expect(buffer.data.length).toBe(4 * 3 * 4);
    expect(isPixelBufferEmpty(buffer)).toBe(true);
    const clone = clonePixelBuffer(buffer);
    expect(pixelBuffersEqual(buffer, clone)).toBe(true);
    setPixel(buffer, 1, 1, RED);
    expect(pixelBuffersEqual(buffer, clone)).toBe(false);
    expect(isPixelBufferEmpty(clone)).toBe(true);
    expect(clone.data).not.toBe(buffer.data);
  });

  it("sets and gets pixels without blending and ignores out of bounds writes", () => {
    const buffer = createPixelBuffer(2, 2);
    expect(setPixel(buffer, 1, 0, toRgba("#ff0000", 128))).toBe(true);
    expect(setPixel(buffer, -1, 0, RED)).toBe(false);
    expect(setPixel(buffer, 2, 0, RED)).toBe(false);
    expect(setPixel(buffer, 0, 2, RED)).toBe(false);
    expect(getPixel(buffer, 1, 0)).toEqual({ r: 255, g: 0, b: 0, a: 128 });
    expect(getPixel(buffer, 0, 0)).toEqual(TRANSPARENT);
    expect(getPixel(buffer, 9, 9)).toEqual(TRANSPARENT);
    // Overwriting replaces alpha instead of blending.
    setPixel(buffer, 1, 0, toRgba("#00ff00", 255));
    expect(getPixel(buffer, 1, 0)).toEqual({ r: 0, g: 255, b: 0, a: 255 });
  });

  it("parses and normalizes hex colors", () => {
    expect(normalizeHexColor("#ABC")).toBe("#aabbcc");
    expect(normalizeHexColor("34d399")).toBe("#34d399");
    expect(normalizeHexColor(" #FF00AA ")).toBe("#ff00aa");
    expect(normalizeHexColor("zzzzzz")).toBeUndefined();
    expect(hexToRgb("#0f8")).toEqual({ r: 0, g: 255, b: 136 });
    expect(rgbToHex(300, -5, 16)).toBe("#ff0010");
    expect(toRgba("#ffffff", 999)).toEqual({ r: 255, g: 255, b: 255, a: 255 });
    expect(toRgba("#zzzzzz", 10)).toEqual({ r: 0, g: 0, b: 0, a: 10 });
  });
});

describe("drawing operations", () => {
  it("paints a continuous line between two pixels", () => {
    const buffer = createPixelBuffer(8, 8);
    paintLine(buffer, { x: 0, y: 0 }, { x: 5, y: 0 }, RED);
    for (let x = 0; x <= 5; x += 1) expect(getPixel(buffer, x, 0)).toEqual(RED);
    expect(getPixel(buffer, 6, 0).a).toBe(0);
    paintLine(buffer, { x: 0, y: 2 }, { x: 2, y: 4 }, BLUE);
    expect(getPixel(buffer, 0, 2)).toEqual(BLUE);
    expect(getPixel(buffer, 1, 3)).toEqual(BLUE);
    expect(getPixel(buffer, 2, 4)).toEqual(BLUE);
  });

  it("clips lines that leave the canvas", () => {
    const buffer = createPixelBuffer(4, 4);
    paintLine(buffer, { x: -3, y: 1 }, { x: 6, y: 1 }, RED);
    for (let x = 0; x < 4; x += 1) expect(getPixel(buffer, x, 1)).toEqual(RED);
    expect(getPixel(buffer, 0, 0).a).toBe(0);
  });

  it("flood fills only the connected region with the exact same RGBA", () => {
    const buffer = createPixelBuffer(5, 5);
    // Draw a vertical barrier in the middle with an opaque red line.
    for (let y = 0; y < 5; y += 1) setPixel(buffer, 2, y, RED);
    expect(floodFill(buffer, 0, 0, BLUE)).toBe(true);
    // Left side filled, right side untouched, barrier untouched.
    expect(getPixel(buffer, 0, 0)).toEqual(BLUE);
    expect(getPixel(buffer, 1, 4)).toEqual(BLUE);
    expect(getPixel(buffer, 2, 2)).toEqual(RED);
    expect(getPixel(buffer, 3, 0).a).toBe(0);
  });

  it("treats transparent pixels as a fillable color and supports clearing regions", () => {
    const buffer = createPixelBuffer(3, 3);
    setPixel(buffer, 0, 0, RED);
    setPixel(buffer, 2, 2, RED);
    // Transparent region is connected around the two red pixels.
    expect(floodFill(buffer, 1, 1, BLUE)).toBe(true);
    expect(getPixel(buffer, 0, 0)).toEqual(RED);
    expect(getPixel(buffer, 2, 2)).toEqual(RED);
    expect(getPixel(buffer, 1, 1)).toEqual(BLUE);
    expect(getPixel(buffer, 0, 2)).toEqual(BLUE);
    // Filling with transparent clears only the connected blue area.
    expect(floodFill(buffer, 1, 1, TRANSPARENT)).toBe(true);
    expect(getPixel(buffer, 1, 1).a).toBe(0);
    expect(getPixel(buffer, 0, 0)).toEqual(RED);
    expect(getPixel(buffer, 2, 2)).toEqual(RED);
    // Same-color fill is a no-op.
    expect(floodFill(buffer, 0, 0, RED)).toBe(false);
  });

  it("handles alpha boundaries in flood fill", () => {
    const buffer = createPixelBuffer(3, 1);
    setPixel(buffer, 0, 0, toRgba("#ff0000", 128));
    setPixel(buffer, 1, 0, toRgba("#ff0000", 255));
    setPixel(buffer, 2, 0, toRgba("#ff0000", 128));
    // Same RGB but different alpha must not be merged.
    expect(floodFill(buffer, 0, 0, BLUE)).toBe(true);
    expect(getPixel(buffer, 0, 0)).toEqual(BLUE);
    expect(getPixel(buffer, 1, 0)).toEqual({ r: 255, g: 0, b: 0, a: 255 });
    expect(getPixel(buffer, 2, 0)).toEqual({ r: 255, g: 0, b: 0, a: 128 });
  });

  it("returns false for out of bounds flood fills", () => {
    const buffer = createPixelBuffer(2, 2);
    expect(floodFill(buffer, -1, 0, RED)).toBe(false);
    expect(floodFill(buffer, 2, 2, RED)).toBe(false);
  });

  it("fills a large canvas completely without overflowing the work stack", () => {
    const buffer = createPixelBuffer(512, 512);
    expect(floodFill(buffer, 0, 0, BLUE)).toBe(true);
    expect(getPixel(buffer, 0, 0)).toEqual(BLUE);
    expect(getPixel(buffer, 511, 0)).toEqual(BLUE);
    expect(getPixel(buffer, 0, 511)).toEqual(BLUE);
    expect(getPixel(buffer, 511, 511)).toEqual(BLUE);
    expect(getPixel(buffer, 256, 256)).toEqual(BLUE);
  });
});

describe("resizing", () => {
  it("anchors existing pixels at the top-left when enlarging and pads with transparency", () => {
    const buffer = createPixelBuffer(2, 2);
    setPixel(buffer, 0, 0, RED);
    setPixel(buffer, 1, 1, BLUE);
    const enlarged = resizePixelBuffer(buffer, 4, 4);
    expect(enlarged.width).toBe(4);
    expect(getPixel(enlarged, 0, 0)).toEqual(RED);
    expect(getPixel(enlarged, 1, 1)).toEqual(BLUE);
    expect(getPixel(enlarged, 2, 0).a).toBe(0);
    expect(getPixel(enlarged, 3, 3).a).toBe(0);
  });

  it("crops pixels that fall outside when shrinking", () => {
    const buffer = createPixelBuffer(4, 4);
    setPixel(buffer, 0, 0, RED);
    setPixel(buffer, 3, 3, BLUE);
    const shrunk = resizePixelBuffer(buffer, 2, 3);
    expect(shrunk.width).toBe(2);
    expect(shrunk.height).toBe(3);
    expect(getPixel(shrunk, 0, 0)).toEqual(RED);
    expect(shrunk.data.length).toBe(2 * 3 * 4);
  });
});
