// Here a selection with formulas is extended to whole formulas and copied as TeX, and
// Ctrl+click (or Cmd+click) on a formula copies the TeX of that formula alone.

const FORMULA = "[data-tex]";

const formulaAt = (node) =>
  (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest(FORMULA);

/** The selected range, extended to whole formulas. */
function selectedRange() {
  const selection = getSelection();
  if (selection.isCollapsed || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0).cloneRange();
  const first = formulaAt(range.startContainer);
  const last = formulaAt(range.endContainer);
  if (first) range.setStartBefore(first);
  if (last) range.setEndAfter(last);
  return range;
}

function delimited(formula) {
  const { tex } = formula.dataset;
  if (!formula.classList.contains("equation")) return `$${tex}$`;
  return tex.startsWith("\\begin{align") ? tex : `\\[\n${tex}\n\\]`;
}

let highlighted = [];

document.addEventListener("selectionchange", () => {
  const range = selectedRange();
  for (const formula of highlighted) formula.classList.remove("selected");
  highlighted = range
    ? [...document.querySelectorAll(FORMULA)].filter((formula) => range.intersectsNode(formula))
    : [];
  for (const formula of highlighted) formula.classList.add("selected");
});

document.addEventListener("copy", (event) => {
  const range = selectedRange();
  if (!range) return;
  const copy = document.createElement("div");
  copy.append(range.cloneContents());
  const formulas = copy.querySelectorAll(FORMULA);
  if (formulas.length === 0) return;
  for (const formula of formulas) {
    const text = document.createElement("span");
    text.textContent = delimited(formula) + (formula.querySelector(".after")?.textContent ?? "");
    text.style.whiteSpace = "pre-wrap";
    if (formula.classList.contains("equation")) text.style.display = "block";
    formula.replaceWith(text);
  }
  // The text has line breaks between blocks only when it's in the document.
  copy.className = "copy";
  document.body.append(copy);
  event.clipboardData.setData("text/plain", copy.innerText);
  event.clipboardData.setData("text/html", copy.innerHTML);
  copy.remove();
  event.preventDefault();
});

/** The formula to copy with this click; links in and around formulas work as usual. */
function clickedFormula(event) {
  if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return null;
  return event.target.closest("a") ? null : formulaAt(event.target);
}

const message = document.createElement("div");
message.className = "message";
message.setAttribute("role", "status");
document.body.append(message);
let timer;

function show(text, formula) {
  const { left, top } = formula.getBoundingClientRect();
  message.textContent = text;
  message.style.left = `${Math.max(left, 0)}px`;
  message.style.top = `${Math.max(top - 32, 0)}px`;
  message.classList.add("shown");
  clearTimeout(timer);
  timer = setTimeout(() => message.classList.remove("shown"), 1200);
}

// Without this, Firefox selects table cells on Ctrl+click.
document.addEventListener("mousedown", (event) => {
  if (clickedFormula(event)) event.preventDefault();
});

document.addEventListener("click", async (event) => {
  const formula = clickedFormula(event);
  if (!formula) return;
  event.preventDefault();
  try {
    await navigator.clipboard.writeText(formula.dataset.tex);
    show("TeX copied", formula);
  } catch {
    show("Couldn’t copy", formula);
  }
});
