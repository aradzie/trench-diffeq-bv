# AGENTS.md

This file provides guidance to coding agents (Codex, Claude Code) when working with code in this repository.

## What this is

LaTeX source of Trench's _Elementary Differential Equations with Boundary Value Problems_, restyled but with the original author's content (CC BY-NC-SA 3.0, see README). There is no application code or test suite; "testing" a change means building the PDF and checking that it is correct.

## Build

All TeX runs inside a pinned TeX Live container through `texlive.sh` (podman); there is no local TeX install. It must be run from inside the repo.

- `make book` builds `build/TRENCH_DIFFEQ_BV.pdf`.
- `make chapters` splits the book PDF into `build/chapters/NN.pdf` via `scripts/split-chapter-pdfs.py`, which finds chapter boundaries from the `chapter.N` PDF destinations and the `integrals` hypertarget. Keep both when changing headings.
- `make all` does both; `make clean` removes `build/` (git-ignored).
- `book/examples.tex` and `book/theorems.tex` are generated from the section sources, so do not edit them by hand. After changing the sections, regenerate them with `uv run scripts/extract-examples.py` and `uv run scripts/extract-theorems.py`, then run `make build/examples.pdf build/theorems.pdf`. `uv run scripts/check-extract-labels.py build/examples.aux build/TRENCH_DIFFEQ_BV.aux` (and the same for `theorems.aux`) checks that the extracts number their labels as the book does. Also check the two logs for `Reference ... undefined`, `multiply defined` and `Missing character`.
- `make html` builds the book as web pages in `build/html/`, except for the preface and the index. It needs only the sources, Node.js 26 or later and `npm` on the host, and the TeX container to convert new or changed figures. See "Web pages" below.
- The pipeline is `latex` -> `dvips` -> PDF (`latexmk -pdfps`), with EPS figures in `book/figures/`. `SOURCE_DATE_EPOCH=0` keeps output reproducible.
- If latexmk reports a stale error after a fix, delete `build/TRENCH_DIFFEQ_BV.fdb_latexmk`.
- The Makefile does not use `-f`; any LaTeX error fails the build, but undefined references and overfull boxes only appear in `build/TRENCH_DIFFEQ_BV.log`. Check the log for `Reference ... undefined`, `multiply defined` and `Missing character` after a build.

## Web pages (`web/`)

`web/src/` is a TeX parser written for this book only, in TypeScript that Node.js runs directly (so only erasable syntax). It stops on any command, environment, formula or reference that it doesn't understand.

- `tokenizer.ts` splits a source into tokens (a formula is a single token), and `parser.ts` builds the syntax tree. Commands are never expanded: `commands.ts` lists every command and environment with its arguments. A new macro in the text of the book must be added there, and to `render.ts`.
- `numbers.ts` numbers equations, theorems, figures and exercises as LaTeX does; the PDF isn't needed.
- `math.ts` renders formulas with KaTeX. It reads the "Math shorthands" of `macros.tex` (parsed by `macros.ts`), and defines or replaces the other commands that KaTeX doesn't have (`\label`, `\eqref`, `\intertext`, ...).
- `render.ts` turns the tree into HTML, and `build.ts` assembles the pages (the exercises of a section get their own, such as `2.1-exercises.html`) and checks labels, equation numbers and links.
- `source.ts` cleans up the TeX of each formula (no book macros, labels or comments) for the `data-tex` attribute, which `web/formulas.js` copies in the browser. A new macro for formulas in `math.ts` may need a definition there too.
- `node web/src/check.ts` lists all that the parser rejects in the sources, in about a second.

## Verifying changes

For refactors that must not change the book, build the old and new trees separately (e.g. `git archive HEAD book` into `tmp/`, which is git-ignored, and build with `-outdir`), then compare `pdftotext -layout` output and the `.toc`, `.out` and `.aux` label lines. Note that `pdftotext` renders "fi" as the ligature "ﬁ", so grep for e.g. "Deﬁnition".

## Python scripts

Use `uv` for any Python script, including throwaway checks (e.g. `uv run --with sympy script.py`, or `uv run script.py` with a PEP 723 inline dependency block). Never install packages globally (no system-wide `pip install`, no `--break-system-packages`) and do not create ad-hoc virtualenvs by hand.

## Source layout (`book/`)

- `TRENCH_DIFFEQ_BV.tex` is the only document; it inputs `preamble`, `frontmatter`, each `chapters/NN/chapter`, then `backmatter`.
- `preamble.tex` holds packages and settings; `macros.tex` holds all custom macros and environments, grouped by purpose. Prefer standard LaTeX/default styling; only add a macro when the sources need it.
- `chapters/NN/` holds `chapter.tex` (the `\chapter`, intro and `\input` lines for its sections), one `N.M.tex` per section, and the matching `N.M-answers.tex`. Sections 1.1, 1.3 and 8.8 have no answers file.
- `backmatter.tex` inputs `integrals.tex`, then every `chapters/NN/N.M-answers` in order (new answer files must be added here), then `index.tex`.
- Headings use standard `\chapter`/`\section`; the TOC is generated. `\exercises` (an "Exercises" subsection at the end of a section, listed in the TOC) and `\boxit{Title}` (an unnumbered subheading, bookmarked but not in the printed TOC) are the only custom heading macros.

## Conventions

- Cross-references use typed labels that encode the number: `eq:2.1.3`, `example:`, `exer:2.1.7`, `figure:`, `table:`, `thmtype:` (theorems and definitions). Answers (`\begin{answer}{2.1.7}`) and the index depend on these labels, so do not rename them. Put `\label` after `\caption`.
- Worked solutions of examples are wrapped in `examplesolution` (prints nothing), and an example without one is followed by a `% no solution` comment; `scripts/extract-examples.py` uses these for `examples.pdf`.
- Exercise lists use the `exerciselist`/`alist`/`rmlist` environments (enumitem); `\exercisetext{...}` holds the instructions for a group of exercises, before the first list or between lists. Close the list before it, and open the next one with `\begin{exerciselist}[resume]` to continue the numbering.
- An answer is `\begin{answer}{2.1.7}`, with `\answerpart{a}` before each part. The files of answers have no manual spacing or line breaks: the macros under "Answers" in `macros.tex` lay them out in a grid, and `render.ts` does it for the web pages. Use `\part{a}` only to refer to a part in the text.
- `index.tex` is a hand-written `theindex` whose page numbers are `\pageref`s to labels, not `\index{}` markers.
- Formatting follows `.editorconfig` (2 spaces, 100 columns). Sources were formatted with Prettier and mathfmt.
- Blue text (the `accent` color) for defined terms and theorem bodies is intentional; red was removed. Use `\term{...}` for a defined term, and the `highlight` or `statement` (italic) environment for a whole passage, rather than color and font switches.
- Use `align`, `align*` and `\intertext` for aligned equations, not `eqnarray`, and `\tag{A}` for a letter in place of the number, not `\eqno`.
- Write the title of a theorem, definition or example as an optional argument: `\begin{theorem}[Abel's Formula]`.
- Include figures with `\drawing[scale]{name}`; `halffigure` holds each of two drawings that share a figure. `columns{n}` lays out short exercises side by side.
