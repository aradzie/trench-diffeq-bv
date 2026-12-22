// Numbers the examples, theorems, equations, figures, tables and exercises of a section, like LaTeX.

import type { Node } from "./parser.ts";
import { startsWithItem } from "./parser.ts";
import { TexError } from "./tokenizer.ts";

const LABEL = /\\label\{([^{}]*)\}/g;

export class Numbers {
  /** The number printed for each label. */
  readonly labels = new Map<string, string>();
  /** The numbers of the environments, labeled or not. */
  readonly nodes = new Map<Node, string>();
  private counters = new Map<string, number>();
  private section: string;

  constructor(section: string, nodes: Node[]) {
    this.section = section;
    this.visit(nodes);
  }

  private next(counter: string): string {
    const value = (this.counters.get(counter) ?? 0) + 1;
    this.counters.set(counter, value);
    return counter === "exercise" ? `${value}` : `${this.section}.${value}`;
  }

  private setLabel(label: string, number: string, pos: number) {
    if (this.labels.has(label)) throw new TexError(`label ${label} defined twice`, pos);
    // The label of an exercise has its number, so this finds a list without [resume].
    if (label.startsWith("exer:") && label.split(".").at(-1) !== number.split(".").at(-1)) {
      throw new TexError(`label ${label} on exercise ${number}`, pos);
    }
    this.labels.set(label, number);
  }

  /** Visit nodes in which a \label refers to the given number. */
  private visit(nodes: Node[], current = "") {
    for (const node of nodes) {
      switch (node.type) {
        case "math":
          this.equations(node);
          break;
        case "command":
          if (node.name === "label") {
            this.setLabel(node.args[0] as string, current, node.pos);
          } else if (node.name === "caption") {
            current = this.next("figure");
            this.nodes.set(node, current);
          }
          for (const arg of node.args) if (typeof arg !== "string") this.visit(arg, current);
          break;
        case "environment": {
          const counter = { example: "example", newtable: "table" }[node.name];
          const theorem = node.name === "theorem" || node.name === "definition";
          const number = counter ? this.next(counter) : theorem ? this.next("theorem") : current;
          this.nodes.set(node, number);
          this.visit(node.body, number);
          break;
        }
        case "list": {
          const exercises = node.name === "exerciselist";
          if (exercises && node.args[0] !== "resume") {
            const start = /^start=(\d+)$/.exec(node.args[0] ?? "");
            this.counters.set("exercise", start ? Number(start[1]) - 1 : 0);
          }
          for (const item of node.items) {
            this.visit(item.body, exercises && !item.loose ? this.next("exercise") : current);
          }
          break;
        }
        case "table": {
          const exercises = startsWithItem(node.rows);
          for (const cell of node.rows.flat()) {
            this.visit(cell, exercises && startsWithItem([[cell]]) ? this.next("exercise") : current);
          }
          break;
        }
      }
    }
  }

  private equations(node: Node & { type: "math" }) {
    if (node.env !== "equation" && node.env !== "align") return;
    for (const row of node.env === "equation" ? [node.tex] : splitRows(node.tex)) {
      if (/\\nonumber\b/.test(row)) continue;
      const tag = /\\tag\{([^{}]*)\}/.exec(row);
      const number = tag ? tag[1] : this.next("equation");
      for (const [, label] of row.matchAll(LABEL)) this.setLabel(label, number, node.pos);
    }
  }
}

/** Split an array at the line breaks outside groups and inner environments. */
function splitRows(tex: string): string[] {
  const rows: string[] = [];
  let depth = 0;
  let start = 0;
  for (const token of tex.matchAll(/\\begin\b|\\end\b|\\\\|\\.|[{}]/gs)) {
    if (token[0] === "{" || token[0] === "\\begin") depth++;
    else if (token[0] === "}" || token[0] === "\\end") depth--;
    else if (token[0] === "\\\\" && depth === 0) {
      rows.push(tex.slice(start, token.index));
      start = token.index + 2;
    }
  }
  return [...rows, tex.slice(start)];
}
