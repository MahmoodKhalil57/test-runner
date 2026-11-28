import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TEXT_KEYS, WORD_LISTS } from "saastemlycrm-design-system/lint";

const root = path.resolve(process.argv[2] ?? process.cwd());
const write = process.argv.includes("--write");
const DIRS = ["payloadcms-config-backend", "payloadcms-config-frontend", "business-sm"];

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

const filesIn = (dir: string, end: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? filesIn(path.join(dir, e.name), end) : e.name.endsWith(end) ? [path.join(dir, e.name)] : [],
      )
    : [];
const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;

const catalog = (locale: string) =>
  Object.assign(
    {},
    ...filesIn(path.join(root, "messages/config"), `${locale}.json`)
      .filter((f) => path.basename(f) === `${locale}.json`)
      .map(read),
  ) as Record<string, string>;
const en = catalog("en");
const ar = catalog("ar");
const pairs = new Map<string, string>();
for (const key of Object.keys(en).sort((a, b) => a.length - b.length || a.localeCompare(b))) {
  const id = JSON.stringify([en[key], ar[key] ?? en[key]]);
  if (!pairs.has(id)) pairs.set(id, key);
}

const paraglide = (locale: string) =>
  Object.assign(
    {},
    ...filesIn(path.join(root, "messages"), `${locale}.json`)
      .filter((f) => path.basename(f) === `${locale}.json`)
      .filter((f) => !/[\\/]messages[\\/](config|tours)[\\/]/.test(f))
      .map(read),
  ) as Record<string, string>;
const messages = paraglide("en");
const arabic = paraglide("ar");
const said = new Map<string, string | null>();
for (const key of Object.keys(messages).sort((a, b) => a.length - b.length || a.localeCompare(b))) {
  const text = messages[key]!;
  if (key.startsWith("$") || typeof text !== "string" || text.includes("{")) continue;
  const known = said.get(text);
  if (known === undefined) said.set(text, key);
  else if (known !== null && (arabic[known] ?? text) !== (arabic[key] ?? text)) said.set(text, null);
}

const candidates = new Map<string, string[]>();
for (const key of Object.keys(messages))
  if (!key.startsWith("$") && typeof messages[key] === "string")
    candidates.set(messages[key]!, [...(candidates.get(messages[key]!) ?? []), key]);
const sources = (() => {
  const at = process.argv.indexOf("--sources");
  if (at < 0) return new Map<string, string>();
  const dir = path.resolve(process.argv[at + 1]!);
  return new Map(
    filesIn(dir, ".ts").map((f) => [path.relative(dir, f).split(path.sep).join("/"), readFileSync(f, "utf8")]),
  );
})();
const used = (key: string, file: string) => new RegExp(`\\bm\\.${key}\\(`).test(sources.get(file) ?? "");
const pick = (text: string, json: string): string | undefined => {
  const keys = candidates.get(text) ?? [];
  const ts = json.replace(/\.json$/, ".ts");
  const here = keys.filter((k) => used(k, ts));
  if (here.length === 1) return here[0];
  const anywhere = keys.filter((k) => [...sources.keys()].some((f) => used(k, f)));
  return anywhere.length === 1 ? anywhere[0] : undefined;
};

const ARABIC = /\p{Script=Arabic}/u;
const left: string[] = [];
let fixed = 0;
const fix = (v: Json, where: string, key = "", list = false): Json => {
  if (typeof v === "string") {
    const chosen =
      list || TEXT_KEYS.has(key) ? (said.get(v) ?? pick(v, where.slice(0, where.indexOf(".json") + 5))) : undefined;
    if (chosen) {
      fixed++;
      return { $m: chosen };
    }
    if (ARABIC.test(v) || ((list || TEXT_KEYS.has(key)) && /\p{L}/u.test(v) && !/^[$#]|^[a-z][\w.]*$/.test(v)))
      left.push(`${where}: ${JSON.stringify(v).slice(0, 60)}`);
    return v;
  }
  if (Array.isArray(v)) return v.map((x, i) => fix(x, `${where}/${i}`, key, list));
  if (!v || typeof v !== "object") return v;
  if ("$t" in v || "$m" in v || "$ref" in v || "$fn" in v) return v;
  const keys = Object.keys(v);
  if (keys.length === 2 && typeof v.en === "string" && typeof v.ar === "string") {
    const hit = pairs.get(JSON.stringify([v.en, v.ar]));
    if (hit) {
      fixed++;
      return { $t: hit };
    }
  }
  if ("$use" in v) return { ...v, with: fix(v.with ?? [], `${where}/with`) };
  return Object.fromEntries(
    Object.entries(v).map(([k, x]) => [
      k,
      k.startsWith("$") ? x : fix(x, `${where}/${k}`, k, list || WORD_LISTS.has(k)),
    ]),
  );
};

const compact = (json: string) => json.replace(/\{\n\s+("\$(?:t|m|ref|fn)": "(?:[^"\\]|\\.)*")\n\s+\}/g, "{ $1 }");
for (const dir of DIRS)
  for (const file of filesIn(path.join(root, dir), ".json")) {
    const before = readFileSync(file, "utf8");
    const out = fix(JSON.parse(before) as Json, path.relative(root, file).split(path.sep).join("/"));
    const text = `${compact(JSON.stringify(out, null, 2))}\n`;
    if (write && text !== before) writeFileSync(file, text);
  }
console.log(`${fixed} values now name their text.${left.length ? ` ${left.length} still hold text:` : ""}`);
for (const l of left) console.log(l);
