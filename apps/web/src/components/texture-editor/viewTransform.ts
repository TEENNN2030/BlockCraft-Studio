export interface ViewState {
  /** CSS pixels per image pixel. */
  zoom: number;
  /** Image top-left offset inside the viewport, in CSS pixels. */
  panX: number;
  panY: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface PixelLocation {
  x: number;
  y: number;
  inside: boolean;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 64;
export const MAX_FIT_ZOOM = 32;
export const FIT_PADDING = 28;
export const PAN_MARGIN = 24;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

/** Keeps at least a small part of the image visible inside the viewport. */
export function clampPan(view: ViewState, viewport: ViewportSize, imageWidth: number, imageHeight: number): ViewState {
  const scaledWidth = imageWidth * view.zoom;
  const scaledHeight = imageHeight * view.zoom;
  const minX = -scaledWidth + PAN_MARGIN;
  const maxX = viewport.width - PAN_MARGIN;
  const minY = -scaledHeight + PAN_MARGIN;
  const maxY = viewport.height - PAN_MARGIN;
  const panX = minX > maxX ? viewport.width / 2 - scaledWidth / 2 : Math.max(minX, Math.min(maxX, view.panX));
  const panY = minY > maxY ? viewport.height / 2 - scaledHeight / 2 : Math.max(minY, Math.min(maxY, view.panY));
  return { zoom: view.zoom, panX, panY };
}

/**
 * Fits the whole image into the viewport. Zoom is rounded down to an integer when zooming in so
 * every image pixel maps to the same number of screen pixels.
 */
export function computeFitView(
  viewport: ViewportSize,
  imageWidth: number,
  imageHeight: number,
  padding = FIT_PADDING,
): ViewState {
  if (viewport.width <= 0 || viewport.height <= 0 || imageWidth <= 0 || imageHeight <= 0) {
    return { zoom: 1, panX: 0, panY: 0 };
  }
  const availableWidth = Math.max(1, viewport.width - padding * 2);
  const availableHeight = Math.max(1, viewport.height - padding * 2);
  const raw = Math.min(availableWidth / imageWidth, availableHeight / imageHeight);
  let zoom = Math.min(MAX_FIT_ZOOM, raw);
  if (zoom >= 1) zoom = Math.max(1, Math.floor(zoom));
  zoom = clampZoom(zoom);
  const panX = Math.round((viewport.width - imageWidth * zoom) / 2);
  const panY = Math.round((viewport.height - imageHeight * zoom) / 2);
  return { zoom, panX, panY };
}

/** Zooms around a viewport anchor point, keeping the image pixel under it fixed. */
export function zoomViewAt(
  view: ViewState,
  anchorX: number,
  anchorY: number,
  nextZoom: number,
  viewport: ViewportSize,
  imageWidth: number,
  imageHeight: number,
): ViewState {
  const zoom = clampZoom(nextZoom);
  if (zoom === view.zoom) return view;
  const imageX = (anchorX - view.panX) / view.zoom;
  const imageY = (anchorY - view.panY) / view.zoom;
  return clampPan(
    {
      zoom,
      panX: anchorX - imageX * zoom,
      panY: anchorY - imageY * zoom,
    },
    viewport,
    imageWidth,
    imageHeight,
  );
}

/** Converts client coordinates to image pixel coordinates. */
export function screenToPixel(
  clientX: number,
  clientY: number,
  rectLeft: number,
  rectTop: number,
  view: ViewState,
  imageWidth: number,
  imageHeight: number,
): PixelLocation {
  const x = Math.floor((clientX - rectLeft - view.panX) / view.zoom);
  const y = Math.floor((clientY - rectTop - view.panY) / view.zoom);
  return { x, y, inside: x >= 0 && y >= 0 && x < imageWidth && y < imageHeight };
}

/** Returns a zoom step for the +/- buttons, anchored at the viewport center. */
export function zoomStepView(
  view: ViewState,
  factor: number,
  viewport: ViewportSize,
  imageWidth: number,
  imageHeight: number,
): ViewState {
  return zoomViewAt(
    view,
    viewport.width / 2,
    viewport.height / 2,
    view.zoom * factor,
    viewport,
    imageWidth,
    imageHeight,
  );
}

/** Resets to 100% zoom (1 image pixel = 1 CSS pixel), centered in the viewport. */
export function resetView(viewport: ViewportSize, imageWidth: number, imageHeight: number): ViewState {
  return {
    zoom: 1,
    panX: Math.round((viewport.width - imageWidth) / 2),
    panY: Math.round((viewport.height - imageHeight) / 2),
  };
}
