import { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell } from "electron";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type {
  CloseChoice,
  DesktopCommand,
  OpenedDocument,
  SaveRequest,
  SaveResult,
} from "./api.cjs";
import {
  boardName,
  EXTENSION,
  isBoardPath,
  modifiedAt,
  toFileName,
  writeFileAtomic,
} from "./files.js";
import { installMenu } from "./menu.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const RENDERER_DIR = path.join(here, "../dist");
const APP_ORIGIN = "app://sketchlab";
/** Set by scripts/dev.mjs to load the UI from Vite with hot reload. */
const devServerUrl = app.isPackaged ? undefined : process.env.SKETCHLAB_DEV_URL;

const FILTERS = [{ name: "Sketch Lab Board", extensions: [EXTENSION] }];

// Board files can come from anywhere, so keep what a page can do narrow. Network
// access stays open for the OpenAI panel and for images dragged in from a browser.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' https: http: data: blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** One window showing one board, like any document-based Mac app. */
interface BoardWindow {
  win: BrowserWindow;
  /** null until the board is saved for the first time */
  file: string | null;
  /** The file's modified time when we last read or wrote it; spots outside changes. */
  knownMtime: number | null;
  dirty: boolean;
  /** The renderer has a board on screen and can answer a close request. */
  ready: boolean;
  /** Set once the renderer has dealt with unsaved changes. */
  mayClose: boolean;
}

const boardWindows = new Map<number, BoardWindow>();
let quitting = false;
/** Files the OS asked us to open before the app was ready. */
let pendingFiles: string[] | null = [];

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ---- windows ----

function updateTitle(bw: BoardWindow): void {
  const name = bw.file ? boardName(bw.file) : "Untitled board";
  if (process.platform === "darwin") {
    bw.win.setTitle(name);
    bw.win.setRepresentedFilename(bw.file ?? "");
    bw.win.setDocumentEdited(bw.dirty);
  } else {
    bw.win.setTitle(`${bw.dirty ? "• " : ""}${name} — Sketch Lab`);
  }
}

function createBoardWindow(file: string | null): void {
  const previous = BrowserWindow.getFocusedWindow()?.getBounds();
  const win = new BrowserWindow({
    width: previous?.width ?? 1280,
    height: previous?.height ?? 820,
    ...(previous ? { x: previous.x + 24, y: previous.y + 24 } : {}),
    minWidth: 640,
    minHeight: 480,
    show: false,
    backgroundColor: "#05080f",
    webPreferences: { preload: path.join(here, "preload.cjs") },
  });
  const id = win.webContents.id;
  const bw: BoardWindow = {
    win,
    file,
    knownMtime: null,
    dirty: false,
    ready: false,
    mayClose: false,
  };
  boardWindows.set(id, bw);
  updateTitle(bw);

  win.once("ready-to-show", () => win.show());
  win.on("page-title-updated", (e) => e.preventDefault()); // the title is the file name
  win.on("close", (e) => {
    if (bw.mayClose || !bw.ready) return;
    e.preventDefault();
    win.webContents.send("command", "close" satisfies DesktopCommand);
  });
  win.on("closed", () => {
    boardWindows.delete(id);
    // Holding a window open to save cancels the quit in progress; pick it up again.
    if (quitting) app.quit();
  });

  win.webContents.on("render-process-gone", (_e, details) => {
    bw.ready = false; // nobody is left to answer a close request
    if (details.reason === "clean-exit") return;
    void dialog
      .showMessageBox(win, {
        type: "error",
        message: "This board stopped working.",
        detail: bw.file
          ? "Reload it from its file? Changes from the last moment may be missing."
          : "It was never saved, so it can't be recovered.",
        buttons: [bw.file ? "Reload" : "Start Over", "Close"],
      })
      .then(({ response }) => {
        if (win.isDestroyed()) return;
        if (response === 0) win.webContents.reload();
        else win.destroy();
      });
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());

  void win.loadURL(devServerUrl ?? `${APP_ORIGIN}/index.html`);
}

function focusWindow(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore();
  win.focus();
}

function windowForFile(file: string): BoardWindow | undefined {
  return [...boardWindows.values()].find((bw) => bw.file === file);
}

async function openFile(requested: string): Promise<void> {
  let file: string;
  try {
    file = await realpath(requested);
  } catch (err) {
    dialog.showErrorBox(`Couldn't open “${path.basename(requested)}”`, errorText(err));
    return;
  }
  const existing = windowForFile(file);
  if (existing) {
    focusWindow(existing.win);
    return;
  }
  // Take over an untouched new board instead of leaving an empty window behind.
  const blank = [...boardWindows.values()].find((bw) => bw.ready && !bw.file && !bw.dirty);
  if (blank) {
    blank.file = file;
    blank.ready = false;
    updateTitle(blank);
    blank.win.webContents.reload();
    focusWindow(blank.win);
  } else {
    createBoardWindow(file);
  }
}

async function showOpenDialog(): Promise<void> {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    properties: ["openFile", "multiSelections"],
    filters: FILTERS,
  });
  if (canceled) return;
  for (const file of filePaths) await openFile(file);
}

// ---- requests from the renderer ----

function boardWindowFor(sender: Electron.WebContents): BoardWindow {
  const bw = boardWindows.get(sender.id);
  if (!bw) throw new Error("Unknown window");
  return bw;
}

async function load(bw: BoardWindow): Promise<OpenedDocument> {
  bw.ready = false;
  bw.dirty = false;
  updateTitle(bw);
  if (!bw.file) return { name: null, contents: null };
  // Stat first: a write that lands in between then shows up as an outside change.
  bw.knownMtime = await modifiedAt(bw.file);
  const contents = await readFile(bw.file, "utf8");
  app.addRecentDocument(bw.file);
  return { name: boardName(bw.file), contents };
}

async function chooseSavePath(bw: BoardWindow, suggestedName: string): Promise<string | null> {
  const { canceled, filePath } = await dialog.showSaveDialog(bw.win, {
    defaultPath: bw.file ?? path.join(app.getPath("documents"), toFileName(suggestedName)),
    filters: FILTERS,
  });
  if (canceled || !filePath) return null;

  let file = filePath;
  if (!isBoardPath(file)) {
    // Not every platform's dialog adds the extension, and then it hasn't asked
    // about replacing the file we'd really write.
    file += `.${EXTENSION}`;
    if ((await modifiedAt(file)) !== null) {
      throw new Error(`“${path.basename(file)}” already exists.`);
    }
  }
  // Same spelling as openFile() uses, so windowForFile() can match it.
  file = path.join(await realpath(path.dirname(file)), path.basename(file));
  const other = windowForFile(file);
  if (other && other !== bw) {
    throw new Error(`“${path.basename(file)}” is open in another window.`);
  }
  return file;
}

async function save(bw: BoardWindow, request: SaveRequest): Promise<SaveResult> {
  try {
    let file = request.saveAs ? null : bw.file;

    if (file) {
      const mtime = await modifiedAt(file);
      if (mtime !== bw.knownMtime) {
        const gone = mtime === null;
        const { response } = await dialog.showMessageBox(bw.win, {
          type: "warning",
          message: gone
            ? `“${path.basename(file)}” was moved or deleted.`
            : `“${path.basename(file)}” was changed by another app.`,
          detail: gone
            ? "Your board is still open here. Where should it be saved?"
            : "Saving replaces those changes with the board in this window.",
          buttons: gone
            ? ["Save As…", "Cancel"]
            : ["Replace", "Use Version on Disk", "Save As…", "Cancel"],
          defaultId: gone ? 0 : 2,
          cancelId: gone ? 1 : 3,
        });
        const choice = gone ? ["saveAs", "cancel"][response] : ["replace", "reload", "saveAs", "cancel"][response];
        if (choice === "cancel") return "cancelled";
        if (choice === "reload") {
          bw.ready = false;
          bw.win.webContents.reload();
          return "reloading";
        }
        if (choice === "saveAs") file = null;
      }
    }

    file ??= await chooseSavePath(bw, request.suggestedName);
    if (!file) return "cancelled";

    bw.knownMtime = await writeFileAtomic(file, request.contents);
    if (file !== bw.file) {
      bw.file = file;
      app.addRecentDocument(file);
    }
    updateTitle(bw);
    return "saved";
  } catch (err) {
    await dialog.showMessageBox(bw.win, {
      type: "error",
      message: "The board couldn't be saved.",
      detail: errorText(err),
    });
    return "cancelled";
  }
}

async function confirmClose(bw: BoardWindow): Promise<CloseChoice> {
  const name = bw.file ? path.basename(bw.file) : "this board";
  const { response } = await dialog.showMessageBox(bw.win, {
    type: "warning",
    message: `Do you want to save the changes to ${bw.file ? `“${name}”` : name}?`,
    detail: "Your changes will be lost if you don't save them.",
    buttons: ["Save", "Cancel", "Don't Save"],
    defaultId: 0,
    cancelId: 1,
  });
  return (["save", "cancel", "discard"] as const)[response];
}

function registerIpc(): void {
  ipcMain.handle("document:load", async (e) => {
    const bw = boardWindowFor(e.sender);
    return load(bw);
  });
  ipcMain.handle("document:save", (e, request: SaveRequest) =>
    save(boardWindowFor(e.sender), request),
  );
  ipcMain.handle("window:confirm-close", (e) => confirmClose(boardWindowFor(e.sender)));

  ipcMain.on("document:ready", (e) => {
    boardWindowFor(e.sender).ready = true;
  });
  ipcMain.on("document:load-failed", (e, message: string) => {
    const { win, file } = boardWindowFor(e.sender);
    const name = file ? `“${path.basename(file)}”` : "the board";
    dialog.showErrorBox(`Couldn't open ${name}`, message);
    win.destroy();
  });
  ipcMain.on("document:dirty", (e, dirty: boolean) => {
    const bw = boardWindowFor(e.sender);
    bw.dirty = dirty;
    updateTitle(bw);
  });
  ipcMain.on("window:close", (e) => {
    const bw = boardWindowFor(e.sender);
    bw.mayClose = true;
    bw.win.close();
  });
  ipcMain.on("window:cancel-close", () => {
    quitting = false;
  });
}

// ---- app lifecycle ----

/** Serve the built UI from app://sketchlab/, which gives it a stable, secure origin. */
function serveRenderer(): void {
  protocol.handle("app", async (request) => {
    const { pathname } = new URL(request.url);
    const file = path.join(RENDERER_DIR, decodeURIComponent(pathname));
    if (!file.startsWith(RENDERER_DIR + path.sep)) return new Response(null, { status: 403 });
    const response = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(response.headers);
    headers.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
    return new Response(response.body, { status: response.status, headers });
  });
}

/** Boards named on the command line, which is how Linux and Windows open files. */
function filesFromArgs(argv: string[], cwd: string): string[] {
  return argv.slice(1).filter(isBoardPath).map((file) => path.resolve(cwd, file));
}

function start(): void {
  app.on("open-file", (e, file) => {
    e.preventDefault();
    if (pendingFiles) pendingFiles.push(file);
    else void openFile(file);
  });
  app.on("second-instance", (_e, argv, cwd) => {
    const files = filesFromArgs(argv, cwd);
    if (files.length === 0) createBoardWindow(null);
    for (const file of files) void openFile(file);
  });
  app.on("before-quit", () => {
    quitting = true;
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("activate", () => {
    if (!pendingFiles && boardWindows.size === 0) createBoardWindow(null);
  });

  void app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, allow) =>
      allow(permission === "clipboard-sanitized-write"),
    );
    serveRenderer();
    registerIpc();
    installMenu({
      newBoard: () => createBoardWindow(null),
      openBoard: () => void showOpenDialog(),
    });

    const files = [...(pendingFiles ?? []), ...filesFromArgs(process.argv, process.cwd())];
    pendingFiles = null;
    for (const file of files) await openFile(file);
    if (boardWindows.size === 0) createBoardWindow(null);
  });
}

if (app.requestSingleInstanceLock()) start();
else app.quit();
