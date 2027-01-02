import type { editor } from "monaco-editor";

/** Something in the editor that Escape closes first. */
const open =
  ".suggest-widget.visible, .find-widget.visible, .parameter-hints-widget.visible, .rename-box, .ghost-text, .ghost-text-decoration";

/**
 * Tab belongs to the text, so who has no mouse could never leave the editor.
 * After Escape, the next Tab goes on to what is beside it.
 */
export function letTabLeave(editor: editor.IStandaloneCodeEditor) {
  let leaving = false;
  editor.updateOptions({
    ariaLabel: "Your paper. To leave it, press Escape and then Tab.",
  });
  editor.onKeyDown((event) => {
    const { key } = event.browserEvent;
    if (key === "Escape") leaving = !editor.getDomNode()?.querySelector(open);
    // Kept from the editor, and so left to the browser.
    else if (key === "Tab" && leaving) event.stopPropagation();
    else if (key !== "Shift") leaving = false;
  });
  editor.onDidBlurEditorText(() => (leaving = false));
}
