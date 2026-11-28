import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { designSystem } from "saastemlycrm-design-system/vite";
import { mergeConfig, type UserConfig } from "vite-plus";
import { writeFeatures } from "./vite.ts";

const posix = (p: string) => p.split(path.sep).join("/");

const filesIn = (dir: string, ext: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .flatMap((e) =>
          e.isDirectory() ? filesIn(path.join(dir, e.name), ext) : e.name.endsWith(ext) ? [path.join(dir, e.name)] : [],
        )
        .filter((f) => !f.includes(`${path.sep}steps${path.sep}`))
        .sort()
    : [];

const exportName = (rel: string) =>
  rel
    .replace(/\.(json|ts)$/, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join("")
    .replace(/^(\d)/, "N$1");

interface Entry {
  name: string;
  title: string;
  from: string;
  pick?: string;
}

const TEXT = (root: string, dir: string) => [
  `import { t } from ${JSON.stringify(posix(path.relative(dir, path.join(root, "lib/i18n.ts"))))};`,
  'import { configLoader } from "saastemlycrm-design-system/contracts";',
];

function storiesFile(root: string, dir: string, title: string, entries: Entry[], steps = true): void {
  if (!entries.length) return;
  const spec = (file: string) => JSON.stringify(posix(path.relative(dir, file)));
  const lines = [
    `import preview from ${spec(path.join(root, ".storybook/preview.ts"))};`,
    'import { diagramOf, localize, stepsDiagramOf, type MachineConfig } from "saastemlycrm-design-system/contracts";',
    'import "saastemlycrm-design-system";',
    'import "saastemlycrm-design-system/styles.css";',
    ...(entries.some((e) => e.pick) ? TEXT(root, dir) : []),
    ...entries.map((e, i) => `import m${i} from ${spec(e.from)};`),
    ...(entries.some((e) => e.pick)
      ? [
          `const load = configLoader({ ${entries.map((e, i) => `${JSON.stringify(posix(path.relative(root, e.from)))}: m${i}`).join(", ")} }, { "lib.i18n.t": t });`,
        ]
      : []),
    "",
    'const draw = (args: Record<string, unknown>) => Object.assign(document.createElement("ui-state-diagram"), args);',
    "const story = (m: unknown) => {",
    "  const machine = m as MachineConfig;",
    `  return { ...${steps ? "stepsDiagramOf" : "diagramOf"}(machine), label: localize(machine.description ?? machine.id), direction: "${steps ? "down" : "right"}" };`,
    "};",
    "",
    `const meta = preview.meta({ title: ${JSON.stringify(title)}, render: draw, parameters: { layout: "padded" } });`,
    "",
    ...entries.map(
      (e, i) =>
        `export const ${e.name} = meta.story({ name: ${JSON.stringify(e.title)}, args: story(${e.pick ? `load(${JSON.stringify(posix(path.relative(root, e.from)))}).${e.pick}` : `m${i}`}) });`,
    ),
    "",
  ];
  writeFileSync(path.join(dir, `${title.toLowerCase()}.stories.ts`), lines.join("\n"));
}

export function writeMachineStories(root = process.cwd(), dir = path.join(root, ".storybook", "machines")): string {
  writeFeatures(root);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const json = (kind: string) =>
    filesIn(path.join(root, kind), ".json").map((file) => {
      const rel = posix(path.relative(path.join(root, kind), file));
      return { name: exportName(rel), title: rel.replace(/\.json$/, "").replace(/\//g, " / "), from: file };
    });
  storiesFile(root, dir, "Tests", json("test-sm"));
  storiesFile(root, dir, "Tours", json("tour-sm"));
  const business = filesIn(path.join(root, "business-sm"), ".json").flatMap((file) =>
    Object.keys(JSON.parse(readFileSync(file, "utf8")) as object)
      .filter((name) => !name.startsWith("$"))
      .map((name) => ({ name: exportName(name), title: name, from: file, pick: name })),
  );
  storiesFile(root, dir, "Business", business, false);
  return dir;
}

export function machinesMain(storybookDir: string) {
  writeMachineStories(path.dirname(storybookDir), path.join(storybookDir, "machines"));
  return {
    stories: ["./machines/*.stories.ts"],
    framework: "@storybook/web-components-vite",
    core: { disableTelemetry: true },
    viteFinal: (config: UserConfig) => mergeConfig(config, { plugins: designSystem() }),
  };
}
