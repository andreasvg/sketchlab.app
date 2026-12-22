import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/render/scene", () => ({
  scene: new Proxy({}, { get: () => () => undefined }),
}));

import { parseBoardFile, serializeBoard } from "../src/persistence/boardFile";
import { STACK_STEP } from "../src/render/shading";
import {
  bringToFront,
  createFreeEdge,
  createShape,
  groupSelection,
  loadBoard,
  moveSelectionBy,
  pruneSelectionToLayer,
  sendToBack,
  setLayerHidden,
  ungroupSelection,
} from "../src/state/actions";
import { copySelection, pasteClipboard } from "../src/state/clipboard";
import { canGroup, canUngroup } from "../src/state/groups";
import { $activeLayer, $selection, clearSelection, doc, emptyBoard, setSelection } from "../src/state/store";

const rect = (x: number, layer = 0) => createShape("rect", x, 0, 40, 40, { layer }).id;
const line = () => createFreeEdge({ x1: 0, y1: 0, x2: 10, y2: 10 }).id;
const selected = () => {
  const s = $selection.get();
  return [...s.shapes, ...s.edges].sort();
};
function group(shapes: string[], edges: string[] = []): void {
  setSelection(shapes, edges);
  groupSelection();
}

beforeEach(() => {
  loadBoard({ ...emptyBoard(), layers: ["a", "b", "c"].map((name) => ({ id: name, name })) });
  $activeLayer.set(0);
});

describe("groups", () => {
  it("selects and moves shapes and loose lines as a unit", () => {
    const [a, b, other, l] = [rect(0), rect(100), rect(200), line()];
    group([a, b], [l]);
    clearSelection();

    setSelection([b], []);
    expect(selected()).toEqual([a, b, l].sort());
    const sel = $selection.get();
    moveSelectionBy(sel.shapes, sel.edges, 5, 7);
    expect(doc.board.shapes[a]).toMatchObject({ x: 5, y: 7 });
    expect(doc.board.edges[l]).toMatchObject({ x1: 5, y1: 7, x2: 15, y2: 17 });
    expect(doc.board.shapes[other].x).toBe(200);
  });

  it("offers group and ungroup only where they apply", () => {
    const [a, b] = [rect(0), rect(100)];
    const can = () => [canGroup(doc.board, $selection.get()), canUngroup(doc.board, $selection.get())];
    expect(can()).toEqual([false, false]);
    setSelection([a], []);
    expect(can()).toEqual([false, false]);
    setSelection([a, b], []);
    expect(can()).toEqual([true, false]);
    groupSelection();
    expect(can()).toEqual([false, true]);
    ungroupSelection();
    expect(can()).toEqual([true, false]);
    expect(doc.board.shapes[a].groups).toBeUndefined();
  });

  it("nests: ungrouping the outer group keeps the inner one", () => {
    const [a, b, c] = [rect(0), rect(100), rect(200)];
    group([a, b]);
    group([a, c]);
    expect(selected()).toEqual([a, b, c].sort());
    ungroupSelection();
    setSelection([a], []);
    expect(selected()).toEqual([a, b].sort());
    setSelection([c], []);
    expect(selected()).toEqual([c]);
  });

  it("pastes a separate group", () => {
    const [a, b] = [rect(0), rect(100)];
    group([a, b]);
    copySelection();
    pasteClipboard();
    const pasted = selected();
    expect(pasted).toHaveLength(2);
    expect(pasted).not.toContain(a);
    setSelection([a], []);
    expect(selected()).toEqual([a, b].sort());
  });

  it("stays whole across floors, and is dropped as a whole", () => {
    const [a, b, l] = [rect(0, 0), rect(100, 1), line()];
    group([a, b], [l]);
    pruneSelectionToLayer(1);
    expect(selected()).toEqual([a, b, l].sort());
    setLayerHidden(1, true);
    expect(selected()).toEqual([a, b, l].sort());
    pruneSelectionToLayer(2);
    expect(selected()).toEqual([]);
  });

  it("keeps its internal stacking when sent to the front or back", () => {
    const [a, b, peer] = [rect(0), rect(10), rect(20)];
    const lift = (id: string) => doc.board.shapes[id].lift ?? 0;
    doc.board.shapes[b].lift = 2;
    doc.board.shapes[peer].lift = 10;
    bringToFront([a, b]);
    expect([lift(a), lift(b)]).toEqual([10 + STACK_STEP, 12 + STACK_STEP]);
    sendToBack([a, b]);
    expect([lift(a), lift(b)]).toEqual([8 - STACK_STEP, 10 - STACK_STEP]);
  });

  it("is saved in .sketchlab files", () => {
    const [a, b] = [rect(0), rect(100)];
    group([a, b]);
    const back = parseBoardFile(serializeBoard(doc.board), "x");
    expect(back.shapes[a].groups).toEqual(doc.board.shapes[b].groups);
    expect(back.shapes[a].groups).toHaveLength(1);
  });
});
