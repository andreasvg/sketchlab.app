import { beforeEach, describe, expect, it } from "vitest";
import { projectBoard, setActiveProjector } from "../src/render/projection";
import { scene } from "../src/render/scene";
import { elevationOf, H_PED, STACK_STEP } from "../src/render/shading";
import type { ShapeSpatialIndex } from "../src/render/shapeSpatialIndex";
import { computeStacking } from "../src/render/stacking";
import { doc, emptyBoard } from "../src/state/store";
import type { Shape } from "../src/state/types";

function shape(id: string, x: number, y: number, w: number, h: number, extra: Partial<Shape> = {}): Shape {
  return { id, kind: "rect", x, y, w, h, fill: "#0f2740", text: "", ...extra };
}

describe("computeStacking", () => {
  it("rests smaller shapes on the larger one they overlap, even when it is newer", () => {
    const st = computeStacking(
      [shape("a", 0, 0, 50, 50), shape("b", 200, 0, 50, 50), shape("box", -20, -20, 300, 100)],
      ["a", "b", "box"],
    );
    expect([st.levels.get("a"), st.levels.get("b"), st.levels.get("box")]).toEqual([1, 1, undefined]);
    expect([...st.bases]).toEqual(["box"]);
    expect(st.overlapping.size).toBe(3);
  });

  it("nests levels and keeps text on top", () => {
    const st = computeStacking(
      [
        shape("inner", 50, 50, 40, 40),
        shape("outer", 0, 0, 400, 400),
        shape("mid", 20, 20, 200, 200),
        shape("label", 0, 40, 390, 390, { kind: "text" }),
      ],
      [],
    );
    expect(["outer", "mid", "inner", "label"].map((id) => st.levels.get(id) ?? 0)).toEqual([0, 1, 2, 3]);
  });

  it("puts the newer of two equal shapes on top", () => {
    const st = computeStacking([shape("new", 10, 0, 50, 50), shape("old", 0, 0, 50, 50)], ["old", "new"]);
    expect(st.levels.get("new")).toBe(1);
  });

  it("ignores neighbours, touching edges and other floors", () => {
    const st = computeStacking(
      [shape("a", 0, 0, 50, 50), shape("b", 50, 0, 50, 50), shape("c", 0, 0, 50, 50, { layer: 1 })],
      [],
    );
    expect(st.overlapping.size).toBe(0);
  });
});

describe("clicking items grouped on a box", () => {
  const index = (scene as unknown as { shapeIndex: ShapeSpatialIndex }).shapeIndex;
  const items: Shape[] = [];
  const aim = (yaw: number) =>
    setActiveProjector(
      { focusX: 0, focusY: 0, distance: 1200, pitch: Math.PI / 3, zoom: 1, yaw },
      { w: 1440, h: 900 },
    );

  function setup(boxLift: number, itemLift: number): void {
    doc.board = emptyBoard();
    index.clear();
    items.length = 0;
    for (const y of [-220, -40, 140]) for (const x of [-260, -100, 60, 200])
      items.push(shape(`i${x}:${y}`, x, y, 90, 80, { lift: itemLift }));
    const box = shape("box", -320, -280, 660, 560, { lift: boxLift });
    for (const s of [...items, box]) {
      doc.board.shapes[s.id] = s;
      doc.board.order.push(s.id);
      index.upsert(s);
    }
    scene.reorder();
  }

  function hitCenter(s: Shape, yaw = 0): string | null {
    const proj = aim(yaw);
    const p = projectBoard(proj, s.x + s.w / 2, s.y + s.h / 2, elevationOf(s) + H_PED);
    return scene.hitTestTop({ x: p.sx, y: p.sy }, 8)?.id ?? null;
  }

  beforeEach(() => index.clear());

  for (const yaw of [0, 2]) {
    it(`selects every item when the box is added last (yaw ${yaw})`, () => {
      setup(0, 0);
      for (const s of items) expect(hitCenter(s, yaw)).toBe(s.id);
    });
  }

  it("selects every item after front/back restacking", () => {
    setup(-STACK_STEP, STACK_STEP);
    for (const s of items) expect(hitCenter(s)).toBe(s.id);
  });

  it("honors a box explicitly brought to the front", () => {
    setup(STACK_STEP, 0);
    for (const s of items) expect(hitCenter(s)).toBe("box");
  });
});
