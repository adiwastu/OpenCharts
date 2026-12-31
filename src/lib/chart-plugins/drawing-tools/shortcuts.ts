import type { DrawingTool } from "../../../pages/trading/constants";

/** Bare-key drawing shortcuts, matched on physical key code. */
export const BARE_TOOL_SHORTCUTS: Record<string, DrawingTool> = {
  KeyQ: "trendline",
  KeyW: "long-position",
  KeyE: "short-position",
  KeyR: "rectangle",
  KeyF: "fibonacci",
};

/** The letter shown in each tool button's bottom-right badge. */
export const TOOL_SHORTCUT_LABELS = Object.fromEntries(
  Object.entries(BARE_TOOL_SHORTCUTS).map(([code, tool]) => [tool, code.slice(3)]),
) as Partial<Record<DrawingTool, string>>;

let suspended = 0;

/**
 * Pause chart hotkeys while a modal such as Shortcut help is open.
 * Returns an idempotent release function.
 */
export function suspendChartShortcuts(): () => void {
  suspended += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    suspended = Math.max(0, suspended - 1);
  };
}

export function chartShortcutsSuspended(): boolean {
  return suspended > 0;
}
