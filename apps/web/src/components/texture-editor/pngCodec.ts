import { base64ToBytes, bytesToBase64 } from "@mc-studio/bedrock";
import { type PixelBuffer, createPixelBuffer } from "./pixelBuffer.js";

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    const tableValue = CRC_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = tableValue ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint32(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) * 0x1000000 +
      ((bytes[offset + 1] ?? 0) << 16) +
      ((bytes[offset + 2] ?? 0) << 8) +
      (bytes[offset + 3] ?? 0)) >>>
    0
  );
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const result = new Uint8Array(12 + data.length);
  writeUint32(result, 0, data.length);
  for (let i = 0; i < 4; i += 1) result[4 + i] = type.charCodeAt(i);
  result.set(data, 8);
  writeUint32(result, 8 + data.length, crc32(result.subarray(4, 8 + data.length)));
  return result;
}

async function transformBytes(
  bytes: Uint8Array,
  stream: "CompressionStream" | "DecompressionStream",
  format: "deflate" | "deflate-raw",
): Promise<Uint8Array> {
  const Ctor = globalThis[stream];
  if (!Ctor) throw new Error("当前浏览器不支持 PNG 压缩流，请更换现代浏览器。");
  const source = new Blob([bytes as BlobPart]).stream().pipeThrough(new Ctor(format));
  return new Uint8Array(await new Response(source).arrayBuffer());
}

/**
 * Encodes a pixel buffer as an RGBA 8-bit PNG (base64, without data URL prefix). The encoding
 * keeps every RGBA byte exactly, including partial alpha values.
 */
export async function encodePngBase64(buffer: PixelBuffer): Promise<string> {
  const { width, height, data } = buffer;
  if (width <= 0 || height <= 0) throw new Error("画布尺寸无效。");
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type: None
    raw.set(data.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }
  const compressed = await transformBytes(raw, "CompressionStream", "deflate");
  const header = new Uint8Array(13);
  writeUint32(header, 0, width);
  writeUint32(header, 4, height);
  header[8] = 8; // bit depth
  header[9] = 6; // color type: RGBA
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  const parts = [
    new Uint8Array(PNG_SIGNATURE),
    chunk("IHDR", header),
    chunk("IDAT", compressed),
    chunk("IEND", new Uint8Array(0)),
  ];
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const png = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return bytesToBase64(png);
}

interface PngHeader {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
  idat: Uint8Array[];
}

function parseChunks(bytes: Uint8Array): PngHeader | undefined {
  if (bytes.length < 8 || !PNG_SIGNATURE.every((value, index) => bytes[index] === value)) {
    return undefined;
  }
  let offset = 8;
  let header: PngHeader | undefined;
  const idat: Uint8Array[] = [];
  while (offset + 8 <= bytes.length) {
    const length = readUint32(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4] ?? 0,
      bytes[offset + 5] ?? 0,
      bytes[offset + 6] ?? 0,
      bytes[offset + 7] ?? 0,
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) return undefined;
    const data = bytes.subarray(dataStart, dataEnd);
    if (type === "IHDR" && data.length >= 13) {
      header = {
        width: readUint32(data, 0),
        height: readUint32(data, 4),
        bitDepth: data[8] ?? 0,
        colorType: data[9] ?? 0,
        interlace: data[12] ?? 0,
        idat,
      };
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4;
  }
  if (!header || header.width <= 0 || header.height <= 0) return undefined;
  return header;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilter(raw: Uint8Array, width: number, height: number, bytesPerPixel: number): Uint8Array {
  const stride = width * bytesPerPixel;
  const out = new Uint8Array(stride * height);
  let sourceOffset = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[sourceOffset] ?? 0;
    sourceOffset += 1;
    const rowStart = y * stride;
    const prevStart = rowStart - stride;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[sourceOffset + x] ?? 0;
      const left = x >= bytesPerPixel ? (out[rowStart + x - bytesPerPixel] ?? 0) : 0;
      const up = y > 0 ? (out[prevStart + x] ?? 0) : 0;
      const upLeft = y > 0 && x >= bytesPerPixel ? (out[prevStart + x - bytesPerPixel] ?? 0) : 0;
      let decoded: number;
      switch (filter) {
        case 1:
          decoded = value + left;
          break;
        case 2:
          decoded = value + up;
          break;
        case 3:
          decoded = value + Math.floor((left + up) / 2);
          break;
        case 4:
          decoded = value + paeth(left, up, upLeft);
          break;
        default:
          decoded = value;
      }
      out[rowStart + x] = decoded & 0xff;
    }
    sourceOffset += stride;
  }
  return out;
}

async function decodeWithCanvas(bytes: Uint8Array): Promise<PixelBuffer> {
  if (typeof document === "undefined" || typeof createImageBitmap === "undefined") {
    throw new Error("无法解码该 PNG（仅支持 8 位 RGBA 非隔行 PNG）。");
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: "image/png" }));
  } catch {
    throw new Error("无法解码这张 PNG，请重新选择。");
  }
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    bitmap.close();
    throw new Error("当前浏览器无法创建画布。");
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return {
    width: canvas.width,
    height: canvas.height,
    data: new Uint8ClampedArray(image.data),
  };
}

/**
 * Decodes a PNG (base64) into a pixel buffer. RGBA 8-bit non-interlaced PNGs are decoded
 * losslessly without going through canvas premultiplication; other PNG variants fall back to
 * the browser's image decoder.
 */
export async function decodePngBase64(base64: string): Promise<PixelBuffer> {
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(base64.replace(/^data:image\/png;base64,/, ""));
  } catch {
    throw new Error("PNG 数据格式无效。");
  }
  const header = parseChunks(bytes);
  if (!header) throw new Error("无法解码这张 PNG，请重新选择。");
  if (header.bitDepth === 8 && header.colorType === 6 && header.interlace === 0) {
    const totalIdat = header.idat.reduce((sum, part) => sum + part.length, 0);
    const compressed = new Uint8Array(totalIdat);
    let offset = 0;
    for (const part of header.idat) {
      compressed.set(part, offset);
      offset += part.length;
    }
    const raw = await transformBytes(compressed, "DecompressionStream", "deflate");
    const expected = (header.width * 4 + 1) * header.height;
    if (raw.length < expected) throw new Error("PNG 图像数据不完整。");
    const pixels = unfilter(raw, header.width, header.height, 4);
    return {
      width: header.width,
      height: header.height,
      data: new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength),
    };
  }
  const fallback = await decodeWithCanvas(bytes);
  if (fallback.width === 0 || fallback.height === 0) throw new Error("PNG 尺寸无效。");
  return fallback;
}

export function createEmptyBuffer(width: number, height: number): PixelBuffer {
  return createPixelBuffer(width, height);
}
