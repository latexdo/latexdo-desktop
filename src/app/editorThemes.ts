import type * as Monaco from "monaco-editor";
import type { CustomLook } from "../features/settings/customColor";
import { mixColors } from "../features/settings/customColor";

type MonacoNamespace = typeof Monaco;

const sharedRules = [
  { token: "comment", foreground: "6B7280", fontStyle: "italic" },
  { token: "keyword", foreground: "7CA6FF" },
  { token: "keyword.control", foreground: "C099FF" },
  { token: "string", foreground: "8FCB9B" },
  { token: "number", foreground: "E5A66E" },
  { token: "delimiter", foreground: "D5DAE3" },
];
const lightRules = [
  { token: "comment", foreground: "5A6577", fontStyle: "italic" },
  { token: "keyword", foreground: "1B58C2" },
  { token: "keyword.control", foreground: "7A3FB3" },
  { token: "string", foreground: "1A6A4D" },
  { token: "number", foreground: "964B17" },
  { token: "delimiter", foreground: "374151" },
];
const editorSurfaceColors = (background: string) => ({
  "editor.background": background,
  "editorGutter.background": background,
  "editorStickyScroll.background": background,
  "minimap.background": background,
});
/** The list of suggestions, in the theme's own accent: that of its cursor. */
const suggestColors = (accent: string, ink: string) => ({
  "editorSuggestWidget.highlightForeground": accent,
  "editorSuggestWidget.focusHighlightForeground": accent,
  "editorSuggestWidget.selectedBackground": `${accent}2e`,
  "editorSuggestWidget.selectedForeground": ink,
  "editorSuggestWidget.selectedIconForeground": ink,
});
const themes = [
  {
    id: "latexdo-graphite",
    base: "vs-dark" as const,
    rules: sharedRules,
    colors: {
      ...editorSurfaceColors("#15181e"),
      "editor.foreground": "#d7dce5",
      "editorLineNumber.foreground": "#4f5663",
      "editorLineNumber.activeForeground": "#aeb5c1",
      "editor.lineHighlightBackground": "#1b1f27",
      "editorCursor.foreground": "#7ca6ff",
      "editor.selectionBackground": "#31538c88",
      "editor.inactiveSelectionBackground": "#283d5f88",
      "editorIndentGuide.background1": "#252a34",
      "editorIndentGuide.activeBackground1": "#3b4352",
    },
    light: {
      base: "vs" as const,
      rules: lightRules,
      colors: {
        ...editorSurfaceColors("#ebedf1"),
        "editor.foreground": "#1f2937",
        "editorLineNumber.foreground": "#8791a0",
        "editorLineNumber.activeForeground": "#374151",
        "editor.lineHighlightBackground": "#e2e6ed",
        "editorCursor.foreground": "#2a63c8",
        "editor.selectionBackground": "#2f6fdb3d",
        "editor.inactiveSelectionBackground": "#cfdcf0",
        "editorIndentGuide.background1": "#d2d8e2",
        "editorIndentGuide.activeBackground1": "#9fb2d0",
      },
    },
  },
  {
    id: "latexdo-midnight",
    base: "vs-dark" as const,
    rules: [
      { token: "comment", foreground: "64748B", fontStyle: "italic" },
      { token: "keyword", foreground: "74B8FF" },
      { token: "keyword.control", foreground: "BFA7FF" },
      { token: "string", foreground: "8DE0C0" },
      { token: "number", foreground: "F3B77A" },
      { token: "delimiter", foreground: "D8E4F4" },
    ],
    colors: {
      ...editorSurfaceColors("#0b1424"),
      "editor.foreground": "#dce8f8",
      "editorLineNumber.foreground": "#536176",
      "editorLineNumber.activeForeground": "#b4c6de",
      "editor.lineHighlightBackground": "#101d31",
      "editorCursor.foreground": "#5fa8ff",
      "editor.selectionBackground": "#235a9288",
      "editor.inactiveSelectionBackground": "#1c3c6388",
      "editorIndentGuide.background1": "#1c2b40",
      "editorIndentGuide.activeBackground1": "#36516f",
    },
    light: {
      base: "vs" as const,
      rules: lightRules,
      colors: {
        ...editorSurfaceColors("#e6edf7"),
        "editor.foreground": "#1f2937",
        "editorLineNumber.foreground": "#7f90a8",
        "editorLineNumber.activeForeground": "#3a4a66",
        "editor.lineHighlightBackground": "#dbe5f3",
        "editorCursor.foreground": "#2458c8",
        "editor.selectionBackground": "#2458c83d",
        "editor.inactiveSelectionBackground": "#cbdaee",
        "editorIndentGuide.background1": "#cfdae8",
        "editorIndentGuide.activeBackground1": "#9fb0cc",
      },
    },
  },
  {
    id: "latexdo-forest",
    base: "vs-dark" as const,
    rules: [
      { token: "comment", foreground: "6D7D73", fontStyle: "italic" },
      { token: "keyword", foreground: "76D99B" },
      { token: "keyword.control", foreground: "D1B3FF" },
      { token: "string", foreground: "A9D992" },
      { token: "number", foreground: "E7B978" },
      { token: "delimiter", foreground: "DCE7DF" },
    ],
    colors: {
      ...editorSurfaceColors("#111a16"),
      "editor.foreground": "#e1ebe5",
      "editorLineNumber.foreground": "#536159",
      "editorLineNumber.activeForeground": "#b8c8bf",
      "editor.lineHighlightBackground": "#17231d",
      "editorCursor.foreground": "#65c28f",
      "editor.selectionBackground": "#2f6f4c88",
      "editor.inactiveSelectionBackground": "#24483688",
      "editorIndentGuide.background1": "#213029",
      "editorIndentGuide.activeBackground1": "#3a5848",
    },
    light: {
      base: "vs" as const,
      rules: lightRules,
      colors: {
        ...editorSurfaceColors("#e8eeea"),
        "editor.foreground": "#1f2937",
        "editorLineNumber.foreground": "#84968e",
        "editorLineNumber.activeForeground": "#3a4c45",
        "editor.lineHighlightBackground": "#dde7e1",
        "editorCursor.foreground": "#23704f",
        "editor.selectionBackground": "#2f8f6b3d",
        "editor.inactiveSelectionBackground": "#cbdfd0",
        "editorIndentGuide.background1": "#ced9d2",
        "editorIndentGuide.activeBackground1": "#a0b6ac",
      },
    },
  },
  {
    id: "latexdo-sepia",
    base: "vs-dark" as const,
    rules: [
      { token: "comment", foreground: "8D7C69", fontStyle: "italic" },
      { token: "keyword", foreground: "E2A86D" },
      { token: "keyword.control", foreground: "D9A6E8" },
      { token: "string", foreground: "B7C982" },
      { token: "number", foreground: "F0BD72" },
      { token: "delimiter", foreground: "E8D9C4" },
    ],
    colors: {
      ...editorSurfaceColors("#1b1510"),
      "editor.foreground": "#eee4d4",
      "editorLineNumber.foreground": "#6d5f50",
      "editorLineNumber.activeForeground": "#cdbda8",
      "editor.lineHighlightBackground": "#241b14",
      "editorCursor.foreground": "#d69a5b",
      "editor.selectionBackground": "#80542e88",
      "editor.inactiveSelectionBackground": "#5d3e2688",
      "editorIndentGuide.background1": "#31261d",
      "editorIndentGuide.activeBackground1": "#5d4633",
    },
    light: {
      base: "vs" as const,
      rules: lightRules,
      colors: {
        ...editorSurfaceColors("#f1eadd"),
        "editor.foreground": "#1f2937",
        "editorLineNumber.foreground": "#948676",
        "editorLineNumber.activeForeground": "#4a3d2e",
        "editor.lineHighlightBackground": "#e8dfcd",
        "editorCursor.foreground": "#85561a",
        "editor.selectionBackground": "#a06a2633",
        "editor.inactiveSelectionBackground": "#dfcdb8",
        "editorIndentGuide.background1": "#dbcfbc",
        "editorIndentGuide.activeBackground1": "#b3a28b",
      },
    },
  },
];

/** The theme for a color of the person's own, redefined as it changes. */
export const customEditorTheme = "latexdo-custom";

/** How the editor looks with that color; kept for when the editor loads later. */
let custom: { look: CustomLook; appearance: "light" | "dark" } | null = null;

function defineCustomTheme(instance: MonacoNamespace): void {
  if (!custom) return;
  const { look, appearance } = custom;
  const [graphite] = themes;
  const base = appearance === "light" ? graphite.light : graphite;
  const ink = base.colors["editor.foreground"];
  instance.editor.defineTheme(customEditorTheme, {
    base: base.base,
    inherit: true,
    rules: base.rules,
    colors: {
      ...base.colors,
      ...editorSurfaceColors(look.page),
      "editor.lineHighlightBackground": mixColors(look.page, ink, 0.05),
      "editorCursor.foreground": look.accent,
      ...suggestColors(look.accent, ink),
      "editor.selectionBackground": `${look.accent}4d`,
      "editor.inactiveSelectionBackground": `${look.accent}2e`,
      "editorIndentGuide.background1": mixColors(look.page, ink, 0.1),
      "editorIndentGuide.activeBackground1": mixColors(look.page, look.accent, 0.45),
    },
  });
}

/** Monaco repaints by itself when the theme it shows is defined again. */
export function setCustomEditorLook(
  instance: MonacoNamespace | null,
  look: CustomLook | null,
  appearance: "light" | "dark",
): void {
  custom = look && { look, appearance };
  if (instance) defineCustomTheme(instance);
}

export function defineEditorThemes(instance: MonacoNamespace): void {
  for (const theme of themes) {
    instance.editor.defineTheme(theme.id, {
      base: theme.base,
      inherit: true,
      rules: theme.rules,
      colors: {
        ...theme.colors,
        ...suggestColors(
          theme.colors["editorCursor.foreground"],
          theme.colors["editor.foreground"],
        ),
      },
    });
    instance.editor.defineTheme(`latexdo-light-${theme.id.slice("latexdo-".length)}`, {
      base: theme.light.base,
      inherit: true,
      rules: theme.light.rules,
      colors: {
        ...theme.light.colors,
        ...suggestColors(
          theme.light.colors["editorCursor.foreground"],
          theme.light.colors["editor.foreground"],
        ),
      },
    });
  }
  defineCustomTheme(instance);
}
