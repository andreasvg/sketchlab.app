import { describe, expect, it } from "vitest";
import { parseBoardFile, serializeBoard } from "../src/persistence/boardFile";
import { createStarterBoard } from "../src/state/starterBoard";
import type { Board } from "../src/state/types";

function edit(board: Board, change: (file: any) => void): string {
  const file = JSON.parse(serializeBoard(board));
  change(file);
  return JSON.stringify(file);
}

describe(".sketchlab files", () => {
  it("round-trips a board, taking its name from the file name", () => {
    const board = createStarterBoard();
    board.layers = [{ id: "l1", name: "Ground", color: "#38bdf8" }];
    const free = { id: "free", x1: 1, y1: 2, x2: 3, y2: 4, label: "" };
    board.edges.free = free;
    board.order.push("free");

    const back = parseBoardFile(serializeBoard(board), "Renamed");

    expect(back.name).toBe("Renamed");
    for (const key of ["shapes", "edges", "order", "layers", "createdAt"] as const) {
      expect(back[key]).toEqual(board[key]);
    }
  });

  it.each(["", "{", "null", "[]", '{"nodes":[]}'])("rejects %j", (contents) => {
    expect(() => parseBoardFile(contents, "x")).toThrow(/Sketch Lab board/);
  });

  it("refuses files from a newer version instead of dropping data", () => {
    const contents = edit(createStarterBoard(), (f) => (f.version = 2));
    expect(() => parseBoardFile(contents, "x")).toThrow(/newer version/);
  });

  it.each<[string, (file: any) => void]>([
    ["a shape without a position", (f) => delete (Object.values(f.shapes)[0] as any).x],
    ["an unknown shape kind", (f) => ((Object.values(f.shapes)[0] as any).kind = "blob")],
    ["an edge to a missing shape", (f) => ((Object.values(f.edges)[0] as any).to = "nope")],
    ["no paint order", (f) => delete f.order],
  ])("rejects %s", (_what, change) => {
    expect(() => parseBoardFile(edit(createStarterBoard(), change), "x")).toThrow(/damaged/);
  });
});
