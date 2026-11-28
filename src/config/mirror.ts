import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CONFIG_SCHEMA, configSchema } from "./schema.ts";

export const CONFIG_TYPES = "node_modules/.cache/test-runner/config-types.ts";

const SIDES = ["payloadcms-config-backend", "payloadcms-config-frontend", "business-sm"];

const jsonFiles = (root: string, rel: string): string[] =>
  existsSync(path.join(root, rel))
    ? readdirSync(path.join(root, rel), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? jsonFiles(root, `${rel}/${e.name}`) : e.name.endsWith(".json") ? [`${rel}/${e.name}`] : [],
      )
    : [];

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

const isObject = (v: unknown): v is Record<string, Json> => !!v && typeof v === "object" && !Array.isArray(v);

export function configTypes(root: string): string {
  const files = new Map(
    SIDES.flatMap((s) => jsonFiles(root, s)).map((f) => [f, JSON.parse(readFileSync(path.join(root, f), "utf8"))]),
  );
  const at = (file: string, pointer: string): { file: string; value: Json; rest: string[] } => {
    let v: Json = files.get(file) as Json;
    if (v === undefined) throw new Error(`No config file "${file}".`);
    const parts = pointer.split("/").filter(Boolean).map(decodeURIComponent);
    for (let i = 0; i < parts.length; i++) {
      if (v && typeof v === "object" && !Array.isArray(v) && (typeof v.$use === "string" || typeof v.$ref === "string"))
        return { file, value: v, rest: parts.slice(i) };
      if (!v || typeof v !== "object") throw new Error(`${file}#${pointer} does not exist.`);
      v = (v as Record<string, Json>)[parts[i]!] as Json;
      if (v === undefined) throw new Error(`${file}#${pointer} does not exist.`);
    }
    return { file, value: v, rest: [] };
  };
  const expr = (v: Json, file: string, depth: number): string => {
    if (depth > 200) throw new Error(`${file} nests $ref too deeply; look for a loop.`);
    if (v === null || typeof v !== "object") {
      return JSON.stringify(v);
    }
    if (Array.isArray(v)) {
      const items = v.map((x) => expr(x, file, depth)).join(", ");
      return `[${items}]`;
    }
    if (typeof v.$t === "string") return "T";
    if (typeof v.$m === "string") return "M";
    if (typeof v.$fn === "string") return `c[${JSON.stringify(v.$fn.slice(1))}]`;
    if (typeof v.$use === "string") {
      const args = Array.isArray(v.with) ? v.with : [];
      return `c[${JSON.stringify(v.$use.slice(1))}](${args.map((x) => expr(x, file, depth)).join(", ")})`;
    }
    if (typeof v.$ref === "string") {
      const [target = "", pointer = ""] = v.$ref.split("#");
      const hit = at(target || file, pointer);
      return `${expr(hit.value, hit.file, depth + 1)}${hit.rest.map((p) => `[${JSON.stringify(p)}]`).join("")}`;
    }
    const props = Object.entries(v)
      .filter(([k]) => !k.startsWith("$"))
      .map(([k, x]) => `${JSON.stringify(k)}: ${expr(x, file, depth)}`);
    return `{ ${props.join(", ")} }`;
  };
  const libOnly = (v: Json, file: string, depth = 0): boolean => {
    if (depth > 200 || v === null || typeof v !== "object") return true;
    if (Array.isArray(v)) return v.every((x) => libOnly(x, file, depth));
    for (const key of ["$use", "$fn"])
      if (typeof v[key] === "string" && !(v[key] as string).startsWith("#lib.")) return false;
    if (typeof v.$ref === "string") {
      const [target = "", pointer = ""] = v.$ref.split("#");
      const hit = at(target || file, pointer);
      return libOnly(hit.value, hit.file, depth + 1);
    }
    return Object.values(v).every((x) => libOnly(x, file, depth));
  };
  const root$ = (file: string) => {
    const value = files.get(file);
    return isObject(value) && "default" in value ? expr(value.default!, file, 0) : undefined;
  };
  const up = "../../../";
  const ENTRIES = new Set(["code", "code-frontend", "backend", "frontend", "values", "config"]);
  const lib = existsSync(path.join(root, "lib"))
    ? readdirSync(path.join(root, "lib"))
        .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !ENTRIES.has(f.slice(0, -3)))
        .sort()
        .map((f) => `  "lib.${f.slice(0, -3)}": typeof import("${up}lib/${f}");`)
    : [];
  const backend = root$("payloadcms-config-backend/config.json");
  const frontend = root$("payloadcms-config-frontend/config.json");
  const values = [...files]
    .filter(([file]) => !file.endsWith("/config.json"))
    .map(([file, value]) => {
      const names = isObject(value)
        ? Object.keys(value).filter((k) => !k.startsWith("$") && libOnly((value as Record<string, Json>)[k]!, file))
        : [];
      const machine = file.startsWith("business-sm/");
      const props = names.map((name) => {
        const e = expr((value as Record<string, Json>)[name]!, file, 0);
        return `    ${JSON.stringify(name)}: ${machine ? `defineMachine(${e} as const)` : e},`;
      });
      return `  ${JSON.stringify(file)}: {\n${props.join("\n")}\n  },`;
    });
  return [
    [...files.keys()].some((f) => f.startsWith("business-sm/"))
      ? 'import { defineMachine, type BackendConfig, type FrontendConfig, type Registry } from "saastemlycrm-design-system/contracts";'
      : 'import type { BackendConfig, FrontendConfig, Registry } from "saastemlycrm-design-system/contracts";',
    `import type { Code } from "${up}lib/code.ts";`,
    `import type { FrontendCode } from "${up}lib/code-frontend.ts";`,
    "",
    "declare const T: string & { en: string; ar: string };",
    "declare const M: string;",
    "",
    ...(backend
      ? [
          "export function backend(c: Code) {",
          `  return ${backend} satisfies BackendConfig<Code, FrontendCode>;`,
          "}",
          "",
        ]
      : []),
    ...(frontend
      ? [
          "export function frontend(c: FrontendCode) {",
          `  return ${frontend} satisfies FrontendConfig<FrontendCode>;`,
          "}",
          "",
        ]
      : []),
    `type LibCode = Registry<{\n${lib.join("\n")}\n}>;`,
    "",
    "export function values(c: LibCode) {",
    "  return {",
    ...values,
    "  };",
    "}",
    "",
    "export type ConfigValues = ReturnType<typeof values>;",
    "",
  ].join("\n");
}

export function writeConfigTypes(root: string): void {
  const out = path.join(root, CONFIG_TYPES);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, configTypes(root));
  writeFileSync(path.join(root, CONFIG_SCHEMA), `${JSON.stringify(configSchema(root), null, 2)}\n`);
}
