/** node scripts/dump.ts <pdf or folder> <out folder>: write the text lines the parsers will see. */
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";
import { readPdfNode } from "./pdf-node.ts";

const [root, out] = process.argv.slice(2);
if (!root || !out) throw new Error("usage: node scripts/dump.ts <pdf or folder> <out folder>");
mkdirSync(out, { recursive: true });
const walk = (p: string): string[] =>
  statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : p.toLowerCase().endsWith(".pdf") ? [p] : [];
for (const file of walk(root)) {
  const pages = await readPdfNode(new Uint8Array(readFileSync(file)));
  const name = (relative(root, file) || file.split(/[\\/]/).at(-1)!).replace(/[\\/]/g, "__");
  writeFileSync(join(out, `${name}.txt`), pages.map((l, i) => `--- p${i + 1}\n${l.join("\n")}`).join("\n"));
  console.log(pages.length, name);
}
