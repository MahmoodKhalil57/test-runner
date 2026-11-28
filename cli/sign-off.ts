import path from "node:path";
import { signOff, signedItems } from "../src/trace.ts";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const root = path.resolve(args[0] && !args[0].startsWith("--") ? args[0] : process.cwd());
const by = flag("--by");
const ids = args.filter((a, i) => i > 0 && !a.startsWith("--") && args[i - 1] !== "--by");

if (!by || (!ids.length && !args.includes("--all"))) {
  for (const i of signedItems(root)) console.log(`${i.state.padEnd(8)} ${i.id}`);
  if (!by) console.log('Sign off with: sign-off <project> <item id>... --by "<name>" (or --all).');
} else {
  const chosen = args.includes("--all") ? signedItems(root).map((i) => i.id) : ids;
  const after = signOff(root, chosen, by);
  console.log(`${chosen.length} signed off by ${by}. ${after.filter((i) => i.state !== "signed").length} left.`);
}
