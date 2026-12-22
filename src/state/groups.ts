import type { Board, ID, SelectionState } from "./types";

/**
 * Groups have no record of their own: each member lists the groups it is in,
 * innermost first. The last one, its outermost group, is what selects and moves as
 * a unit; ungrouping peels it off and leaves any inner groups intact.
 */
interface Groupable {
  groups?: ID[];
}

export function topGroup(item: Groupable | undefined): ID | undefined {
  return item?.groups?.at(-1);
}

/** Grow a selection so that a group is always selected as a whole. */
export function withWholeGroups(
  board: Board,
  shapeIds: Iterable<ID>,
  edgeIds: Iterable<ID>,
): SelectionState {
  const shapes = new Set(shapeIds);
  const edges = new Set(edgeIds);
  const groups = new Set<ID>();
  const note = (item: Groupable | undefined) => {
    const g = topGroup(item);
    if (g !== undefined) groups.add(g);
  };
  for (const id of shapes) note(board.shapes[id]);
  for (const id of edges) note(board.edges[id]);
  if (groups.size) {
    const inside = (item: Groupable) => {
      const g = topGroup(item);
      return g !== undefined && groups.has(g);
    };
    for (const s of Object.values(board.shapes)) if (inside(s)) shapes.add(s.id);
    for (const e of Object.values(board.edges)) if (inside(e)) edges.add(e.id);
  }
  return { shapes, edges };
}

/** The selected shapes and edges themselves (ids that no longer exist are skipped). */
export function selectedItems(board: Board, sel: SelectionState) {
  return [
    ...[...sel.shapes].map((id) => board.shapes[id]),
    ...[...sel.edges].map((id) => board.edges[id]),
  ].filter((item) => item !== undefined);
}

/** True when the selection holds at least two things that aren't already one group. */
export function canGroup(board: Board, sel: SelectionState): boolean {
  return new Set(selectedItems(board, sel).map((item) => topGroup(item) ?? item.id)).size > 1;
}

export function canUngroup(board: Board, sel: SelectionState): boolean {
  return selectedItems(board, sel).some((item) => topGroup(item) !== undefined);
}
