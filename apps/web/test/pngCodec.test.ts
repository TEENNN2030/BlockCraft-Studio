import { describe, expect, it } from "vitest";
import { createPixelBuffer, getPixel, setPixel } from "../src/components/texture-editor/pixelBuffer.js";
import {
  decodePngBase64,
  encodePngBase64,
} from "../src/components/texture-editor/pngCodec.js";

describe("PNG codec", () => {
  it("round-trips RGBA pixels including partial alpha exactly", async () => {
    const buffer = createPixelBuffer(5, 3);
    setPixel(buffer, 0, 0, { r: 255, g: 0, b: 0, a: 255 });
    setPixel(buffer, 1, 0, { r: 52, g: 211, b: 153, a: 128 });
    setPixel(buffer, 2, 1, { r: 10, g: 20, b: 30, a: 1 });
    setPixel(buffer, 4, 2, { r: 200, g: 100, b: 50, a: 77 });
    const base64 = await encodePngBase64(buffer);
    expect(base64.slice(0, 8)).not.toBe("");
    const decoded = await decodePngBase64(base64);
    expect(decoded.width).toBe(5);
    expect(decoded.height).toBe(3);
    expect(Array.from(decoded.data)).toEqual(Array.from(buffer.data));
    expect(getPixel(decoded, 1, 0)).toEqual({ r: 52, g: 211, b: 153, a: 128 });
  });

  it("produces a valid PNG signature and IHDR", async () => {
    const buffer = createPixelBuffer(16, 8);
    const base64 = await encodePngBase64(buffer);
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    expect(Array.from(bytes.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(String.fromCharCode(...bytes.slice(12, 16))).toBe("IHDR");
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(16)).toBe(16);
    expect(view.getUint32(20)).toBe(8);
    expect(bytes[24]).toBe(8);
    expect(bytes[25]).toBe(6);
  });

  it("rejects invalid PNG data", async () => {
    await expect(decodePngBase64("not-a-png")).rejects.toThrow();
    const broken = await encodePngBase64(createPixelBuffer(2, 2));
    const bytes = Uint8Array.from(atob(broken), (char) => char.charCodeAt(0));
    bytes[45] = (bytes[45] ?? 0) ^ 0xff;
    const tampered = btoa(String.fromCharCode(...bytes));
    await expect(decodePngBase64(tampered)).rejects.toThrow();
  });
});
