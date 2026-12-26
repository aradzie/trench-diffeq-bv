// Builds HTML pages of the book in build/html.
// Usage: node web/src/build.ts

import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import type { References } from "./math.ts";
import { MathRenderer } from "./math.ts";
import { Numbers } from "./numbers.ts";
import type { Node } from "./parser.ts";
import { isContent, Parser } from "./parser.ts";
import { escapeHtml, PageRenderer } from "./render.ts";
import { SourceCleaner } from "./source.ts";
import { TexError } from "./tokenizer.ts";

const ROOT = join(import.meta.dirname, "../..");
const BOOK = join(ROOT, "book");
const WEB = join(ROOT, "web");
const OUT = join(ROOT, "build/html");
const BOOK_TITLE = "Elementary Differential Equations with Boundary Value Problems";

/**
 * A page: the introduction of a chapter ("2"), a section ("2.1"), the exercises of a section
 * ("2.1-exercises") or "integrals".
 */
type Page = {
  name: string;
  title: Node[];
  body: Node[];
  file: string;
  /** The numbers of the whole section, also on the page of its exercises. */
  numbers: Numbers;
  /** The page of the exercises of this section. */
  exercises?: Page;
  /** The section of these exercises. */
  section?: Page;
};
type Chapter = { page: Page; sections: Page[] };

const problems: string[] = [];

function finish(): void {
  if (problems.length === 0) return;
  console.error(problems.join("\n"));
  process.exit(1);
}

/** Run a step that reads a source, and report a TexError with its place in the file. */
function inFile<T>(file: string, step: () => T): T | undefined {
  try {
    return step();
  } catch (error) {
    if (!(error instanceof TexError)) throw error;
    const line = readFileSync(file, "utf8").slice(0, error.pos).split("\n").length;
    problems.push(`${file.slice(ROOT.length + 1)}:${line}: ${error.message}`);
  }
}

function parse(file: string): Node[] {
  return inFile(file, () => new Parser(readFileSync(file, "utf8")).parse()) ?? [];
}

const isCommand = (node: Node, ...names: string[]) =>
  node.type === "command" && names.includes(node.name);

function readPage(name: string, file: string): Page {
  const nodes = parse(file);
  const heading = nodes.find((node) => isCommand(node, "chapter", "section"));
  if (heading?.type !== "command") {
    problems.push(`${file}: no heading`);
    return { name, title: [], body: [], file, numbers: new Numbers(name, []) };
  }
  const body = nodes.filter((node) => node !== heading && !isCommand(node, "input", "hypertarget"));
  const numbers = inFile(file, () => new Numbers(name, body)) ?? new Numbers(name, []);
  return { name, title: heading.args[0] as Node[], body, file, numbers };
}

/** Read a section, and move its exercises to a page of their own. */
function readSection(name: string, file: string): Page {
  const page = readPage(name, file);
  const start = page.body.findIndex((node) => isCommand(node, "exercises"));
  if (start < 0) return page;
  const section: Page = { ...page, body: page.body.slice(0, start) };
  section.exercises = {
    ...page,
    name: `${name}-exercises`,
    title: [{ type: "text", text: "Exercises", pos: 0 }],
    body: page.body.slice(start + 1),
    section,
  };
  return section;
}

function readBook(): Chapter[] {
  return globSync(join(BOOK, "chapters/*/chapter.tex"))
    .sort()
    .map((file) => ({
      page: readPage(String(Number(basename(dirname(file)))), file),
      sections: parse(file)
        .filter((node) => isCommand(node, "input"))
        .map((node) => {
          const path = (node as Node & { type: "command" }).args[0] as string;
          return readSection(basename(path), join(BOOK, `${path}.tex`));
        }),
    }));
}

/** The answers of a section, by the number of the exercise. */
function readAnswers(page: Page): { file: string; answers: Map<string, Node[]> } {
  const file = page.file.replace(/\.tex$/, "-answers.tex");
  const answers = new Map<string, Node[]>();
  if (page.section && existsSync(file)) {
    for (const node of parse(file).filter(isContent)) {
      if (node.type === "environment" && node.name === "answer") {
        const key = node.args[0];
        if (answers.has(key)) problems.push(`${file}: two answers to ${key}`);
        answers.set(key, node.body);
      } else if (!isCommand(node, "answers")) {
        problems.push(`${file}: content outside the answers`);
      }
    }
  }
  return { file, answers };
}

/** The math shorthands of the book. */
function mathMacros(): string {
  const source = readFileSync(join(BOOK, "macros.tex"), "utf8");
  const match = /% Math shorthands\n([^]*?)% Layout helpers\n/.exec(source);
  if (!match) throw new Error("macros.tex: no math shorthands found");
  return match[1];
}

class Site {
  private chapters = readBook();
  /** All the pages, in reading order. */
  private pages = new Map<string, Page>();
  private labels = new Map<string, { number: string; page: string }>();
  private equations = new Map<string, string>();
  private math = new MathRenderer(mathMacros());
  private source = new SourceCleaner(mathMacros());
  private figures = new Set<string>();
  /** The headings of the sections built so far. */
  private headings = new Map<string, PageRenderer["headings"]>();
  private template = readFileSync(join(WEB, "template.html"), "utf8");

  constructor() {
    for (const { page, sections } of this.chapters) {
      for (const section of sections) {
        const own = new Numbers(section.name, section.body).labels;
        for (const [label, number] of section.numbers.labels) {
          if (this.labels.has(label)) problems.push(`label ${label} defined twice`);
          const { name } = own.has(label) ? section : section.exercises!;
          this.labels.set(label, { number, page: name });
        }
      }
      this.pages.set(page.name, page);
      for (const section of sections) {
        this.pages.set(section.name, section);
        if (section.exercises) this.pages.set(section.exercises.name, section.exercises);
      }
    }
    this.pages.set("integrals", readPage("integrals", join(BOOK, "integrals.tex")));
  }

  private references(page: string): References {
    const find = (label: string) => {
      const found = this.labels.get(label);
      if (!found) problems.push(`${page}: undefined reference ${label}`);
      return found ?? { number: "??", page: "" };
    };
    return {
      number: (label) => find(label).number,
      reference: (command, label) => {
        const target = find(label);
        const file = target.page === page ? "" : `${target.page}.html`;
        return {
          text: command === "eqref" ? `(${target.number})` : target.number,
          url: `${file}#${label}`,
        };
      },
    };
  }

  private figure(name: string) {
    const source = readFileSync(join(BOOK, "figures", `${name}.eps`), "latin1");
    const box = /%%BoundingBox:\s*(\S+)\s+(\S+)\s+(\S+)\s+(\S+)/.exec(source)!;
    const [left, bottom, right, top] = box.slice(1).map(Number);
    this.figures.add(name);
    return { url: `figures/${name}.svg`, width: right - left, height: top - bottom };
  }

  private renderer(name: string, numbers?: Numbers, answers = new Map<string, Node[]>()) {
    return new PageRenderer({
      name,
      math: this.math,
      equations: this.equations,
      source: this.source,
      references: this.references(name),
      numberOf: (node) => numbers!.nodes.get(node)!,
      sectionUrl: (section) =>
        this.pages.has(section) && section !== name ? `${section}.html` : undefined,
      figure: (figure) => this.figure(figure),
      answers,
    });
  }

  private contents(current: string, renderer: PageRenderer, full = false): string {
    const entry = (page: Page, number: string) => {
      const text = `<span>${number}</span><span>${renderer.inlines(page.title)}</span>`;
      const here = page.name === current ? ' aria-current="page"' : "";
      return `<a class="entry" href="${page.name}.html"${here}>${text}</a>`;
    };
    /** The headings of the current section, and its exercises. */
    const subsections = ({ name, exercises }: Page) => {
      const file = name === current ? "" : `${name}.html`;
      const items = this.headings
        .get(name)!
        .map(({ id, html }) => `<li><a href="${file}#${id}">${html}</a></li>`);
      if (exercises) {
        const here = exercises.name === current ? ' aria-current="page"' : "";
        items.push(`<li><a href="${exercises.name}.html"${here}>Exercises</a></li>`);
      }
      return `<ol class="subsections">${items.join("")}</ol>`;
    };
    const chapters = this.chapters.map(({ page, sections }) => {
      const open = current.split(".")[0] === page.name;
      const items = sections.map((section) => {
        const inside = [section.name, section.exercises?.name].includes(current);
        const inner = inside ? subsections(section) : "";
        // The name of the section is for screen readers, which can list the links alone.
        const exercises =
          full && section.exercises
            ? ` <span class="to-exercises">(<a href="${section.exercises.name}.html"` +
              ` aria-label="Exercises ${section.name}">Exercises</a>)</span>`
            : "";
        return `<li>${entry(section, section.name)}${exercises}${inner}</li>`;
      });
      return (
        `<li class="chapter${open ? " current" : ""}">${entry(page, page.name)}` +
        `${open || full ? `<ol>${items.join("")}</ol>` : ""}</li>`
      );
    });
    chapters.push(`<li class="chapter">${entry(this.pages.get("integrals")!, "")}</li>`);
    return `<ol>${chapters.join("")}</ol>`;
  }

  /** Links to the previous and next pages. */
  private neighbours(current: string, renderer: PageRenderer): string {
    const pages = [...this.pages.values()];
    const index = pages.findIndex((page) => page.name === current);
    const link = (page: Page | undefined, name: string, text: string) => {
      if (!page) return "";
      const number = pageNumber(page.name) && `${pageNumber(page.name)} `;
      return (
        `<a class="${name}" rel="${name}" href="${page.name}.html">` +
        `<span>${text}</span> ${number}${renderer.inlines(page.title)}</a>`
      );
    };
    return link(pages[index - 1], "prev", "Previous") + link(pages[index + 1], "next", "Next");
  }

  private fill(name: string, renderer: PageRenderer, chapter: string, title: Node[], body: string) {
    const number = pageNumber(name);
    const values: Record<string, string> = {
      title: escapeHtml(`${number} ${plainTitle(title)}`.trim()),
      chapter,
      number: number && `<span class="number">${number}</span> `,
      heading: renderer.inlines(title),
      toc: this.contents(name, renderer),
      neighbours: this.neighbours(name, renderer),
      body,
    };
    return this.template.replace(/\$([a-z]+)/g, (_, key) => values[key]);
  }

  private buildPage(page: Page): string {
    const { file, answers } = readAnswers(page);
    const renderer = this.renderer(page.name, page.numbers, answers);
    const body = inFile(page.file, () => renderer.page(page.body));
    if (body === undefined) return "";
    for (const key of answers.keys()) {
      if (!renderer.usedAnswers.has(key)) problems.push(`${file}: no exercise ${key}`);
    }
    this.headings.set(page.name, renderer.headings);
    let overline = /^\d+$/.test(page.name) ? "Chapter" : "";
    const chapter = this.chapters.find(({ sections }) => sections.includes(page));
    if (chapter) {
      overline = `Chapter ${chapter.page.name}. ${renderer.inlines(chapter.page.title)}`;
    } else if (page.section) {
      const { name, title } = page.section;
      overline = `<a href="${name}.html">Section ${name}. ${renderer.inlines(title)}</a>`;
    }
    return this.fill(page.name, renderer, overline, page.title, body);
  }

  /** The front page: the title and the contents of the whole book. */
  private buildIndex(): string {
    const renderer = this.renderer("index");
    const contents = this.contents("index", renderer, true);
    const body = `<nav class="full-contents" aria-label="All sections">${contents}</nav>`;
    const title: Node[] = [{ type: "text", text: BOOK_TITLE, pos: 0 }];
    return this.fill("index", renderer, "William F. Trench", title, body);
  }

  /** Embed only equations linked from other pages, once per target on this page. */
  private withPreviews(text: string) {
    const previews = new Map<string, string>();
    // Both the prose renderer and KaTeX produce links to equations.
    const links = /<a [^>]*href="([\w.-]+\.html)?#(eq:[^"]+)"/g;
    text = text.replace(links, (match, page, label) => {
      if (page) {
        const equation = this.equations.get(label);
        if (!equation) throw new Error(`Missing preview for ${label}`);
        previews.set(label, `<template id="preview-${label}">${equation}</template>`);
      }
      return `${match} interestfor="equation-preview"`;
    });
    return text.replace("</body>", () => [...previews.values(), "</body>"].join("\n"));
  }

  build() {
    finish();
    const html = new Map([...this.pages].map(([name, page]) => [name, this.buildPage(page)]));
    html.set("index", this.buildIndex());
    problems.push(...this.math.failures.map((failure) => `KaTeX: ${failure}`));
    this.check(html);
    finish();

    mkdirSync(join(OUT, "figures"), { recursive: true });
    for (const [name, text] of html) {
      writeFileSync(join(OUT, `${name}.html`), this.withPreviews(text));
    }
    for (const name of ["style.css", "formulas.js", "interestfor.js", "previews.js"]) {
      copyFileSync(join(WEB, name), join(OUT, name));
    }
    const katex = join(WEB, "node_modules/katex/dist");
    copyFileSync(join(katex, "katex.min.css"), join(OUT, "katex.css"));
    // The style sheet has older font formats too, but browsers load the first that they know.
    const filter = (path: string) => !/\.(woff|ttf)$/.test(path);
    cpSync(join(katex, "fonts"), join(OUT, "fonts"), { recursive: true, filter });
    this.convertFigures();
    console.log(`${html.size} pages, ${this.math.count} formulas, ${this.figures.size} figures`);
  }

  private convertFigures() {
    const stale = [...this.figures].filter((name) => {
      const target = join(OUT, "figures", `${name}.svg`);
      const source = join(BOOK, "figures", `${name}.eps`);
      return !existsSync(target) || statSync(target).mtimeMs < statSync(source).mtimeMs;
    });
    if (stale.length === 0) return;
    const script =
      'for f; do dvisvgm --verbosity=3 --eps --no-fonts -o "build/html/figures/$f.svg" "book/figures/$f.eps"; done';
    const { status } = spawnSync(
      join(ROOT, "texlive.sh"),
      ["bash", "-ec", script, "bash", ...stale],
      { cwd: ROOT, stdio: "inherit" },
    );
    if (status !== 0) throw new Error("dvisvgm failed");
  }

  /**
   * Every label must be an anchor in its page, once, every numbered equation must show its
   * number, and every local link must resolve.
   */
  private check(html: Map<string, string>) {
    const ids = new Map<string, Set<string>>();
    for (const [name, text] of html) {
      const found = new Set<string>();
      for (const [, id] of text.matchAll(/\sid="([^"]*)"/g)) {
        if (found.has(id)) problems.push(`${name}: duplicate id ${id}`);
        found.add(id);
      }
      ids.set(name, found);
    }
    for (const [label, { number, page }] of this.labels) {
      if (!ids.get(page)!.has(label)) problems.push(`${page}: label lost: ${label}`);
      if (label.startsWith("eq:") && !html.get(page)!.includes(tagHtml(number))) {
        problems.push(`${page}: number not shown: ${label}`);
      }
    }
    for (const [name, text] of html) {
      const links = text.matchAll(/<a [^>]*href="(?!https:)(?:([\w.-]+)\.html)?(?:#([^"]*))?"/g);
      for (const [, page = name, anchor] of links) {
        if (!html.has(page) || (anchor && !ids.get(page)!.has(anchor))) {
          problems.push(`${name}: broken link: ${page}#${anchor}`);
        }
      }
    }
  }
}

/** The number in the heading of a page: "2.1" for the section and for its exercises. */
const pageNumber = (name: string) => /^[\d.]+/.exec(name)?.[0] ?? "";

/** A title for the browser tab, where formulas are plain text. */
function plainTitle(nodes: Node[]): string {
  return nodes
    .map((node) => {
      if (node.type === "text") return node.text.replaceAll("'", "’");
      if (node.type === "math") {
        return node.tex.replaceAll("\\lambda", "λ").replaceAll("''", "″").replaceAll("'", "′");
      }
      if (isCommand(node, "texorpdfstring")) {
        return plainTitle((node as Node & { type: "command" }).args[0] as Node[]);
      }
      return isContent(node) && node.type !== "nbsp" ? "" : " ";
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** How KaTeX renders the number of an equation; references to it look different. */
const tagHtml = (number: string) =>
  `<span class="mord">(</span><span class="mord"><span class="mord">${number}</span></span>`;

new Site().build();
