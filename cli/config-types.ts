import path from "node:path";
import { CONFIG_TYPES, writeConfigTypes } from "../src/config/mirror.ts";

const root = path.resolve(process.argv[2] ?? process.cwd());
writeConfigTypes(root);
console.log(`Wrote ${CONFIG_TYPES}.`);
