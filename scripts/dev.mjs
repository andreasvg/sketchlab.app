// Runs the desktop app against Vite's dev server, so UI edits hot-reload.
// Changes under electron/ need a restart.
import { spawn } from "node:child_process";
import electron from "electron";
import { createServer } from "vite";

const server = await createServer();
await server.listen();

const child = spawn(electron, [".", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, SKETCHLAB_DEV_URL: server.resolvedUrls.local[0] },
});
child.on("exit", async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
