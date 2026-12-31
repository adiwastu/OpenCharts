import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { chartShortcutsSuspended } from "@/lib/chart-plugins/drawing-tools/shortcuts";
import { ShortcutHelpButton, ShortcutHelpDialog } from "@/pages/trading/ShortcutHelp";

describe("ShortcutHelpButton", () => {
  it("reports its state and calls the toggle", () => {
    const onClick = vi.fn();
    const { rerender } = render(<ShortcutHelpButton open={false} onClick={onClick} />);

    const button = screen.getByRole("button", { name: "Shortcuts" });
    expect(screen.getByText("SHORTCUTS")).toBeInTheDocument();
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(<ShortcutHelpButton open onClick={onClick} />);
    expect(screen.getByRole("button", { name: "Shortcuts" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });
});

describe("ShortcutHelpDialog", () => {
  it("lists the chart shortcuts", () => {
    render(<ShortcutHelpDialog open onClose={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Shortcut help" });

    for (const section of ["Drawing", "Price", "Edit", "Chart", "Mouse"]) {
      expect(within(dialog).getByRole("heading", { name: section })).toBeInTheDocument();
    }
    for (const label of [
      "Trend line",
      "Long position",
      "Short position",
      "Rectangle",
      "Fibonacci",
      "Horizontal line",
      "Measure",
      "Copy price under cursor",
      "Set stop loss at cursor",
      "Set entry price at cursor",
      "Delete selected",
      "Undo",
      "Redo",
      "Copy drawing",
      "Paste drawing",
      "Duplicate drawing",
      "Nudge selected",
      "Cancel tool or clear selection",
      "Reset chart view",
      "Switch timeframe",
      "Multi-select drawings",
      "Cycle stacked drawings",
      "Box-select drawings",
      "Snap angle or square",
    ]) {
      expect(within(dialog).getByText(label, { exact: true })).toBeInTheDocument();
    }
    for (const key of [
      "Q",
      "W",
      "E",
      "R",
      "F",
      "A",
      "Z",
      "X",
      "D",
      "Alt+T",
      "Alt+H",
      "Alt+F",
      "Alt+M",
      "Alt+Shift+R",
      "Alt+R",
      "Ctrl/⌘+Z",
      "Ctrl/⌘+Shift+Z",
      "Ctrl/⌘+Y",
      "Ctrl/⌘+C",
      "Ctrl/⌘+V",
      "Ctrl/⌘+D",
      "Delete",
      "Backspace",
      "Arrows",
      "Escape",
      "1–8",
      "Ctrl/⌘+click",
      "Alt+click",
      "Ctrl/⌘+drag",
      "Shift",
    ]) {
      expect(within(dialog).getByText(key, { exact: true })).toBeInTheDocument();
    }
    expect(within(dialog).getByText("stop-loss step only, then confirm")).toBeInTheDocument();
    expect(within(dialog).getByText("entry step only, then confirm")).toBeInTheDocument();
  });

  it("closes on Escape and pauses chart shortcuts while open", () => {
    const onClose = vi.fn();
    const { unmount } = render(<ShortcutHelpDialog open onClose={onClose} />);
    expect(chartShortcutsSuspended()).toBe(true);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();

    unmount();
    expect(chartShortcutsSuspended()).toBe(false);
  });

  it("keeps keyboard focus on Close while open", () => {
    render(<ShortcutHelpDialog open onClose={vi.fn()} />);
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Close shortcut help" }),
    );
  });

  it("closes from the close button and the backdrop, not the panel", () => {
    const onClose = vi.fn();
    render(<ShortcutHelpDialog open onClose={onClose} />);
    const panel = screen.getByTestId("shortcut-help");
    const backdrop = panel.parentElement!;

    fireEvent.mouseDown(panel);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close shortcut help" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("renders nothing and does not pause shortcuts when closed", () => {
    const { container } = render(<ShortcutHelpDialog open={false} onClose={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
    expect(chartShortcutsSuspended()).toBe(false);
  });
});
