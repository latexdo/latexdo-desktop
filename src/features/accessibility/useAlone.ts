import { useEffect, useRef } from "react";

/**
 * Leaves only this part of the window to the keyboard and to screen readers,
 * which otherwise read out every button of the app that is behind it.
 */
export function useAlone<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const silenced: Element[] = [];
    for (
      let node: Element | null = ref.current;
      node?.parentElement && node !== document.body;
      node = node.parentElement
    )
      for (const other of node.parentElement.children)
        if (other !== node && !other.hasAttribute("inert")) {
          other.setAttribute("inert", "");
          silenced.push(other);
        }
    return () => silenced.forEach((other) => other.removeAttribute("inert"));
  }, []);
  return ref;
}
