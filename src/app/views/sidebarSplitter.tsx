import type { AppCtx } from "../appContext";

/** Between a sidebar and what is beside it: one width for every environment. */
export function renderSidebarSplitter(ctx: AppCtx) {
  return (
    <div
      className="sidebar-resize-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      title="Drag to resize · double-click to reset"
      tabIndex={0}
      onPointerDown={ctx.startSidebarResize}
      onDoubleClick={ctx.resetSidebarWidth}
      onKeyDown={ctx.nudgeSidebar}
    />
  );
}
