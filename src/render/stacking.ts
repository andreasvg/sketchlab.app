import type { ID, Shape } from "../state/types";
import { floorOf, liftOf } from "./shading";

/**
 * Front/back key shared by painting and hit-testing, so what looks frontmost is
 * always what a click selects.
 */
export interface StackKey {
  /** named floor */
  layer: number;
  /** explicit Bring/Send Front/Back nudge */
  lift: number;
  /** how many overlapping same-lift shapes this one rests on (see computeStacking) */
  level: number;
  /** a surface other things rest on: sits behind everything else at its level */
  base: boolean;
  /** eye-space depth of the item's center; larger is farther */
  depth: number;
  isEdge: boolean;
}

/** Painter's comparator: negative when `a` is behind `b`. */
export function compareStack(a: StackKey, b: StackKey): number {
  if (a.layer !== b.layer) return a.layer - b.layer;
  if (a.lift !== b.lift) return a.lift - b.lift;
  if (a.level !== b.level) return a.level - b.level;
  if (a.base !== b.base) return a.base ? -1 : 1;
  const dd = b.depth - a.depth; // farthest first
  if (Math.abs(dd) > 1e-6) return dd;
  return (a.isEdge ? 0 : 1) - (b.isEdge ? 0 : 1); // edges behind nodes on a tie
}

export interface Stacking {
  /** level of each shape resting on others; absent means 0 */
  levels: Map<ID, number>;
  /** shapes with at least one same-lift shape resting on them */
  bases: Set<ID>;
  /** shapes whose footprint overlaps any other shape on their floor */
  overlapping: Set<ID>;
}

interface Item {
  id: ID;
  lift: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  isText: boolean;
  area: number;
  order: number;
  /** overlapping same-lift items */
  peers: Item[];
}

function itemOf(s: Shape, order: number): Item {
  // discs are drawn centered at min(w,h), whatever the box
  const disc = s.kind === "circle" || s.kind === "icon";
  const w = disc ? Math.min(s.w, s.h) : s.w;
  const h = disc ? w : s.h;
  const cx = s.x + s.w / 2;
  const cy = s.y + s.h / 2;
  return {
    id: s.id,
    lift: liftOf(s),
    minX: cx - w / 2,
    minY: cy - h / 2,
    maxX: cx + w / 2,
    maxY: cy + h / 2,
    isText: s.kind === "text",
    area: w * h,
    order,
    peers: [],
  };
}

/** Default order for overlapping shapes the user hasn't explicitly restacked. */
function restsBelow(a: Item, b: Item): number {
  if (a.isText !== b.isText) return a.isText ? 1 : -1; // text stays readable
  return b.area - a.area || a.order - b.order; // larger behind, then older behind
}

/**
 * Resolve how overlapping shapes on the same floor stack. Independent of the
 * camera: comparing center depths would put a big box in front of everything on
 * its far half, burying the very items it was drawn around.
 */
export function computeStacking(shapes: Iterable<Shape>, order: readonly ID[]): Stacking {
  const orderIndex = new Map<ID, number>();
  order.forEach((id, i) => orderIndex.set(id, i));

  const floors = new Map<number, Item[]>();
  for (const s of shapes) {
    const floor = floorOf(s);
    let items = floors.get(floor);
    if (!items) floors.set(floor, (items = []));
    items.push(itemOf(s, orderIndex.get(s.id) ?? order.length));
  }

  const levels = new Map<ID, number>();
  const bases = new Set<ID>();
  const overlapping = new Set<ID>();
  for (const items of floors.values()) {
    // sweep left→right, comparing only against items still open at this x
    items.sort((a, b) => a.minX - b.minX);
    let open: Item[] = [];
    for (const it of items) {
      open = open.filter((o) => o.maxX > it.minX);
      for (const o of open) {
        if (o.maxY <= it.minY || o.minY >= it.maxY) continue;
        overlapping.add(o.id);
        overlapping.add(it.id);
        if (o.lift !== it.lift) continue; // lift already separates them
        o.peers.push(it);
        it.peers.push(o);
      }
      open.push(it);
    }

    const stacked = items.filter((it) => it.peers.length).sort(restsBelow);
    const placed = new Set<Item>();
    for (const it of stacked) {
      let level = 0;
      for (const p of it.peers) {
        if (!placed.has(p)) continue;
        bases.add(p.id);
        level = Math.max(level, (levels.get(p.id) ?? 0) + 1);
      }
      if (level) levels.set(it.id, level);
      placed.add(it);
    }
  }
  return { levels, bases, overlapping };
}
