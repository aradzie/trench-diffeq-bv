// Splits a LaTeX source of the book into tokens. A formula is one token: KaTeX parses its contents.

export type Token = { pos: number } & (
  | { type: "command"; name: string } // \name, \name* or a control symbol such as \,
  | { type: "math"; tex: string; display: boolean; env?: string }
  | { type: "text"; text: string } // no white space
  | { type: "space" | "par" } // white space without and with a blank line
  | { type: "{" | "}" | "[" | "]" | "&" | "~" | "\\\\" }
  | { type: "end" }
);

export class TexError extends Error {
  pos: number;
  constructor(message: string, pos: number) {
    super(message);
    this.pos = pos;
  }
}

const MATH_ENVIRONMENT = /\\begin\{((?:equation|align)\*?)\}/y;
const COMMAND = /\\(?:[A-Za-z]+\*?|[^])/y;
const TEXT = /[^\\{}[\]&~$%\s]+/y;
const SPACE = /\s+/y;

/** Blank out comments, keeping every other character at its position. */
export function blankComments(source: string): string {
  return source.replace(/(^[ \t]*|(?<!\\))%.*(\n[ \t]*)?/gm, (comment, before, after = "") => {
    // Like TeX, drop the line end with the comment, unless a blank line follows.
    const rest = after.replace("\n", "\u0001");
    return "\u0001".repeat(comment.length - rest.length) + rest.replace(/[ \t]/g, "\u0001");
  });
}

function match(pattern: RegExp, source: string, pos: number): RegExpExecArray | null {
  pattern.lastIndex = pos;
  return pattern.exec(source);
}

/** Return the position of the delimiter that ends a formula, outside any group. */
function mathEnd(source: string, start: number, delimiter: string): number {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    if (depth === 0 && source.startsWith(delimiter, i)) return i;
    if (source[i] === "\\") i++;
    else if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth < 0) break;
  }
  throw new TexError(`formula without its ${delimiter}`, start);
}

export function tokenize(original: string): Token[] {
  const source = blankComments(original);
  const clean = (text: string) => text.replaceAll("\u0001", "");
  const tokens: Token[] = [];
  let pos = 0;

  const math = (open: string, close: string, display: boolean, env?: string) => {
    const start = pos + open.length;
    const end = mathEnd(source, start, close);
    tokens.push({ type: "math", tex: clean(source.slice(start, end)), display, env, pos });
    pos = end + close.length;
  };

  while (pos < source.length) {
    const char = source[pos];
    let found: RegExpExecArray | null;
    if (char === "\u0001") {
      pos++;
    } else if ((found = match(SPACE, source, pos))) {
      const previous = tokens.at(-1);
      const type = /\n[ \t]*\n/.test(found[0]) ? "par" : "space";
      if (previous?.type === "space" || previous?.type === "par") {
        if (type === "par") previous.type = "par";
      } else {
        tokens.push({ type, pos });
      }
      pos += found[0].length;
    } else if (char === "$") {
      const mark = source.startsWith("$$", pos) ? "$$" : "$";
      math(mark, mark, mark === "$$");
    } else if (source.startsWith("\\[", pos)) {
      math("\\[", "\\]", true);
    } else if ((found = match(MATH_ENVIRONMENT, source, pos))) {
      math(found[0], `\\end{${found[1]}}`, true, found[1]);
    } else if (source.startsWith("\\\\", pos)) {
      tokens.push({ type: "\\\\", pos });
      pos += 2;
    } else if ((found = match(COMMAND, source, pos))) {
      tokens.push({ type: "command", name: found[0].slice(1), pos });
      pos += found[0].length;
      // TeX skips white space after a command word, but a blank line still ends the paragraph.
      if (/[A-Za-z]/.test(found[0][1])) {
        const space = match(/[ \t\u0001]*(\n[ \t\u0001]*(?!\s))?/y, source, pos)![0];
        pos += space.length;
      }
    } else if ("{}[]&~".includes(char)) {
      tokens.push({ type: char as "{", pos });
      pos++;
    } else if ((found = match(TEXT, source, pos))) {
      const text = found[0].split("\u0001")[0];
      tokens.push({ type: "text", text, pos });
      pos += text.length;
    } else {
      throw new TexError(`unexpected character ${JSON.stringify(char)}`, pos);
    }
  }
  tokens.push({ type: "end", pos });
  return tokens;
}
