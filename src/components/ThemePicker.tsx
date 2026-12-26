import { colorThemeOptions, type ColorTheme } from "../features/settings/settings";
import { chosenColor } from "../features/settings/customColor";
import { ColorChoice, type ColorSettings } from "./ColorChoice";

export type ThemeAppearance = "light" | "dark";

interface ThemePickerProps {
  colorTheme: ColorTheme;
  /** What the app shows now, so the matching card is the selected one. */
  appearance: ThemeAppearance;
  onChoose: (theme: ColorTheme, appearance: ThemeAppearance) => void;
  colors: ColorSettings;
  onColors: (part: Partial<ColorSettings>) => void;
}

type Look = { theme: ColorTheme; look: ThemeAppearance; name: string; kind: string };

const looks: Look[] = [
  { theme: "graphite", look: "dark", name: "Black", kind: "Dark" },
  { theme: "graphite", look: "light", name: "White", kind: "Light" },
  { theme: "glass", look: "dark", name: "Glass", kind: "Dark" },
  { theme: "glass", look: "light", name: "Glass", kind: "Light" },
];

export const themeLooks = looks.map(({ theme, look, name, kind }) => ({
  theme,
  look,
  label: theme === "graphite" ? name : `${name} ${kind}`,
}));

/**
 * Black, white and glass, then the color. An older theme (Midnight, Forest,
 * Sepia) is offered only to those who have it. Settings and setup both use it.
 */
export function ThemePicker({
  colorTheme,
  appearance,
  onChoose,
  colors,
  onColors,
}: ThemePickerProps) {
  const older = looks.some(({ theme }) => theme === colorTheme)
    ? []
    : (["dark", "light"] as const).map((look) => ({
        theme: colorTheme,
        look,
        name: colorThemeOptions.find(({ id }) => id === colorTheme)!.name,
        kind: look === "dark" ? "Dark" : "Light",
      }));
  const own = chosenColor(colors);
  return (
    <div className="theme-picker">
      <div className="theme-grid" role="radiogroup" aria-label="Application theme">
        {[...looks, ...older].map(({ theme, look, name, kind }) => {
          const option = colorThemeOptions.find(({ id }) => id === theme)!;
          const [background, accent, text] = option.swatches[look];
          const selected = colorTheme === theme && appearance === look;
          return (
            <button
              key={`${theme}-${look}`}
              type="button"
              className={`theme-choice ${selected ? "active" : ""}`}
              data-theme-card={`${theme}-${look}`}
              onClick={() => onChoose(theme, look)}
              role="radio"
              aria-checked={selected}
              aria-label={theme === "graphite" ? name : `${name} ${kind}`}
              title={option.description}
            >
              <span
                className="theme-choice-window"
                style={{ backgroundColor: background, color: text }}
                aria-hidden="true"
              >
                <span className="theme-choice-side" />
                <span className="theme-choice-page">
                  <i style={{ background: own ?? accent }} />
                  <i />
                  <i />
                  <i />
                </span>
              </span>
              <strong>{theme === "graphite" ? name : `${name} ${kind}`}</strong>
            </button>
          );
        })}
      </div>
      <ColorChoice settings={colors} onChange={onColors} />
    </div>
  );
}
