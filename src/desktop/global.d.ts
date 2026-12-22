import type { DesktopApi } from "../../electron/api.cjs";

declare global {
  interface Window {
    /** Present only when running inside the Electron app (see electron/preload.cts). */
    sketchlabDesktop?: DesktopApi;
  }
}
