import {
  Bell,
  Check,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  Copy,
  GripVertical,
  LayoutTemplate,
  Lock,
  LockOpen,
  type LucideIcon,
  Magnet,
  Settings2,
  ShieldAlert,
  Target,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { useDragOffset } from "../../hooks/useDragOffset.ts";
import { useDrawingTemplates } from "../../hooks/useDrawingTemplates.ts";
import { FIB_EXT_LEVELS, FIB_LEVELS } from "../../lib/chart-plugins/drawing-tools/resolve.ts";
import { cn } from "../../lib/utils.ts";
import {
  DRAWING_COLORS,
  DRAWING_WIDTHS,
  TIMEFRAMES,
  type DrawingLine,
  type DrawingLineStyle,
  type Timeframe,
} from "./constants.ts";
import { drawingTimeframes } from "./drawingVisibility.ts";
import {
  applyDrawingTemplate,
  setTypeDefault,
  templateFields,
} from "./drawingStyles.ts";
import {
  type PositionSnapLevel,
  POSITION_SNAP_LEVELS,
  positionSnapLabel,
} from "./positionSnap.ts";

// ── Floating toolbar (TradingView-style) shown while a drawing is selected ──

export interface DrawingToolbarProps {
  drawing: DrawingLine;
  /** Drop below the alert setup bar while it is showing. */
  offsetTop?: boolean;
  onUpdate: (d: DrawingLine) => void;
  onClone: () => void;
  onRemove: () => void;
  onOpenSettings: () => void;
}

const LINE_STYLES: Array<{ style: DrawingLineStyle; dash: string }> = [
  { style: "solid", dash: "" },
  { style: "dashed", dash: "6 4" },
  { style: "dotted", dash: "2 3" },
];

function Divider() {
  return <div className="h-4 border-l border-border mx-0.5" />;
}

function IconButton({
  title,
  active,
  onClick,
  children,
}: {
  title: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        "p-1 rounded hover:bg-secondary",
        active ? "text-primary bg-primary/15" : "text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}

function ColorSwatches({ current, onPick }: { current: string; onPick: (color: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      {DRAWING_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          title={c}
          onClick={() => onPick(c)}
          className={cn(
            "h-4 w-4 rounded-full border",
            current === c ? "ring-2 ring-primary border-transparent" : "border-border/60",
          )}
          style={{ backgroundColor: c }}
        />
      ))}
    </div>
  );
}

function WidthButtons({ current, onPick }: { current: number; onPick: (w: number) => void }) {
  return (
    <div className="flex items-center gap-0.5">
      {DRAWING_WIDTHS.map((w) => (
        <button
          key={w}
          type="button"
          title={`${w}px`}
          onClick={() => onPick(w)}
          className={cn(
            "px-1.5 py-1.5 rounded hover:bg-secondary",
            current === w ? "bg-primary/15 text-primary" : "text-muted-foreground",
          )}
        >
          <span className="block w-4 rounded-full bg-current" style={{ height: w }} />
        </button>
      ))}
    </div>
  );
}

function LineStyleButtons({
  current,
  onPick,
}: {
  current: DrawingLineStyle;
  onPick: (s: DrawingLineStyle) => void;
}) {
  return (
    <div className="flex items-center gap-0.5">
      {LINE_STYLES.map(({ style, dash }) => (
        <button
          key={style}
          type="button"
          title={style}
          onClick={() => onPick(style)}
          className={cn(
            "px-1 py-1.5 rounded hover:bg-secondary",
            current === style ? "bg-primary/15 text-primary" : "text-muted-foreground",
          )}
        >
          <svg width="20" height="4" viewBox="0 0 20 4" aria-hidden="true">
            <line
              x1="1"
              y1="2"
              x2="19"
              y2="2"
              stroke="currentColor"
              strokeWidth="2"
              strokeDasharray={dash || undefined}
            />
          </svg>
        </button>
      ))}
    </div>
  );
}

export function DrawingFloatingToolbar({
  drawing,
  offsetTop = false,
  onUpdate,
  onClone,
  onRemove,
  onOpenSettings,
}: DrawingToolbarProps) {
  const patch = (p: Partial<DrawingLine>) => onUpdate({ ...drawing, ...p });
  return (
    <div
      className={cn(
        "absolute left-1/2 z-20 hidden -translate-x-1/2 items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 shadow-xl md:flex",
        offsetTop ? "top-32" : "top-2",
      )}
    >
      <ColorSwatches current={drawing.color} onPick={(color) => patch({ color })} />
      <Divider />
      <WidthButtons current={drawing.width ?? 2} onPick={(width) => patch({ width })} />
      <Divider />
      <LineStyleButtons
        current={drawing.lineStyle ?? "solid"}
        onPick={(lineStyle) => patch({ lineStyle })}
      />
      <Divider />
      {drawing.alertDelivery === "bot" ? (
        <span
          title="Locked to the Telegram alert target"
          className="flex h-6 w-6 items-center justify-center text-muted-foreground"
        >
          <Lock className="h-3.5 w-3.5" />
        </span>
      ) : (
        <IconButton
          title={drawing.locked ? "Unlock" : "Lock"}
          active={drawing.locked}
          onClick={() => patch({ locked: !drawing.locked })}
        >
          {drawing.locked ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
        </IconButton>
      )}
      {(drawing.type === "horizontal" || drawing.type === "trendline") &&
        drawing.alertDelivery !== "bot" && (
        <IconButton
          title={drawing.alertEnabled ? "Remove price alert" : "Add price alert"}
          active={drawing.alertEnabled}
          onClick={() => patch({ alertEnabled: !drawing.alertEnabled })}
        >
          <Bell className="h-3.5 w-3.5" />
        </IconButton>
      )}
      {drawing.alertDelivery !== "bot" && (
        <IconButton title="Clone" onClick={onClone}>
          <Copy className="h-3.5 w-3.5" />
        </IconButton>
      )}
      <IconButton title="Settings" onClick={onOpenSettings}>
        <Settings2 className="h-3.5 w-3.5" />
      </IconButton>
      <IconButton title="Delete (Del)" onClick={onRemove}>
        <Trash2 className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}

// ── Settings dialog (double-click a drawing or gear button) ──────────────────

export interface DrawingSettingsProps {
  drawing: DrawingLine;
  /** Current chart timeframe — stamped as createdTf when scoping visibility. */
  currentTf: string;
  onUpdate: (d: DrawingLine) => void;
  onRemove: () => void;
  onClose: () => void;
}

function SettingsRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function ExtendToggles({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  return (
    <SettingsRow label="Extend">
      <div className="flex items-center gap-3 text-xs">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={drawing.extendLeft ?? false}
            onChange={(e) => patch({ extendLeft: e.target.checked })}
          />
          Left
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={drawing.extendRight ?? false}
            onChange={(e) => patch({ extendRight: e.target.checked })}
          />
          Right
        </label>
      </div>
    </SettingsRow>
  );
}

const FILLABLE = new Set(["rectangle", "ellipse", "triangle", "channel"]);

function FillControls({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  return (
    <SettingsRow label="Fill">
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={drawing.fillColor ?? drawing.color}
          onChange={(e) => patch({ fillColor: e.target.value })}
          className="h-6 w-8 cursor-pointer bg-transparent border-0 p-0"
        />
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={drawing.fillOpacity ?? 0.14}
          onChange={(e) => patch({ fillOpacity: Number.parseFloat(e.target.value) })}
          className="w-20"
        />
      </div>
    </SettingsRow>
  );
}

function ArrowheadToggles({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  return (
    <SettingsRow label="Arrows">
      <div className="flex items-center gap-3 text-xs">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={drawing.arrowStart ?? false}
            onChange={(e) => patch({ arrowStart: e.target.checked })}
          />
          Start
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={drawing.arrowEnd ?? false}
            onChange={(e) => patch({ arrowEnd: e.target.checked })}
          />
          End
        </label>
      </div>
    </SettingsRow>
  );
}

// Comma-separated custom fibonacci levels (commits on blur).
function FibLevelsRow({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  const defaults = drawing.type === "fibextension" ? FIB_EXT_LEVELS : FIB_LEVELS;
  const current = drawing.fibLevels ?? [...defaults];
  return (
    <SettingsRow label="Levels">
      <input
        type="text"
        defaultValue={current.join(", ")}
        onBlur={(e) => {
          const levels = e.target.value
            .split(",")
            .map((s) => Number.parseFloat(s.trim()))
            .filter((n) => Number.isFinite(n));
          if (levels.length > 0) patch({ fibLevels: levels });
        }}
        className="bg-secondary text-xs rounded px-1.5 py-1 border border-border w-36"
      />
    </SettingsRow>
  );
}

function NumRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number) => void;
}) {
  return (
    <SettingsRow label={label}>
      <input
        type="number"
        step="any"
        value={value != null && Number.isFinite(value) ? value : ""}
        onChange={(e) => {
          const v = Number.parseFloat(e.target.value);
          if (Number.isFinite(v)) onChange(v);
        }}
        className="bg-secondary text-xs rounded px-1.5 py-1 border border-border w-28 text-right"
      />
    </SettingsRow>
  );
}

// Precise numeric coordinate entry (TradingView "Coordinates" tab).
function CoordinateInputs({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  const isPos = drawing.type === "position";
  const isBotAlert = drawing.alertDelivery === "bot";
  return (
    <>
      {isBotAlert ? (
        <p className="rounded border border-border bg-secondary/40 px-2 py-1.5 text-[10px] leading-relaxed text-muted-foreground">
          Price is locked to the Telegram alert target. Delete the line and create a new alert to
          change it.
        </p>
      ) : (
        <NumRow
          label={isPos ? "Entry" : "Price"}
          value={drawing.price}
          onChange={(price) => patch({ price })}
        />
      )}
      {drawing.price2 != null && !isPos && !isBotAlert && (
        <NumRow label="Price 2" value={drawing.price2} onChange={(price2) => patch({ price2 })} />
      )}
      {isPos && (
        <NumRow
          label="Stop"
          value={drawing.stopPrice}
          onChange={(stopPrice) => patch({ stopPrice })}
        />
      )}
      {isPos && (
        <NumRow
          label="Target"
          value={drawing.targetPrice}
          onChange={(targetPrice) => patch({ targetPrice })}
        />
      )}
      {isPos && (
        <NumRow
          label="Risk %"
          value={drawing.riskPct ?? 1}
          onChange={(riskPct) => patch({ riskPct })}
        />
      )}
    </>
  );
}

const FONT_SIZES = [8, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48];

function TextFormatBar({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  const toggle =
    "h-7 w-7 rounded border border-border flex items-center justify-center text-sm hover:bg-secondary";
  const on = "bg-primary/20 text-primary border-primary/40";
  return (
    <div className="flex items-center gap-1.5">
      <input
        type="color"
        value={drawing.color}
        onChange={(e) => patch({ color: e.target.value })}
        title="Text color"
        className="h-7 w-9 cursor-pointer rounded bg-transparent border border-border p-0.5"
      />
      <select
        value={drawing.fontSize ?? 14}
        onChange={(e) => patch({ fontSize: Number.parseInt(e.target.value, 10) })}
        className="h-7 rounded border border-border bg-secondary px-1.5 text-xs"
        title="Font size"
      >
        {FONT_SIZES.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <button
        type="button"
        title="Bold"
        onClick={() => patch({ bold: !drawing.bold })}
        className={cn(toggle, "font-bold", drawing.bold && on)}
      >
        B
      </button>
      <button
        type="button"
        title="Italic"
        onClick={() => patch({ italic: !drawing.italic })}
        className={cn(toggle, "italic font-serif", drawing.italic && on)}
      >
        I
      </button>
    </div>
  );
}

function TextToggleRow({
  label,
  enabled,
  color,
  fallback,
  onToggle,
  onColor,
}: {
  label: string;
  enabled: boolean;
  color: string;
  fallback: string;
  onToggle: (v: boolean) => void;
  onColor: (c: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <label className="flex flex-1 items-center gap-2 text-xs cursor-pointer">
        <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
        {label}
      </label>
      <input
        type="color"
        value={color || fallback}
        onChange={(e) => onColor(e.target.value)}
        className="h-6 w-8 cursor-pointer rounded bg-transparent border border-border p-0.5"
      />
    </div>
  );
}

// TradingView-style text editor: large multi-line input plus rich styling.
function TextSettings({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  return (
    <div className="space-y-2.5">
      <TextFormatBar drawing={drawing} patch={patch} />
      <textarea
        value={drawing.text ?? ""}
        onChange={(e) => patch({ text: e.target.value })}
        placeholder="Text"
        rows={5}
        style={{
          fontWeight: drawing.bold ? 700 : 400,
          fontStyle: drawing.italic ? "italic" : "normal",
        }}
        className="min-h-[120px] w-full resize-y rounded-md border border-border bg-secondary px-2.5 py-2 text-sm leading-relaxed focus:outline-none focus:ring-1 focus:ring-primary/40"
      />
      <TextToggleRow
        label="Background"
        enabled={Boolean(drawing.textBg)}
        color={drawing.textBgColor ?? ""}
        fallback="#1e222d"
        onToggle={(textBg) => patch({ textBg })}
        onColor={(textBgColor) => patch({ textBgColor, textBg: true })}
      />
      <TextToggleRow
        label="Border"
        enabled={Boolean(drawing.textBorder)}
        color={drawing.textBorderColor ?? ""}
        fallback={drawing.color}
        onToggle={(textBorder) => patch({ textBorder })}
        onColor={(textBorderColor) => patch({ textBorderColor, textBorder: true })}
      />
    </div>
  );
}

// Line/shape style controls (everything except text drawings).
function LineStyleSection({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  return (
    <>
      <SettingsRow label="Color">
        <input
          type="color"
          value={drawing.color}
          onChange={(e) => patch({ color: e.target.value })}
          className="h-6 w-10 cursor-pointer bg-transparent border-0 p-0"
        />
      </SettingsRow>
      <SettingsRow label="Width">
        <WidthButtons current={drawing.width ?? 2} onPick={(width) => patch({ width })} />
      </SettingsRow>
      <SettingsRow label="Style">
        <LineStyleButtons
          current={drawing.lineStyle ?? "solid"}
          onPick={(lineStyle) => patch({ lineStyle })}
        />
      </SettingsRow>
      {drawing.type === "trendline" && <ExtendToggles drawing={drawing} patch={patch} />}
      {(drawing.type === "trendline" || drawing.type === "arrow") && (
        <ArrowheadToggles drawing={drawing} patch={patch} />
      )}
      {FILLABLE.has(drawing.type) && <FillControls drawing={drawing} patch={patch} />}
      {(drawing.type === "fibonacci" || drawing.type === "fibextension") && (
        <FibLevelsRow drawing={drawing} patch={patch} />
      )}
    </>
  );
}

// Save the drawing's look as the per-type default (new drawings inherit it) or
// as a named template that can be re-applied to any drawing.
function StyleTools({
  drawing,
  patch,
}: {
  drawing: DrawingLine;
  patch: (p: Partial<DrawingLine>) => void;
}) {
  const { templates, saveTemplate } = useDrawingTemplates();
  const applicableTemplates = templates.filter(
    (template) => !template.types || template.types.includes(drawing.type),
  );
  const btn = "px-2 py-1 rounded text-xs bg-secondary hover:bg-secondary/70";
  return (
    <div className="space-y-2 pt-1 border-t border-border/60">
      <div className="flex items-center gap-2">
        <button type="button" className={btn} onClick={() => setTypeDefault(drawing.type, drawing)}>
          Set as default
        </button>
        <button
          type="button"
          className={btn}
          onClick={() => {
            const name = window.prompt("Template name")?.trim();
            if (name) {
              void saveTemplate(name, drawing);
            }
          }}
        >
          Save template
        </button>
      </div>
      {applicableTemplates.length > 0 && (
        <SettingsRow label="Template">
          <select
            value=""
            onChange={(e) => {
              const t = applicableTemplates.find((x) => x.name === e.target.value);
              if (t) patch(templateFields(t));
            }}
            className="bg-secondary text-xs rounded px-1.5 py-1 border border-border"
          >
            <option value="">Apply…</option>
            {applicableTemplates.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>
        </SettingsRow>
      )}
    </div>
  );
}

export function DrawingSettingsDialog({
  drawing,
  currentTf,
  onUpdate,
  onRemove,
  onClose,
}: DrawingSettingsProps) {
  const patch = (p: Partial<DrawingLine>) => onUpdate({ ...drawing, ...p });
  const drag = useDragOffset();
  const isText = drawing.type === "text";
  const scope = drawingTimeframes(drawing);
  const selectedTimeframes: Timeframe[] =
    scope === null ? [...TIMEFRAMES] : TIMEFRAMES.filter((tf) => scope.includes(tf));
  const allTimeframes = selectedTimeframes.length === TIMEFRAMES.length;

  const toggleTimeframe = (tf: Timeframe) => {
    const next = selectedTimeframes.includes(tf)
      ? selectedTimeframes.filter((t) => t !== tf)
      : TIMEFRAMES.filter((t) => selectedTimeframes.includes(t) || t === tf);
    if (next.length === 0) return;
    patch({
      visibleTimeframes: next.length === TIMEFRAMES.length ? undefined : next,
      visibility: "all",
    });
  };

  return (
    <div
      role="dialog"
      aria-label="Drawing settings"
      className="absolute inset-0 z-30 flex items-center justify-center bg-black/40"
    >
      <div
        className={cn(
          "rounded-lg bg-card border border-border shadow-2xl p-3 space-y-3",
          isText ? "w-80" : "w-64",
        )}
        style={drag.style}
      >
        <div
          onPointerDown={drag.onPointerDown}
          className="flex cursor-grab select-none items-center justify-between active:cursor-grabbing"
        >
          <span className="flex items-center gap-1.5 text-sm font-semibold capitalize">
            <GripVertical className="h-3.5 w-3.5 text-muted-foreground/60" />
            {drawing.type} settings
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-secondary text-muted-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {isText ? (
          <TextSettings drawing={drawing} patch={patch} />
        ) : (
          <LineStyleSection drawing={drawing} patch={patch} />
        )}

        <div className="pt-1 border-t border-border/60" />
        <CoordinateInputs drawing={drawing} patch={patch} />

        {!isText && ["trendline", "horizontal", "rectangle"].includes(drawing.type) && (
          <SettingsRow label="Label">
            <input
              value={drawing.text ?? ""}
              onChange={(event) => patch({ text: event.target.value })}
              placeholder="Optional label"
              className="w-36 rounded border border-border bg-secondary px-1.5 py-1 text-xs"
            />
          </SettingsRow>
        )}

        <div>
          <div className="mb-1 text-xs text-muted-foreground">Visible on</div>
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => patch({ visibleTimeframes: undefined, visibility: "all" })}
              aria-pressed={allTimeframes}
              title="Show on every timeframe"
              className={cn(
                "rounded border px-1 py-1 text-[10px] font-medium transition-colors",
                allTimeframes
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-secondary/60 text-muted-foreground hover:text-foreground",
              )}
            >
              All
            </button>
            {TIMEFRAMES.map((tf) => {
              const selected = selectedTimeframes.includes(tf);
              const lastSelected = selected && selectedTimeframes.length === 1;
              return (
                <button
                  key={tf}
                  type="button"
                  onClick={() => toggleTimeframe(tf)}
                  disabled={lastSelected}
                  aria-pressed={selected}
                  title={
                    lastSelected
                      ? "Keep at least one timeframe visible"
                      : selected
                        ? `Hide on ${tf}`
                        : `Show on ${tf}`
                  }
                  className={cn(
                    "rounded border px-1 py-1 text-[10px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                    selected
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-secondary/60 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tf}
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-[9px] leading-snug text-muted-foreground">
            Chart is on {currentTf}. Hidden objects stay in the object tree.
          </p>
        </div>

        <StyleTools drawing={drawing} patch={patch} />

        <div className="flex items-center justify-between pt-1 border-t border-border">
          <button
            type="button"
            onClick={() => {
              onRemove();
              onClose();
            }}
            className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-[#f6465d] hover:bg-[#f6465d]/10"
          >
            <Trash2 className="h-3 w-3" />
            Delete
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded text-xs bg-primary text-primary-foreground hover:opacity-90"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Right-click context menu ─────────────────────────────────────────────────

export interface DrawingContextMenuProps {
  drawing: DrawingLine;
  x: number;
  y: number;
  /** Chart price at the right-click, used by the alert prefill actions. */
  price?: number | null;
  /** Format the price shown on the alert action. */
  pipDigits?: number;
  onClose: () => void;
  onUpdate: (d: DrawingLine) => void;
  positionSnap?: PositionSnapLevel;
  onSetPositionSnap?: (level: PositionSnapLevel) => void;
  onSettings: () => void;
  onDuplicate: () => void;
  onReorder: (dir: "front" | "back") => void;
  onToggleLock: () => void;
  onToggleAlert: () => void;
  onSetAlertEntry?: (price: number) => void;
  onSetAlertStopLoss?: (price: number) => void;
  /** Open the chart alert submenu at the clicked price. */
  onAddAlert?: (price: number, anchor: { x: number; y: number }) => void;
  onRemove: () => void;
}

function MenuItem({
  icon: Icon,
  label,
  danger,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-secondary text-left",
        danger ? "text-[#f6465d]" : "text-foreground",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}

export function DrawingContextMenu({
  drawing,
  x,
  y,
  price,
  pipDigits,
  onClose,
  onUpdate,
  positionSnap = "light",
  onSetPositionSnap,
  onSettings,
  onDuplicate,
  onReorder,
  onToggleLock,
  onToggleAlert,
  onSetAlertEntry,
  onSetAlertStopLoss,
  onAddAlert,
  onRemove,
}: DrawingContextMenuProps) {
  const [showTemplates, setShowTemplates] = useState(false);
  const [showSnap, setShowSnap] = useState(false);
  const { templates } = useDrawingTemplates();
  const canAlert =
    (drawing.type === "horizontal" || drawing.type === "trendline") &&
    drawing.alertDelivery !== "bot";
  const applicableTemplates = templates.filter(
    (template) => !template.types || template.types.includes(drawing.type),
  );
  const submenuRight = typeof window !== "undefined" && x > window.innerWidth - 360;
  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };
  return (
    <>
      <button
        type="button"
        aria-label="Close menu"
        className="fixed inset-0 z-40 cursor-default"
        onClick={onClose}
      />
      <div
        className="fixed z-40 w-44 rounded-md bg-card border border-border shadow-2xl py-1"
        style={{ left: x, top: y }}
      >
        <MenuItem icon={Settings2} label="Settings" onClick={act(onSettings)} />
        <div
          className="relative"
          onMouseEnter={() => {
            setShowTemplates(true);
            setShowSnap(false);
          }}
          onMouseLeave={() => setShowTemplates(false)}
        >
          <button
            type="button"
            onClick={() => setShowTemplates(true)}
            aria-haspopup="menu"
            aria-expanded={showTemplates}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-secondary text-left"
          >
            <LayoutTemplate className="h-3.5 w-3.5 shrink-0" />
            <span className="flex-1">Apply template</span>
            <ChevronRight className="h-3 w-3 text-muted-foreground" />
          </button>
          {showTemplates && (
            <div
              role="menu"
              className={cn(
                "absolute top-0 z-50 max-h-72 w-52 overflow-y-auto rounded-md border border-border bg-card py-1 shadow-2xl",
                submenuRight ? "right-full mr-1" : "left-full ml-1",
              )}
            >
              <div className="px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                Templates
              </div>
              {applicableTemplates.length === 0 ? (
                <div className="px-3 py-2 text-xs text-muted-foreground">
                  No templates for this object
                </div>
              ) : (
                applicableTemplates.map((template) => (
                  <button
                    key={template.name}
                    type="button"
                    role="menuitem"
                    onClick={act(() => onUpdate(applyDrawingTemplate(drawing, template)))}
                    className="flex w-full flex-col gap-0.5 px-3 py-1.5 text-left hover:bg-secondary"
                  >
                    <span className="text-xs font-medium">{template.name}</span>
                    <span className="text-[9px] text-muted-foreground">
                      {template.visibleTimeframes?.join(" ") || "All timeframes"}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        {drawing.type === "position" && onSetPositionSnap && (
          <div
            className="relative"
            onMouseEnter={() => {
              setShowSnap(true);
              setShowTemplates(false);
            }}
            onMouseLeave={() => setShowSnap(false)}
          >
            <button
              type="button"
              onClick={() => setShowSnap(true)}
              aria-haspopup="menu"
              aria-expanded={showSnap}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-secondary text-left"
            >
              <Magnet className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">Snap strength</span>
              <span className="text-[10px] text-muted-foreground">
                {positionSnapLabel(positionSnap)}
              </span>
              <ChevronRight className="h-3 w-3 text-muted-foreground" />
            </button>
            {showSnap && (
              <div
                role="menu"
                className={cn(
                  "absolute top-0 z-50 w-44 rounded-md border border-border bg-card py-1 shadow-2xl",
                  submenuRight ? "right-full mr-1" : "left-full ml-1",
                )}
              >
                <div className="px-3 py-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  Handle snap
                </div>
                {POSITION_SNAP_LEVELS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="menuitem"
                    onClick={act(() => onSetPositionSnap(option.id))}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-secondary"
                  >
                    <span className="flex-1">{option.label}</span>
                    {positionSnap === option.id && <Check className="h-3.5 w-3.5" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {drawing.alertDelivery !== "bot" && (
          <MenuItem icon={Copy} label="Duplicate" onClick={act(onDuplicate)} />
        )}
        {price != null && onSetAlertEntry && (
          <MenuItem
            icon={Target}
            label="Set as entry price"
            onClick={act(() => onSetAlertEntry(price))}
          />
        )}
        {price != null && onSetAlertStopLoss && (
          <MenuItem
            icon={ShieldAlert}
            label="Set as stop loss"
            onClick={act(() => onSetAlertStopLoss(price))}
          />
        )}
        {price != null && onAddAlert && (
          <MenuItem
            icon={Bell}
            label={
              pipDigits != null
                ? `Add alert at ${price.toFixed(pipDigits)}`
                : "Add alert"
            }
            onClick={act(() => onAddAlert(price, { x, y }))}
          />
        )}
        <MenuItem
          icon={ChevronsUp}
          label="Bring to front"
          onClick={act(() => onReorder("front"))}
        />
        <MenuItem icon={ChevronsDown} label="Send to back" onClick={act(() => onReorder("back"))} />
        {drawing.alertDelivery !== "bot" && (
          <MenuItem
            icon={drawing.locked ? LockOpen : Lock}
            label={drawing.locked ? "Unlock" : "Lock"}
            onClick={act(onToggleLock)}
          />
        )}
        {canAlert && (
          <MenuItem
            icon={Bell}
            label={drawing.alertEnabled ? "Remove alert" : "Add alert"}
            onClick={act(onToggleAlert)}
          />
        )}
        <div className="my-1 border-t border-border/60" />
        <MenuItem icon={Trash2} label="Delete" danger onClick={act(onRemove)} />
      </div>
    </>
  );
}
