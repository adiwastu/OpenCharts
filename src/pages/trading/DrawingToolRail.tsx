import { useState } from "react";
import { cn } from "../../lib/utils.ts";
import {
  DEFAULT_DRAWING_FAVORITES,
  DRAWING_FAVORITES_KEY,
  useFavorites,
} from "../../hooks/useFavorites.ts";
import type { DrawingTool } from "./constants.ts";
import { TOOL_SHORTCUT_LABELS } from "../../lib/chart-plugins/drawing-tools/shortcuts.ts";
import {
  ArrowGlyph,
  ChannelGlyph,
  ChevronLeftGlyph,
  CursorGlyph,
  type DrawingIcon,
  EllipseGlyph,
  ExtendedGlyph,
  FibExtensionGlyph,
  HorizontalGlyph,
  HorizontalRayGlyph,
  PenGlyph,
  RayGlyph,
  RectangleGlyph,
  RulerGlyph,
  StarGlyph,
  TextGlyph,
  TrendLineGlyph,
  TriangleGlyph,
  VerticalGlyph,
} from "./DrawingToolIcons.tsx";

interface ToolDef {
  tool: DrawingTool;
  label: string;
  icon?: DrawingIcon;
  /** Short text label used instead of the icon (LONG / SHORT / FIB). */
  text?: string;
}

const TREND_TOOLS: ToolDef[] = [
  { tool: "trendline", label: "Trend Line (Alt+T)", icon: TrendLineGlyph },
  { tool: "ray", label: "Ray", icon: RayGlyph },
  { tool: "extended", label: "Extended Line", icon: ExtendedGlyph },
  { tool: "horizontal", label: "Horizontal Line (Alt+H)", icon: HorizontalGlyph },
  { tool: "horizontal-ray", label: "Horizontal Ray", icon: HorizontalRayGlyph },
  { tool: "vertical", label: "Vertical Line", icon: VerticalGlyph },
  { tool: "channel", label: "Parallel Channel", icon: ChannelGlyph },
];

const FIB_TOOLS: ToolDef[] = [
  { tool: "fibonacci", label: "FIB", text: "FIB" },
  { tool: "fibextension", label: "Fib Extension", icon: FibExtensionGlyph },
];

const SHAPE_TOOLS: ToolDef[] = [
  { tool: "rectangle", label: "Rectangle (Alt+Shift+R)", icon: RectangleGlyph },
  { tool: "ellipse", label: "Ellipse", icon: EllipseGlyph },
  { tool: "triangle", label: "Triangle", icon: TriangleGlyph },
  { tool: "arrow", label: "Arrow", icon: ArrowGlyph },
];

const POSITION_TOOLS: ToolDef[] = [
  { tool: "long-position", label: "LONG", text: "LONG" },
  { tool: "short-position", label: "SHORT", text: "SHORT" },
];

const TEXT_TOOL: ToolDef = { tool: "text", label: "Text", icon: TextGlyph };
const MEASURE_TOOL: ToolDef = {
  tool: "measure",
  label: "Measure (Alt+M)",
  icon: RulerGlyph,
};

const ALL_TOOLS: ToolDef[] = [
  ...TREND_TOOLS,
  ...FIB_TOOLS,
  ...SHAPE_TOOLS,
  TEXT_TOOL,
  ...POSITION_TOOLS,
  MEASURE_TOOL,
];
const TOOL_BY_TYPE = new Map(ALL_TOOLS.map((tool) => [tool.tool, tool] as const));

function RailButton({
  icon: Icon,
  text,
  label,
  shortcut,
  active = false,
  favorite = false,
  showFavoriteMark = false,
  title,
  onClick,
  onContextMenu,
}: {
  icon?: DrawingIcon;
  text?: string;
  label: string;
  shortcut?: string;
  active?: boolean;
  favorite?: boolean;
  showFavoriteMark?: boolean;
  title?: string;
  onClick: () => void;
  onContextMenu?: (event: React.MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      title={title ?? label}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      aria-pressed={active}
      onClick={onClick}
      onContextMenu={onContextMenu}
      className={cn(
        "group relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors",
        active
          ? "bg-foreground text-background shadow-sm"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}
      data-favorite={favorite ? "true" : undefined}
      data-shortcut={shortcut}
    >
      {text ? (
        <span className="font-condensed text-[12px] font-semibold leading-none tracking-normal md:text-[14px]">
          {text}
        </span>
      ) : Icon ? (
        <Icon className="h-[22px] w-[22px]" />
      ) : null}
      {shortcut && (
        <span
          aria-hidden="true"
          data-shortcut-badge
          className={cn(
            "pointer-events-none absolute bottom-0.5 right-0.5 font-mono text-[8px] font-semibold leading-none",
            active
              ? "text-background/75"
              : "text-muted-foreground/80 group-hover:text-foreground/80",
          )}
        >
          {shortcut}
        </span>
      )}
      {favorite && showFavoriteMark && (
        <StarGlyph className="absolute right-0.5 top-0.5 h-2 w-2 fill-current opacity-60" />
      )}
    </button>
  );
}

function RailDivider({ vertical = false }: { vertical?: boolean }) {
  return vertical ? (
    <div className="mx-0.5 h-5 w-px shrink-0 bg-border/70" />
  ) : (
    <div className="my-0.5 h-px w-5 shrink-0 bg-border/70" />
  );
}

export function DrawingToolRail({
  drawingTool,
  onDrawingTool,
}: {
  drawingTool: DrawingTool;
  onDrawingTool: (t: DrawingTool) => void;
}) {
  const [hidden, setHidden] = useState(false);
  const { favorites, toggleFavorite, onlyFavorites, toggleOnlyFavorites } = useFavorites(
    DRAWING_FAVORITES_KEY,
    `${DRAWING_FAVORITES_KEY}_only`,
    DEFAULT_DRAWING_FAVORITES,
  );

  const select = (tool: DrawingTool) => {
    onDrawingTool(drawingTool === tool ? "none" : tool);
  };

  const favoriteSet = new Set(favorites);
  const favoriteTools = favorites
    .map((tool) => TOOL_BY_TYPE.get(tool))
    .filter((tool): tool is ToolDef => Boolean(tool));

  const toolButton = (tool: ToolDef) => (
    <RailButton
      key={tool.tool}
      icon={tool.icon}
      text={tool.text}
      label={tool.label}
      shortcut={TOOL_SHORTCUT_LABELS[tool.tool]}
      active={drawingTool === tool.tool}
      favorite={favoriteSet.has(tool.tool)}
      showFavoriteMark={!onlyFavorites}
      title={`${tool.label} · Right-click to ${
        favoriteSet.has(tool.tool) ? "remove from" : "add to"
      } favorites`}
      onClick={() => select(tool.tool)}
      onContextMenu={(event) => {
        event.preventDefault();
        toggleFavorite(tool.tool);
      }}
    />
  );

  const allToolButtons = (
    <>
      {TREND_TOOLS.map(toolButton)}
      <RailDivider />
      {FIB_TOOLS.map(toolButton)}
      <RailDivider />
      {SHAPE_TOOLS.map(toolButton)}
      <RailDivider />
      {toolButton(TEXT_TOOL)}
      <RailDivider />
      {POSITION_TOOLS.map(toolButton)}
      <RailDivider />
      {toolButton(MEASURE_TOOL)}
    </>
  );

  const favoriteViewButtons = favoriteTools.map(toolButton);

  const favoriteToggle = (
    <RailButton
      icon={StarGlyph}
      label={onlyFavorites ? "Show all tools" : "Show only favorites"}
      active={onlyFavorites}
      title={
        onlyFavorites
          ? "Showing only favorites — click to show all tools"
          : "Showing all tools — click to show only favorites"
      }
      onClick={toggleOnlyFavorites}
    />
  );

  const toolButtons = (
    <>
      <RailButton
        icon={CursorGlyph}
        label="Cursor"
        active={drawingTool === "none"}
        onClick={() => onDrawingTool("none")}
      />
      <RailDivider />
      {onlyFavorites ? favoriteViewButtons : allToolButtons}
    </>
  );

  if (hidden) {
    return (
      <button
        type="button"
        data-drawing-tool-rail
        title="Show drawing tools"
        aria-label="Show drawing tools"
        onClick={() => setHidden(false)}
        className="absolute left-1 top-1 z-20 rounded-md border border-border bg-card/90 p-1.5 text-muted-foreground backdrop-blur-sm hover:text-foreground"
      >
        <PenGlyph className="h-4 w-4" />
      </button>
    );
  }

  return (
    <>
      {/* Desktop drawing rail — favorites-only by default, right-click to edit */}
      <div
        data-drawing-tool-rail
        role="toolbar"
        aria-label="Drawing tools"
        aria-orientation="vertical"
        className="absolute inset-y-0 left-0 z-20 hidden w-12 flex-col items-center gap-0.5 overflow-y-auto border-r border-border/70 bg-card/95 py-1.5 backdrop-blur-sm no-scrollbar md:flex"
      >
        {toolButtons}
        <div className="mt-auto" />
        <RailDivider />
        {favoriteToggle}
        <RailDivider />
        <RailButton
          icon={ChevronLeftGlyph}
          label="Hide drawing tools"
          onClick={() => setHidden(true)}
        />
      </div>

      {/* Mobile: same favorites/full set, scrollable horizontally */}
      <div
        data-drawing-tool-rail
        role="toolbar"
        aria-label="Drawing tools"
        aria-orientation="horizontal"
        className="absolute inset-x-2 bottom-2 z-20 flex h-11 items-center gap-0.5 overflow-x-auto rounded-xl border border-border bg-card/95 px-1 shadow-lg backdrop-blur-sm no-scrollbar md:hidden"
      >
        {toolButtons}
        <div className="ml-auto" />
        <RailDivider vertical />
        {favoriteToggle}
      </div>
    </>
  );
}
