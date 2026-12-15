import { readTraderPrefs, writeTraderPrefs } from "../../hooks/useTraderPreferences.ts";
import { useAuthStore } from "../../services/store.tsx";
import type { DrawingLine, DrawingType, Timeframe } from "./constants.ts";

// Per-user, persisted drawing style defaults (new drawings inherit the default
// for their type) and named style templates (apply a saved look to a drawing).

export type StylePatch = Partial<
  Pick<
    DrawingLine,
    | "color"
    | "width"
    | "lineStyle"
    | "fillColor"
    | "fillOpacity"
    | "arrowStart"
    | "arrowEnd"
    | "fontSize"
  >
>;

export interface DrawingTemplate {
  name: string;
  style: StylePatch;
  /** Optional label applied with the template. */
  text?: string;
  /** Timeframe scope stored with the template. */
  visibleTimeframes?: Timeframe[];
  /** Limit built-in templates to the drawing types they make sense for. */
  types?: DrawingType[];
}

export const DRAWING_STYLES_EVENT = "drawing-styles-updated";
const DEFAULTS_KEY = "drawingDefaults";
const TEMPLATES_KEY = "drawingTemplates";

const BELOW_H4: Timeframe[] = ["1m", "5m", "15m", "30m", "1h", "4h"];
const BELOW_H1: Timeframe[] = ["1m", "5m", "15m", "30m", "1h"];
const BELOW_M15: Timeframe[] = ["1m", "5m", "15m"];
const LINE_TYPES: DrawingType[] = ["trendline", "horizontal", "horizontal-ray"];

const LINE_TEMPLATE_STYLE: StylePatch = {
  color: "#000000",
  width: 1,
  lineStyle: "solid",
};

/** Built-in market-structure templates available on every line drawing. */
export const DEFAULT_LINE_TEMPLATES: DrawingTemplate[] = [
  {
    name: "H4 BoS",
    style: LINE_TEMPLATE_STYLE,
    text: "H4 BoS",
    visibleTimeframes: BELOW_H4,
    types: LINE_TYPES,
  },
  {
    name: "H4 ChoCh",
    style: LINE_TEMPLATE_STYLE,
    text: "H4 ChoCh",
    visibleTimeframes: BELOW_H4,
    types: LINE_TYPES,
  },
  {
    name: "M5 BoS",
    style: LINE_TEMPLATE_STYLE,
    text: "M5 BoS",
    visibleTimeframes: BELOW_H1,
    types: LINE_TYPES,
  },
  {
    name: "M5 ChoCh",
    style: LINE_TEMPLATE_STYLE,
    text: "M5 ChoCh",
    visibleTimeframes: BELOW_H1,
    types: LINE_TYPES,
  },
  {
    name: "M1 BoS",
    style: LINE_TEMPLATE_STYLE,
    text: "M1 BoS",
    visibleTimeframes: BELOW_M15,
    types: LINE_TYPES,
  },
  {
    name: "M1 ChoCh",
    style: LINE_TEMPLATE_STYLE,
    text: "M1 ChoCh",
    visibleTimeframes: BELOW_M15,
    types: LINE_TYPES,
  },
];

function userId(): string | undefined {
  return useAuthStore.getState().user?.id;
}

function parse<T>(raw: string | undefined, fallback: T): T {
  if (raw == null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function persist(key: string, value: unknown): void {
  const id = userId();
  writeTraderPrefs({ ...readTraderPrefs(id), [key]: JSON.stringify(value) }, id);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(DRAWING_STYLES_EVENT));
}

/** Style-only fields of a drawing (drops anchors/visibility/alert state). */
export function pickStyle(d: DrawingLine): StylePatch {
  return {
    color: d.color,
    width: d.width,
    lineStyle: d.lineStyle,
    fillColor: d.fillColor,
    fillOpacity: d.fillOpacity,
    arrowStart: d.arrowStart,
    arrowEnd: d.arrowEnd,
    fontSize: d.fontSize,
  };
}

export function getStyleDefaults(): Record<string, StylePatch> {
  return parse(readTraderPrefs(userId())[DEFAULTS_KEY], {});
}

export function setTypeDefault(type: string, d: DrawingLine): void {
  persist(DEFAULTS_KEY, { ...getStyleDefaults(), [type]: pickStyle(d) });
}

function getSavedTemplates(): DrawingTemplate[] {
  return parse<DrawingTemplate[]>(readTraderPrefs(userId())[TEMPLATES_KEY], []);
}

export function getTemplates(): DrawingTemplate[] {
  const saved = getSavedTemplates();
  const savedNames = new Set(saved.map((template) => template.name));
  return [
    ...DEFAULT_LINE_TEMPLATES.filter((template) => !savedNames.has(template.name)),
    ...saved,
  ];
}

/** Fields a template applies: style plus its label and timeframe scope. */
export function templateFields(template: DrawingTemplate): Partial<DrawingLine> {
  return {
    ...template.style,
    text: template.text ?? "",
    visibleTimeframes: template.visibleTimeframes,
    visibility: "all",
  };
}

export function applyDrawingTemplate(
  drawing: DrawingLine,
  template: DrawingTemplate,
): DrawingLine {
  return { ...drawing, ...templateFields(template) };
}

export function saveTemplate(name: string, d: DrawingLine): void {
  const templates = getSavedTemplates().filter((t) => t.name !== name);
  templates.push({
    name,
    style: pickStyle(d),
    text: d.text,
    visibleTimeframes: d.visibleTimeframes,
  });
  persist(TEMPLATES_KEY, templates);
}

export function deleteTemplate(name: string): void {
  persist(
    TEMPLATES_KEY,
    getSavedTemplates().filter((t) => t.name !== name),
  );
}
