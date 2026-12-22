// Lists what the parser doesn't accept in the sources of the book.
// Usage: node web/src/check.ts [--all] [file ...]

import { globSync, readFileSync } from "node:fs";
import { Parser } from "./parser.ts";
import { TexError } from "./tokenizer.ts";

const args = process.argv.slice(2);
const all = args.includes("--all");
const files = args.filter((arg) => arg !== "--all");
if (files.length === 0) {
  files.push(...globSync("book/chapters/*/*.tex").sort(), "book/integrals.tex");
}

const found = new Map<string, string[]>();
let fatal = 0;
for (const file of files) {
  const source = readFileSync(file, "utf8");
  const add = (message: string, pos: number) => {
    const line = source.slice(0, pos).split("\n").length;
    const text = source.slice(pos, pos + 60).replace(/\s+/g, " ");
    if (!found.has(message)) found.set(message, []);
    found.get(message)!.push(`${file}:${line}: ${text}`);
  };
  try {
    new Parser(source, add).parse();
  } catch (error) {
    if (!(error instanceof TexError)) throw error;
    fatal++;
    add(`STOPPED: ${error.message}`, error.pos);
  }
}

for (const [message, places] of [...found].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`${places.length} × ${message}`);
  for (const place of all ? places : places.slice(0, 3)) console.log(`    ${place}`);
}
console.log(`${files.length} files, ${fatal} not parsed to the end`);
process.exitCode = found.size > 0 ? 1 : 0;
