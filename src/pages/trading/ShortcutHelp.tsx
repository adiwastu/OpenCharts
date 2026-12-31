import { Keyboard, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { cn } from "../../lib/utils.ts";
import {
  suspendChartShortcuts,
  TOOL_SHORTCUT_LABELS,
} from "../../lib/chart-plugins/drawing-tools/shortcuts.ts";
import type { DrawingTool } from "./constants.ts";

interface ShortcutRow {
  label: string;
  keys: string[];
  note?: string;
}

interface ShortcutSection {
  title: string;
  rows: ShortcutRow[];
}

const toolKey = (tool: DrawingTool): string => TOOL_SHORTCUT_LABELS[tool]!;

const DRAWING_SECTION: ShortcutSection = {
  title: "Drawing",
  rows: [
    { label: "Trend line", keys: [toolKey("trendline"), "Alt+T"] },
    { label: "Long position", keys: [toolKey("long-position")] },
    { label: "Short position", keys: [toolKey("short-position")] },
    { label: "Rectangle", keys: [toolKey("rectangle"), "Alt+Shift+R"] },
    { label: "Fibonacci", keys: [toolKey("fibonacci"), "Alt+F"] },
    { label: "Horizontal line", keys: ["Alt+H"] },
    { label: "Measure", keys: ["Alt+M"] },
  ],
};

const PRICE_SECTION: ShortcutSection = {
  title: "Price",
  rows: [
    { label: "Copy price under cursor", keys: ["A"] },
    {
      label: "Set stop loss at cursor",
      keys: ["Z"],
      note: "stop-loss step only, then confirm",
    },
    {
      label: "Set entry price at cursor",
      keys: ["X"],
      note: "entry step only, then confirm",
    },
  ],
};

const EDIT_SECTION: ShortcutSection = {
  title: "Edit",
  rows: [
    { label: "Delete selected", keys: ["D", "Delete", "Backspace"] },
    { label: "Undo", keys: ["Ctrl/⌘+Z"] },
    { label: "Redo", keys: ["Ctrl/⌘+Shift+Z", "Ctrl/⌘+Y"] },
    { label: "Copy drawing", keys: ["Ctrl/⌘+C"] },
    { label: "Paste drawing", keys: ["Ctrl/⌘+V"] },
    { label: "Duplicate drawing", keys: ["Ctrl/⌘+D"] },
    { label: "Nudge selected", keys: ["Arrows"], note: "Shift moves 10 steps" },
    { label: "Cancel tool or clear selection", keys: ["Escape"] },
  ],
};

const CHART_SECTION: ShortcutSection = {
  title: "Chart",
  rows: [
    { label: "Reset chart view", keys: ["Alt+R"] },
    { label: "Switch timeframe", keys: ["1–8"], note: "matches the toolbar buttons" },
  ],
};

const MOUSE_SECTION: ShortcutSection = {
  title: "Mouse",
  rows: [
    { label: "Multi-select drawings", keys: ["Ctrl/⌘+click"] },
    { label: "Cycle stacked drawings", keys: ["Alt+click"] },
    { label: "Box-select drawings", keys: ["Ctrl/⌘+drag"], note: "drag on empty space" },
    { label: "Snap angle or square", keys: ["Shift"], note: "while drawing" },
  ],
};

const COLUMNS: ShortcutSection[][] = [
  [DRAWING_SECTION, PRICE_SECTION],
  [EDIT_SECTION, CHART_SECTION, MOUSE_SECTION],
];

function KeyCaps({ keys }: { keys: string[] }) {
  return (
    <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
      {keys.map((key, index) => (
        <span key={key} className="flex items-center gap-1">
          {index > 0 && <span className="text-[10px] text-muted-foreground">or</span>}
          <kbd className="inline-flex h-5 items-center rounded-md bg-secondary px-1.5 font-mono text-[10px] font-medium leading-none text-foreground">
            {key}
          </kbd>
        </span>
      ))}
    </span>
  );
}

function ShortcutGroup({ section }: { section: ShortcutSection }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold text-foreground">{section.title}</h3>
      <ul className="space-y-1.5">
        {section.rows.map((row) => (
          <li
            key={row.label}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3"
          >
            <div className="min-w-0">
              <div className="text-xs leading-5 text-foreground">{row.label}</div>
              {row.note && (
                <div className="text-[10px] leading-snug text-muted-foreground">{row.note}</div>
              )}
            </div>
            <KeyCaps keys={row.keys} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ShortcutHelpButton({
  open,
  onClick,
  className,
}: {
  open: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Shortcuts"
      aria-label="Shortcuts"
      aria-haspopup="dialog"
      aria-expanded={open}
      className={cn(
        "flex items-center gap-1 rounded px-1.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
        open && "bg-secondary text-foreground",
        className,
      )}
    >
      <Keyboard className="h-3.5 w-3.5 min-[1440px]:hidden" />
      <span className="hidden text-[11px] font-semibold min-[1440px]:inline">SHORTCUTS</span>
    </button>
  );
}

export function ShortcutHelpDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const release = suspendChartShortcuts();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "Tab") {
        event.preventDefault();
        closeButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      release();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcut-help-title"
        data-testid="shortcut-help"
        className="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-[680px] overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-2xl sm:p-5"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id="shortcut-help-title" className="text-sm font-semibold text-foreground">
            Shortcut help
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            autoFocus
            onClick={onClose}
            aria-label="Close shortcut help"
            title="Close"
            className="-m-1 rounded p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {COLUMNS.map((sections, column) => (
            <div key={column} className="space-y-5">
              {sections.map((section) => (
                <ShortcutGroup key={section.title} section={section} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
