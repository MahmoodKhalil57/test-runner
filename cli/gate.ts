import path from "node:path";
import { coverage, signedItems } from "../src/trace.ts";

const root = path.resolve(process.argv[2] ?? process.cwd());
const uncovered = coverage(root).filter((t) => !t.tests.length);
const unsigned = signedItems(root).filter((i) => i.state !== "signed");

for (const t of uncovered)
  console.log(`untested move: ${t.machine} ${t.from} → ${t.to} (${t.event}${t.guard ? `, when ${t.guard}` : ""})`);
for (const i of unsigned)
  console.log(`${i.state === "changed" ? "changed since sign-off" : "not signed off"}: ${i.id}`);

if (uncovered.length || unsigned.length) {
  console.log(
    `Release blocked: ${uncovered.length} untested moves, ${unsigned.length} items without a current sign-off.`,
  );
  process.exitCode = 1;
} else console.log("Every move is tested and every machine and scenario is signed off.");
