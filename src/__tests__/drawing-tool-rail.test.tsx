import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawingTool } from "../pages/trading/constants.ts";
import { DrawingToolRail } from "../pages/trading/DrawingToolRail.tsx";

function Harness({
  initial = "none",
  onChange,
}: {
  initial?: DrawingTool;
  onChange?: (tool: DrawingTool) => void;
}) {
  const [tool, setTool] = useState<DrawingTool>(initial);
  return (
    <DrawingToolRail
      drawingTool={tool}
      onDrawingTool={(next) => {
        setTool(next);
        onChange?.(next);
      }}
    />
  );
}

/** Both rails are in the DOM (one is hidden by a media query). */
function desktopRail(): HTMLElement {
  return screen.getAllByRole("toolbar", { name: "Drawing tools" })[0]!;
}

function railButton(name: string): HTMLElement {
  return within(desktopRail()).getAllByRole("button", { name })[0]!;
}

describe("DrawingToolRail", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("defaults to the favorite tools only", () => {
    render(<Harness />);
    const rail = desktopRail();
    expect(within(rail).getAllByRole("button")).toHaveLength(8);

    for (const label of [
      "Trend Line (Alt+T)",
      "Rectangle (Alt+Shift+R)",
      "LONG",
      "SHORT",
      "FIB",
      "Cursor",
      "Show all tools",
      "Hide drawing tools",
    ]) {
      expect(railButton(label)).toBeInTheDocument();
    }
    expect(within(rail).queryByRole("button", { name: "Ray" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("shows every tool after toggling the favorite filter", () => {
    render(<Harness />);
    fireEvent.click(railButton("Show all tools"));
    const rail = desktopRail();
    expect(within(rail).getAllByRole("button")).toHaveLength(20);
    for (const label of [
      "Ray",
      "Extended Line",
      "Horizontal Line (Alt+H)",
      "Horizontal Ray",
      "Vertical Line",
      "Parallel Channel",
      "Fib Extension",
      "Ellipse",
      "Triangle",
      "Arrow",
      "Text",
      "Measure (Alt+M)",
    ]) {
      expect(railButton(label)).toBeInTheDocument();
    }
    expect(railButton("Show only favorites")).toBeInTheDocument();
  });

  it("adds a tool with right-click and then filters to it", () => {
    render(<Harness />);
    fireEvent.click(railButton("Show all tools"));
    fireEvent.contextMenu(railButton("Ellipse"));
    fireEvent.click(railButton("Show only favorites"));

    expect(railButton("Ellipse")).toBeInTheDocument();
    expect(railButton("Rectangle (Alt+Shift+R)")).toBeInTheDocument();
    expect(within(desktopRail()).queryByRole("button", { name: "Ray" })).not.toBeInTheDocument();
  });

  it("selects a tool and highlights it without opening a menu", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(railButton("Show all tools"));

    fireEvent.click(railButton("Ray"));
    expect(onChange).toHaveBeenCalledWith("ray");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(railButton("Ray")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(railButton("Ray"));
    expect(onChange).toHaveBeenLastCalledWith("none");
  });

  it("selects text and measure directly and returns to the cursor", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(railButton("Show all tools"));

    fireEvent.click(railButton("Text"));
    expect(onChange).toHaveBeenCalledWith("text");

    fireEvent.click(railButton("Measure (Alt+M)"));
    expect(onChange).toHaveBeenLastCalledWith("measure");

    fireEvent.click(railButton("Cursor"));
    expect(onChange).toHaveBeenLastCalledWith("none");
  });

  it("shows bare-key badges on the tools that have shortcuts", () => {
    render(<Harness />);
    const expected: [string, string][] = [
      ["Trend Line (Alt+T)", "Q"],
      ["LONG", "W"],
      ["SHORT", "E"],
      ["Rectangle (Alt+Shift+R)", "R"],
      ["FIB", "F"],
    ];
    for (const [name, shortcut] of expected) {
      const button = railButton(name);
      expect(button).toHaveAttribute("data-shortcut", shortcut);
      expect(button).toHaveAttribute("aria-keyshortcuts", shortcut);
      const badge = within(button).getByText(shortcut);
      expect(badge).toHaveAttribute("data-shortcut-badge");
      expect(badge).toHaveClass("bg-black", "text-white");
      expect(badge).toHaveClass("rounded-[4px]");
    }

    fireEvent.click(railButton("Show all tools"));
    expect(railButton("Ray")).not.toHaveAttribute("data-shortcut");
    expect(railButton("Horizontal Line (Alt+H)")).not.toHaveAttribute("data-shortcut");
  });
});
