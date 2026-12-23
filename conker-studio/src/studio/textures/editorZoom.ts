const minZoom = 0.25,
  maxZoom = 64;
/** Zoom relative to fitting the view, within the editor's limits. */
export const zoomBy = (zoom: number, factor: number) =>
  Math.max(minZoom, Math.min(maxZoom, zoom * factor));
