/** node scripts/read.ts <files or folders...>: print what the parsers get from real PDFs. Output stays on the terminal. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { readDocument } from "../src/parsers/index.ts";
import { readPdfNode } from "./pdf-node.ts";

const walk = (p: string): string[] =>
  statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : p.toLowerCase().endsWith(".pdf") ? [p] : [];
for (const file of process.argv.slice(2).flatMap(walk)) {
  const r = readDocument(await readPdfNode(new Uint8Array(readFileSync(file))));
  console.log(`\n# ${basename(file)}\n  ${r.parsed ? JSON.stringify(r.parsed).slice(0, 420) : `!! ${r.problem}`}`);
}
