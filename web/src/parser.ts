// Builds the syntax tree of a LaTeX source of the book from its tokens.

import { COMMANDS, ENVIRONMENTS, LISTS, TABLES, TITLED } from "./commands.ts";
import { TexError, tokenize } from "./tokenizer.ts";
import type { Token } from "./tokenizer.ts";

export type Node = { pos: number } & (
  | { type: "text"; text: string }
  | { type: "space" | "par" | "nbsp" | "break" }
  | { type: "math"; tex: string; display: boolean; env?: string }
  | { type: "command"; name: string; args: Arg[] }
  | { type: "environment"; name: string; args: string[]; title?: Node[]; body: Node[] }
  | { type: "list"; name: string; args: string[]; items: ListItem[] }
  | { type: "table"; name: string; args: string[]; rows: Node[][][] }
);
export type Arg = string | Node[];
/** An item of a list; or, with `loose`, what stands between the items, such as \exercisetext. */
export type ListItem = { pos: number; loose: boolean; body: Node[] };

type Where = "document" | "group" | "optional" | "environment" | "cell";

export class Parser {
  private tokens: Token[];
  private source: string;
  private index = 0;
  /** Called with what isn't part of the grammar. The parser goes on if it returns. */
  private report: (message: string, pos: number) => void;

  constructor(source: string, report?: (message: string, pos: number) => void) {
    this.source = source;
    this.tokens = tokenize(source);
    this.report =
      report ??
      ((message, pos) => {
        throw new TexError(message, pos);
      });
  }

  parse(): Node[] {
    return this.content("document");
  }

  private get token(): Token {
    return this.tokens[this.index];
  }

  private isCommand(token: Token, name: string): boolean {
    return token.type === "command" && token.name === name;
  }

  /** Parse up to the token that ends the enclosing construct, which is left for the caller. */
  private content(where: Where): Node[] {
    const nodes: Node[] = [];
    while (!this.atEnd(where)) nodes.push(...this.node(where));
    return nodes;
  }

  private atEnd(where: Where): boolean {
    const token = this.token;
    if (token.type === "end") {
      if (where !== "document") throw new TexError(`unfinished ${where}`, token.pos);
      return true;
    }
    if (token.type === "}") {
      if (where !== "group") throw new TexError("unexpected }", token.pos);
      return true;
    }
    if (this.isCommand(token, "end")) {
      if (where !== "environment" && where !== "cell") throw new TexError("unexpected \\end", token.pos);
      return true;
    }
    if (where === "optional" && token.type === "]") return true;
    if (where === "environment" && this.isCommand(token, "item")) return true;
    return where === "cell" && (token.type === "&" || token.type === "\\\\");
  }

  private node(where: Where): Node[] {
    const token = this.token;
    const { pos } = token;
    this.index++;
    switch (token.type) {
      case "text":
      case "math":
      case "space":
      case "par":
        return [token];
      case "~":
        return [{ type: "nbsp", pos }];
      case "[":
      case "]":
        return [{ type: "text", text: token.type, pos }];
      case "\\\\":
        this.rawOptional();
        return [{ type: "break", pos }];
      case "{": {
        this.report("group that is not an argument", pos);
        const nodes = this.content("group");
        this.index++;
        return nodes;
      }
      case "&":
        this.report("& outside a table", pos);
        return [];
      case "command":
        if (token.name === "begin") return [this.environment(pos)];
        if (token.name === "item" && where === "cell") {
          return [{ type: "command", name: "item", args: [], pos }];
        }
        return this.command(token.name, pos);
    }
    throw new TexError(`unexpected ${token.type}`, pos);
  }

  private command(name: string, pos: number): Node[] {
    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
    if (!command) {
      this.report(`unknown command \\${name}`, pos);
      return [];
    }
    const args = [...command.args].map((kind) =>
      kind === "o" ? this.rawOptional() : kind === "r" ? this.raw() : this.group(),
    );
    return command.ignore ? [] : [{ type: "command", name, args, pos }];
  }

  private skipSpace() {
    if (this.token.type === "space") this.index++;
  }

  private expect(type: Token["type"]) {
    if (this.token.type !== type) {
      throw new TexError(`expected ${type}, found ${this.token.type}`, this.token.pos);
    }
    this.index++;
  }

  private group(): Node[] {
    this.skipSpace();
    this.expect("{");
    const nodes = this.content("group");
    this.expect("}");
    return nodes;
  }

  private optional(): Node[] {
    this.expect("[");
    const nodes = this.content("optional");
    this.expect("]");
    return nodes;
  }

  private raw(): string {
    this.skipSpace();
    return this.rawBetween("{", "}");
  }

  private rawOptional(): string {
    return this.token.type === "[" ? this.rawBetween("[", "]") : "";
  }

  private rawBetween(open: "{" | "[", close: "}" | "]"): string {
    const start = this.token.pos + 1;
    this.expect(open);
    let depth = 0;
    while (depth > 0 || this.token.type !== close) {
      if (this.token.type === "end") throw new TexError(`${open} without ${close}`, start - 1);
      if (this.token.type === "{") depth++;
      if (this.token.type === "}") depth--;
      this.index++;
    }
    const raw = this.source.slice(start, this.token.pos);
    this.index++;
    return raw;
  }

  private environment(pos: number): Node {
    const name = this.raw();
    if (!Object.hasOwn(ENVIRONMENTS, name)) this.report(`unknown environment ${name}`, pos);
    const args = [...(ENVIRONMENTS[name] ?? "")].map((kind) =>
      kind === "o" ? this.rawOptional() : this.raw(),
    );
    let node: Node;
    if (LISTS.has(name)) node = { type: "list", name, args, items: this.items(), pos };
    else if (TABLES.has(name)) node = { type: "table", name, args, rows: this.rows(), pos };
    else {
      const title = TITLED.has(name) && this.token.type === "[" ? this.optional() : undefined;
      node = { type: "environment", name, args, title, body: this.content("environment"), pos };
    }
    if (!this.isCommand(this.token, "end")) {
      throw new TexError(`unexpected ${this.describe()} in ${name}`, this.token.pos);
    }
    const endPos = this.token.pos;
    this.index++;
    const end = this.raw();
    if (end !== name) throw new TexError(`\\begin{${name}} ended by \\end{${end}}`, endPos);
    return node;
  }

  private describe(): string {
    const token = this.token;
    return token.type === "command" ? `\\${token.name}` : token.type;
  }

  private items(): ListItem[] {
    const items: ListItem[] = [];
    let loose = true;
    for (;;) {
      const { pos } = this.token;
      const body: Node[] = [];
      while (!this.atEnd("environment")) {
        // Text and rows of exercises stand between the items, not in the last one.
        const nodes = this.node("environment");
        const [node] = nodes;
        const between =
          (node?.type === "command" && node.name === "exercisetext") ||
          (node?.type === "table" && node.name === "columns" && startsWithItem(node.rows));
        if (between) {
          if (body.some(isContent)) items.push({ pos, loose, body: body.splice(0) });
          items.push({ pos: node.pos, loose: true, body: nodes });
          body.length = 0;
          loose = true;
        } else {
          body.push(...nodes);
        }
      }
      if (body.some(isContent)) {
        if (loose) this.report("content outside the items of a list", body.find(isContent)!.pos);
        items.push({ pos, loose, body });
      }
      if (!this.isCommand(this.token, "item")) return items;
      this.index++;
      loose = false;
    }
  }

  private rows(): Node[][][] {
    const rows: Node[][][] = [[]];
    for (;;) {
      rows.at(-1)!.push(this.content("cell"));
      if (this.token.type === "&") {
        this.index++;
      } else if (this.token.type === "\\\\") {
        this.index++;
        this.rawOptional();
        rows.push([]);
      } else {
        // Nothing follows the last line break.
        if (rows.at(-1)!.length === 1 && !rows.at(-1)![0].some(isContent)) rows.pop();
        return rows;
      }
    }
  }
}

export function isContent(node: Node): boolean {
  return node.type !== "space" && node.type !== "par";
}

export function startsWithItem(rows: Node[][][]): boolean {
  const first = rows[0]?.[0]?.find(isContent);
  return first?.type === "command" && first.name === "item";
}
