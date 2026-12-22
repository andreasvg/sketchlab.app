import type { DesktopApi } from "../../electron/api.cjs";

const AUTOSAVE_MS = 600;

export interface SaverSource {
  /** Counter that goes up with every edit. */
  revision(): number;
  serialize(): string;
  suggestedName(): string;
  /** True when there is nothing worth keeping in a board that has no file. */
  isEmpty(): boolean;
}

/**
 * Decides when the window's board is written to its file. A board with a file saves
 * itself shortly after each edit; a new board waits for the user to pick a location.
 */
export class DocumentSaver {
  private savedRevision: number;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Saves run one at a time, so an older snapshot can't land on top of a newer one. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Off after a failed or refused save, so it doesn't ask again on every edit. */
  private autosave = true;
  private closing = false;

  constructor(
    private api: DesktopApi,
    private source: SaverSource,
    private hasFile: boolean,
  ) {
    this.savedRevision = source.revision();
  }

  /** Call after every edit. */
  edited(): void {
    this.syncDirty();
    if (!this.dirty || !this.hasFile || !this.autosave || this.closing) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), AUTOSAVE_MS);
  }

  /** Write the board now. Resolves true once its file is up to date. */
  save(saveAs = false): Promise<boolean> {
    clearTimeout(this.timer);
    const run = this.queue.then(() => this.write(saveAs));
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** The user wants the window gone: save or ask first, then let it close. */
  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    let mayClose = false;
    try {
      mayClose = await this.settle();
    } finally {
      this.closing = false;
      if (mayClose) this.api.closeWindow();
      else {
        this.api.cancelClose();
        this.edited(); // autosave was held back meanwhile
      }
    }
  }

  private async settle(): Promise<boolean> {
    clearTimeout(this.timer);
    await this.queue;
    if (this.dirty && this.hasFile && this.autosave) await this.save();
    if (!this.dirty || (!this.hasFile && this.source.isEmpty())) return true;
    const choice = await this.api.confirmClose();
    if (choice === "save") return this.save();
    return choice === "discard";
  }

  private async write(saveAs: boolean): Promise<boolean> {
    if (!saveAs && this.hasFile && !this.dirty) return true;
    const revision = this.source.revision();
    const result = await this.api.save({
      contents: this.source.serialize(),
      suggestedName: this.source.suggestedName(),
      saveAs,
    });
    if (result === "saved") {
      this.savedRevision = revision;
      this.hasFile = true;
      this.autosave = true;
      this.edited(); // edits made while the save was running still need one
      return true;
    }
    // Backing out of "Save As…" says nothing about the current file.
    if (!saveAs) this.autosave = false;
    return false;
  }

  private syncDirty(): void {
    const dirty = this.source.revision() !== this.savedRevision;
    if (dirty === this.dirty) return;
    this.dirty = dirty;
    this.api.setDirty(dirty);
  }
}
