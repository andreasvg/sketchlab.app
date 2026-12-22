import "pixi.js/unsafe-eval"; // despite the name: lets Pixi run WITHOUT eval, which our CSP forbids
import type { DesktopApi, DesktopCommand } from "../../electron/api.cjs";
import { fitToContent, zoomBy } from "../interaction/camera";
import { parseBoardFile, serializeBoard } from "../persistence/boardFile";
import { groupSelection, ungroupSelection } from "../state/actions";
import { copySelection, cutSelection, pasteClipboard } from "../state/clipboard";
import { redo, undo } from "../state/history";
import { $revision, doc, emptyBoard } from "../state/store";
import { mountEditor } from "../ui/editor";
import { DocumentSaver } from "./documentSaver";

function focusedField(): HTMLElement | null {
  const el = document.activeElement as HTMLElement | null;
  return el && (el.matches("input, textarea") || el.isContentEditable) ? el : null;
}

/** Run the editor in a desktop window, on the one file that window belongs to. */
export async function startDesktop(root: HTMLElement, api: DesktopApi): Promise<void> {
  document.documentElement.classList.add("is-desktop");

  let hasFile = false;
  try {
    const { name, contents } = await api.load();
    hasFile = contents !== null;
    const board =
      contents === null ? emptyBoard("Untitled board") : parseBoardFile(contents, name ?? "");
    await mountEditor(root, board, { desktop: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Electron wraps errors thrown by the main process; show only the original text.
    api.loadFailed(message.replace(/^Error invoking remote method '[^']*': (Error: )?/, ""));
    return;
  }

  const saver = new DocumentSaver(
    api,
    {
      revision: () => $revision.get(),
      serialize: () => serializeBoard(doc.board),
      suggestedName: () => doc.board.name,
      isEmpty: () =>
        Object.keys(doc.board.shapes).length === 0 && Object.keys(doc.board.edges).length === 0,
    },
    hasFile,
  );
  $revision.listen(() => saver.edited());

  /** Fields such as a layer's name only apply on blur; canvas text applies as you type. */
  const applyFocusedField = () => {
    const el = document.activeElement;
    if (el instanceof HTMLInputElement) el.blur();
  };

  const commands: Record<DesktopCommand, () => void> = {
    save: () => {
      applyFocusedField();
      void saver.save();
    },
    saveAs: () => {
      applyFocusedField();
      void saver.save(true);
    },
    close: () => {
      applyFocusedField();
      void saver.close();
    },
    // In a text field these mean the field's own typing history.
    undo: () => (focusedField() ? document.execCommand("undo") : undo()),
    redo: () => (focusedField() ? document.execCommand("redo") : redo()),
    // While typing, these would act on a selection the user isn't looking at.
    group: () => void (focusedField() || groupSelection()),
    ungroup: () => void (focusedField() || ungroupSelection()),
    zoomIn: () => zoomBy(1.2),
    zoomOut: () => zoomBy(1 / 1.2),
    zoomToFit: () => fitToContent(),
  };
  api.onCommand((command) => commands[command]());

  // Choosing Cut/Copy/Paste from the menu arrives as a clipboard event. (The keyboard
  // shortcuts don't: the canvas controller handles those keys itself.)
  const onClipboard = (type: "cut" | "copy" | "paste", action: () => void) =>
    document.addEventListener(type, (e) => {
      if (focusedField() || !window.getSelection()?.isCollapsed) return;
      e.preventDefault();
      action();
    });
  onClipboard("cut", cutSelection);
  onClipboard("copy", copySelection);
  onClipboard("paste", () => pasteClipboard());

  api.ready();
}
