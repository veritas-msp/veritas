const TILE_SHAPE_IDS = ["hexagon", "rounded", "circle", "pentagon", "octagon"];
export const DEFAULT_TILE_SHAPE = "hexagon";

const TILE_SHAPE_SET = new Set(TILE_SHAPE_IDS);

export function normalizeTileShape(value) {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  return TILE_SHAPE_SET.has(raw) ? raw : DEFAULT_TILE_SHAPE;
}
