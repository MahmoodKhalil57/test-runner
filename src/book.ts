import { localize } from "saastemlycrm-design-system/contracts";
import type { TableColumn, TableRowData } from "saastemlycrm-design-system/src/components/primitives/data/table.ts";
import "saastemlycrm-design-system/src/components/primitives/data/table.ts";

type Access = (args: unknown) => unknown;

interface FieldLike {
  name?: string;
  type?: string;
  label?: unknown;
  required?: boolean;
  relationTo?: string | string[];
  options?: unknown[];
  fields?: FieldLike[];
  tabs?: { fields?: FieldLike[] }[];
  virtual?: boolean;
  admin?: { hidden?: boolean; readOnly?: boolean };
}

interface CollectionLike {
  slug: string;
  labels?: { plural?: unknown };
  access?: Record<string, Access | undefined>;
  fields?: FieldLike[];
}

export interface BookConfig {
  collections?: CollectionLike[];
  admin?: { user?: string };
}

const OPS = ["read", "create", "update", "delete"] as const;

const text = (v: unknown): string => (v == null ? "" : typeof v === "string" ? v : localize(v as never));

export const flatten = (fields: FieldLike[] = []): FieldLike[] =>
  fields.flatMap((f) => (f.name ? [f] : [...flatten(f.fields), ...(f.tabs ?? []).flatMap((t) => flatten(t.fields))]));

export function rolesOf(config: BookConfig): string[] {
  const users = config.collections?.find((c) => c.slug === config.admin?.user);
  const role = flatten(users?.fields).find((f) => f.name === "role");
  const values = (role?.options ?? []).map((o) =>
    typeof o === "string" ? o : String((o as { value: unknown }).value),
  );
  return values.length ? values : ["signed in"];
}

async function verdict(fn: Access | undefined, role: string | null): Promise<string> {
  if (!fn) return role === null ? "no" : "yes";
  const user = role === null ? null : { id: "book", role: role === "signed in" ? undefined : role };
  try {
    const out = await fn({ req: { user, payload: {}, context: {}, locale: "en" }, data: {}, id: undefined });
    return out === true ? "yes" : out ? "some" : "no";
  } catch {
    return "depends";
  }
}

const MARK: Record<string, string> = { yes: "✓", some: "◐", no: "·", depends: "?" };

export async function accessTable(config: BookConfig) {
  const roles = rolesOf(config);
  const columns: TableColumn[] = [
    { key: "collection", label: "Collection", header: true, nowrap: true },
    ...[...roles, "visitor"].map((r) => ({ key: r, label: r, nowrap: true, align: "center" as const })),
  ];
  const rows: TableRowData[] = [];
  for (const c of config.collections ?? []) {
    const row: TableRowData = { collection: `${text(c.labels?.plural) || c.slug} (${c.slug})` };
    for (const r of [...roles, "visitor"]) {
      const marks: string[] = [];
      for (const op of OPS)
        marks.push(`${op[0]!.toUpperCase()}${MARK[await verdict(c.access?.[op], r === "visitor" ? null : r)]}`);
      row[r] = marks.join(" ");
    }
    rows.push(row);
  }
  return draw(columns, rows);
}

export function fieldsTable(config: BookConfig) {
  const columns: TableColumn[] = [
    { key: "collection", label: "Collection", header: true, nowrap: true },
    { key: "field", label: "Field", nowrap: true },
    { key: "type", label: "Type", nowrap: true },
    { key: "rules", label: "Rules" },
  ];
  const rows = (config.collections ?? []).flatMap((c) =>
    flatten(c.fields).map((f, i) => ({
      collection: i ? "" : c.slug,
      field: `${text(f.label) || f.name} (${f.name})`,
      type: f.relationTo ? `${f.type} → ${[f.relationTo].flat().join(", ")}` : (f.type ?? ""),
      rules: [
        f.required ? "required" : "",
        f.virtual ? "computed" : "",
        f.admin?.readOnly ? "read-only" : "",
        f.admin?.hidden ? "hidden" : "",
        f.options ? `${f.options.length} choices` : "",
      ]
        .filter(Boolean)
        .join(", "),
    })),
  );
  return draw(columns, rows);
}

export interface MoveRow {
  machine: string;
  from: string;
  to: string;
  event: string;
  guard?: string;
  tests: string[];
}

export function movesTable(moves: MoveRow[]) {
  const columns: TableColumn[] = [
    { key: "machine", label: "Machine", header: true, nowrap: true },
    { key: "move", label: "Move" },
    { key: "event", label: "Event", nowrap: true },
    { key: "tests", label: "Tested by" },
  ];
  const rows = moves.map((m, i) => ({
    machine: i && moves[i - 1]!.machine === m.machine ? "" : m.machine,
    move: `${m.from} → ${m.to}`,
    event: m.guard ? `${m.event} (when ${m.guard})` : m.event,
    tests: m.tests.length ? m.tests.join("; ") : "NOT TESTED",
  }));
  return draw(columns, rows);
}

export interface SignRow {
  id: string;
  kind: string;
  state: string;
  signed?: { by: string; at: string };
}

export function signOffTable(items: SignRow[]) {
  const columns: TableColumn[] = [
    { key: "id", label: "Item", header: true },
    { key: "kind", label: "Kind", nowrap: true },
    { key: "state", label: "Sign-off", nowrap: true },
    { key: "by", label: "By", nowrap: true },
  ];
  const rows = items.map((i) => ({
    id: i.id,
    kind: i.kind,
    state: i.state === "signed" ? "signed" : i.state === "changed" ? "CHANGED since sign-off" : "NOT SIGNED",
    by: i.signed ? `${i.signed.by}, ${i.signed.at.slice(0, 10)}` : "",
  }));
  return draw(columns, rows);
}

function draw(columns: TableColumn[], rows: TableRowData[]) {
  const t = document.createElement("ui-table");
  t.columns = columns;
  t.rows = rows;
  t.size = "sm";
  t.zebra = true;
  return t;
}
