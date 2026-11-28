import { readFileSync, writeFileSync } from "node:fs";
import { fromGherkin } from "../src/features/sm.ts";

const [from, to, id] = process.argv.slice(2);
if (!from || !to || !id) throw new Error("Usage: from-gherkin <file.feature> <machine.json> <id>");
writeFileSync(to, `${JSON.stringify(fromGherkin(readFileSync(from, "utf8"), id), null, 2)}\n`);
console.log(`Wrote ${to}.`);
