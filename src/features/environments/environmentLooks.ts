import {
  BookOpenCheck,
  ChartNoAxesColumn,
  LibraryBig,
  SquarePen,
  Shapes,
  type LucideIcon,
} from "lucide-react";
import type { Environment } from "./environment";

/** What each environment is called and is for, wherever it is shown. */
export const environmentNames: Record<Environment, string> = {
  library: "Library",
  review: "Review",
  write: "Write",
  tools: "Tools",
  statistics: "Statistics",
};

export const environmentHints: Record<Environment, string> = {
  library: "Your papers, connected",
  review: "Read, note, decide",
  write: "From LaTeX to a page",
  tools: "Draw, plot, calculate",
  statistics: "Watch it grow",
};

export const environmentIcons: Record<Environment, LucideIcon> = {
  library: LibraryBig,
  review: BookOpenCheck,
  write: SquarePen,
  tools: Shapes,
  statistics: ChartNoAxesColumn,
};
