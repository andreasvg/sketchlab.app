import { describe, expect, it } from "vitest";
import { scene } from "../src/render/scene";
import { doc, emptyBoard } from "../src/state/store";
import type { Shape } from "../src/state/types";

function boundsFor(w: number, h: number) {
  const s: Shape = { id: "a", kind: "rect", x: 0, y: 0, w, h, fill: "#0f2740", text: "" };
  doc.board = { ...emptyBoard(), shapes: { a: s }, order: ["a"] };
  return (scene as unknown as { computeBoardBounds(): unknown }).computeBoardBounds();
}

describe("board margin", () => {
  it("keeps 20% of the content size on each side", () => {
    expect(boundsFor(2000, 1000)).toEqual({ minX: -400, minY: -200, maxX: 2400, maxY: 1200 });
  });

  it("keeps a small minimum around tiny content", () => {
    expect(boundsFor(100, 100)).toEqual({ minX: -120, minY: -120, maxX: 220, maxY: 220 });
  });
});
