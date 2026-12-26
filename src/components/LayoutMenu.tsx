import React from "react";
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

export const LayoutMenu: React.FC<LayoutMenuProps> = ({
  mode,
  focusMode,
  sidebarVisible,
  panelVisible,
  onSelectMode,
  onToggleFocusMode,
  onToggleSidebar,
  onTogglePanel,
  onResetSizes,
}) => {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    menuRef.current
      ?.querySelector<HTMLButtonElement>('[aria-checked="true"], [role^="menuitem"]')
      ?.focus();
    const closeOnOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", closeOnOutside);
    return () => window.removeEventListener("pointerdown", closeOnOutside);
  }, [open]);

  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [],
    );
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    items[(index + step + items.length) % items.length]?.focus();
  };

  return (
    <div className="layout-menu" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`title-history-button ${open ? "active" : ""}`}
        onClick={() => setOpen((value) => !value)}
        title="Layout options"
        aria-label="Layout options"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Columns2 size={15} aria-hidden="true" />
        <span>Layout</span>
      </button>
      {open ? (
        <div
          ref={menuRef}
          className="layout-menu-popup"
          role="menu"
          aria-label="Layout options"
          onKeyDown={handleMenuKeyDown}
        >
          <div className="layout-menu-heading">Layout options</div>
          <LayoutOptions
            mode={mode}
            focusMode={focusMode}
            sidebarVisible={sidebarVisible}
            panelVisible={panelVisible}
            onSelectMode={onSelectMode}
            onToggleFocusMode={onToggleFocusMode}
            onToggleSidebar={onToggleSidebar}
            onTogglePanel={onTogglePanel}
            onResetSizes={onResetSizes}
            menu
            run={run}
          />
        </div>
      ) : null}
    </div>
  );
};

/** The same live options in the toolbar menu and Settings. */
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
      <p className="layout-menu-hint">
        Drag the edge between two panes to resize them. Double-click it to reset.
      </p>
    </>
  );
}
