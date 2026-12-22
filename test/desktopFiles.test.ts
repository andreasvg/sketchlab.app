import { chmod, lstat, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { boardName, modifiedAt, toFileName, writeFileAtomic } from "../electron/files";

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(path.join(tmpdir(), "sketchlab-"))));
afterEach(() => rm(dir, { recursive: true }));

describe("board files on disk", () => {
  it("names files safely", () => {
    expect(toFileName("API / v2: plan?")).toBe("API - v2- plan-.sketchlab");
    expect(toFileName(" .. ")).toBe("Untitled board.sketchlab");
    expect(boardName("/a/My.Plan.sketchlab")).toBe("My.Plan");
  });

  it("creates and replaces files, leaving no temp files behind", async () => {
    const file = path.join(dir, "a.sketchlab");
    expect(await modifiedAt(file)).toBeNull();
    await writeFileAtomic(file, "one");
    await chmod(file, 0o600);
    const mtime = await writeFileAtomic(file, "two");
    expect(await readFile(file, "utf8")).toBe("two");
    expect(await modifiedAt(file)).toBe(mtime);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await readdir(dir)).toEqual(["a.sketchlab"]);
  });

  it("writes through symlinks", async () => {
    const real = path.join(dir, "real.sketchlab");
    const link = path.join(dir, "link.sketchlab");
    await writeFile(real, "one");
    await symlink(real, link);
    await writeFileAtomic(link, "two");
    expect(await readFile(real, "utf8")).toBe("two");
    expect((await lstat(link)).isSymbolicLink()).toBe(true);
  });
});
