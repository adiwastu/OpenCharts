import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  AlertCaptureBar,
  AlertPriceConfirmDialog,
} from "@/pages/trading/AlertCapture";
import {
  alertCaptureSide,
  INITIAL_ALERT_CAPTURE,
  type AlertCaptureState,
} from "@/pages/trading/alertCaptureState";

describe("alert capture workflow", () => {
  it("derives LONG above the stop and SHORT below it", () => {
    expect(alertCaptureSide(3705, 3700)).toBe("LONG");
    expect(alertCaptureSide(3695, 3700)).toBe("SHORT");
    expect(alertCaptureSide(3700, 3700)).toBeNull();
    expect(alertCaptureSide(null, 3700)).toBeNull();
  });

  it("shows the stop-loss step with reset and cancel buttons", () => {
    const onReset = vi.fn();
    const onCancel = vi.fn();
    render(
      <AlertCaptureBar
        capture={{ ...INITIAL_ALERT_CAPTURE, visible: true }}
        pipDigits={2}
        onReset={onReset}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByText("Putting stop loss")).toBeInTheDocument();
    expect(
      screen.getByText("Press Z or right-click chart → Set as stop loss"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onReset).toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalled();
  });

  it("shows the completed pending direction and both prices", () => {
    const capture: AlertCaptureState = {
      ...INITIAL_ALERT_CAPTURE,
      step: "done",
      stopLoss: 3700,
      entry: 3705,
      side: "LONG",
      visible: true,
    };
    render(
      <AlertCaptureBar capture={capture} pipDigits={2} onReset={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.getByText("Pending LONG")).toBeInTheDocument();
    expect(screen.getByText("LONG")).toBeInTheDocument();
    expect(screen.getByText("SL 3700.00 · Entry 3705.00")).toBeInTheDocument();
  });

  it("reminds the user of X while the entry step is active", () => {
    const capture: AlertCaptureState = {
      ...INITIAL_ALERT_CAPTURE,
      step: "entry",
      stopLoss: 3700,
      visible: true,
    };
    render(
      <AlertCaptureBar capture={capture} pipDigits={2} onReset={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(
      screen.getByText(/press X or right-click chart → Set as entry price/),
    ).toBeInTheDocument();
  });
});

describe("alert price confirmation", () => {
  it("confirms or rejects a right-click stop loss", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <AlertPriceConfirmDialog
        field="stopLoss"
        price={3707.347}
        symbol="XAUUSD"
        pipDigits={2}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByText("Confirm stop loss")).toBeInTheDocument();
    expect(screen.getByText(/3707\.35/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    expect(onConfirm).toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalled();
  });

  it("labels an entry confirmation as entry", () => {
    render(
      <AlertPriceConfirmDialog
        field="entry"
        price={3691.27}
        symbol="XAUUSD"
        pipDigits={2}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText("Confirm entry")).toBeInTheDocument();
    expect(screen.getByText(/Put entry at/)).toBeInTheDocument();
  });
});
