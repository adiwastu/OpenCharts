import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawingLine } from "../pages/trading/constants.ts";
import { DrawingContextMenu } from "../pages/trading/DrawingToolsOverlay.tsx";

function drawing(overrides: Partial<DrawingLine> = {}): DrawingLine {
  return {
    id: "line-1",
    type: "horizontal",
    price: 3500,
    color: "#000000",
    width: 1,
    ...overrides,
  };
}

function renderMenu(overrides: Partial<DrawingLine> = {}) {
  const onUpdate = vi.fn();
  const onClose = vi.fn();
  render(
    <DrawingContextMenu
      drawing={drawing(overrides)}
      x={100}
      y={100}
      onClose={onClose}
      onUpdate={onUpdate}
      onSettings={vi.fn()}
      onDuplicate={vi.fn()}
      onReorder={vi.fn()}
      onToggleLock={vi.fn()}
      onToggleAlert={vi.fn()}
      onRemove={vi.fn()}
    />,
  );
  return { onUpdate, onClose };
}

describe("drawing context templates", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("nests the applicable default templates under Apply template", () => {
    renderMenu();
    fireEvent.click(screen.getByRole("button", { name: "Apply template" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: /H4 BoS/ })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: /M1 BoS/ })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: /M1 ChoCh/ })).toBeInTheDocument();
  });

  it("applies the template label and timeframe visibility", () => {
    const { onUpdate, onClose } = renderMenu();
    fireEvent.click(screen.getByRole("button", { name: "Apply template" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /M1 BoS/ }));
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "line-1",
        text: "M1 BoS",
        visibleTimeframes: ["1m", "5m", "15m"],
        visibility: "all",
        color: "#000000",
        width: 1,
      }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("does not show line templates for a rectangle without saved templates", () => {
    renderMenu({ type: "rectangle" });
    fireEvent.click(screen.getByRole("button", { name: "Apply template" }));
    expect(screen.getByText("No templates for this object")).toBeInTheDocument();
  });

  it("offers four snap strengths for a position drawing", () => {
    const onSetPositionSnap = vi.fn();
    const onClose = vi.fn();
    render(
      <DrawingContextMenu
        drawing={drawing({
          type: "position",
          side: "long",
          stopPrice: 3400,
          targetPrice: 3600,
        })}
        x={100}
        y={100}
        onClose={onClose}
        onUpdate={vi.fn()}
        positionSnap="light"
        onSetPositionSnap={onSetPositionSnap}
        onSettings={vi.fn()}
        onDuplicate={vi.fn()}
        onReorder={vi.fn()}
        onToggleLock={vi.fn()}
        onToggleAlert={vi.fn()}
        onRemove={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Snap strength/ }));
    const menu = screen.getByRole("menu");
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["Off", "Light", "Medium", "Strong"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Strong" }));
    expect(onSetPositionSnap).toHaveBeenCalledWith("strong");
    expect(onClose).toHaveBeenCalled();
  });

  it("can send the right-click price to the pending alert builder", () => {
    const onSetAlertEntry = vi.fn();
    const onSetAlertStopLoss = vi.fn();
    const onClose = vi.fn();
    render(
      <DrawingContextMenu
        drawing={drawing()}
        x={100}
        y={100}
        price={3622.5}
        onClose={onClose}
        onUpdate={vi.fn()}
        onSettings={vi.fn()}
        onDuplicate={vi.fn()}
        onReorder={vi.fn()}
        onToggleLock={vi.fn()}
        onToggleAlert={vi.fn()}
        onSetAlertEntry={onSetAlertEntry}
        onSetAlertStopLoss={onSetAlertStopLoss}
        onRemove={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Set as entry price" }));
    fireEvent.click(screen.getByRole("button", { name: "Set as stop loss" }));
    expect(onSetAlertEntry).toHaveBeenCalledWith(3622.5);
    expect(onSetAlertStopLoss).toHaveBeenCalledWith(3622.5);
    expect(onClose).toHaveBeenCalled();
  });

  it("opens the chart alert menu at the clicked price", () => {
    const onAddAlert = vi.fn();
    const onClose = vi.fn();
    render(
      <DrawingContextMenu
        drawing={drawing({ type: "rectangle" })}
        x={100}
        y={100}
        price={3622.5}
        pipDigits={2}
        onClose={onClose}
        onUpdate={vi.fn()}
        onSettings={vi.fn()}
        onDuplicate={vi.fn()}
        onReorder={vi.fn()}
        onToggleLock={vi.fn()}
        onToggleAlert={vi.fn()}
        onAddAlert={onAddAlert}
        onRemove={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add alert at 3622.50" }));
    expect(onAddAlert).toHaveBeenCalledWith(3622.5, { x: 100, y: 100 });
    expect(onClose).toHaveBeenCalled();
  });
});
