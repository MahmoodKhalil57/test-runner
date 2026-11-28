import path from "node:path";
import { createServer } from "vite-plus";

const [file, ...rest] = process.argv.slice(2);
if (!file) throw new Error("Usage: run <script.ts>: runs a project script with the project's Vite setup.");
const root = process.cwd();
process.argv = [process.argv[0]!, path.resolve(root, file), ...rest];
const server = await createServer({
  root,
  configFile: path.join(root, "vite.config.ts"),
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  await server.ssrLoadModule(path.resolve(root, file));
} finally {
  await server.close();
}
