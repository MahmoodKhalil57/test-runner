import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

const root = process.cwd();
const at = (rel: string) => path.join(root, rel);
const isDir = (rel: string) => existsSync(at(rel)) && statSync(at(rel)).isDirectory();
const tsFiles = (rel: string): string[] =>
  isDir(rel)
    ? readdirSync(at(rel), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? tsFiles(`${rel}/${e.name}`) : e.name.endsWith(".ts") ? [`${rel}/${e.name}`] : [],
      )
    : [];
const REGISTRY = "lib/code.ts";
const UNREGISTERED = new Set([REGISTRY, "lib/config.ts"]);

const PROJECT = [
  "messages",
  "test-features",
  "tour-features",
  "base-seed",
  "mock-seed",
  "validators",
  "transformers",
  "payloadcms-config",
  "custom-ts",
  "lib",
];
const CONFIG_FOLDERS = ["actions", "collections", "endpoints", "globals", "pages", "queries", "widgets"];
const CONFIG_FILES = ["config.ts", "links.ts", "shell.ts"];
const OPTIONAL_FILES = ["pages.ts"];

describe("The project has the standard shape", () => {
  it.each(PROJECT)("has %s/", (folder) => {
    expect(isDir(folder)).toBe(true);
  });

  it.each(["package.json", "vite.config.ts", "tsconfig.json"])("has %s", (file) => {
    expect(existsSync(at(file))).toBe(true);
  });

  it.each(CONFIG_FOLDERS)("has payloadcms-config/%s/", (folder) => {
    expect(isDir(`payloadcms-config/${folder}`)).toBe(true);
  });

  it.each(CONFIG_FILES)("has payloadcms-config/%s", (file) => {
    expect(existsSync(at(`payloadcms-config/${file}`))).toBe(true);
  });

  it("has an endpoints index", () => {
    expect(existsSync(at("payloadcms-config/endpoints/index.ts"))).toBe(true);
  });

  it("keeps nothing else at the top of payloadcms-config", () => {
    const known = new Set([...CONFIG_FOLDERS, ...CONFIG_FILES, ...OPTIONAL_FILES]);
    expect(readdirSync(at("payloadcms-config")).filter((entry) => !known.has(entry))).toEqual([]);
  });

  it("keeps its message catalog in both languages", () => {
    expect([existsSync(at("messages/en.json")), existsSync(at("messages/ar.json"))]).toEqual([true, true]);
  });

  it("has test steps", () => {
    expect(existsSync(at("test-features/steps/index.ts"))).toBe(true);
  });

  it("registers every custom-ts and lib module in lib/code.ts", () => {
    const registry = readFileSync(at(REGISTRY), "utf8");
    const modules = [...tsFiles("custom-ts"), ...tsFiles("lib")].filter((file) => !UNREGISTERED.has(file));
    const spec = (file: string) => (file.startsWith("lib/") ? `"./${file.slice(4)}"` : `"../${file}"`);
    expect(modules.filter((file) => !registry.includes(spec(file)))).toEqual([]);
  });

  it("enforces every state machine from custom-ts", () => {
    const machines = tsFiles("state-machines").map((file) => file.slice("state-machines/".length));
    const code = tsFiles("custom-ts")
      .map((file) => readFileSync(at(file), "utf8"))
      .join("\n");
    expect(machines.filter((file) => !code.includes(`state-machines/${file}"`))).toEqual([]);
  });
});
