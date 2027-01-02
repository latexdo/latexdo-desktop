import {
  Check,
  Columns2,
  FileText,
  Fullscreen,
  Maximize,
  PanelBottom,
  PanelLeft,
  Pencil,
  RotateCcw,
  type LucideIcon,
} from "lucide-react";
import type { ViewLayoutMode } from "../app/useAppViewLayout";
import { toggleFullScreen, useFullScreen } from "../features/layout/fullScreen";

const isMac =
  typeof navigator !== "undefined" &&
  /mac/i.test(`${navigator.platform} ${navigator.userAgent}`);

/** Keep in step with the View > Layout accelerators in electron/main.ts. */
const shortcut = (key: string) => (isMac ? `⌃⌘${key}` : `Ctrl+Alt+Shift+${key}`);

const modes: { id: ViewLayoutMode; label: string; icon: LucideIcon; keys: string }[] = [
  { id: "split", label: "Split view", icon: Columns2, keys: shortcut("↓") },
  { id: "editor", label: "Editor only", icon: Pencil, keys: shortcut("←") },
  { id: "pdf", label: "PDF only", icon: FileText, keys: shortcut("→") },
];

interface LayoutMenuProps {
  mode: ViewLayoutMode;
  focusMode: boolean;
  sidebarVisible: boolean;
  panelVisible: boolean;
  onSelectMode: (mode: ViewLayoutMode) => void;
  onToggleFocusMode: () => void;
  onToggleSidebar: () => void;
  /** Absent outside Developer Mode, which is what the panel is for. */
  onTogglePanel?: () => void;
  onResetSizes: () => void;
}

/** The same live options in the menu of the paper and Settings. */
export function LayoutOptions({
  mode,
  focusMode,
  sidebarVisible,
  panelVisible,
  onSelectMode,
  onToggleFocusMode,
  onToggleSidebar,
  onTogglePanel,
  onResetSizes,
  menu = false,
  run = (action) => action(),
}: LayoutMenuProps & { menu?: boolean; run?: (action: () => void) => void }) {
  const fullScreen = useFullScreen();
  const toggleItem = (
    label: string,
    Icon: LucideIcon,
    checked: boolean,
    onToggle: () => void,
    keys?: string,
  ) => (
    <button
      type="button"
      role={menu ? "menuitemcheckbox" : "checkbox"}
      aria-checked={checked}
      className={checked ? "checked" : undefined}
      onClick={() => run(onToggle)}
    >
      <Icon size={15} aria-hidden="true" />
      <span className="layout-menu-label">{label}</span>
      {keys ? <kbd>{keys}</kbd> : null}
    </button>
  );

  return (
    <>
      <div role={menu ? "group" : "radiogroup"} aria-label="View mode">
        {modes.map(({ id, label, icon: Icon, keys }) => (
          <button
            key={id}
            type="button"
            role={menu ? "menuitemradio" : "radio"}
            aria-checked={mode === id}
            className={mode === id ? "checked" : undefined}
            onClick={() => run(() => onSelectMode(id))}
          >
            {mode === id ? (
              <Check size={15} aria-hidden="true" />
            ) : (
              <Icon size={15} aria-hidden="true" />
            )}
            <span className="layout-menu-label">{label}</span>
            <kbd>{keys}</kbd>
          </button>
        ))}
      </div>
      <hr />
      {toggleItem(
        "Full screen",
        Fullscreen,
        fullScreen,
        () => void toggleFullScreen(),
        isMac ? "⌃⌘F" : "F11",
      )}
      {toggleItem("Focus mode", Maximize, focusMode, onToggleFocusMode, shortcut("↑"))}
      {toggleItem(
        "Sidebar",
        PanelLeft,
        sidebarVisible,
        onToggleSidebar,
        isMac ? "⌘B" : "Ctrl+B",
      )}
      {onTogglePanel
        ? toggleItem(
            "Bottom panel",
            PanelBottom,
            panelVisible,
            onTogglePanel,
            isMac ? "⌘J" : "Ctrl+J",
          )
        : null}
      <hr />
      <button
        type="button"
        role={menu ? "menuitem" : undefined}
        onClick={() => run(onResetSizes)}
      >
        <RotateCcw size={15} aria-hidden="true" />
        <span className="layout-menu-label">Reset pane sizes</span>
      </button>
      {menu ? null : (
        <p className="layout-menu-hint">
          Drag the edge between two panes to resize them. Double-click it to reset.
        </p>
      )}
    </>
  );
}
