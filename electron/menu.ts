import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from "electron";
import type { DesktopCommand } from "./api.cjs";

export interface MenuActions {
  newBoard(): void;
  openBoard(): void;
}

export function installMenu(actions: MenuActions): void {
  const isMac = process.platform === "darwin";

  const command = (
    label: string,
    accelerator: string,
    name: DesktopCommand,
  ): MenuItemConstructorOptions => ({
    label,
    accelerator,
    click: (_item, win) => {
      if (win instanceof BrowserWindow) win.webContents.send("command", name);
    },
  });

  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: "appMenu" } as const] : []),
    {
      label: "File",
      submenu: [
        { label: "New Board", accelerator: "CmdOrCtrl+N", click: () => actions.newBoard() },
        { label: "Open…", accelerator: "CmdOrCtrl+O", click: () => actions.openBoard() },
        // The system only provides this list on macOS.
        ...(isMac
          ? [
              {
                role: "recentDocuments",
                submenu: [{ role: "clearRecentDocuments" }],
              } as MenuItemConstructorOptions,
            ]
          : []),
        { type: "separator" },
        { role: "close" },
        command("Save", "CmdOrCtrl+S", "save"),
        command("Save As…", "CmdOrCtrl+Shift+S", "saveAs"),
        ...(isMac ? [] : [{ type: "separator" } as const, { role: "quit" } as const]),
      ],
    },
    {
      label: "Edit",
      submenu: [
        // Undo/redo go to the renderer because the canvas keeps its own history.
        // The rest stay native roles so they also work in the system's file dialogs.
        command("Undo", "CmdOrCtrl+Z", "undo"),
        command("Redo", "CmdOrCtrl+Shift+Z", "redo"),
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
        { type: "separator" },
        command("Group", "CmdOrCtrl+G", "group"),
        command("Ungroup", "CmdOrCtrl+Shift+G", "ungroup"),
      ],
    },
    {
      label: "View",
      submenu: [
        command("Zoom In", "CmdOrCtrl+Plus", "zoomIn"),
        command("Zoom Out", "CmdOrCtrl+-", "zoomOut"),
        command("Zoom to Fit", "CmdOrCtrl+0", "zoomToFit"),
        { type: "separator" },
        { role: "togglefullscreen" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools" } as const]),
      ],
    },
    { role: "windowMenu" },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
