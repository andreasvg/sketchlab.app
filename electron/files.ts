import { randomUUID } from "node:crypto";
import { open, realpath, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

export const EXTENSION = "sketchlab";

export function isBoardPath(file: string): boolean {
  return path.extname(file).toLowerCase() === `.${EXTENSION}`;
}

export function boardName(file: string): string {
  return isBoardPath(file) ? path.basename(file, path.extname(file)) : path.basename(file);
}

/** A board name as a file name that is valid on macOS, Linux and Windows. */
export function toFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 100);
  return `${cleaned || "Untitled board"}.${EXTENSION}`;
}

/** Last-modified time, or null when there is no such file. */
export async function modifiedAt(file: string): Promise<number | null> {
  try {
    return (await stat(file)).mtimeMs;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/**
 * Replace a file's contents all-or-nothing: write a sibling temp file, then rename
 * it over the target. A crash or full disk mid-save can't truncate the board.
 * Returns the new modified time.
 */
export async function writeFileAtomic(file: string, contents: string): Promise<number> {
  let target = file;
  let mode = 0o666; // what a plain write asks for; the umask narrows it
  try {
    target = await realpath(file); // write through symlinks instead of replacing them
    mode = (await stat(target)).mode & 0o777;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
  try {
    const handle = await open(temp, "wx", mode);
    try {
      await handle.writeFile(contents, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, target);
  } catch (err) {
    await rm(temp, { force: true });
    throw err;
  }
  return (await stat(target)).mtimeMs;
}
