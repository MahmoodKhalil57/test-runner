import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

const root = process.cwd();
const at = (rel: string) => path.join(root, rel);
const isDir = (rel: string) => existsSync(at(rel)) && statSync(at(rel)).isDirectory();

const PROJECT = [
  "messages",
  "test-features",
  "tour-features",
  "base-seed",
  "mock-seed",
  "validators",
  "transformers",
  "payloadcms-config",
];
const CONFIG_FOLDERS = ["actions", "collections", "endpoints", "globals", "i18n", "pages", "queries", "widgets"];
const CONFIG_FILES = ["config.ts", "links.ts", "pages.ts", "seed.ts", "shell.ts"];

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
    const known = new Set([...CONFIG_FOLDERS, ...CONFIG_FILES]);
    expect(readdirSync(at("payloadcms-config")).filter((entry) => !known.has(entry))).toEqual([]);
  });

  it("keeps its message catalog in both languages", () => {
    expect([existsSync(at("messages/en.json")), existsSync(at("messages/ar.json"))]).toEqual([true, true]);
  });

  it("has test steps", () => {
    expect(existsSync(at("test-features/steps/index.ts"))).toBe(true);
  });
});
