export interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}
interface Size {
  width: number;
  height: number;
}
export interface BubblePlace {
  top: number;
  left: number;
  /** Where the bubble is, seen from what it talks about. */
  side: "below" | "above" | "right" | "left" | "inside" | "alone";
  /** Where the arrow is along the edge that faces the target. */
  arrow: number;
}

const gap = 16;
const margin = 12;
const clamp = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(value, Math.max(low, high)));

/** Next to what it talks about, on the first side with room for all of it. */
export function placeBubble(
  target: TargetRect | null,
  bubble: Size,
  screen: Size,
): BubblePlace {
  const maxLeft = screen.width - bubble.width - margin;
  const maxTop = screen.height - bubble.height - margin;
  if (!target)
    return {
      top: clamp((screen.height - bubble.height) / 2, margin, maxTop),
      left: clamp((screen.width - bubble.width) / 2, margin, maxLeft),
      side: "alone",
      arrow: 0,
    };
  const middleX = target.left + target.width / 2;
  // What a tall list or page has to show is at its top.
  const middleY = target.top + Math.min(target.height / 2, 130);
  const left = clamp(middleX - bubble.width / 2, margin, maxLeft);
  const top = clamp(middleY - bubble.height / 2, margin, maxTop);
  const arrowX = clamp(middleX - left, 22, bubble.width - 22);
  const arrowY = clamp(middleY - top, 22, bubble.height - 22);
  const places: BubblePlace[] = [
    { side: "below", top: target.top + target.height + gap, left, arrow: arrowX },
    { side: "above", top: target.top - gap - bubble.height, left, arrow: arrowX },
    { side: "right", top, left: target.left + target.width + gap, arrow: arrowY },
    { side: "left", top, left: target.left - gap - bubble.width, arrow: arrowY },
  ];
  return (
    places.find(
      (place) =>
        place.top >= margin &&
        place.top <= maxTop &&
        place.left >= margin &&
        place.left <= maxLeft,
    ) ?? {
      side: "inside",
      top: clamp(target.top + target.height - bubble.height - 32, margin, maxTop),
      left,
      arrow: 0,
    }
  );
}
