import { existsSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? process.cwd());
const SKIP = new Set([
  "lib/code.ts",
  "lib/code-frontend.ts",
  "lib/config.ts",
  "lib/backend.ts",
  "lib/frontend.ts",
  "lib/values.ts",
]);

const tsFiles = (rel: string): string[] =>
  existsSync(path.join(root, rel))
    ? readdirSync(path.join(root, rel), { withFileTypes: true })
        .flatMap((e) =>
          e.isDirectory()
            ? tsFiles(`${rel}/${e.name}`)
            : e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") && !e.name.endsWith(".d.ts")
              ? [`${rel}/${e.name}`]
              : [],
        )
        .sort()
    : [];

export const REGISTRY_DIRS = {
  "lib/code.ts": ["custom-ts-backend", "custom-ts-frontend", "lib", "transformers"],
  "lib/code-frontend.ts": ["custom-ts-frontend", "lib", "transformers"],
};

const keyOf = (file: string) =>
  file
    .replace(/\.ts$/, "")
    .replace(/^custom-ts-backend\//, "backend/")
    .replace(/^custom-ts-frontend\//, "frontend/")
    .split("/")
    .join(".");

function registry(file: string, dirs: string[], type: string): string {
  const modules = dirs.flatMap(tsFiles).filter((f) => !SKIP.has(f));
  const ident = (f: string) => keyOf(f).replace(/[^A-Za-z0-9]/g, "_");
  const spec = (f: string) => (f.startsWith("lib/") ? `./${f.slice(4)}` : `../${f}`);
  return [
    'import { registry } from "saastemlycrm-design-system/contracts";',
    ...modules.map((f) => `import * as ${ident(f)} from "${spec(f)}";`),
    "",
    "export const code = registry({",
    ...modules.map((f) => `  "${keyOf(f)}": ${ident(f)},`),
    "});",
    "",
    `export type ${type} = typeof code;`,
    "",
  ].join("\n");
}

if (import.meta.main) {
  writeFileSync(path.join(root, "lib/code.ts"), registry("lib/code.ts", REGISTRY_DIRS["lib/code.ts"], "Code"));
  writeFileSync(
    path.join(root, "lib/code-frontend.ts"),
    registry("lib/code-frontend.ts", REGISTRY_DIRS["lib/code-frontend.ts"], "FrontendCode"),
  );
  console.log("Wrote lib/code.ts and lib/code-frontend.ts.");
}
