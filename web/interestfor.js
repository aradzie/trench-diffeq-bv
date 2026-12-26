// Only the subset used here: links sharing a hint popover.
if (!("interestForElement" in HTMLAnchorElement.prototype)) {
  for (const hint of document.querySelectorAll('[popover="hint"]')) {
    let timer;
    let active;

    function start(link) {
      clearTimeout(timer);
      if (active === link) return;
      timer = setTimeout(() => {
        hint.hidePopover();
        hint.showPopover({ source: link });
        active = link;
      }, 250);
    }

    function leave() {
      clearTimeout(timer);
      timer = setTimeout(() => hint.hidePopover(), 150);
    }

    for (const link of document.querySelectorAll(`a[interestfor="${hint.id}"]`)) {
      link.addEventListener("pointerenter", (event) => {
        if (event.pointerType === "mouse") start(link);
      });
      link.addEventListener("pointerleave", leave);
      link.addEventListener("focus", () => {
        if (link.matches(":focus-visible")) start(link);
      });
      link.addEventListener("blur", leave);
      link.addEventListener("click", () => clearTimeout(timer));
    }

    hint.addEventListener("pointerenter", () => clearTimeout(timer));
    hint.addEventListener("pointerleave", leave);
    hint.addEventListener("beforetoggle", (event) => {
      if (event.newState === "closed") active = null;
    });
  }
}
