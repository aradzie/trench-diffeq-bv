const preview = document.getElementById("equation-preview");
let highlightedEquation;

for (const link of document.querySelectorAll('a[interestfor="equation-preview"]')) {
  link.addEventListener("click", () => preview.hidePopover());
}

preview.addEventListener("beforetoggle", (event) => {
  if (event.newState === "closed") {
    highlightedEquation?.classList.remove("referenced");
    highlightedEquation = null;
    preview.replaceChildren();
    return;
  }

  const label = event.source.hash.slice(1);
  const target = document.getElementById(label)?.closest(".equation");
  if (target) {
    const rect = target.getBoundingClientRect();
    if (rect.height && rect.top >= 0 && rect.bottom <= innerHeight) {
      highlightedEquation = target;
      target.classList.add("referenced");
      return;
    }
  }

  // Local equations are already in the page. Other sections' equations live in templates.
  const source = target?.querySelector(".katex-display") ??
    document.getElementById("preview-" + label)?.content;
  if (source) preview.append(source.cloneNode(true));
});

window.addEventListener("scroll", () => preview.hidePopover());
window.addEventListener("resize", () => preview.hidePopover());
