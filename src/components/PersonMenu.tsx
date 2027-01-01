import { ChevronRight, Compass, Image, Keyboard, Settings, User } from "lucide-react";
import type { ResearcherProfile } from "../features/ai/researcherProfile";
import { DeveloperBadge } from "../features/developer/DeveloperMode";
import { chosenColor } from "../features/settings/customColor";
import { colorThemeOptions, type ColorTheme } from "../features/settings/settings";
import type { ColorSettings } from "./ColorChoice";
import { ProfileAvatar } from "./ProfileAvatar";
import { themeLooks, type ThemeAppearance } from "./ThemePicker";
import { TitleMenu } from "./TitleMenu";

const isMac =
  typeof navigator !== "undefined" &&
  /mac/i.test(`${navigator.platform} ${navigator.userAgent}`);

/** Who someone is and what they chose, behind their picture. */
export function PersonMenu({
  profile,
  colorTheme,
  appearance,
  colors,
  onTheme,
  onAccount,
  onSettings,
  onWallpaper,
  onShortcuts,
  onShowAround,
}: {
  profile: ResearcherProfile;
  colorTheme: ColorTheme;
  appearance: ThemeAppearance;
  colors: ColorSettings;
  onTheme: (theme: ColorTheme, appearance: ThemeAppearance) => void;
  onAccount: () => void;
  onSettings: () => void;
  onWallpaper: () => void;
  onShortcuts: () => void;
  onShowAround: () => void;
}) {
  const name = profile.displayName.trim();
  const known = Boolean(profile.picture || profile.gender || name);
  const own = chosenColor(colors);
  return (
    <div className="title-person" role="group" aria-label="You">
      <TitleMenu
        label="Account and settings"
        tourId="profile"
        className="title-person-button"
        button={
          <>
            {known ? <ProfileAvatar profile={profile} /> : <User size={17} />}
            <DeveloperBadge />
          </>
        }
      >
        {(run) => (
          <>
            <button
              type="button"
              role="menuitem"
              className="person-menu-account"
              aria-label="Account"
              onClick={() => run(onAccount)}
            >
              <ProfileAvatar profile={profile} />
              <span className="layout-menu-label">
                <strong>{name || "Your account"}</strong>
                {name && profile.affiliation ? (
                  <small>{profile.affiliation}</small>
                ) : null}
              </span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
            <hr />
            <div className="person-menu-themes" role="group" aria-label="Theme">
              {themeLooks.map(({ theme, look, label }) => {
                const [background, accent] = colorThemeOptions.find(
                  ({ id }) => id === theme,
                )!.swatches[look];
                const chosen = colorTheme === theme && appearance === look;
                return (
                  <button
                    key={label}
                    type="button"
                    role="menuitemradio"
                    aria-checked={chosen}
                    aria-label={label}
                    title={label}
                    className={chosen ? "checked" : undefined}
                    data-look={`${theme}-${look}`}
                    style={theme === "glass" ? undefined : { background }}
                    // It stays open: one looks, and tries another.
                    onClick={() => onTheme(theme, look)}
                  >
                    <i style={{ background: own ?? accent }} />
                  </button>
                );
              })}
            </div>
            <hr />
            <button type="button" role="menuitem" onClick={() => run(onWallpaper)}>
              <Image size={15} aria-hidden="true" />
              <span className="layout-menu-label">Wallpaper</span>
            </button>
            <button type="button" role="menuitem" onClick={() => run(onShortcuts)}>
              <Keyboard size={15} aria-hidden="true" />
              <span className="layout-menu-label">Shortcuts</span>
            </button>
            <button type="button" role="menuitem" onClick={() => run(onShowAround)}>
              <Compass size={15} aria-hidden="true" />
              <span className="layout-menu-label">Show Me Around</span>
            </button>
            <button type="button" role="menuitem" onClick={() => run(onSettings)}>
              <Settings size={15} aria-hidden="true" />
              <span className="layout-menu-label">Settings</span>
              <kbd>{isMac ? "⌘," : "Ctrl+,"}</kbd>
            </button>
          </>
        )}
      </TitleMenu>
    </div>
  );
}
