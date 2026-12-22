import "./hoverTip.css";

const firstDelay = 420;
/** Moving on to the next button within this time shows its tip at once. */
const warmFor = 350;
const edge = 8;

const modifier = "(?:Cmd/Ctrl|Cmd|Ctrl|Shift|Alt|Option)\\+|[⌘⌥⇧⌃]";
const key =
  "[A-Z0-9←→↑↓.,/]|F\\d{1,2}|Esc|Escape|Space|Enter|Return|Tab|Delete|Backspace";
const shortcutAtEnd = new RegExp(
  `^(.*\\S)\\s*\\(((?:${modifier})*(?:${key}))\\)$`,
  "s",
);

/** "Close (Esc)" is a name and a key; "Undo (last change)" is only a name. */
export function splitShortcut(title: string): { name: string; keys: string | null } {
  const match = shortcutAtEnd.exec(title);
  return match ? { name: match[1], keys: match[2] } : { name: title, keys: null };
}

/** Whether the element already shows these words in full. */
function alreadyRead(element: HTMLElement, title: string): boolean {
  if (element.textContent?.trim() !== title) return false;
  return ![element, ...element.querySelectorAll<HTMLElement>("*")].some(
    (part) => part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0,
  );
}

/**
 * Shows every `title` in the page as the app's own tip: sooner than the
 * system's, in the app's style, and at once when moving along a toolbar.
 * The attribute is put aside while the pointer is over the element, so the
 * system does not show its own as well. Returns a function that removes it.
 */
export function installTitleTips(root: Document = document): () => void {
  let target: HTMLElement | null = null;
  let title = "";
  let named = false;
  let pointerX = 0;
  let timer = 0;
  let tip: HTMLElement | null = null;
  let hiddenAt = -Infinity;

  const observer = new MutationObserver(() => {
    // The app changed the title under the pointer, such as Play to Pause.
    const next = target?.getAttribute("title");
    if (!next) return;
    title = next;
    putAside();
  });

  const putAside = () => {
    if (!target) return;
    target.removeAttribute("title");
    // A button known only by its title keeps its name meanwhile.
    if (
      named ||
      (!target.hasAttribute("aria-label") &&
        !target.hasAttribute("aria-labelledby") &&
        !target.textContent?.trim())
    ) {
      target.setAttribute("aria-label", title);
      named = true;
    }
    observer.takeRecords();
  };

  const hide = () => {
    window.clearTimeout(timer);
    if (!tip) return;
    tip.remove();
    tip = null;
    hiddenAt = performance.now();
  };

  const show = () => {
    if (!target?.isConnected || alreadyRead(target, title)) return;
    const { name, keys } = splitShortcut(title);
    tip = root.createElement("div");
    tip.className = "hover-tip hover-tip-title";
    tip.setAttribute("aria-hidden", "true");
    const label = root.createElement("strong");
    label.textContent = name;
    tip.append(label);
    if (keys) {
      const cap = root.createElement("kbd");
      cap.textContent = keys;
      tip.append(cap);
    }
    root.body.append(tip);
    const box = target.getBoundingClientRect();
    const half = tip.offsetWidth / 2 + edge;
    // Under a button's middle; under the pointer for something wide, like a row.
    const middle = box.width > 260 ? pointerX : box.left + box.width / 2;
    const above = box.bottom + tip.offsetHeight + 2 * edge > window.innerHeight;
    tip.dataset.side = above ? "top" : "bottom";
    tip.style.left = `${Math.max(half, Math.min(middle, window.innerWidth - half))}px`;
    tip.style.top = `${above ? box.top - edge : box.bottom + edge}px`;
  };

  const leave = () => {
    hide();
    observer.disconnect();
    if (target) {
      if (!target.hasAttribute("title")) target.setAttribute("title", title);
      if (named) target.removeAttribute("aria-label");
    }
    target = null;
    named = false;
  };

  const onOver = (event: PointerEvent) => {
    const over = event.target instanceof Element ? event.target : null;
    const next = over?.closest<HTMLElement>("[title]") ?? null;
    // Still inside the same element, and not on a part with its own title.
    if (target && over && target.contains(over) && !(next && target.contains(next)))
      return;
    leave();
    if (
      event.pointerType === "touch" ||
      !(next instanceof HTMLElement) ||
      !next.title.trim() ||
      next.closest(".monaco-editor, .xterm, [data-own-tip]")
    )
      return;
    target = next;
    title = next.title;
    pointerX = event.clientX;
    putAside();
    observer.observe(next, { attributeFilter: ["title"] });
    const warm = performance.now() - hiddenAt < warmFor;
    timer = window.setTimeout(show, warm ? 0 : firstDelay);
  };
  const onMove = (event: PointerEvent) => {
    if (!tip) pointerX = event.clientX;
  };
  const onOut = (event: PointerEvent) => {
    if (!event.relatedTarget) leave();
  };

  const listeners: [EventTarget, string, (event: never) => void][] = [
    [root, "pointerover", onOver],
    [root, "pointermove", onMove],
    [root, "pointerout", onOut],
    [root, "pointerdown", hide],
    [root, "keydown", hide],
    [root, "scroll", hide],
    [root, "dragstart", hide],
    [window, "blur", leave],
  ];
  for (const [on, type, listener] of listeners)
    on.addEventListener(type, listener as EventListener, {
      capture: true,
      passive: true,
    });
  return () => {
    leave();
    for (const [on, type, listener] of listeners)
      on.removeEventListener(type, listener as EventListener, { capture: true });
  };
}
