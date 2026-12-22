import type { Board, Edge, ID, LayerDef, Shape, ShapeKind } from "../state/types";
import { uid } from "../util";

const FORMAT = "sketchlab";
/** Bump when older versions of the app could no longer read the file correctly. */
const VERSION = 1;

const SHAPE_KINDS: ReadonlySet<string> = new Set<ShapeKind>([
  "rect",
  "circle",
  "icon",
  "image",
  "text",
  "code",
]);

/**
 * A `.sketchlab` file: indented JSON, so boards diff well in version control.
 * The board's name is not in it, because the file name is the name.
 */
interface BoardFile {
  format: typeof FORMAT;
  version: number;
  createdAt: number;
  layers: LayerDef[];
  shapes: Record<ID, Shape>;
  edges: Record<ID, Edge>;
  order: ID[];
}

export function serializeBoard(board: Board): string {
  const file: BoardFile = {
    format: FORMAT,
    version: VERSION,
    createdAt: board.createdAt,
    layers: board.layers ?? [],
    shapes: board.shapes,
    edges: board.edges,
    order: board.order,
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isGroupList(value: unknown): boolean {
  return value === undefined || (Array.isArray(value) && value.every((g) => typeof g === "string"));
}

function isShape(value: unknown, id: ID): boolean {
  return (
    isRecord(value) &&
    value.id === id &&
    SHAPE_KINDS.has(value.kind as string) &&
    [value.x, value.y, value.w, value.h].every(Number.isFinite) &&
    typeof value.fill === "string" &&
    typeof value.text === "string" &&
    isGroupList(value.groups)
  );
}

function isEdge(value: unknown, id: ID, shapes: Record<string, unknown>): boolean {
  if (!isRecord(value) || value.id !== id || typeof value.label !== "string") return false;
  if (!isGroupList(value.groups)) return false;
  const end = (shape: unknown, x: unknown, y: unknown) =>
    shape === undefined
      ? Number.isFinite(x) && Number.isFinite(y)
      : typeof shape === "string" && Object.hasOwn(shapes, shape);
  return end(value.from, value.x1, value.y1) && end(value.to, value.x2, value.y2);
}

/** Read a `.sketchlab` file. Throws an error fit to show the user if it isn't valid. */
export function parseBoardFile(contents: string, name: string): Board {
  let file: unknown;
  try {
    file = JSON.parse(contents);
  } catch {
    throw new Error("The file is damaged or isn't a Sketch Lab board.");
  }
  if (!isRecord(file) || file.format !== FORMAT || typeof file.version !== "number") {
    throw new Error("The file isn't a Sketch Lab board.");
  }
  if (file.version > VERSION) {
    throw new Error("The board was made with a newer version of Sketch Lab. Update to open it.");
  }

  const { shapes, edges, order, layers } = file;
  if (
    !isRecord(shapes) ||
    !isRecord(edges) ||
    !Array.isArray(order) ||
    !Array.isArray(layers) ||
    !Object.entries(shapes).every(([id, s]) => isShape(s, id)) ||
    !Object.entries(edges).every(([id, e]) => isEdge(e, id, shapes)) ||
    !layers.every((l) => isRecord(l) && typeof l.id === "string" && typeof l.name === "string")
  ) {
    throw new Error("The board's contents are damaged.");
  }

  const now = Date.now();
  return {
    id: uid(),
    name,
    shapes: shapes as Record<ID, Shape>,
    edges: edges as Record<ID, Edge>,
    order: order as ID[],
    layers: layers as unknown as LayerDef[],
    createdAt: typeof file.createdAt === "number" ? file.createdAt : now,
    updatedAt: now,
  };
}
