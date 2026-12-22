import { beforeEach, describe, expect, it } from "vitest";
import { projectBoard, setActiveProjector } from "../src/render/projection";
import { scene } from "../src/render/scene";
import { elevationOf, H_PED } from "../src/render/shading";
import type { ShapeSpatialIndex } from "../src/render/shapeSpatialIndex";
import { doc, emptyBoard } from "../src/state/store";
import type { Shape } from "../src/state/types";

// Reach the index directly: addNode() needs a live Pixi renderer, hit-testing doesn't.
const index = (scene as unknown as { shapeIndex: ShapeSpatialIndex }).shapeIndex;

function add(id: string, x: number, y: number, layer: number, lift = 0): Shape {
  const s: Shape = { id, kind: "rect", x, y, w: 100, h: 100, fill: "#0f2740", text: "", layer, lift };
  doc.board.shapes[id] = s;
  index.upsert(s);
  return s;
}

beforeEach(() => {
  doc.board = emptyBoard();
  index.clear();
});

describe("hit-testing elevated floors", () => {
  for (const pitch of [Math.PI / 3, 0.45]) {
    for (const layer of [0, 1, 2, 3, 4]) {
      it(`picks a floor-${layer} token near unrelated ground tokens (pitch ${pitch.toFixed(2)})`, () => {
        const proj = setActiveProjector(
          { focusX: 0, focusY: 0, distance: 3000, pitch, zoom: 1 },
          { w: 1440, h: 900 },
        );
        const target = add("target", -50, -50, layer);
        // Ground tokens all around, so one always sits near the cursor's ground
        // point — that used to suppress the scan that found the elevated token.
        for (let x = -3000; x <= 3000; x += 300)
          for (let y = -3000; y <= 3000; y += 300) add(`g${x}:${y}`, x + 100, y + 100, 0);

        const p = projectBoard(proj, 0, 0, elevationOf(target) + H_PED);
        const at = { x: p.sx, y: p.sy };
        expect(scene.hitTestShape(at)).toBe("target");
        expect(scene.hitTestTop(at, 8)).toEqual({ kind: "shape", id: "target" });
        expect(scene.shapesInScreenRect(at.x - 20, at.y - 20, at.x + 20, at.y + 20)).toContain("target");
      });
    }
  }
});
