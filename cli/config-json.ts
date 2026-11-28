import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TEXT_KEYS, WORD_LISTS } from "saastemlycrm-design-system/lint";
import { createServer } from "vite-plus";

const root = path.resolve(process.argv[2] ?? process.cwd());
const write = process.argv.includes("--write");
const DIRS = ["payloadcms-config-backend", "payloadcms-config-frontend", "business-sm"];
const SCHEMA = "node_modules/.cache/test-runner/config.schema.json";
const posix = (p: string) => p.split(path.sep).join("/");
const compact = (json: string) => json.replace(/\{\n\s+("\$(?:t|m|ref|fn)": "(?:[^"\\]|\\.)*")\n\s+\}/g, "{ $1 }");

const tsFiles = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory()
          ? tsFiles(path.join(dir, e.name))
          : e.name.endsWith(".ts") && !e.name.endsWith(".test.ts")
            ? [path.join(dir, e.name)]
            : [],
      )
    : [];

const definedIn = (source: string): string[] => {
  const names = new Set<string>();
  for (const m of source.matchAll(/^export (?:const|let|var|async function|function\*?|class) (\w+)/gm))
    names.add(m[1]!);
  for (const m of source.matchAll(/^export const \{([^}]*)\}/gm))
    for (const part of m[1]!.split(",")) {
      const name = part.split(":").pop()!.trim();
      if (name) names.add(name);
    }
  for (const m of source.matchAll(/^export \{([^}]*)\}(?!\s*from)/gm))
    for (const part of m[1]!.split(",")) {
      const name = part
        .split(/\s+as\s+/)
        .pop()!
        .trim();
      if (name && !name.startsWith("type ")) names.add(name);
    }
  if (/^export default /m.test(source)) names.add("default");
  return [...names];
};

const server = await createServer({
  root,
  configFile: path.join(root, "vite.config.ts"),
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, include: [] },
});

try {
  const ssr = (file: string) => server.ssrLoadModule(file) as Promise<Record<string, unknown>>;
  const data = (await ssr("saastemlycrm-design-system/contracts")) as {
    CALLS: WeakMap<object, { fn: unknown; args: unknown[] }>;
    TEXT: string;
    configLoader: (
      files: Record<string, unknown>,
      code: object,
      messages: object,
    ) => (file: string) => Record<string, unknown>;
  };
  const backendCode = (await ssr(path.join(root, "lib/code.ts"))).code as Record<string, unknown>;
  const frontendCode = (await ssr(path.join(root, "lib/code-frontend.ts"))).code as Record<string, unknown>;
  const code: Record<string, unknown> = { ...frontendCode, ...backendCode };
  const messages = (await ssr("#i18n/messages.js")).m as Record<string, unknown>;
  const said = new Map<string, string | null>();
  for (const [key, say] of Object.entries(messages)) {
    if (typeof say !== "function" || say.length > 1) continue;
    let text: unknown;
    try {
      text = (say as () => unknown)();
    } catch {
      continue;
    }
    if (typeof text !== "string" || text.includes("{")) continue;
    said.set(text, said.has(text) ? null : key);
  }
  const nameOf = new Map<unknown, string>();
  for (const [name, fn] of Object.entries(code)) if (!nameOf.has(fn)) nameOf.set(fn, name);

  const files = DIRS.flatMap((d) => tsFiles(path.join(root, d)));
  const modules = new Map<string, { json: string; names: string[]; ns: Record<string, unknown> }>();
  for (const file of files) {
    const rel = posix(path.relative(root, file));
    modules.set(rel, {
      json: rel.replace(/\.ts$/, ".json"),
      names: definedIn(readFileSync(file, "utf8")),
      ns: await ssr(file),
    });
  }

  const refOf = new Map<object, string>();
  const exported = [...modules.values()].flatMap(({ json, names, ns }) =>
    names.map((name) => ({ at: `${json}#/${name}`, v: ns[name] })),
  );
  for (const { at, v } of exported) if (v && typeof v === "object" && !refOf.has(v)) refOf.set(v, at);
  const owned = new Set<object>();
  const visit = (o: unknown, root: boolean) => {
    if (!o || typeof o !== "object" || owned.has(o) || (!root && refOf.has(o))) return;
    owned.add(o);
    const call = data.CALLS.get(o);
    for (const x of call ? call.args : Object.values(o)) visit(x, false);
  };
  for (const { v } of exported) visit(v, true);
  for (const { at, v } of exported) {
    if (!v || typeof v !== "object" || !data.CALLS.has(v)) continue;
    const inside = (o: object, path: string, depth: number) => {
      if (depth > 4) return;
      for (const [k, x] of Object.entries(o))
        if (x && typeof x === "object") {
          const p = `${path}/${k}`;
          if (!refOf.has(x) && !owned.has(x)) refOf.set(x, p);
          inside(x, p, depth + 1);
        }
    };
    inside(v, at, 0);
  }

  const problems: string[] = [];
  const inlined: string[] = [];
  const serialize = (v: unknown, where: string, self = "", inArgs = false, key = "", list = false): unknown => {
    if (v === undefined) return undefined;
    if (typeof v === "string" && (list || TEXT_KEYS.has(key)) && said.get(v)) return { $m: said.get(v) };
    if (v === null || typeof v === "string" || typeof v === "boolean") return v;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) problems.push(`${where}: ${v} is not a JSON number`);
      return v;
    }
    if (typeof v === "function") {
      const name = nameOf.get(v);
      if (name) return inArgs ? { $fn: `#${name}` } : `#${name}`;
      const made = data.CALLS.get(v);
      const maker = made && nameOf.get(made.fn);
      if (made && maker) {
        const args = made.args.map((a, i) => serialize(a, `${where}/with/${i}`, self, true));
        while (args.length && args[args.length - 1] === undefined) args.pop();
        return { $use: `#${maker}`, with: args };
      }
      problems.push(`${where}: inline function ${String(v).replace(/\s+/g, " ").slice(0, 90)}`);
      return null;
    }
    if (typeof v !== "object") {
      problems.push(`${where}: ${typeof v} cannot be written as JSON`);
      return null;
    }
    const found = refOf.get(v);
    const ref = found && !(self && (found === self || found.startsWith(`${self}/`))) ? found : undefined;
    if (ref) return { $ref: ref };
    const call = data.CALLS.get(v);
    if (call) {
      const name = nameOf.get(call.fn);
      if (!name) problems.push(`${where}: a helper call whose helper is not registered code`);
      else {
        const args = call.args.map((a, i) => serialize(a, `${where}/with/${i}`, self, true));
        while (args.length && args[args.length - 1] === undefined) args.pop();
        if (name === data.TEXT) return args.length > 1 ? { $t: args[0], params: args[1] } : { $t: args[0] };
        return { $use: `#${name}`, with: args };
      }
    }
    if (Array.isArray(v)) return v.map((x, i) => serialize(x, `${where}/${i}`, self, inArgs, key, list) ?? null);
    if (Object.getPrototypeOf(v) !== Object.prototype) {
      problems.push(`${where}: a ${v.constructor?.name ?? "class"} instance cannot be written as JSON`);
      return null;
    }
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const s = serialize(x, `${where}/${k}`, self, inArgs, k, list || WORD_LISTS.has(k));
      if (s !== undefined) out[k] = s;
    }
    return out;
  };

  const written: Record<string, unknown> = {};
  for (const [rel, { json, names, ns }] of modules) {
    const out: Record<string, unknown> = {
      $schema: posix(path.relative(path.dirname(path.join(root, json)), path.join(root, SCHEMA))),
    };
    for (const name of names) {
      const v = ns[name];
      if (typeof v === "function" && !nameOf.has(v)) {
        inlined.push(`${rel}#/${name}`);
        continue;
      }
      const s = serialize(v, `${rel}#/${name}`, `${json}#/${name}`);
      if (s !== undefined) out[name] = s;
    }
    written[json] = out;
  }

  const same = (a: unknown, b: unknown, where: string, strict = false): string | undefined => {
    if (a === b) return;
    const codeOf = (v: unknown) => (typeof v === "string" && v.startsWith("#") ? code[v.slice(1)] : v);
    const traced = (v: unknown) =>
      v && (typeof v === "object" || typeof v === "function") ? data.CALLS.get(v) : undefined;
    const ca = traced(a);
    const cb = traced(b);
    if ((ca || cb) && !(typeof b === "function" && nameOf.has(b))) {
      if (!ca || !cb || ca.fn !== cb.fn) return `${where}: made by a different helper`;
      return same(ca.args, cb.args, `${where}(with)`, true);
    }
    if (typeof a === "function" || typeof b === "function")
      return a === b || (!strict && codeOf(a) === b) ? undefined : `${where}: not the same code`;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return `${where}: ${a.length} items, was ${b.length}`;
      for (let i = 0; i < a.length; i++) {
        const d = same(a[i], b[i], `${where}/${i}`, strict);
        if (d) return d;
      }
      return;
    }
    if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const k of keys) {
        const d = same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${where}/${k}`, strict);
        if (d) return d;
      }
      return;
    }
    return `${where}: ${JSON.stringify(a)?.slice(0, 60)} instead of ${JSON.stringify(b)?.slice(0, 60)}`;
  };

  if (process.env.CONFIG_JSON_DUMP) writeFileSync(process.env.CONFIG_JSON_DUMP, JSON.stringify(written, null, 1));
  if (!problems.length) {
    const load = data.configLoader(JSON.parse(JSON.stringify(written)) as Record<string, unknown>, code, messages);
    for (const [rel, { json, names, ns }] of modules) {
      const loaded = load(json);
      for (const name of names) {
        if (typeof ns[name] === "function") continue;
        const d = same(loaded[name], ns[name], `${rel}#/${name}`);
        if (d) problems.push(`not equal after loading: ${d}`);
      }
    }
  }

  if (problems.length) {
    console.error(`${problems.length} things keep this config from being JSON:\n${problems.join("\n")}`);
    process.exitCode = 1;
  } else {
    console.log(`${modules.size} config files convert to JSON and load back equal.`);
    if (inlined.length)
      console.log(`These exported builders are written out where they are used:\n${inlined.join("\n")}`);
    if (write) {
      for (const [json, out] of Object.entries(written))
        writeFileSync(path.join(root, json), `${compact(JSON.stringify(out, null, 2))}\n`);
      for (const rel of modules.keys()) rmSync(path.join(root, rel));
      console.log("Wrote the JSON files and removed the TypeScript ones.");
    }
  }
} finally {
  await server.close();
}
