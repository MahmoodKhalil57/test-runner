import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export const CONFIG_SCHEMA = "node_modules/.cache/test-runner/config.schema.json";

const filesIn = (dir: string, end: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? filesIn(path.join(dir, e.name), end) : e.name.endsWith(end) ? [path.join(dir, e.name)] : [],
      )
    : [];

export function textKeys(root: string): string[] {
  const keys = filesIn(path.join(root, "messages/config"), "en.json")
    .filter((f) => path.basename(f) === "en.json")
    .flatMap((file) => Object.keys(JSON.parse(readFileSync(file, "utf8")) as object));
  return [...new Set(keys)].sort();
}

export function messageKeys(root: string): string[] {
  const file = path.join(root, "messages/en.json");
  return existsSync(file)
    ? Object.keys(JSON.parse(readFileSync(file, "utf8")) as object)
        .filter((k) => !k.startsWith("$"))
        .sort()
    : [];
}

export function codeNames(root: string, registry = "lib/code.ts"): { names: string[]; open: string[] } {
  const file = path.join(root, registry);
  if (!existsSync(file)) return { names: [], open: [] };
  const text = readFileSync(file, "utf8");
  const imports = new Map(
    [...text.matchAll(/^import \* as (\w+) from "([^"]+)";/gm)].map((m) => [
      m[1]!,
      path.join(path.dirname(file), m[2]!),
    ]),
  );
  const names: string[] = [];
  const open: string[] = [];
  for (const m of text.matchAll(/^ {2}"([^"]+)": (\w+),$/gm)) {
    const source = imports.get(m[2]!);
    if (!source || !existsSync(source)) continue;
    const code = readFileSync(source, "utf8");
    if (/^export \* from /m.test(code)) open.push(m[1]!);
    for (const e of code.matchAll(/^export (?:const|let|async function|function) (\w+)/gm))
      names.push(`${m[1]}.${e[1]}`);
    for (const e of code.matchAll(/^export \{([^}]*)\}/gm))
      for (const part of e[1]!.split(",")) {
        const name = part
          .split(/\s+as\s+/)
          .pop()!
          .trim();
        if (name && !name.startsWith("type ")) names.push(`${m[1]}.${name}`);
      }
  }
  return { names: [...new Set(names)].sort(), open };
}

export function configSchema(root: string): object {
  const { names, open } = codeNames(root);
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const code = {
    anyOf: [
      { enum: names.map((n) => `#${n}`) },
      ...open.map((p) => ({ type: "string", pattern: `^#${escape(p)}\\.[\\w$]+(\\.[\\w$]+)?$` })),
    ],
  };
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    title: "Project config",
    description:
      "A config file holds named values. Text is { $t }, a helper call is { $use, with }, a function handed to a helper is { $fn }, and a value from another file is { $ref }. A string starting with # names registered code.",
    type: "object",
    properties: { $schema: { type: "string" } },
    additionalProperties: { $ref: "#/definitions/value" },
    definitions: {
      value: {
        anyOf: [
          { $ref: "#/definitions/text" },
          { $ref: "#/definitions/message" },
          { $ref: "#/definitions/use" },
          { $ref: "#/definitions/fn" },
          { $ref: "#/definitions/reference" },
          { $ref: "#/definitions/code" },
          { type: ["number", "boolean", "null"] },
          { type: "string", not: { pattern: "^#[\\w$-]+\\." } },
          { type: "array", items: { $ref: "#/definitions/value" } },
          {
            type: "object",
            propertyNames: { not: { enum: ["$t", "$m", "$use", "$fn", "$ref"] } },
            additionalProperties: { $ref: "#/definitions/value" },
          },
        ],
      },
      text: {
        type: "object",
        description: "Text from messages/config, shown in the reader's language.",
        required: ["$t"],
        properties: {
          $t: { enum: textKeys(root) },
          params: { type: "object", additionalProperties: { $ref: "#/definitions/value" } },
        },
        additionalProperties: false,
      },
      message: {
        type: "object",
        description: "Text from messages/, in the language of the build.",
        required: ["$m"],
        properties: {
          $m: { enum: messageKeys(root) },
          params: { type: "object", additionalProperties: { $ref: "#/definitions/value" } },
        },
        additionalProperties: false,
      },
      use: {
        type: "object",
        description: "The value a registered helper returns for these arguments.",
        required: ["$use"],
        properties: { $use: code, with: { type: "array", items: { $ref: "#/definitions/value" } } },
        additionalProperties: false,
      },
      fn: {
        type: "object",
        description: "A registered function, handed to a helper as it is.",
        required: ["$fn"],
        properties: { $fn: code },
        additionalProperties: false,
      },
      reference: {
        type: "object",
        description: "A value defined in another config file: path.json#/name/inner/path.",
        required: ["$ref"],
        properties: { $ref: { type: "string", pattern: "^([\\w./-]+\\.json)?#/" } },
        additionalProperties: false,
      },
      code: { description: "Registered code, run by the backend or the browser.", ...code },
    },
  };
}
