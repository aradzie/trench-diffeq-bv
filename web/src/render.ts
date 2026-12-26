// Renders the syntax tree of a page as HTML.

import type { Arg, Node } from "./parser.ts";
import { isContent, startsWithItem } from "./parser.ts";
import type { MathRenderer, References } from "./math.ts";
import { addMark } from "./math.ts";
import type { SourceCleaner } from "./source.ts";
import { TexError } from "./tokenizer.ts";

type Command = Node & { type: "command" };
type Environment = Node & { type: "environment" };
type List = Node & { type: "list" };
type Table = Node & { type: "table" };
type Formula = Node & { type: "math" };

const TECHNOLOGY: Record<string, string> = { Cex: "C", CGex: "C/G", Lex: "L" };

const EM_SPACE = "\u2003";
const CHARACTERS: Record<string, string> = {
  dots: "…",
  quad: EM_SPACE,
  qquad: EM_SPACE,
  ";": EM_SPACE,
  ",": "\u2006",
  " ": "\u00a0",
  "\n": "\u00a0",
  "%": "%",
  $: "$",
};

/** Commands that make a block of their own. */
const BLOCKS = new Set([
  "boxit",
  "exercises",
  "exercisetext",
  "remark",
  "bigbox",
  "technology",
  "caption",
  "caption*",
]);

/** Commands that start a paragraph with a label. */
const RUN_IN = new Set(["solution", "solutionpart", "proof"]);

export function escapeHtml(text: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
  };
  return text.replace(/[&<>"]/g, (char) => entities[char]);
}

function typography(text: string): string {
  return text
    .replaceAll("---", "—")
    .replaceAll("--", "–")
    .replaceAll("``", "“")
    .replaceAll("''", "”")
    .replaceAll("`", "‘")
    .replaceAll("'", "’");
}

/** The text of a heading, with formulas as they are in the source. */
function plainText(nodes: Node[]): string {
  return nodes
    .map((node) => {
      if (node.type === "text") return node.text;
      if (node.type === "math") return node.tex;
      return node.type === "command" ? "" : " ";
    })
    .join("");
}

export type PageContext = {
  /** The section or chapter, such as "2.1"; or the name of another page. */
  name: string;
  math: MathRenderer;
  equations: Map<string, string>;
  source: SourceCleaner;
  references: References;
  /** The number of an example, a theorem, a figure or a table. */
  numberOf(node: Node): string;
  /** The page of a section mentioned in the text, if there is one. */
  sectionUrl(section: string): string | undefined;
  figure(name: string): { url: string; width: number; height: number };
  answers: Map<string, Node[]>;
};

export class PageRenderer {
  readonly headings: { id: string; html: string }[] = [];
  readonly usedAnswers = new Set<string>();
  private context: PageContext;

  constructor(context: PageContext) {
    this.context = context;
  }

  page(nodes: Node[]): string {
    const body = this.blocks(nodes);
    // One grid for all the exercises: everything from the first text or exercise on.
    const start = body.search(/<div class="exercise[ "-]/);
    if (start < 0) return body;
    return `${body.slice(0, start)}<div class="exercises">${body.slice(start)}</div>`;
  }

  // Inline content

  inlines(nodes: Node[]): string {
    const parts: string[] = [];
    let text = "";
    let formula: Formula | undefined; // The inline formula just before the text.

    const flush = () => {
      // A formula is a box, so without this a line could start with the punctuation after it.
      const mark = formula && /^[.,;:!?)\]]+/.exec(text);
      if (mark) {
        parts[parts.length - 1] = this.inlineFormula(formula!, mark[0]);
        text = text.slice(mark[0].length);
      }
      parts.push(this.text(text));
      text = "";
      formula = undefined;
    };

    for (const node of nodes) {
      if (node.type === "text") {
        text += node.text;
      } else if (node.type === "nbsp") {
        text += "\u00a0";
      } else if (node.type === "space" || node.type === "par") {
        // Labels and wide spaces need no space after them.
        if (!/(^|\s)$/.test(text || (parts.at(-1) ?? ""))) text += " ";
      } else if (node.type === "command" && Object.hasOwn(CHARACTERS, node.name)) {
        text += CHARACTERS[node.name];
      } else {
        flush();
        if (node.type === "math") {
          parts.push(node.display ? this.equation(node) : this.inlineFormula(node));
          if (!node.display) formula = node;
        } else {
          parts.push(this.inline(node));
        }
      }
    }
    flush();
    return parts.join("").trim();
  }

  private text(text: string): string {
    // Link the book's plain-text mentions, such as "Section 2.2".
    return escapeHtml(typography(text)).replace(
      /(?<=section\u00a0)\d+\.\d+(?!\d|\.\d)/gi,
      (section) => {
        const url = this.context.sectionUrl(section);
        return url ? `<a href="${url}">${section}</a>` : section;
      },
    );
  }

  private content(arg: Arg): string {
    if (typeof arg === "string") throw new Error(`raw argument used as content: ${arg}`);
    return this.inlines(arg);
  }

  private inline(node: Node): string {
    if (node.type === "break") return "<br>";
    if (node.type !== "command") throw new TexError(`${this.describe(node)} in a line`, node.pos);
    const [arg, second] = node.args;
    switch (node.name) {
      case "emph":
        return `<em>${this.content(arg)}</em>`;
      case "textbf":
        return `<strong>${this.content(arg)}</strong>`;
      case "textsc":
        return `<span class="smallcaps">${this.content(arg)}</span>`;
      case "term":
        return `<em class="term">${this.content(arg)}</em>`;
      case "part":
        return `<strong>(${this.content(arg)})</strong>`;
      case "hint":
        return `<strong>Hint:</strong> <em>${this.content(arg)}</em>`;
      case "note":
        return `(<strong>Note:</strong> ${this.content(arg)})`;
      case "solution":
        return this.label("Solution");
      case "solutionpart":
        return this.label(`Solution (${this.content(arg)})`);
      case "proof":
        return this.label("Proof");
      case "bbox":
        return ' <span class="qed" role="img" aria-label="End of proof"></span>';
      case "Cex":
      case "CGex":
      case "Lex":
        return `<span class="technology">${TECHNOLOGY[node.name]}</span> `;
      case "ref":
      case "eqref": {
        const { text, url } = this.context.references.reference(node.name, arg as string);
        return `<a href="${escapeHtml(url)}">${text}</a>`;
      }
      case "href":
        return `<a href="${escapeHtml(arg as string)}">${this.content(second)}</a>`;
      case "label":
        return `<span id="${escapeHtml(arg as string)}"></span>`;
      case "texorpdfstring":
        return this.content(arg);
      case "drawing": {
        // The caption that follows describes the drawing.
        const { url, width, height } = this.context.figure(second as string);
        return `<img src="${url}" alt="" width="${width}" height="${height}">`;
      }
    }
    throw new TexError(`${this.describe(node)} in a line`, node.pos);
  }

  private label(text: string): string {
    return `<span class="label">${text}.</span> `;
  }

  /** The attribute that formulas.js copies. */
  private source(tex: string): string {
    const { source, references } = this.context;
    return ` data-tex="${escapeHtml(source.clean(tex, references))}"`;
  }

  private equation(node: Formula): string {
    const tex =
      node.env && node.env !== "equation"
        ? `\\begin{${node.env}}${node.tex}\\end{${node.env}}`
        : node.tex.trim();
    const ids = [...tex.matchAll(/\\label\{([^{}]*)\}/g)].map((match) => escapeHtml(match[1]));
    const id = ids.length > 0 ? ` id="${ids[0]}"` : "";
    const anchors = ids.slice(1).map((id) => `<span id="${id}"></span>`);
    const html = this.context.math.render(tex, true, this.context.references);
    for (const label of ids) this.context.equations.set(label, html);
    return `<span class="equation"${id}${this.source(tex)}>${anchors.join("")}${html}</span>`;
  }

  /** A formula in a line, with the punctuation mark after it, if any. */
  private inlineFormula(node: Formula, mark = ""): string {
    const { math, references } = this.context;
    const tex = node.tex.trim();
    const html = addMark(math.render(tex, false, references), tex, mark);
    return `<span${this.source(tex)}>${html}</span>`;
  }

  private describe(node: Node): string {
    if (node.type === "command") return `\\${node.name}`;
    return "name" in node ? node.name : node.type;
  }

  // Blocks

  /** Gather the inline content between blocks and blank lines into paragraphs. */
  blocks(nodes: Node[], firstLabel = ""): string {
    const blocks: string[] = [];
    let line: Node[] = [];
    let prefix = firstLabel;

    const flush = () => {
      const html = prefix + this.inlines(line);
      if (html) blocks.push(`<p>${html.trim()}</p>`);
      line = [];
      prefix = "";
    };

    for (const node of nodes) {
      if (node.type === "par") {
        // A label waits for its text, which may come after a blank line.
        if (line.some(isContent)) flush();
      } else if (this.isBlock(node)) {
        flush();
        blocks.push(this.block(node));
      } else {
        if (node.type === "command" && RUN_IN.has(node.name)) flush();
        line.push(node);
      }
    }
    flush();
    return blocks.join("\n");
  }

  private isBlock(node: Node): boolean {
    return (
      node.type === "environment" ||
      node.type === "list" ||
      node.type === "table" ||
      (node.type === "command" && BLOCKS.has(node.name))
    );
  }

  private block(node: Node): string {
    switch (node.type) {
      case "environment":
        return this.environment(node);
      case "list":
        return this.list(node);
      case "table":
        return node.name === "columns" ? this.columns(node) : this.table(node);
      case "command":
        return this.blockCommand(node);
    }
    throw new TexError(`unexpected ${this.describe(node)}`, node.pos);
  }

  private blockCommand(node: Command): string {
    const [arg] = node.args;
    switch (node.name) {
      case "boxit":
        return this.heading(this.content(arg), plainText(arg as Node[]));
      case "exercisetext":
        return `<div class="exercise-text">${this.blocks(arg as Node[])}</div>`;
      case "remark":
        return `<div class="highlight">${this.blocks(arg as Node[], this.label("Remark"))}</div>`;
      case "bigbox":
        return `<div class="highlight">${this.blocks(arg as Node[])}</div>`;
      case "technology":
        return '<p><span class="technology">USING TECHNOLOGY</span></p>';
    }
    throw new TexError(`unexpected ${this.describe(node)}`, node.pos);
  }

  private heading(html: string, text: string): string {
    const words = typography(text).toLowerCase();
    const id = words.replace(/[^\p{L}\p{N}\s_.-]/gu, "").replace(/\s+/g, "-");
    this.headings.push({ id, html });
    return `<h2 id="${id}">${html}</h2>`;
  }

  private environment(node: Environment): string {
    switch (node.name) {
      case "example":
      case "theorem":
      case "definition": {
        const number = this.context.numberOf(node);
        const { label, rest } = this.takeLabel(node.body);
        const name = `${node.name[0].toUpperCase()}${node.name.slice(1)}`;
        const title = node.title ? ` (${this.inlines(node.title)})` : "";
        // Only examples that are never referred to have no label.
        const id = escapeHtml(label ?? `${node.name}:${number}`);
        const body = this.blocks(rest, this.label(`${name} ${number}${title}`));
        return `<section class="${node.name}" id="${id}">${body}</section>`;
      }
      case "newtable": {
        const { label, rest } = this.takeLabel(node.body);
        const split = rest.findIndex((child) => this.isBlock(child));
        const caption = this.inlines(rest.slice(0, split));
        return (
          `<figure id="${escapeHtml(label!)}"><figcaption>` +
          `${this.label(`Table ${this.context.numberOf(node)}`)}${caption}</figcaption>` +
          `${this.blocks(rest.slice(split))}</figure>`
        );
      }
      case "figure": {
        const halves = node.body.filter(
          (child): child is Environment => child.type === "environment",
        );
        if (halves.length === 0) return this.figure(node.body, node.pos);
        const figures = halves.map((half) => this.figure(half.body, half.pos));
        return `<div class="figurerow">${figures.join("\n")}</div>`;
      }
      case "quote":
        return `<blockquote>${this.blocks(node.body)}</blockquote>`;
      case "statement":
      case "highlight":
      case "examplesolution":
      case "center": {
        const name = node.name === "statement" ? "highlight" : node.name;
        return `<div class="${name}">${this.blocks(node.body)}</div>`;
      }
    }
    throw new TexError(`unexpected environment ${node.name}`, node.pos);
  }

  private figure(body: Node[], pos: number): string {
    let id = "";
    let caption = "";
    const images: string[] = [];
    for (const node of body.filter(isContent)) {
      if (node.type !== "command") throw new TexError(`${this.describe(node)} in a figure`, node.pos);
      if (node.name === "label") {
        id = ` id="${escapeHtml(node.args[0] as string)}"`;
      } else if (node.name === "caption") {
        const label = this.label(`Figure ${this.context.numberOf(node)}`);
        caption = label + this.content(node.args[0]);
      } else if (node.name === "caption*") {
        caption = this.content(node.args[0]);
      } else {
        images.push(this.inline(node));
      }
    }
    if (images.length !== 1) throw new TexError(`${images.length} drawings in a figure`, pos);
    return `<figure${id}>${images[0]}<figcaption>${caption.trim()}</figcaption></figure>`;
  }

  /** Separate the label of an environment or an item from the rest. */
  private takeLabel(nodes: Node[]): { label?: string; rest: Node[] } {
    const label = nodes.find((node) => node.type === "command" && node.name === "label");
    if (label?.type !== "command") return { rest: nodes };
    return { label: label.args[0] as string, rest: nodes.filter((node) => node !== label) };
  }

  private list(node: List): string {
    if (node.name === "exerciselist") {
      return node.items
        .map(({ body, loose }) => (loose ? this.blocks(body) : this.exercise(body, "")))
        .join("");
    }
    const items = node.items.map(({ body }) => `<li>${this.blocks(body)}</li>`).join("");
    if (node.name === "itemize") return `<ul>${items}</ul>`;
    if (node.name === "steps") return `<ul class="steps">${items}</ul>`;
    const start = /^start=(\d+)$/.exec(node.args[0] ?? "");
    const attribute = start ? ` start="${start[1]}"` : "";
    return `<ol class="${node.name}"${attribute}>${items}</ol>`;
  }

  private exercise(nodes: Node[], width: string): string {
    const { label, rest } = this.takeLabel(nodes);
    if (!label) throw new TexError("exercise without a label", nodes[0]?.pos ?? 0);
    const key = label.replace(/^exer:/, "");
    const answer = this.context.answers.get(key);
    let details = "";
    if (answer) {
      this.usedAnswers.add(key);
      details =
        '<details class="answer"><summary>Answer</summary>' +
        `<div>${this.answer(answer)}</div></details>`;
    }
    return (
      `<div class="exercise${width}" id="${escapeHtml(label)}">` +
      `<span class="number">${this.context.references.number(label)}.</span>` +
      `${this.blocks(rest)}${details}</div>`
    );
  }

  /** An answer: what comes before its parts, and the parts, which share lines if they are short. */
  private answer(nodes: Node[]): string {
    const parts: { letter: string; body: Node[] }[] = [];
    const intro: Node[] = [];
    for (const node of nodes) {
      if (node.type === "command" && node.name === "answerpart") {
        parts.push({ letter: node.args[0] as string, body: [] });
      } else {
        (parts.at(-1)?.body ?? intro).push(node);
      }
    }
    const items = parts.map(
      ({ letter, body }) =>
        `<div><b>(${escapeHtml(letter)})</b><div>${this.blocks(body)}</div></div>`,
    );
    return (
      (intro.some(isContent) ? this.blocks(intro) : "") +
      (items.length ? `<div class="answerparts">${items.join("")}</div>` : "")
    );
  }

  /** Exercises, or parts of one, side by side. */
  private columns(node: Table): string {
    const cells = node.rows.flat().filter((cell) => cell.some(isContent));
    if (startsWithItem(node.rows)) {
      return cells
        .map((cell) => {
          const item = cell.findIndex((child) => child.type === "command" && child.name === "item");
          if (item < 0) throw new TexError("cell without an exercise", node.pos);
          return this.exercise(cell.slice(item + 1), ` of${node.args[0]}`);
        })
        .join("");
    }
    const names: Record<string, string> = { 2: "partstwo", 3: "partsthree", 4: "partsfour" };
    const parts = cells.map((cell) => `<div class="part">${this.blocks(cell)}</div>`);
    return `<div class="${names[node.args[0]]}">${parts.join("\n")}</div>`;
  }

  private table(node: Table): string {
    const alignments = [...node.args[0].replace(/[^lcr]/g, "")];
    type Cell = { html: string; span: number; align: string };
    const rows: Cell[][] = [];
    for (const cells of node.rows) {
      const row: Cell[] = [];
      let column = 0;
      for (const cell of cells) {
        const content = cell.filter(isContent);
        const [first] = content;
        if (first?.type === "command" && first.name === "multicolumn") {
          if (content.length > 1) throw new TexError("content after \\multicolumn", first.pos);
          const [span, align, body] = first.args;
          row.push({
            html: this.content(body),
            span: Number(span),
            align: (align as string).replace(/[^lcr]/g, ""),
          });
          column += Number(span);
        } else {
          row.push({ html: this.inlines(cell), span: 1, align: alignments[column] });
          column += 1;
        }
      }
      if (!row.some((cell) => cell.html)) continue; // Vertical space.
      if (rows.length > 0 && row[0].html && row[0].span === 1 && !row.slice(1).some((c) => c.html)) {
        rows.at(-1)![0].html += `<br>${row[0].html}`; // Continues the first cell of the row above.
      } else {
        rows.push(row);
      }
    }
    // Some tables declare more columns than they use.
    while (rows.every((row) => row.length > 1 && !row.at(-1)!.html && row.at(-1)!.span === 1)) {
      for (const row of rows) row.pop();
    }
    // The header has two lines when the first is a title across the table or continues in the next.
    const titled = rows[0][0].span >= rows[1].length || !rows[1][0].html;
    const headerRows = titled ? 2 : 1;
    const names: Record<string, string> = { l: "left", c: "center", r: "right" };
    const lines = rows.map((row, i) => {
      const tag = i < headerRows ? "th" : "td";
      const cells = row.map(({ html, span, align }) => {
        const colspan = span > 1 ? ` colspan="${span}"` : "";
        return `<${tag} class="${names[align]}"${colspan}>${html}</${tag}>`;
      });
      return `<tr>${cells.join("")}</tr>`;
    });
    return (
      `<div class="table"><table><thead>${lines.slice(0, headerRows).join("")}</thead>` +
      `<tbody>${lines.slice(headerRows).join("")}</tbody></table></div>`
    );
  }
}
