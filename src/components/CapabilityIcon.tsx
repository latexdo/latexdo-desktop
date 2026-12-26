import {
  BookOpenCheck,
  Bot,
  FileCheck,
  Files,
  GraduationCap,
  Lightbulb,
  ListTree,
  MessageCircle,
  Quote,
  Reply,
  ScrollText,
  Stethoscope,
  TextCursorInput,
  Wrench,
  type LucideIcon,
} from "lucide-react";

const icons: Record<string, LucideIcon> = {
  "inline-completion": TextCursorInput,
  "quick-fixes": Wrench,
  "light-chat": MessageCircle,
  "agent-project": Bot,
  "compile-diagnostics": Stethoscope,
  citations: Quote,
  "conference-checks": GraduationCap,
  "pdf-compliance": FileCheck,
  "structure-review": ListTree,
  rebuttals: Reply,
  "long-form": ScrollText,
  "workspace-reasoning": Files,
  recommendations: Lightbulb,
};

/** The sign for something a LatexDo model can do. */
export function CapabilityIcon({ id }: { id: string }) {
  const Icon = icons[id] ?? BookOpenCheck;
  return <Icon size={16} strokeWidth={1.8} aria-hidden="true" />;
}
