import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CloseChoice, SaveRequest, SaveResult } from "../electron/api.cjs";
import { DocumentSaver } from "../src/desktop/documentSaver";

function setup(hasFile: boolean) {
  let revision = 0;
  const state = { empty: false };
  const api = {
    load: vi.fn(),
    ready: vi.fn(),
    loadFailed: vi.fn(),
    onCommand: vi.fn(),
    setDirty: vi.fn(),
    closeWindow: vi.fn(),
    cancelClose: vi.fn(),
    save: vi.fn(async (_req: SaveRequest): Promise<SaveResult> => "saved"),
    confirmClose: vi.fn(async (): Promise<CloseChoice> => "cancel"),
  };
  const saver = new DocumentSaver(
    api,
    {
      revision: () => revision,
      serialize: () => `r${revision}`,
      suggestedName: () => "Board",
      isEmpty: () => state.empty,
    },
    hasFile,
  );
  const edit = () => {
    revision++;
    saver.edited();
  };
  return { api, saver, edit, state };
}

describe("DocumentSaver", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("autosaves a burst of edits once", async () => {
    const { api, edit } = setup(true);
    edit();
    edit();
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.save.mock.calls.map(([r]) => r.contents)).toEqual(["r2"]);
    expect(api.setDirty.mock.calls).toEqual([[true], [false]]);
  });

  it("never asks for a location by itself", async () => {
    const { api, edit } = setup(false);
    edit();
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.save).not.toHaveBeenCalled();
  });

  it("starts autosaving once a new board has been saved", async () => {
    const { api, saver, edit } = setup(false);
    edit();
    expect(await saver.save()).toBe(true);
    edit();
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.save).toHaveBeenCalledTimes(2);
  });

  it("stays dirty and saves again when edited during a save", async () => {
    const { api, saver, edit } = setup(true);
    let finish!: (r: SaveResult) => void;
    api.save.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    edit();
    const saving = saver.save();
    await vi.advanceTimersByTimeAsync(0);
    edit();
    finish("saved");
    await saving;
    expect(api.setDirty).toHaveBeenLastCalledWith(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.save.mock.calls.at(-1)?.[0].contents).toBe("r2");
    expect(api.setDirty).toHaveBeenLastCalledWith(false);
  });

  it("stops autosaving after a refused save until an explicit one works", async () => {
    const { api, saver, edit } = setup(true);
    api.save.mockResolvedValueOnce("cancelled");
    edit();
    await vi.advanceTimersByTimeAsync(1000);
    edit();
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.save).toHaveBeenCalledTimes(1);
    await saver.save();
    edit();
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.save).toHaveBeenCalledTimes(3);
  });

  it("writes pending edits before closing, without asking", async () => {
    const { api, saver, edit } = setup(true);
    edit();
    await saver.close();
    expect(api.save).toHaveBeenCalledTimes(1);
    expect(api.confirmClose).not.toHaveBeenCalled();
    expect(api.closeWindow).toHaveBeenCalled();
  });

  it("closes an untouched or emptied new board without asking", async () => {
    const { api, saver, edit, state } = setup(false);
    edit();
    state.empty = true;
    await saver.close();
    expect(api.confirmClose).not.toHaveBeenCalled();
    expect(api.closeWindow).toHaveBeenCalled();
  });

  it.each<[CloseChoice, SaveResult, boolean]>([
    ["cancel", "saved", false],
    ["discard", "saved", true],
    ["save", "saved", true],
    ["save", "cancelled", false],
  ])("unsaved new board: %s (save → %s) closes: %s", async (choice, result, closes) => {
    const { api, saver, edit } = setup(false);
    api.confirmClose.mockResolvedValue(choice);
    api.save.mockResolvedValue(result);
    edit();
    await saver.close();
    expect(api.closeWindow).toHaveBeenCalledTimes(closes ? 1 : 0);
    expect(api.cancelClose).toHaveBeenCalledTimes(closes ? 0 : 1);
  });

  it("offers a way out when the file can't be written on close", async () => {
    const { api, saver, edit } = setup(true);
    api.save.mockResolvedValue("cancelled");
    api.confirmClose.mockResolvedValue("discard");
    edit();
    await saver.close();
    expect(api.closeWindow).toHaveBeenCalled();
  });
});
