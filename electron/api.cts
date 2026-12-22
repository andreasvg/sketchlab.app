/** Types shared by the main process, the preload bridge and the renderer. Types only. */

/** Menu items (and the window's close request) the renderer has to carry out. */
export type DesktopCommand =
  | "save"
  | "saveAs"
  | "close"
  | "undo"
  | "redo"
  | "group"
  | "ungroup"
  | "zoomIn"
  | "zoomOut"
  | "zoomToFit";

export interface OpenedDocument {
  /** File name without its extension, or null for a board that was never saved. */
  name: string | null;
  /** Raw file text, or null for a new board. */
  contents: string | null;
}

export interface SaveRequest {
  contents: string;
  /** Ask for a location even if the board already has a file. */
  saveAs: boolean;
  /** File name offered for a board that was never saved. */
  suggestedName: string;
}

/**
 * - `saved`: the file on disk now holds `contents`.
 * - `cancelled`: nothing was written; the user dismissed a dialog or was shown an error.
 * - `reloading`: the user chose the version on disk; this page is about to reload.
 */
export type SaveResult = "saved" | "cancelled" | "reloading";

export type CloseChoice = "save" | "discard" | "cancel";

export interface DesktopApi {
  /** The document this window should show. */
  load(): Promise<OpenedDocument>;
  /** The board is on screen; from here on closing the window goes through the renderer. */
  ready(): void;
  /** The file isn't a readable board: tell the user and close the window. */
  loadFailed(message: string): void;
  save(request: SaveRequest): Promise<SaveResult>;
  setDirty(dirty: boolean): void;
  /** Ask what to do with unsaved changes. */
  confirmClose(): Promise<CloseChoice>;
  /** Close for real, without asking again. */
  closeWindow(): void;
  /** The user kept the window open, so a pending quit is off too. */
  cancelClose(): void;
  onCommand(handler: (command: DesktopCommand) => void): void;
}
