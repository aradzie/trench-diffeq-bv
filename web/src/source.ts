// The TeX of a formula for a reader to copy: without the book's own macros, labels and comments, so
// that it works in other documents.

import type { Macro } from "./macros.ts";
import { groupEnd, parseMacros } from "./macros.ts";
import type { References } from "./math.ts";
import { convertJots } from "./math.ts";

/** Macros that math.ts defines for KaTeX. */
const OTHER_MACROS = String.raw`
\newcommand{\part}[1]{\textbf{(#1)}}
\newcommand{\term}[1]{\textit{#1}}
\newcommand{\allowbreak}{}
`;

export class SourceCleaner {
  private macros: Map<string, Macro>;
  private pattern: RegExp;

  /** The macros are \newcommand definitions. */
  constructor(definitions: string) {
    this.macros = parseMacros(definitions + OTHER_MACROS);
    this.pattern = new RegExp(`\\\\(${[...this.macros.keys()].join("|")})(?![A-Za-z])`);
  }

  clean(tex: string, references: References): string {
    const plain = convertJots(tex)
      .replace(/(?<!\\)%.*/g, "")
      .replace(/\\label\{[^{}]*\}/g, "")
      .replace(/\\tag\*\{\\bbox\}|\\bbox\b/g, "") // The end of a proof.
      .replace(/\\(ref|eqref)\{([^{}]*)\}/g, (_, command, label) => {
        return references.reference(command, label).text;
      });
    return this.expand(plain)
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line)
      .join("\n");
  }

  private expand(tex: string): string {
    for (let match; (match = this.pattern.exec(tex)); ) {
      const { count, body } = this.macros.get(match[1])!;
      let end = match.index + match[0].length;
      const args: string[] = [];
      while (args.length < count) {
        while (/\s/.test(tex[end])) end++;
        const start = end;
        if (tex[start] === "{") {
          end = groupEnd(tex, start);
          args.push(tex.slice(start + 1, end - 1));
        } else {
          end += /^(\\[A-Za-z]+|\\.|.)/s.exec(tex.slice(start))![0].length;
          args.push(tex.slice(start, end));
        }
      }
      const expansion = body.replace(/#(\d)/g, (_, number) => args[Number(number) - 1]);
      tex = tex.slice(0, match.index) + expansion + tex.slice(end);
    }
    return tex;
  }
}
