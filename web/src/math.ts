// Renders the formulas of the book with KaTeX. Commands that KaTeX doesn't have are replaced before.

import katex from "katex";
import { groupEnd, parseMacros } from "./macros.ts";

/** What a reference in a formula shows, and where it leads. */
export type Reference = { text: string; url: string };
export type References = {
  /** The number printed for a label. */
  number(label: string): string;
  reference(command: "ref" | "eqref", label: string): Reference;
};

/** Commands of LaTeX and of the book, in formulas and in the text inside them. */
const MACROS = {
  "\\mbox": "\\text",
  "\\bbox": "\\text{\\quad$\\blacksquare$}",
  "\\part": "\\text{\\textbf{(#1)}}",
  "\\term": "\\htmlClass{term}{\\textit{#1}}",
};

const JOT = 3; // points

/** Write the space after a row in points, since KaTeX doesn't know \jot. */
export function convertJots(tex: string): string {
  return tex.replace(
    /\\\\\s*\[(\d*)\\jot\]/g,
    (_, factor) => `\\\\[${Number(factor || 1) * JOT}pt]`,
  );
}

/** An inline formula up to this length stays on one line. */
const SHORT = 40;

export class MathRenderer {
  private macros: Record<string, string>;
  private cache = new Map<string, string>();
  readonly failures: string[] = [];

  /** The macros are \newcommand definitions, in effect for all the formulas. */
  constructor(definitions: string) {
    const macros = [...parseMacros(definitions)].map(([name, { body }]) => [`\\${name}`, body]);
    this.macros = { ...MACROS, ...Object.fromEntries(macros) };
  }

  get count(): number {
    return this.cache.size;
  }

  render(tex: string, display: boolean, references: References): string {
    const source = display ? convertDisplay(tex, references) : breakable(tex);
    const key = `${display}${convertReferences(source, references)}`;
    const known = this.cache.get(key);
    if (known !== undefined) return known;
    let html = "";
    try {
      html = katex.renderToString(convertReferences(convertJots(source), references), {
        displayMode: display,
        macros: { ...this.macros }, // KaTeX adds its own.
        strict: false,
        trust: true, // For links.
      });
      // The page has the source of the formula already.
      html = html.replace(/<annotation [^]*?<\/annotation>/, "");
    } catch (error) {
      this.failures.push(`${(error as Error).message}\n    ${tex}`);
    }
    this.cache.set(key, html);
    return html;
  }
}

/** Add the punctuation mark that follows an inline formula, so that no line starts with it. */
export function addMark(html: string, tex: string, mark: string): string {
  const after = mark && `<span class="after">${mark}</span>`;
  if (tex.length < SHORT) return `<span class="nowrap">${html}${after}</span>`;
  if (!mark) return html;
  // Lines can break between the parts, so the mark has to be in the last of them.
  const last = html.lastIndexOf('<span class="katex-base">');
  const end = html.length - "</span></span>".length;
  return (
    html.slice(0, last).replace("</mrow></semantics>", `<mtext>${mark}</mtext>$&`) +
    `<span class="nowrap">${html.slice(last, end)}${after}</span>${html.slice(end)}`
  );
}

function convertReferences(tex: string, references: References): string {
  return tex.replace(/\\(ref|eqref)\{([^{}]*)\}/g, (_, command, label) => {
    const { text, url } = references.reference(command, label);
    return `\\href{${url}}{\\text{${text}}}`;
  });
}

function convertDisplay(tex: string, references: References): string {
  // An explicit \tag takes the place of the number.
  const tagged = /\\tag\b/.test(tex);
  return tex
    .replace(/(?<!\\)%.*/g, "")
    .replace(/\\label\{([^{}]*)\}/g, (_, label) => {
      return tagged ? "" : `\\tag{${references.number(label)}}`;
    })
    .replace(/\\(begin|end)\{align\}/g, "\\$1{align*}") // The numbers are ours.
    .replace(/\\nonumber\b/g, "")
    .replace(/\\intertext\{([^{}]*)\}/g, "\\text{$1}&\\\\");
}

/** Let TeX break the line of an inline formula where it otherwise couldn't. */
function breakable(tex: string): string {
  // In \displaystyle{...} the group often ends with the formula, so it can go.
  const group = /\\(?:displaystyle|dst)\s*(?=\{)/.exec(tex);
  if (group) {
    const start = group.index + group[0].length;
    const end = groupEnd(tex, start);
    if (/^[ .,;]*$/.test(tex.slice(end))) {
      tex = `${tex.slice(0, start)} ${tex.slice(start + 1, end - 1)}${tex.slice(end)}`;
    }
  }
  // After the space in a list, as in a;\quad b or a,\,b. Inside groups \allowbreak does nothing.
  return tex.replace(/[;,]\s*(\\quad\b|\\[,;])/g, "$&\\allowbreak ");
}
