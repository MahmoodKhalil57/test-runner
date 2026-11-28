import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { moves } from "saastemlycrm-design-system/payload";
import { afterAll, expect } from "vite-plus/test";
import { MOVES } from "../trace.ts";

const seen = new Map<string, Set<string>>();

moves.add(({ machine, from, to }) => {
  const key = JSON.stringify([machine, from, to]);
  const tests = seen.get(key) ?? new Set<string>();
  tests.add(expect.getState().currentTestName ?? "");
  seen.set(key, tests);
});

afterAll(() => {
  const file = expect.getState().testPath ?? "";
  const dir = path.join(process.cwd(), MOVES);
  mkdirSync(dir, { recursive: true });
  const name = createHash("sha256").update(file).digest("hex").slice(0, 16);
  const rows = [...seen].map(([key, tests]) => {
    const [machine, from, to] = JSON.parse(key) as [string, string, string];
    return { machine, from, to, tests: [...tests].sort() };
  });
  writeFileSync(
    path.join(dir, `${name}.json`),
    `${JSON.stringify({ file: path.relative(process.cwd(), file), rows }, null, 2)}\n`,
  );
});
