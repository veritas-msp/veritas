/** Web Mercator arithmetic for the round map (OpenStreetMap tiles, 256 px). */

export const TILE_SIZE = 256;
export const MIN_ZOOM = 3;
export const MAX_ZOOM = 18;
const MAX_LATITUDE = 85.0511;

export function clampZoom(zoom) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** World pixel position of a point at a (possibly fractional) zoom. */
export function project(latitude, longitude, zoom) {
  const size = TILE_SIZE * 2 ** zoom;
  const lat = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, latitude));
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((longitude + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  };
}

/** Point at a world pixel position. */
export function unproject(x, y, zoom) {
  const size = TILE_SIZE * 2 ** zoom;
  const longitude = (x / size) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / size;
  const latitude = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { latitude, longitude };
}

/**
 * Centre and zoom showing every point within a width × height box, with a margin.
 * One point: a street-level zoom around it. None: France.
 * @param {Array<{ latitude: number, longitude: number }>} points
 */
export function fitBounds(points, width, height, { padding = 48, maxZoom = 16 } = {}) {
  if (!points.length || width <= 0 || height <= 0) {
    return { center: { latitude: 46.6, longitude: 2.4 }, zoom: 5 };
  }
  if (points.length === 1) {
    const [only] = points;
    return {
      center: { latitude: only.latitude, longitude: only.longitude },
      zoom: Math.min(maxZoom, 14),
    };
  }
  const at0 = points.map((point) => project(point.latitude, point.longitude, 0));
  const minX = Math.min(...at0.map((p) => p.x));
  const maxX = Math.max(...at0.map((p) => p.x));
  const minY = Math.min(...at0.map((p) => p.y));
  const maxY = Math.max(...at0.map((p) => p.y));
  const usableWidth = Math.max(1, width - 2 * padding);
  const usableHeight = Math.max(1, height - 2 * padding);
  const spanX = Math.max(maxX - minX, 1e-9);
  const spanY = Math.max(maxY - minY, 1e-9);
  const zoom = Math.log2(Math.min(usableWidth / spanX, usableHeight / spanY));
  const center = unproject((minX + maxX) / 2, (minY + maxY) / 2, 0);
  return { center, zoom: clampZoom(Math.min(maxZoom, Math.floor(zoom * 4) / 4)) };
}

/**
 * Tiles covering the viewport: the zoom level fetched is the closest integer, drawn scaled
 * for fractional zooms. Each tile: its url key (z/x/y, x wrapped) and its box in viewport px.
 */
export function visibleTiles(center, zoom, width, height) {
  const tileZoom = Math.round(clampZoom(zoom));
  const scale = 2 ** (zoom - tileZoom);
  const size = TILE_SIZE * scale;
  const centerPx = project(center.latitude, center.longitude, zoom);
  const left = centerPx.x - width / 2;
  const top = centerPx.y - height / 2;
  const count = 2 ** tileZoom;
  const firstX = Math.floor(left / size);
  const lastX = Math.floor((left + width) / size);
  const firstY = Math.max(0, Math.floor(top / size));
  const lastY = Math.min(count - 1, Math.floor((top + height) / size));
  const tiles = [];
  for (let ty = firstY; ty <= lastY; ty += 1) {
    for (let tx = firstX; tx <= lastX; tx += 1) {
      const wrapped = ((tx % count) + count) % count;
      tiles.push({
        key: `${tileZoom}/${tx}/${ty}`,
        z: tileZoom,
        x: wrapped,
        y: ty,
        left: tx * size - left,
        top: ty * size - top,
        size,
      });
    }
  }
  return tiles;
}

/** Viewport position of a point. */
export function toViewport(point, center, zoom, width, height) {
  const centerPx = project(center.latitude, center.longitude, zoom);
  const p = project(point.latitude, point.longitude, zoom);
  return { x: p.x - centerPx.x + width / 2, y: p.y - centerPx.y + height / 2 };
}

/** New centre after dragging the map by (dx, dy) pixels. */
export function panBy(center, zoom, dx, dy) {
  const p = project(center.latitude, center.longitude, zoom);
  return unproject(p.x - dx, p.y - dy, zoom);
}

/** Zoom around a viewport position (the cursor) so the point under it stays put. */
export function zoomAround(center, zoom, nextZoom, anchorX, anchorY, width, height) {
  const target = clampZoom(nextZoom);
  const centerPx = project(center.latitude, center.longitude, zoom);
  const anchorWorld = {
    x: centerPx.x + anchorX - width / 2,
    y: centerPx.y + anchorY - height / 2,
  };
  const anchor = unproject(anchorWorld.x, anchorWorld.y, zoom);
  const anchorAtTarget = project(anchor.latitude, anchor.longitude, target);
  const nextCenter = unproject(
    anchorAtTarget.x - anchorX + width / 2,
    anchorAtTarget.y - anchorY + height / 2,
    target,
  );
  return { center: nextCenter, zoom: target };
}
