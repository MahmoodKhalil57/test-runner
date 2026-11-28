import { writeConfigTypes } from "./src/config/mirror.ts";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { quickpickle } from "quickpickle";
import { toGherkin, type FeatureMachine } from "./src/features/sm.ts";

const here = import.meta.dirname;
const PROJECT = "virtual:test-runner/project";
const posix = (p: string) => p.split(path.sep).join("/");
const packageDir = (name: string) =>
  path.dirname(realpathSync(createRequire(import.meta.url).resolve(`${name}/package.json`)));

export interface TestRunnerOptions {
  config?: string;
  frontend?: string;
  code?: string;
  frontendCode?: string;
  seed?: string;
  features?: string[];
  steps?: string[];
  tours?: { features: string; messages: string; seed: string };
}

export interface PlaywrightOptions {
  launchOptions: { args: string[] };
  contextOptions: { timezoneId: string };
}

interface ProjectPlugin {
  name: string;
  configResolved(config: { root: string }): void;
  resolveId(id: string): string | null;
  load(id: string): string | null;
}

type Resolved = TestRunnerOptions & {
  config: string;
  frontend: string;
  code: string;
  frontendCode: string;
  seed: string;
};

const has = (rel: string) => existsSync(path.resolve(process.cwd(), rel));

export const GENERATED = "node_modules/.cache/test-runner";

const machinesIn = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? machinesIn(path.join(dir, e.name)) : e.name.endsWith(".json") ? [path.join(dir, e.name)] : [],
      )
    : [];

export function writeFeatures(root = process.cwd()): void {
  for (const kind of ["test-sm", "tour-sm"]) {
    const from = path.join(root, kind);
    const to = path.join(root, GENERATED, kind);
    rmSync(to, { recursive: true, force: true });
    for (const file of machinesIn(from)) {
      const machine = JSON.parse(readFileSync(file, "utf8")) as FeatureMachine;
      const out = path.join(to, path.relative(from, file).replace(/\.json$/, ".feature"));
      mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(out, toGherkin(machine));
    }
  }
}

function withDefaults(options: TestRunnerOptions): Resolved {
  return {
    ...options,
    config: options.config ?? "./lib/backend.ts",
    frontend: options.frontend ?? "./lib/frontend.ts",
    code: options.code ?? "./lib/code.ts",
    frontendCode: options.frontendCode ?? "./lib/code-frontend.ts",
    seed: options.seed ?? "./lib/seed.ts",
    steps: options.steps ?? (has("test-sm/steps/index.ts") ? ["./test-sm/steps/index.ts"] : []),
    tours:
      options.tours ??
      (has("tour-sm")
        ? { features: `./${GENERATED}/tour-sm`, messages: "./messages/tours", seed: "./base-seed/tours.json" }
        : undefined),
  };
}

function projectModule(options: Resolved): ProjectPlugin {
  let root = process.cwd();
  return {
    name: "test-runner:project",
    configResolved(config: { root: string }) {
      root = config.root;
    },
    resolveId: (id: string) => (id === PROJECT ? `\0${PROJECT}` : null),
    load(id: string) {
      if (id !== `\0${PROJECT}`) return null;
      const at = (p: string) => JSON.stringify(posix(path.resolve(root, p)));
      return [
        'import { backendOf, dashboardOf, viewsOf } from "saastemlycrm-design-system/contracts";',
        `import backend from ${at(options.config)};`,
        `import frontend from ${at(options.frontend)};`,
        `import { code } from ${at(options.code)};`,
        `import { code as frontendCode } from ${at(options.frontendCode)};`,
        "export const config = backendOf(backend, code);",
        "export const views = viewsOf(frontend, frontendCode);",
        "export const dashboard = dashboardOf(backend, frontend, frontendCode);",
        `import * as seed from ${at(options.seed)};`,
        "export const seedModules = seed.seedModules;",
        "export const seedUsers = seed.seedUsers;",
        `export const tours = ${JSON.stringify(
          options.tours && {
            features: path.resolve(root, options.tours.features),
            messages: path.resolve(root, options.tours.messages),
            seed: path.resolve(root, options.tours.seed),
          },
        )};`,
        "",
      ].join("\n");
    },
  };
}

export function testRunner<Provider>(
  given: TestRunnerOptions & { playwright: (options: PlaywrightOptions) => Provider },
) {
  writeFeatures();
  writeConfigTypes(process.cwd());
  const options = { ...withDefaults(given), playwright: given.playwright };
  const project = projectModule(options);
  const pickle: { name: string } = quickpickle({ skipTags: ["@skip", "@tour"] });
  return [
    {
      extends: true,
      plugins: [project],
      test: {
        name: "checks",
        environment: "node",
        include: [posix(path.join(here, "src/checks/*.check.ts"))],
      },
    },
    {
      extends: true,
      plugins: [project, pickle],
      resolve: { alias: { quickpickle: posix(path.join(here, "node_modules/quickpickle")) } },
      test: {
        name: "features",
        environment: "node",
        testTimeout: 30_000,
        include: options.features ?? [`${GENERATED}/test-sm/**/*.feature`],
        exclude: ["**/.git/**"],
        setupFiles: [
          posix(path.join(here, "src/steps/index.ts")),
          posix(path.join(here, "src/steps/moves.ts")),
          ...(options.steps ?? []),
        ],
      },
    },
    {
      extends: true,
      plugins: [project],
      server: {
        fs: {
          allow: [process.cwd(), here, packageDir("saastemlycrm-design-system"), packageDir("mock-runner")],
        },
      },
      test: {
        name: "ui",
        include: [posix(path.join(here, "src/ui/screens/*.ui.ts"))],
        browser: {
          enabled: true,
          headless: true,
          provider: options.playwright({
            launchOptions: { args: ["--disable-frame-rate-limit", "--disable-gpu-vsync"] },
            contextOptions: { timezoneId: "Etc/UTC" },
          }) as never,
          instances: [{ browser: "chromium" as const }],
        },
      },
    },
  ];
}
