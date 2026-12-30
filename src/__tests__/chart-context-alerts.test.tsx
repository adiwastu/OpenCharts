import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChartContextMenu, type ChartContextMenuProps } from "../pages/trading/ChartContextMenu.tsx";

function props(overrides: Partial<ChartContextMenuProps> = {}): ChartContextMenuProps {
  return {
    x: 40,
    y: 40,
    price: 3622.5,
    pipDigits: 2,
    symbol: "XAUUSD",
    timeframe: "15m",
    drawingsCount: 0,
    indicatorsCount: 0,
    onClose: vi.fn(),
    onResetView: vi.fn(),
    onCopyPrice: vi.fn(),
    onQuickAlert: vi.fn(),
    onCustomizeAlert: vi.fn(),
    onOpenObjectTree: vi.fn(),
    onOpenSettings: vi.fn(),
    ...overrides,
  };
}

describe("ChartContextMenu alerts", () => {
  it("opens the alert submenu and creates a candle alert with the chart timeframe", () => {
    const onQuickAlert = vi.fn();
    const onClose = vi.fn();
    render(<ChartContextMenu {...props({ onQuickAlert, onClose })} />);

    fireEvent.click(screen.getByRole("button", { name: /Add alert on XAUUSD/ }));
    expect(screen.getByRole("button", { name: /Price alert/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Candle close above \(15m\)/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Candle close above \(15m\)/ }));
    expect(onQuickAlert).toHaveBeenCalledWith({
      kind: "candle",
      direction: "above",
      timeframe: "M15",
      price: 3622.5,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("opens directly on the alert submenu when requested", () => {
    render(<ChartContextMenu {...props({ initialView: "alert" })} />);
    expect(screen.getByRole("button", { name: /Price alert/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Alert comment")).toBeInTheDocument();
  });

  it("sends Customize to the composer at the click position", () => {
    const onCustomizeAlert = vi.fn();
    const onClose = vi.fn();
    render(<ChartContextMenu {...props({ onCustomizeAlert, onClose })} />);

    fireEvent.click(screen.getByRole("button", { name: /Add alert on XAUUSD/ }));
    fireEvent.click(screen.getByRole("button", { name: /Customize alert/ }));

    expect(onCustomizeAlert).toHaveBeenCalledWith(3622.5, { x: 40, y: 40 });
    expect(onClose).toHaveBeenCalled();
  });

  it("attaches an optional comment to a quick alert", () => {
    const onQuickAlert = vi.fn();
    const onClose = vi.fn();
    render(<ChartContextMenu {...props({ onQuickAlert, onClose })} />);

    fireEvent.click(screen.getByRole("button", { name: /Add alert on XAUUSD/ }));
    fireEvent.change(screen.getByLabelText("Alert comment"), {
      target: { value: "  BoS retest  " },
    });
    fireEvent.click(screen.getByRole("button", { name: /Price alert/ }));

    expect(onQuickAlert).toHaveBeenCalledWith({
      kind: "price",
      timeframe: "M15",
      price: 3622.5,
      note: "BoS retest",
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("no longer offers quick buy or sell entries", () => {
    render(<ChartContextMenu {...props()} />);
    expect(screen.queryByRole("button", { name: /Buy 1 XAUUSD/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sell 1 XAUUSD/ })).not.toBeInTheDocument();
  });

  it("hands the clicked price to the pending alert builder", () => {
    const onSetAlertEntry = vi.fn();
    const onSetAlertStopLoss = vi.fn();
    const onClose = vi.fn();
    render(
      <ChartContextMenu
        {...props({ onSetAlertEntry, onSetAlertStopLoss, onClose })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Set as entry price/ }));
    expect(onSetAlertEntry).toHaveBeenCalledWith(3622.5);
    fireEvent.click(screen.getByRole("button", { name: /Set as stop loss/ }));
    expect(onSetAlertStopLoss).toHaveBeenCalledWith(3622.5);
  });
});
