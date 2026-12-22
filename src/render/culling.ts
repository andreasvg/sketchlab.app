import type { Shape } from "../state/types";
import { elevationOf, H_PED } from "./shading";
import { type Projector, projectBoard, unprojectBoardAt } from "./projection";
import type { ShapeBounds } from "./shapeSpatialIndex";

export interface ScreenViewport {
  w: number;
  h: number;
}

const DEFAULT_MARGIN_PX = 220;

function intersectsViewport(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  viewport: ScreenViewport,
  marginPx: number,
): boolean {
  return (
    maxX >= -marginPx &&
    minX <= viewport.w + marginPx &&
    maxY >= -marginPx &&
    minY <= viewport.h + marginPx
  );
}

export function isShapeInViewport(
  shape: Shape,
  proj: Projector,
  viewport: ScreenViewport,
  marginPx = DEFAULT_MARGIN_PX,
): boolean {
  const h = elevationOf(shape) + (shape.kind === "text" ? 0 : H_PED);
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  const rx = shape.w / 2;
  const ry = shape.h / 2;
  const points: Array<[number, number]> =
    shape.kind === "circle" || shape.kind === "icon"
      ? [
          [cx - rx, cy],
          [cx + rx, cy],
          [cx, cy - ry],
          [cx, cy + ry],
        ]
      : [
          [shape.x, shape.y],
          [shape.x + shape.w, shape.y],
          [shape.x + shape.w, shape.y + shape.h],
          [shape.x, shape.y + shape.h],
        ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let anyProjected = false;

  for (const [x, y] of points) {
    const p = projectBoard(proj, x, y, h);
    if (!p.ok) continue;
    anyProjected = true;
    minX = Math.min(minX, p.sx);
    minY = Math.min(minY, p.sy);
    maxX = Math.max(maxX, p.sx);
    maxY = Math.max(maxY, p.sy);
  }

  return anyProjected && intersectsViewport(minX, minY, maxX, maxY, viewport, marginPx);
}

/** World-up span that drawn content occupies. */
export interface HeightRange {
  min: number;
  max: number;
}

/**
 * Board-space rectangle covering everything visible in the viewport at any height
 * within `heights`. The range must include every occupied floor: an elevated token
 * draws far from its ground footprint, so ground-only bounds would cull it while
 * it's on screen. Returns null when no finite rectangle covers the view.
 */
export function boardViewportBounds(
  proj: Projector,
  viewport: ScreenViewport,
  heights: HeightRange = { min: 0, max: H_PED },
  marginPx = DEFAULT_MARGIN_PX,
): ShapeBounds | null {
  if (
    proj.horizonY !== null &&
    proj.horizonY >= -marginPx &&
    proj.horizonY <= viewport.h + marginPx
  ) {
    return null;
  }
  const corners: Array<[number, number]> = [
    [-marginPx, -marginPx],
    [viewport.w + marginPx, -marginPx],
    [viewport.w + marginPx, viewport.h + marginPx],
    [-marginPx, viewport.h + marginPx],
  ];
  const points: Array<{ wx: number; wy: number }> = [];
  for (const h of [heights.min, heights.max]) {
    for (const [sx, sy] of corners) {
      const p = unprojectBoardAt(proj, sx, sy, h);
      // a corner ray that misses this plane leaves the view unbounded there
      if (!p) return null;
      points.push(p);
    }
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.wx);
    minY = Math.min(minY, p.wy);
    maxX = Math.max(maxX, p.wx);
    maxY = Math.max(maxY, p.wy);
  }
  return { minX, minY, maxX, maxY };
}
