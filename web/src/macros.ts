// Reads the \newcommand definitions of the book.

export type Macro = { count: number; body: string };

export function parseMacros(source: string): Map<string, Macro> {
  const macros = new Map<string, Macro>();
  for (const match of source.matchAll(/\\newcommand\{\\([A-Za-z]+)\}(?:\[(\d)\])?(?=\{)/g)) {
    const start = match.index + match[0].length;
    const body = source.slice(start + 1, groupEnd(source, start) - 1);
    macros.set(match[1], { count: Number(match[2] ?? 0), body });
  }
  return macros;
}

/** The position just after the group that opens at start. */
export function groupEnd(tex: string, start: number): number {
  let depth = 0;
  for (let i = start; i < tex.length; i++) {
    if (tex[i] === "\\") i++;
    else if (tex[i] === "{") depth++;
    else if (tex[i] === "}" && --depth === 0) return i + 1;
  }
  throw new Error(`unbalanced group in ${tex}`);
}
