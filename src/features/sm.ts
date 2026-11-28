import { AstBuilder, GherkinClassicTokenMatcher, Parser } from "@cucumber/gherkin";
import { IdGenerator, type GherkinDocument, type Step } from "@cucumber/messages";

export interface DocString {
  content: string;
  delimiter?: string;
  mediaType?: string;
}

export interface StepMeta {
  keyword: string;
  text: string;
  docString?: DocString;
  table?: string[][];
  background?: true;
  label?: string;
}

export interface EndMeta {
  end: true;
  label: string;
}

export interface Examples {
  keyword: string;
  name: string;
  description?: string;
  tags?: string[];
  header: string[];
  rows: string[][];
}

export interface Scenario {
  keyword: string;
  name: string;
  description?: string;
  tags?: string[];
  examples?: Examples[];
}

export interface FeatureState {
  type?: "final";
  meta: { label: string; scenario?: Scenario };
  on?: Record<string, { target: string; meta: StepMeta | EndMeta }>;
}

export interface FeatureMachine {
  id: string;
  initial: "start";
  description: string;
  meta: {
    feature: { keyword: string; name: string; description?: string; tags?: string[]; language?: string };
    background?: { keyword: string; name?: string; description?: string };
  };
  states: Record<string, FeatureState>;
}

const parse = (text: string): GherkinDocument =>
  new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher()).parse(text);

const trimmed = (s: string | undefined) =>
  s && s.trim() ? s.replace(/^\s*\n|\n\s*$/g, "").replace(/^ {2,}/gm, "") : undefined;
const tagsOf = (tags: readonly { name: string }[]) => (tags.length ? tags.map((t) => t.name) : undefined);

const stepMeta = (s: Step, background?: true): StepMeta => ({
  keyword: s.keyword,
  text: s.text,
  ...(s.docString
    ? {
        docString: {
          content: s.docString.content,
          ...(s.docString.delimiter !== '"""' ? { delimiter: s.docString.delimiter } : {}),
          ...(s.docString.mediaType ? { mediaType: s.docString.mediaType } : {}),
        },
      }
    : {}),
  ...(s.dataTable ? { table: s.dataTable.rows.map((r) => r.cells.map((c) => c.value)) } : {}),
  ...(background ? { background } : {}),
});

const sameArgs = (a: StepMeta | EndMeta, b: StepMeta) =>
  JSON.stringify({ ...a, label: undefined }) === JSON.stringify({ ...b, label: undefined });

export function fromGherkin(text: string, id: string): FeatureMachine {
  const doc = parse(text);
  const f = doc.feature;
  if (!f) throw new Error(`${id} has no feature.`);
  if (f.children.some((c) => c.rule)) throw new Error(`${id} uses Rule, which state machines don't carry yet.`);
  const states: Record<string, FeatureState> = { start: { meta: { label: "" } } };
  let next = 1;
  const go = (from: string, step: StepMeta | EndMeta, key: string, target?: string): string => {
    const node = states[from]!;
    node.on ??= {};
    for (let n = 1; ; n++) {
      const k = n === 1 ? key : `${key} (${n})`;
      const edge = node.on[k];
      if (!edge) {
        const to = target ?? String(next++);
        if (!target) states[to] = { meta: { label: "" } };
        node.on[k] = { target: to, meta: step };
        return to;
      }
      if (!("end" in step) && !("end" in edge.meta) && sameArgs(edge.meta, step)) return edge.target;
    }
  };
  const keyOf = (s: StepMeta) => `${s.keyword.trim()} ${s.text}`;
  const background = f.children.find((c) => c.background)?.background;
  let base = "start";
  for (const s of background?.steps ?? []) base = go(base, stepMeta(s, true), keyOf(stepMeta(s, true)));
  const names = new Set<string>(["start"]);
  for (const child of f.children) {
    const sc = child.scenario;
    if (!sc) continue;
    let at = base;
    for (const s of sc.steps) at = go(at, stepMeta(s), keyOf(stepMeta(s)));
    let name = sc.name || "Scenario";
    for (let n = 2; names.has(name) || states[name]; n++) name = `${sc.name} (${n})`;
    names.add(name);
    states[name] = {
      type: "final",
      meta: {
        label: sc.name,
        scenario: {
          keyword: sc.keyword,
          name: sc.name,
          ...(trimmed(sc.description) ? { description: trimmed(sc.description) } : {}),
          ...(tagsOf(sc.tags) ? { tags: tagsOf(sc.tags) } : {}),
          ...(sc.examples.length
            ? {
                examples: sc.examples.map((e) => ({
                  keyword: e.keyword,
                  name: e.name,
                  ...(trimmed(e.description) ? { description: trimmed(e.description) } : {}),
                  ...(tagsOf(e.tags) ? { tags: tagsOf(e.tags) } : {}),
                  header: e.tableHeader?.cells.map((c) => c.value) ?? [],
                  rows: e.tableBody.map((r) => r.cells.map((c) => c.value)),
                })),
              }
            : {}),
        },
      },
    };
    go(at, { end: true, label: "" }, `✓ ${name}`, name);
  }
  return {
    id,
    initial: "start",
    description: f.name,
    meta: {
      feature: {
        keyword: f.keyword,
        name: f.name,
        ...(trimmed(f.description) ? { description: trimmed(f.description) } : {}),
        ...(tagsOf(f.tags) ? { tags: tagsOf(f.tags) } : {}),
        ...(f.language !== "en" ? { language: f.language } : {}),
      },
      ...(background
        ? {
            background: {
              keyword: background.keyword,
              ...(background.name ? { name: background.name } : {}),
              ...(trimmed(background.description) ? { description: trimmed(background.description) } : {}),
            },
          }
        : {}),
    },
    states,
  };
}

const cell = (v: string) => v.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, "\\n");
const table = (rows: string[][], pad: string) => {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => cell(r[i] ?? "").length)));
  return rows.map((r) => `${pad}| ${r.map((c, i) => cell(c).padEnd(widths[i]!)).join(" | ")} |`).join("\n");
};
const indent = (text: string, pad: string) =>
  text
    .split("\n")
    .map((l) => (l ? pad + l : l))
    .join("\n");

function stepText(s: StepMeta, pad: string): string {
  const out = [`${pad}${s.keyword}${s.text}`];
  if (s.docString) {
    const d = s.docString.delimiter ?? '"""';
    out.push(`${pad}  ${d}${s.docString.mediaType ?? ""}`, indent(s.docString.content, `${pad}  `), `${pad}  ${d}`);
  }
  if (s.table) out.push(table(s.table, `${pad}  `));
  return out.join("\n");
}

const tagLine = (tags: string[] | undefined, pad: string) => (tags?.length ? [`${pad}${tags.join(" ")}`] : []);

export interface FeatureForm {
  feature: FeatureMachine["meta"]["feature"];
  background?: NonNullable<FeatureMachine["meta"]["background"]> & { steps: StepMeta[] };
  scenarios: (Scenario & { steps: StepMeta[] })[];
}

export function featureForm(m: FeatureMachine): FeatureForm {
  const parent = new Map<string, { from: string; meta: StepMeta | EndMeta }>();
  for (const [from, s] of Object.entries(m.states))
    for (const edge of Object.values(s.on ?? {})) parent.set(edge.target, { from, meta: edge.meta });
  const pathTo = (state: string): StepMeta[] => {
    const steps: StepMeta[] = [];
    for (let at = state; at !== "start";) {
      const p = parent.get(at);
      if (!p) throw new Error(`${m.id}: "${state}" can't be reached from start.`);
      if (!("end" in p.meta)) steps.unshift(p.meta);
      at = p.from;
    }
    return steps;
  };
  const finals = Object.entries(m.states).filter(([, s]) => s.type === "final");
  const plain = ({ label: _label, ...step }: StepMeta) => step;
  return {
    feature: m.meta.feature,
    ...(m.meta.background
      ? {
          background: {
            ...m.meta.background,
            steps: (finals.length ? pathTo(finals[0]![0]) : []).filter((s) => s.background).map(plain),
          },
        }
      : {}),
    scenarios: finals.map(([state, s]) => ({
      ...s.meta.scenario!,
      steps: pathTo(state)
        .filter((x) => !x.background)
        .map(plain),
    })),
  };
}

export function gherkinOf(form: FeatureForm): string {
  const f = form.feature;
  const lines: string[] = [];
  if (f.language) lines.push(`# language: ${f.language}`);
  lines.push(...tagLine(f.tags, ""), `${f.keyword}: ${f.name}`);
  if (f.description) lines.push(indent(f.description, "  "));
  if (form.background) {
    const b = form.background;
    lines.push("", `  ${b.keyword}:${b.name ? ` ${b.name}` : ""}`);
    if (b.description) lines.push(indent(b.description, "    "));
    for (const s of b.steps) lines.push(stepText(s, "    "));
  }
  for (const sc of form.scenarios) {
    lines.push("", ...tagLine(sc.tags, "  "), `  ${sc.keyword}: ${sc.name}`);
    if (sc.description) lines.push(indent(sc.description, "    "));
    for (const step of sc.steps) lines.push(stepText(step, "    "));
    for (const e of sc.examples ?? []) {
      lines.push("", ...tagLine(e.tags, "    "), `    ${e.keyword}:${e.name ? ` ${e.name}` : ""}`);
      if (e.description) lines.push(indent(e.description, "      "));
      if (e.header.length) lines.push(table([e.header, ...e.rows], "      "));
    }
  }
  return lines.join("\n") + "\n";
}

export const toGherkin = (m: FeatureMachine): string => gherkinOf(featureForm(m));

export function normalize(text: string) {
  const f = parse(text).feature!;
  const steps = (list: readonly Step[]) => list.map((s) => stepMeta(s));
  return {
    keyword: f.keyword,
    name: f.name,
    description: trimmed(f.description),
    tags: f.tags.map((t) => t.name),
    language: f.language,
    children: f.children.map((c) =>
      c.background
        ? {
            background: {
              name: c.background.name,
              description: trimmed(c.background.description),
              steps: steps(c.background.steps),
            },
          }
        : {
            scenario: {
              keyword: c.scenario!.keyword,
              name: c.scenario!.name,
              description: trimmed(c.scenario!.description),
              tags: c.scenario!.tags.map((t) => t.name),
              steps: steps(c.scenario!.steps),
              examples: c.scenario!.examples.map((e) => ({
                keyword: e.keyword,
                name: e.name,
                description: trimmed(e.description),
                tags: e.tags.map((t) => t.name),
                header: e.tableHeader?.cells.map((x) => x.value),
                rows: e.tableBody.map((r) => r.cells.map((x) => x.value)),
              })),
            },
          },
    ),
  };
}
