/**
 * One font family for the whole terminal.
 *
 * Source Sans 3 is self-hosted via @fontsource (see main.tsx); these strings
 * are the single source of truth for DOM, canvas and lightweight-charts text.
 */
export const APP_FONT_STACK =
  '"Source Sans 3", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

/** Canvas font shorthand family list (ctx.font strings add size/weight). */
export const CANVAS_FONT_STACK = '"Source Sans 3", sans-serif';
