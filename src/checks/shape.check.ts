import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { TEXT_KEYS, WORD_LISTS } from "saastemlycrm-design-system/lint";
import { toGherkin, type FeatureMachine } from "../features/sm.ts";

const root = process.cwd();
const at = (rel: string) => path.join(root, rel);
const isDir = (rel: string) => existsSync(at(rel)) && statSync(at(rel)).isDirectory();
const tsFiles = (rel: string): string[] =>
  isDir(rel)
    ? readdirSync(at(rel), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? tsFiles(`${rel}/${e.name}`) : e.name.endsWith(".ts") ? [`${rel}/${e.name}`] : [],
      )
    : [];
const REGISTRIES = new Set([
  "lib/code.ts",
  "lib/code-frontend.ts",
  "lib/config.ts",
  "lib/backend.ts",
  "lib/frontend.ts",
  "lib/values.ts",
]);
const filesIn = (rel: string): string[] =>
  isDir(rel)
    ? readdirSync(at(rel), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? filesIn(`${rel}/${e.name}`) : [`${rel}/${e.name}`],
      )
    : [];

const BACKEND = "payloadcms-config-backend";
const FRONTEND = "payloadcms-config-frontend";
const PROJECT = [
  "messages",
  "test-sm",
  "tour-sm",
  "base-seed",
  "mock-seed",
  "validators",
  "transformers",
  BACKEND,
  FRONTEND,
  "custom-ts-backend",
  "custom-ts-frontend",
  "lib",
];
const SIDES = {
  [BACKEND]: { folders: ["collections", "endpoints", "globals"], files: ["config.json", "shell.json"], optional: [] },
  [FRONTEND]: { folders: ["endpoints", "pages", "queries"], files: ["config.json"], optional: ["pages.json"] },
};

const RUNTIME_IMPORT = /^import (?!type\b)[^;]*?from "([^"]+)";/gms;
const runtimeImports = (file: string) =>
  [...readFileSync(at(file), "utf8").matchAll(RUNTIME_IMPORT)]
    .map((m) => m[1]!)
    .filter((s) => s.startsWith("."))
    .map((s) => path.posix.normalize(path.posix.join(path.posix.dirname(file), s)));
describe("The project has the standard shape", () => {
  it.each(PROJECT)("has %s/", (folder) => {
    expect(isDir(folder)).toBe(true);
  });

  it.each(["package.json", "vite.config.ts", "tsconfig.json"])("has %s", (file) => {
    expect(existsSync(at(file))).toBe(true);
  });

  describe.each(Object.entries(SIDES))("%s", (side, { folders, files, optional }) => {
    it.each(folders)("has %s/", (folder) => {
      expect(isDir(`${side}/${folder}`)).toBe(true);
    });

    it.each(files)("has %s", (file) => {
      expect(existsSync(at(`${side}/${file}`))).toBe(true);
    });

    it("has an endpoints index", () => {
      expect(existsSync(at(`${side}/endpoints/index.json`))).toBe(true);
    });

    it("keeps nothing else at its top", () => {
      const known = new Set([...folders, ...files, ...optional]);
      expect(readdirSync(at(side)).filter((entry) => !known.has(entry))).toEqual([]);
    });

    it("holds only JSON", () => {
      expect(filesIn(side).filter((file) => !file.endsWith(".json"))).toEqual([]);
    });
  });

  it("never loads backend code in the browser", () => {
    const browser = ["custom-ts-frontend", "lib"]
      .flatMap(tsFiles)
      .filter((file) => file !== "lib/code.ts" && file !== "lib/backend.ts");
    const loaded = browser.flatMap((file) =>
      runtimeImports(file)
        .filter((s) => s.startsWith("custom-ts-backend/") || s === "lib/code.ts")
        .map((s) => `${file} → ${s}`),
    );
    expect(loaded).toEqual([]);
  });

  it("keeps its message catalog in both languages", () => {
    expect([existsSync(at("messages/en.json")), existsSync(at("messages/ar.json"))]).toEqual([true, true]);
  });

  const catalogs = (rel: string): string[] =>
    isDir(rel)
      ? [
          ...(existsSync(at(`${rel}/en.json`)) ? [rel] : []),
          ...readdirSync(at(rel), { withFileTypes: true })
            .filter((e) => e.isDirectory())
            .flatMap((e) => catalogs(`${rel}/${e.name}`)),
        ]
      : [];
  it.each(catalogs("messages"))("translates every message in %s", (dir) => {
    const keys = (l: string) =>
      existsSync(at(`${dir}/${l}.json`))
        ? Object.keys(JSON.parse(readFileSync(at(`${dir}/${l}.json`), "utf8")) as object).sort()
        : [];
    const en = keys("en");
    const ar = new Set(keys("ar"));
    expect({ missing: en.filter((k) => !ar.has(k)), extra: [...ar].filter((k) => !en.includes(k)) }).toEqual({
      missing: [],
      extra: [],
    });
  });

  it("has test steps", () => {
    expect(existsSync(at("test-sm/steps/index.ts"))).toBe(true);
  });

  it.each([
    ["lib/code.ts", ["custom-ts-backend", "custom-ts-frontend", "lib", "transformers"]],
    ["lib/code-frontend.ts", ["custom-ts-frontend", "lib", "transformers"]],
  ])("registers every module %s needs", (registry, dirs) => {
    const text = readFileSync(at(registry), "utf8");
    const modules = dirs.flatMap(tsFiles).filter((file) => !REGISTRIES.has(file));
    const spec = (file: string) => (file.startsWith("lib/") ? `"./${file.slice(4)}"` : `"../${file}"`);
    expect(modules.filter((file) => !text.includes(spec(file)))).toEqual([]);
  });

  it("registers no backend code for the browser", () => {
    expect(readFileSync(at("lib/code-frontend.ts"), "utf8")).not.toContain("custom-ts-backend/");
  });

  const jsonFiles = (rel: string): string[] =>
    isDir(rel)
      ? readdirSync(at(rel), { withFileTypes: true }).flatMap((e) =>
          e.isDirectory() ? jsonFiles(`${rel}/${e.name}`) : e.name.endsWith(".json") ? [`${rel}/${e.name}`] : [],
        )
      : [];
  it.each([...jsonFiles("test-sm"), ...jsonFiles("tour-sm")])("%s reads as Gherkin", (file) => {
    const machine = JSON.parse(readFileSync(at(file), "utf8")) as FeatureMachine;
    expect(() => toGherkin(machine)).not.toThrow();
  });

  it("enforces every state machine from custom-ts", () => {
    const machines = filesIn("business-sm").map((file) => file.slice("business-sm/".length));
    const code = [...tsFiles("custom-ts-backend"), ...tsFiles("custom-ts-frontend")]
      .map((file) => readFileSync(at(file), "utf8"))
      .join("\n");
    expect(machines.filter((file) => !code.includes(`business-sm/${file}"`))).toEqual([]);
  });

  const ARABIC = /\p{Script=Arabic}/u;
  const LETTERS = /\p{L}/u;
  const textIn = (v: unknown, where: string, key = "", list = false): string[] => {
    if (typeof v === "string") {
      if (ARABIC.test(v)) return [`${where}: "${v.slice(0, 40)}"`];
      const reference = v.startsWith("$") || v.startsWith("#") || /^[a-z][\w.]*$/.test(v);
      return (list || TEXT_KEYS.has(key)) && LETTERS.test(v) && !(reference && !list)
        ? [`${where}: "${v.slice(0, 40)}"`]
        : [];
    }
    if (Array.isArray(v)) return v.flatMap((x, i) => textIn(x, `${where}/${i}`, key, list));
    if (!v || typeof v !== "object" || "$t" in v || "$m" in v || "$ref" in v || "$fn" in v) return [];
    if ("$use" in v) return textIn((v as { with?: unknown }).with ?? [], `${where}/with`);
    return Object.entries(v).flatMap(([k, x]) =>
      k.startsWith("$") ? [] : textIn(x, `${where}/${k}`, k, list || WORD_LISTS.has(k)),
    );
  };
  it.each([BACKEND, FRONTEND, "business-sm"].flatMap(jsonFiles))("%s names its text instead of holding it", (file) => {
    expect(textIn(JSON.parse(readFileSync(at(file), "utf8")), file)).toEqual([]);
  });
});
