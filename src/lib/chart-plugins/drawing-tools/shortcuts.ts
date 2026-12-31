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
