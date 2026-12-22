// The commands and environments of the book, outside formulas. Anything else is an error.

/**
 * The arguments of a command, one letter each: "o" is optional and raw, "r" is raw text such as a
 * label, and "c" is content. Only a command with `ignore` leaves no node in the tree.
 */
export type Command = { args: string; ignore?: true };

const ignored = (args = ""): Command => ({ args, ignore: true });
const plain = (args = ""): Command => ({ args });

export const COMMANDS: Record<string, Command> = {
  // Structure
  chapter: plain("c"),
  section: plain("c"),
  texorpdfstring: plain("cr"),
  boxit: plain("c"),
  exercises: plain(),
  input: plain("r"),
  hypertarget: plain("rr"),
  answers: plain("rrr"),
  answerpart: plain("r"),
  exercisetext: plain("c"),

  // References
  label: plain("r"),
  ref: plain("r"),
  eqref: plain("r"),
  href: plain("rc"),

  // Phrases
  term: plain("c"),
  emph: plain("c"),
  textbf: plain("c"),
  textsc: plain("c"),

  // Labels and markers
  part: plain("c"),
  solution: plain(),
  solutionpart: plain("c"),
  proof: plain(),
  bbox: plain(),
  remark: plain("c"),
  hint: plain("c"),
  note: plain("c"),
  bigbox: plain("c"),
  technology: plain(),
  Cex: plain(),
  CGex: plain(),
  Lex: plain(),

  // Figures and tables
  drawing: plain("or"),
  caption: plain("c"),
  "caption*": plain("c"),
  multicolumn: plain("rrc"),

  // Characters and spaces
  dots: plain(),
  quad: plain(),
  qquad: plain(),
  " ": plain(),
  "\n": plain(),
  ",": plain(),
  ";": plain(),
  "%": plain(),
  $: plain(),

  // Print layout
  hline: ignored(),
  noindent: ignored(),
  smallskip: ignored(),
  medskip: ignored(),
  bigskip: ignored(),
  newpage: ignored(),
  liststart: ignored(),
  chaptermark: ignored("c"),
  centering: ignored(),
  "vspace*": ignored("r"),
  "hspace*": ignored("r"),
};

/** The raw arguments of each environment, written as for commands. */
export const ENVIRONMENTS: Record<string, string> = {
  answer: "r",
  example: "",
  examplesolution: "",
  theorem: "",
  definition: "",
  highlight: "",
  figure: "o",
  halffigure: "",
  statement: "",
  minipage: "or",
  newtable: "",
  tabular: "r",
  columns: "r",
  center: "",
  quote: "",
  itemize: "",
  steps: "",
  exerciselist: "o",
  alist: "o",
  rmlist: "o",
  numberlist: "o",
};

export const LISTS = new Set([
  "itemize",
  "steps",
  "exerciselist",
  "alist",
  "rmlist",
  "numberlist",
]);

export const TABLES = new Set(["tabular", "columns"]);

/** Environments with an optional title. */
export const TITLED = new Set(["example", "theorem", "definition"]);
