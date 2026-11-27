import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

const root = process.cwd();
const at = (rel: string) => path.join(root, rel);

const FOLDERS = [
  "actions",
  "collections",
  "endpoints",
  "globals",
  "i18n",
  "pages",
  "queries",
  "seed",
  "transformers",
  "validators",
];
const FILES = ["config.ts", "links.ts", "pages.ts", "seed.ts", "shell.ts"];
const PROJECT = ["src", "features", "messages", "public", "package.json", "vite.config.ts", "tsconfig.json"];

describe("The project has the standard shape", () => {
  it.each(PROJECT)("has %s", (entry) => {
    expect(existsSync(at(entry))).toBe(true);
  });

  it.each(FOLDERS)("has src/%s/", (folder) => {
    expect(existsSync(at(`src/${folder}`)) && statSync(at(`src/${folder}`)).isDirectory()).toBe(true);
  });

  it.each(FILES)("has src/%s", (file) => {
    expect(existsSync(at(`src/${file}`))).toBe(true);
  });

  it("has an endpoints index", () => {
    expect(existsSync(at("src/endpoints/index.ts"))).toBe(true);
  });

  it("keeps nothing else at the top of src", () => {
    const known = new Set([...FOLDERS, ...FILES]);
    expect(readdirSync(at("src")).filter((entry) => !known.has(entry))).toEqual([]);
  });

  it("keeps its message catalog in both languages", () => {
    expect([existsSync(at("messages/en.json")), existsSync(at("messages/ar.json"))]).toEqual([true, true]);
  });
});
