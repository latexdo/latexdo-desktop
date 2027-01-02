import { Icon } from "lucide-react";
import type { ForwardedRef, ReactNode, SVGProps } from "react";

/**
 * An icon says nothing that is not also in words, yet a screen reader calls
 * each one "image". The icons of this version do not hide themselves, so this
 * does it for all of them, but for the few that have a name.
 */
type Props = SVGProps<SVGSVGElement>;
const icon = Icon as unknown as {
  render: (props: Props, ref: ForwardedRef<SVGSVGElement>) => ReactNode;
};
const draw = icon.render;
icon.render = (props, ref) =>
  draw(
    props["aria-label"] || props["aria-labelledby"] || props.role
      ? props
      : { "aria-hidden": true, ...props },
    ref,
  );
