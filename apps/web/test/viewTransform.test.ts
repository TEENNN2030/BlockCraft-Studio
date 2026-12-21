import { describe, expect, it } from "vitest";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampPan,
  clampZoom,
  computeFitView,
  resetView,
  screenToPixel,
  zoomStepView,
  zoomViewAt,
} from "../src/components/texture-editor/viewTransform.js";

const VIEWPORT = { width: 800, height: 600 };

describe("view transform", () => {
  it("clamps zoom to supported bounds", () => {
    expect(clampZoom(0)).toBe(MIN_ZOOM);
    expect(clampZoom(999)).toBe(MAX_ZOOM);
    expect(clampZoom(Number.NaN)).toBe(1);
  });

  it("fits an image into the viewport and centers it", () => {
    const fit = computeFitView(VIEWPORT, 16, 16);
    expect(fit.zoom).toBe(32);
    expect(fit.panX).toBe(Math.round((800 - 16 * fit.zoom) / 2));
    expect(fit.panY).toBe(Math.round((600 - 16 * fit.zoom) / 2));
    const wide = computeFitView(VIEWPORT, 64, 16);
    expect(wide.zoom).toBe(11);
    expect(wide.panX).toBeGreaterThan(0);
  });

  it("uses fractional zoom for images larger than the viewport", () => {
    const fit = computeFitView({ width: 400, height: 300 }, 512, 512, 20);
    expect(fit.zoom).toBeLessThan(1);
    expect(fit.zoom).toBeGreaterThan(0.5);
    expect(512 * fit.zoom).toBeLessThanOrEqual(360);
  });

  it("zooms around an anchor so the pixel under the cursor stays fixed", () => {
    const start = { zoom: 10, panX: 100, panY: 50 };
    const anchor = { x: 260, y: 150 };
    const imageXBefore = (anchor.x - start.panX) / start.zoom;
    const imageYBefore = (anchor.y - start.panY) / start.zoom;
    const next = zoomViewAt(start, anchor.x, anchor.y, 20, VIEWPORT, 16, 16);
    expect(next.zoom).toBe(20);
    expect((anchor.x - next.panX) / next.zoom).toBeCloseTo(imageXBefore, 6);
    expect((anchor.y - next.panY) / next.zoom).toBeCloseTo(imageYBefore, 6);
  });

  it("maps client coordinates to pixels consistently at every zoom and pan", () => {
    const view = { zoom: 16, panX: 120, panY: 80 };
    // Pixel (0,0) spans screen x [120,136), y [80,96).
    expect(screenToPixel(120, 80, 0, 0, view, 16, 16)).toEqual({ x: 0, y: 0, inside: true });
    expect(screenToPixel(135.9, 95.9, 0, 0, view, 16, 16)).toEqual({ x: 0, y: 0, inside: true });
    expect(screenToPixel(136, 96, 0, 0, view, 16, 16)).toEqual({ x: 1, y: 1, inside: true });
    expect(screenToPixel(120 + 15 * 16 + 15, 80 + 15 * 16 + 15, 0, 0, view, 16, 16)).toEqual({
      x: 15,
      y: 15,
      inside: true,
    });
    // Offsets from the canvas position (dialog/scroll offsets) are subtracted.
    expect(screenToPixel(50 + 120 + 3 * 16 + 5, 40 + 80 + 2 * 16 + 5, 50, 40, view, 16, 16)).toEqual({
      x: 3,
      y: 2,
      inside: true,
    });
    // Outside points are reported but not marked inside.
    expect(screenToPixel(119, 80, 0, 0, view, 16, 16).inside).toBe(false);
    expect(screenToPixel(120 + 16 * 16, 80, 0, 0, view, 16, 16)).toEqual({
      x: 16,
      y: 0,
      inside: false,
    });
  });

  it("maps accurately after zooming in and panning", () => {
    const zoomed = zoomViewAt({ zoom: 8, panX: 0, panY: 0 }, 200, 150, 24, VIEWPORT, 16, 16);
    const panned = clampPan({ ...zoomed, panX: zoomed.panX - 40, panY: zoomed.panY - 30 }, VIEWPORT, 16, 16);
    const pixel = screenToPixel(300, 220, 0, 0, panned, 16, 16);
    const expectedX = Math.floor((300 - panned.panX) / panned.zoom);
    const expectedY = Math.floor((220 - panned.panY) / panned.zoom);
    expect(pixel.x).toBe(expectedX);
    expect(pixel.y).toBe(expectedY);
  });

  it("clamps panning so the image cannot disappear completely", () => {
    const view = { zoom: 10, panX: 0, panY: 0 };
    const farRight = clampPan({ ...view, panX: 99999, panY: -99999 }, VIEWPORT, 16, 16);
    expect(farRight.panX).toBe(VIEWPORT.width - 24);
    expect(farRight.panY).toBe(-160 + 24);
    const inside = clampPan({ ...view, panX: 100, panY: 100 }, VIEWPORT, 16, 16);
    expect(inside).toEqual({ zoom: 10, panX: 100, panY: 100 });
  });

  it("zooms by steps around the viewport center and resets to 100%", () => {
    const start = computeFitView(VIEWPORT, 16, 16);
    const zoomedIn = zoomStepView(start, 1.5, VIEWPORT, 16, 16);
    expect(zoomedIn.zoom).toBeGreaterThan(start.zoom);
    const zoomedOut = zoomStepView(start, 1 / 1.5, VIEWPORT, 16, 16);
    expect(zoomedOut.zoom).toBeLessThan(start.zoom);
    const reset = resetView(VIEWPORT, 16, 16);
    expect(reset).toEqual({ zoom: 1, panX: 392, panY: 292 });
  });
});
