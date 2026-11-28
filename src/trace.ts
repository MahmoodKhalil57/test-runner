import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export const MOVES = "node_modules/.cache/test-runner/moves";
export const SIGN_OFF = "sign-off.json";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export interface Transition {
  machine: string;
  from: string;
  to: string;
  event: string;
  guard?: string;
}

export interface Covered extends Transition {
  tests: string[];
}

export interface Item {
  id: string;
  kind: "business" | "test" | "tour";
  title: string;
  hash: string;
}

export interface Signature {
  hash: string;
  by: string;
  at: string;
}

export interface SignedItem extends Item {
  signed?: Signature;
  state: "signed" | "changed" | "unsigned";
}

const filesIn = (dir: string, end: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .flatMap((e) =>
          e.isDirectory() ? filesIn(path.join(dir, e.name), end) : e.name.endsWith(end) ? [path.join(dir, e.name)] : [],
        )
        .filter((f) => !f.includes(`${path.sep}steps${path.sep}`))
        .sort()
    : [];

const posix = (p: string) => p.split(path.sep).join("/");

const canonical = (v: Json): string =>
  v === null || typeof v !== "object"
    ? JSON.stringify(v)
    : Array.isArray(v)
      ? `[${v.map(canonical).join(",")}]`
      : `{${Object.keys(v)
          .filter((k) => k !== "$schema")
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canonical(v[k]!)}`)
          .join(",")}}`;

export const hashOf = (v: Json): string => createHash("sha256").update(canonical(v)).digest("hex");

const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Json;

interface MachineJson {
  id: string;
  description?: Json;
  states: Record<string, { on?: Record<string, Json> }>;
}

export function machinesOf(root: string): MachineJson[] {
  return filesIn(path.join(root, "business-sm"), ".json").flatMap((file) =>
    Object.entries(read(file) as Record<string, Json>)
      .filter(([name]) => !name.startsWith("$"))
      .map(([, m]) => m as unknown as MachineJson),
  );
}

export function transitionsOf(machine: MachineJson): Transition[] {
  return Object.entries(machine.states).flatMap(([from, state]) =>
    Object.entries(state.on ?? {}).flatMap(([event, target]) =>
      [target].flat().map((t) =>
        typeof t === "string"
          ? { machine: machine.id, from, to: t, event }
          : {
              machine: machine.id,
              from,
              to: (t as { target: string }).target,
              event,
              ...((t as { guard?: string }).guard ? { guard: (t as { guard: string }).guard } : {}),
            },
      ),
    ),
  );
}

export function coverage(root: string): Covered[] {
  const seen = new Map<string, Set<string>>();
  for (const file of filesIn(path.join(root, MOVES), ".json")) {
    const { file: feature, rows } = read(file) as unknown as {
      file: string;
      rows: { machine: string; from: string; to: string; tests: string[] }[];
    };
    if (!existsSync(path.join(root, feature))) continue;
    for (const r of rows) {
      const key = JSON.stringify([r.machine, r.from, r.to]);
      seen.set(key, new Set([...(seen.get(key) ?? []), ...r.tests]));
    }
  }
  return machinesOf(root)
    .flatMap(transitionsOf)
    .map((t) => ({ ...t, tests: [...(seen.get(JSON.stringify([t.machine, t.from, t.to])) ?? [])].sort() }));
}

export function itemsOf(root: string): Item[] {
  const business = filesIn(path.join(root, "business-sm"), ".json").flatMap((file) =>
    Object.entries(read(file) as Record<string, Json>)
      .filter(([name]) => !name.startsWith("$"))
      .map(([name, m]) => ({
        id: `${posix(path.relative(root, file))}#${name}`,
        kind: "business" as const,
        title: name,
        hash: hashOf(m),
      })),
  );
  const sm = (dir: string, kind: "test" | "tour") =>
    filesIn(path.join(root, dir), ".json").map((file) => {
      const m = read(file) as { description?: string; id?: string };
      return {
        id: posix(path.relative(root, file)),
        kind,
        title: posix(path.relative(path.join(root, dir), file)).replace(/\.json$/, ""),
        hash: hashOf(m as Json),
      };
    });
  return [...business, ...sm("test-sm", "test"), ...sm("tour-sm", "tour")];
}

export function signatures(root: string): Record<string, Signature> {
  const file = path.join(root, SIGN_OFF);
  return existsSync(file) ? (read(file) as unknown as Record<string, Signature>) : {};
}

export function signedItems(root: string): SignedItem[] {
  const signed = signatures(root);
  return itemsOf(root).map((item) => {
    const s = signed[item.id];
    return {
      ...item,
      ...(s ? { signed: s } : {}),
      state: !s ? "unsigned" : s.hash === item.hash ? "signed" : "changed",
    };
  });
}

export function signOff(root: string, ids: string[], by: string, at = new Date().toISOString()): SignedItem[] {
  const items = new Map(itemsOf(root).map((i) => [i.id, i]));
  const signed = signatures(root);
  for (const id of ids) {
    const item = items.get(id);
    if (!item) throw new Error(`Nothing to sign called "${id}".`);
    signed[id] = { hash: item.hash, by, at };
  }
  const ordered = Object.fromEntries(Object.entries(signed).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(path.join(root, SIGN_OFF), `${JSON.stringify(ordered, null, 2)}\n`);
  return signedItems(root);
}
